import { services } from '../config/services';
import type { WebService, WebReport } from '../packages/contracts';
import { website } from './probe';

export type Env = {
  WEBSITE: { fetch: typeof fetch };
  ZONE_ID: string;
  LINKS_ZONE_ID?: string;
  DOWNLOADS_ZONE_ID?: string;
  ANALYTICS_TOKEN: string;
  WEB_ENDPOINT: string;
  REPORT_SECRET: string;
};

const sites = services.filter((s): s is WebService => s.type === 'web');
// Query each hostname independently so permissions on one zone cannot affect another.
const query = `query Traffic($zone: string, $filter: filter) {
  viewer {
    zones(filter: {zoneTag: $zone}) {
      traffic: httpRequestsAdaptiveGroups(limit: 100, filter: $filter) {
        count dimensions { edgeResponseStatus }
      }
    }
  }
}`;

type Row = { count: number; dimensions: { edgeResponseStatus: number } };
type Zone = { traffic: Row[] };
function summarize(rows: Row[]) {
  const totals = { ok: 0, errors: 0 };
  for (const {
    count,
    dimensions: { edgeResponseStatus: status },
  } of rows) {
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isInteger(status)) {
      throw new Error('Invalid analytics row');
    }
    if (status >= 200 && status < 400) totals.ok += count;
    if (status >= 500 && status < 600) totals.errors += count;
  }
  return totals;
}

async function analytics(env: Env, timestamp: number, site: WebService, zoneId: string) {
  if (!env.ANALYTICS_TOKEN || !zoneId) throw new Error('Missing analytics configuration');
  // Five completed minutes, allowing one minute for analytics to arrive.
  const filter = {
    clientRequestHTTPHost: new URL(site.url).hostname,
    // Redirects and downloads happen on individual paths, not just the index.
    clientRequestPath: site.id === 'links' || site.id === 'downloads' ? undefined : '/',
    requestSource: 'eyeball',
    datetime_geq: new Date(timestamp - 360000).toISOString(),
    datetime_lt: new Date(timestamp - 60000).toISOString(),
  };
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    redirect: 'manual',
    headers: { Authorization: 'Bearer ' + env.ANALYTICS_TOKEN, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(6000),
    body: JSON.stringify({
      query,
      variables: { zone: zoneId, filter },
    }),
  });
  if (!response.ok) throw new Error('Analytics HTTP ' + response.status);
  const result = (await response.json()) as { errors?: unknown[]; data?: { viewer: { zones: Zone[] } } };
  const zone = result.data?.viewer?.zones?.[0];
  if (result.errors?.length || !zone) throw new Error('Analytics query failed');
  return summarize(zone.traffic);
}

async function send(env: Env, report: WebReport) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.REPORT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const body = JSON.stringify(report);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  const signature = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  const response = await fetch(env.WEB_ENDPOINT, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', 'X-Left4Status-Signature': signature },
    body,
  });
  // A repeated delivery or late execution cannot overwrite a newer report.
  if (response.status !== 204 && response.status !== 409)
    throw new Error('Ingest HTTP ' + response.status);
}

export default {
  async scheduled(event: { scheduledTime: number }, env: Env) {
    if (!env.WEBSITE || !env.REPORT_SECRET || !env.WEB_ENDPOINT) {
      throw new Error('Missing WEBSITE binding, WEB_ENDPOINT or REPORT_SECRET');
    }
    const timestamp = Math.floor(event.scheduledTime / 60000) * 60000;
    if (Date.now() - timestamp > 90000) return;
    async function check(id: WebService['id'], zone: string) {
      const site = sites.find((s) => s.id === id)!;
      const target = id === 'wiki' ? { ...site, url: 'https://left4craft-wiki.pages.dev/' } : site;
      const request: typeof fetch =
        id === 'website' ? (url, init) => env.WEBSITE.fetch(url, init) : fetch;
      const probe = await website(target, request);
      const traffic = await analytics(env, timestamp, site, zone).catch((err: unknown) => {
        console.warn(
          'Cloudflare analytics unavailable',
          id,
          err instanceof Error ? err.message : 'Unknown',
        );
        return undefined;
      });
      return { probe, traffic };
    }
    // Omit new keys until the receiver supports them and their secrets are set.
    const [websiteSample, wiki, links, downloads] = await Promise.all([
      check('website', env.ZONE_ID),
      check('wiki', env.ZONE_ID),
      env.LINKS_ZONE_ID ? check('links', env.LINKS_ZONE_ID) : undefined,
      env.DOWNLOADS_ZONE_ID ? check('downloads', env.DOWNLOADS_ZONE_ID) : undefined,
    ]);
    const report: WebReport = { version: 1, timestamp, website: websiteSample, wiki, links, downloads };
    await send(env, report);
    console.log('Web report delivered', report);
  },
};
