<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Activity,
    ArrowLeft,
    ArrowUpRight,
    BookOpen,
    Check,
    ChevronRight,
    CircleCheck,
    CircleHelp,
    Clock3,
    Gamepad2,
    Globe,
    Landmark,
    Moon,
    Paintbrush,
    Pickaxe,
    RefreshCw,
    Server,
    Sun,
    Users,
    CalendarClock,
  } from '@lucide/svelte';
  import Landscape from './Landscape.svelte';
  import Bars from './Bars.svelte';
  import Plot from './Chart.svelte';
  import {
    read,
    demo,
    services,
    uptime,
    labels,
    order,
    colors,
    when,
    freshness,
    type Snapshot,
    type State,
    type History,
    type Notice,
  } from './data';
  import '../app.css';
  let { id }: { id?: string } = $props();
  const icons: Record<string, typeof Server> = {
    proxy: Server,
    hub: Landmark,
    survival: Pickaxe,
    creative: Paintbrush,
    partygames: Gamepad2,
    website: Globe,
    wiki: BookOpen,
  };
  const selected = $derived(services.find((s) => s.id === id));
  let now = $state(0);
  let theme = $state('dark');
  let snapshot = $state<Snapshot>({ at: 0, services: [] });
  let history = $state<History>({});
  let events = $state<Notice[]>([]);
  let planned = $state<Notice[]>([]);
  let busy = $state(false);
  let loaded = $state(false);
  let failed = $state(false);
  let auxiliaryError = $state(false);
  let historyTime = 0;
  let stale = $derived(failed || !snapshot.at || now - snapshot.at > freshness);
  let rows = $derived(
    services
      .filter((s) => !id || s.id === id)
      .map((s) => {
        const r = snapshot.services.find((v) => v.id === s.id);
        const state: State = stale ? 'unknown' : (r?.state ?? 'unknown');
        return {
          ...s,
          state,
          reading: stale ? undefined : r,
          days: history[s.id] ?? [],
          icon: icons[s.id] ?? Server,
        };
      }),
  );
  let overall = $derived(order.find((state) => rows.some((s) => s.state === state)) ?? 'unknown');
  let title = $derived(
    !loaded
      ? 'Checking services…'
      : stale
        ? 'Status unavailable'
        : id
          ? selected?.name
          : overall === 'online'
            ? 'All systems operational'
            : overall === 'offline'
              ? rows[0].state === 'offline'
                ? 'Network outage'
                : 'Partial outage'
              : overall === 'unknown'
                ? 'Monitoring impaired'
                : overall === 'maintenance'
                  ? 'Scheduled maintenance'
                  : 'Degraded performance',
  );
  let visibleEvents = $derived(events.filter((n) => !id || n.ids.includes(id)).slice(0, 6));
  const windows = $derived(planned.filter((n) => !id || n.ids.includes(id)));
  let age = $derived(Math.max(0, Math.floor((now - snapshot.at) / 1000)));
  async function update(force = false) {
    if (busy) return;
    busy = true;
    try {
      const data = await read<Snapshot>('status');
      snapshot = data;
      failed = false;
    } catch {
      failed = true;
    }
    loaded = true;
    now = Date.now();
    const fetchHistory = force || now - historyTime > 240000;
    const parts = await Promise.allSettled([
      read<Notice[]>('incidents'),
      read<Notice[]>('maintenance'),
      fetchHistory ? read<History>('history') : Promise.resolve(history),
    ] as const);
    if (parts[0].status === 'fulfilled') events = parts[0].value;
    if (parts[1].status === 'fulfilled') planned = parts[1].value;
    if (parts[2].status === 'fulfilled' && fetchHistory) {
      history = parts[2].value;
      historyTime = now;
    }
    auxiliaryError = parts.some((x) => x.status === 'rejected');
    busy = false;
  }
  function toggle() {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('theme', theme);
    } catch {}
  }
  onMount(() => {
    theme = document.documentElement.dataset.theme || 'dark';
    now = Date.now();
    void update();
    const ticker = setInterval(() => (now = Date.now()), 1000);
    const timer = setInterval(() => {
      if (!document.hidden) void update();
    }, 60000);
    const focus = () => {
      now = Date.now();
      if (!document.hidden) void update();
    };
    document.addEventListener('visibilitychange', focus);
    return () => {
      clearInterval(timer);
      clearInterval(ticker);
      document.removeEventListener('visibilitychange', focus);
    };
  });
</script>

