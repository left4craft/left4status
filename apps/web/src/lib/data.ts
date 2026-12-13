export { freshness, services } from '../../../../config/services';
export type { History, Notice, Point, Service, Snapshot } from '../../../../packages/contracts';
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
export async function read<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (demo) return (await import('./demo')).fixture(path) as T;
  const base = await (configured ??= apiUrl().catch((error) => {
    configured = undefined;
    throw error;
  }));
  if (!base) throw new Error('No API configured');
  const timeout = AbortSignal.timeout(12000);
  const response = await fetch(new URL('v1/' + path, base), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error('Data unavailable');
  return response.json();
}
