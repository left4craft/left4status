<script lang="ts">
  import { onMount } from 'svelte';
  import { read, type Point, when } from './data';
  let { id, proxy }: { id: string; proxy: boolean } = $props();
  let range = $state(1);
  let metric = $state<1 | 2 | 3>(1);
  let points = $state<Point[]>([]);
  let status = $state('Loading samples…');
  let canvas: HTMLCanvasElement;
  let refresh = $state(0);
  const choices = ['Players', 'TPS', 'MSPT'];
  onMount(() => {
    const timer = setInterval(() => refresh++, 300000);
    return () => clearInterval(timer);
  });
  $effect(() => {
    // Rerun on the five-minute tick as well as range changes.
    void refresh;
    const abort = new AbortController();
    const path = 'metrics/' + id + '?days=' + range;
    status = 'Loading samples…';
    read<Point[]>(path)
      .then((values) => {
        if (!abort.signal.aborted) {
          points = values;
          status = values.length ? '' : 'Waiting for five-minute samples.';
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) status = 'Performance history unavailable.';
      });
    return () => abort.abort();
  });
  $effect(() => {
    const values = points;
    const field = metric;
    const days = range;
    if (!values.length) return;
    let active = true;
    let chart: import('chart.js').Chart<'line'> | undefined;
    import('chart.js/auto').then(({ default: Chart }) => {
      if (!active) return;
      const render = (ms: number) =>
        new Date(ms).toLocaleString(
          undefined,
          days === 1 ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' },
        );
      const end = Date.now();
      chart = new Chart(canvas, {
        type: 'line',
        data: {
          datasets: [
            {
              label: choices[field - 1],
              data: values.filter((p) => p[field] !== null).map((p) => ({ x: p[0], y: p[field]! })),
              borderWidth: 2,
              borderColor: '#52c28c',
              backgroundColor: '#52c28c18',
              pointRadius: values.length < days * 140 ? 1.7 : 0,
              fill: true,
              spanGaps: 600000,
            },
          ],
        },
        options: {
          normalized: true,
          parsing: false,
          animation: false,
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'nearest', axis: 'x', intersect: false },
          plugins: {
            legend: { display: false },
            decimation: { enabled: false },
            tooltip: { callbacks: { title: (items) => when(items[0].parsed.x!) } },
          },
          scales: {
            x: {
              type: 'linear',
              min: end - days * 86400000,
              max: end,
              ticks: { maxTicksLimit: 6, callback: (n) => render(Number(n)), color: '#899699' },
              grid: { display: false },
            },
            y: {
              beginAtZero: field !== 2,
              suggestedMin: field === 2 ? 17 : 0,
              suggestedMax: field === 2 ? 20.5 : undefined,
              ticks: { color: '#899699' },
              grid: { color: '#87989325' },
            },
          },
        },
      });
    });
    return () => {
      active = false;
      chart?.destroy();
    };
  });
</script>

<section class="panel plot">
  <div class="flex items-center justify-between flex-wrap gap-3">
    <select aria-label="Metric" bind:value={metric}>
      {#each choices.slice(0, proxy ? 1 : 3) as choice, i}<option value={i + 1}>{choice}</option>{/each}
    </select>
    <div class="flex gap-1">
      {#each [1, 7, 30, 90] as days}<button class:active={range === days} onclick={() => (range = days)}>
          {days === 1 ? '24h' : days + 'd'}
        </button>{/each}
    </div>
  </div>
  <div class="relative h-64 mt-6">
    <canvas bind:this={canvas} aria-label={choices[metric - 1] + ' history'}></canvas>{#if status}<p
        class="absolute inset-0 grid place-items-center"
      >
        {status}
      </p>{/if}
  </div>
</section>

<style>
  .plot {
    padding: 22px;
    margin-top: 22px;
  }
  select,
  button {
    color: var(--muted);
    background: var(--bg);
    border-radius: 6px;
    padding: 7px 10px;
    font-size: 13px;
    cursor: pointer;
  }
  select,
  .active {
    color: var(--text);
    font-weight: 600;
  }
  .active {
    background: var(--empty);
  }
  p {
    background: var(--panel);
  }
</style>