<svelte:head><title>{selected ? selected.name + ' · ' : ''}Left4Craft Status</title></svelte:head>
<header>
  <nav class="wrap flex items-center justify-between">
    <a class="brand flex items-center gap-3" href="/">
      <img src="/logo.png" alt="" width="34" height="34" />Left4Craft <span>Status</span>
    </a>
    <div class="flex items-center gap-5">
      <a class="external" href="https://left4craft.org">Website <ArrowUpRight size={15} /></a>
      <a class="external" href="https://wiki.left4craft.org">Wiki <ArrowUpRight size={15} /></a>
      <button class="round" onclick={toggle} aria-label="Toggle color theme">
        {#if theme === 'dark'}<Sun size={18} />{:else}<Moon size={18} />{/if}
      </button>
    </div>
  </nav>
</header>
<main class="wrap">
  {#if demo}<p class="notice">Local preview · Simulated data</p>{/if}
  {#if id}<a href="/" class="back"><ArrowLeft size={16} /> All services</a>{/if}
  <section class="hero" style:--accent={colors[overall]} aria-live="polite">
    <Landscape />
    <div class="relative z-10">
      <div class="kicker">
        <span class="pulse"></span>{selected ? 'Service status' : 'Network status'}
      </div>
      <h1>{title}</h1>
      <div class="hero-info flex items-center gap-x-5 gap-y-2 flex-wrap">
        {#if loaded && !stale}
          {#if selected}<span>{rows[0].reading?.reason ?? 'No data'}</span>{/if}
          {#if rows[0].reading?.players != null}<span>
              <Users size={16} />{rows[0].reading.players} online
            </span>{/if}
          {#if !selected}<span>
              <CircleCheck size={16} />{rows.filter((s) => s.state === 'online').length} of {rows.length} operational
            </span>{/if}
        {:else if loaded}<span><CircleHelp size={16} />No fresh readings</span>{/if}
      </div>
    </div>
  </section>
  <div class="update flex items-center justify-between">
    <span class="flex items-center gap-2">
      <Clock3 size={14} />{snapshot.at
        ? age > 180
          ? 'Last update ' + when(snapshot.at)
          : 'Updated ' + (age < 5 ? 'just now' : age + 's ago')
        : loaded
          ? 'Waiting for monitor'
          : 'Fetching live data'}
    </span>
    <button disabled={busy} onclick={() => update(true)}>
      <RefreshCw class={busy ? 'animate-spin' : ''} size={14} /> Refresh
    </button>
  </div>
  {#if auxiliaryError}<p class="notice">Some history or notices could not be refreshed.</p>{/if}
  {#each windows as n}<article class="notice">
      <CalendarClock size={17} />
      <div>
        <b>{n.kind === 'incident' ? 'Incident' : 'Maintenance'} · {n.title}</b><br />{when(n.start)} – {when(
          n.end!,
        )} · {n.ids.join(', ')}
      </div>
    </article>{/each}
  {#each ['Minecraft', 'Websites'] as group}
    {@const members = rows.filter((s) => (s.type === 'web') === (group === 'Websites'))}
    {#if members.length}
      <section>
        <div class="section-head">
          <h2>{id ? 'Availability' : group}</h2>
          <span>90-day uptime</span>
        </div>
        <div class="panel">
          {#each members as service}
            {@const Icon = service.icon}
            <a
              class="service"
              href={id ? service.url : '/services/' + service.id + '/'}
              style:--state={colors[service.state]}
            >
              <div class="identity">
                <div class={'icon ' + service.id}><Icon size={21} strokeWidth={1.8} /></div>
                <div>
                  <h3>{service.name}</h3>
                  {#if service.type !== 'web'}<p>
                      {service.reading?.players ?? '—'} players{#if service.type === 'paper'}
                        · {service.reading?.tps?.toFixed(1) ?? '—'} TPS{#if id}
                          · {service.reading?.mspt?.toFixed(1) ?? '—'} MSPT{/if}{/if}
                    </p>{/if}
                </div>
              </div>
              <span class="state" title={service.reading?.reason}><i></i>{labels[service.state]}</span>
              <div class="timeline">
                <Bars days={service.days} now={Math.floor(now / 86400000) * 86400000} />
              </div>
              <span class="percent">{uptime(service.days)}</span>
              {#if !id}<ChevronRight size={16} class="chevron" />{:else if service.url}<ArrowUpRight
                  size={16}
                />{/if}
            </a>
          {/each}
        </div>
      </section>
    {/if}
  {/each}
  {#if selected && selected.type !== 'web'}<Plot
      id={selected.id}
      proxy={selected.type === 'proxy'}
    />{/if}
  <div class="legend">
    {#each ['online', 'degraded', 'severe', 'offline', 'maintenance', 'unknown'] as label}
      <span><i style:background={colors[label as State]}></i>{labels[label as State]}</span>
    {/each}
  </div>
  <section id="incidents">
    <div class="section-head"><h2>Recent activity</h2></div>
    <div class="panel activity">
      {#each visibleEvents as event}<div>
          <Activity size={17} /><span>{event.title}</span><time
            datetime={new Date(event.start).toISOString()}
          >
            {when(event.start)}
          </time>
        </div>
      {:else}<div>
          <Check size={18} />{!loaded
            ? 'Loading activity…'
            : auxiliaryError
              ? 'No activity data available'
              : 'No recent status changes'}
        </div>{/each}
    </div>
  </section>
  <footer>Left4Craft <span>Uptime excludes maintenance and unknown periods. Days use UTC.</span></footer>
</main>
