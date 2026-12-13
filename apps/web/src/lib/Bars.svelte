<script lang="ts">
  import { daysFor, colors, type Day } from './data';
  let { days, now }: { days: Day[]; now: number } = $props();
  let items = $derived(daysFor(days, now));
</script>

<div class="bars" aria-label="Daily uptime over 90 days">
  {#each items as item, i}
    <span
      style:background={item.label === 'No data' ? 'var(--empty)' : colors[item.state]}
      style:--pos={i < 30 ? '0%' : i > 60 ? '-100%' : '-50%'}
    >
      <span class="tooltip">{item.day} UTC · {item.label}</span>
    </span>
  {/each}
</div>

<style>
  .bars {
    display: flex;
    height: 26px;
    gap: 2px;
    align-items: stretch;
  }
  .bars > span {
    flex: 1;
    position: relative;
    border-radius: 1.5px;
    min-width: 0;
  }
  .bars > span:hover {
    outline: 2px solid var(--text);
    z-index: 2;
  }
  .tooltip {
    display: none;
    position: absolute;
    bottom: 34px;
    transform: translateX(var(--pos));
    background: var(--text);
    color: var(--bg);
    padding: 7px 11px;
    font-size: 11px;
    border-radius: 6px;
    width: max-content;
    max-width: 210px;
    box-shadow: 0 6px 32px #0002;
  }
  .bars > span:hover .tooltip {
    display: block;
  }
  @media (max-width: 600px) {
    .bars {
      height: 21px;
      gap: 1px;
    }
  }
</style>
