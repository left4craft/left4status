import { date, DAY, type Day, type State } from '../../../../packages/contracts';
export * from '../../../../packages/contracts';
export const labels: Record<State, string> = {
  online: 'Operational',
  offline: 'Offline',
  unknown: 'Unknown',
  degraded: 'Degraded',
  severe: 'Severe lag',
  maintenance: 'Maintenance',
};
export const colors: Record<State, string> = {
  online: 'var(--green)',
  unknown: 'var(--muted)',
  offline: '#fa716a',
  degraded: '#edb554',
  severe: '#f48c50',
  maintenance: '#75acf9',
};
export const order: State[] = ['offline', 'severe', 'degraded', 'unknown', 'maintenance', 'online'];
export const demo = import.meta.env.DEV && !import.meta.env.VITE_API_URL;
export const when = (at: number) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
let configured: Promise<string> | undefined;
async function apiUrl() {
  if (import.meta.env.DEV) return import.meta.env.VITE_API_URL;
  const response = await fetch('/status-config.json', {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Missing status configuration');
  return (await response.json()).api as string;
}
export async function read<T>(path: string): Promise<T> {
  if (demo) return (await import('./demo')).fixture(path) as T;
  const base = await (configured ??= apiUrl().catch((error) => {
    configured = undefined;
    throw error;
  }));
  if (!base) throw new Error('No API configured');
  const response = await fetch(new URL('v1/' + path, base), { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Data unavailable');
  return response.json();
}
export function daysFor(days: Day[], now: number) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return Array.from({ length: 90 }, (_, i) => {
    const day = date(now - (89 - i) * DAY);
    const counts = byDate.get(day)?.counts;
    const state = order.find((s) => counts?.[s]) ?? 'unknown';
    return {
      state,
      day,
      label: counts
        ? Object.entries(counts)
            .map(([s, n]) => n + ' min ' + labels[s as State].toLowerCase())
            .join(', ')
        : 'No data',
    };
  });
}
