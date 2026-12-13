import { services } from '../config/services';
import type { WebService, WebReport } from '../packages/contracts';
import { website } from './probe';

export type Env = {
  WEBSITE: { fetch: typeof fetch };
  ZONE_ID: string;
  ANALYTICS_TOKEN: string;
  WEB_ENDPOINT: string;
  REPORT_SECRET: string;
};

const sites = services.filter((s): s is WebService => s.type === 'web');
const main = sites.find((s) => s.id === 'website')!;
const wiki = sites.find((s) => s.id === 'wiki')!;
const pages = { ...wiki, url: 'https://left4craft-wiki.pages.dev/' };

// Separate aliases avoid mixing traffic for other services on the same zone.
const query = `query Traffic($zone: string, $website: filter, $wiki: filter) {
  viewer {
    zones(filter: {zoneTag: $zone}) {
      website: httpRequestsAdaptiveGroups(limit: 100, filter: $website) {
        count dimensions { edgeResponseStatus }
      }
      wiki: httpRequestsAdaptiveGroups(limit: 100, filter: $wiki) {
        count dimensions { edgeResponseStatus }
      }
    }
  }
}`;

type Row = { count: number; dimensions: { edgeResponseStatus: number } };
type Zone = { website: Row[]; wiki: Row[] };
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

async function analytics(env: Env, timestamp: number) {
  if (!env.ANALYTICS_TOKEN || !env.ZONE_ID) throw new Error('Missing analytics configuration');
  // Five completed minutes, allowing one minute for analytics to arrive.
  const filter = (site: WebService) => ({
    clientRequestHTTPHost: new URL(site.url).hostname,
    clientRequestPath: '/',
    requestSource: 'eyeball',
    datetime_geq: new Date(timestamp - 360000).toISOString(),
    datetime_lt: new Date(timestamp - 60000).toISOString(),
  });
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    redirect: 'manual',
    headers: { Authorization: 'Bearer ' + env.ANALYTICS_TOKEN, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(6000),
    body: JSON.stringify({
      query,
      variables: { zone: env.ZONE_ID, website: filter(main), wiki: filter(wiki) },
    }),
  });
  if (!response.ok) throw new Error('Analytics HTTP ' + response.status);
  const result = (await response.json()) as { errors?: unknown[]; data?: { viewer: { zones: Zone[] } } };
  const zone = result.data?.viewer?.zones?.[0];
  if (result.errors?.length || !zone) throw new Error('Analytics query failed');
  return { website: summarize(zone.website), wiki: summarize(zone.wiki) };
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
    const [siteProbe, wikiProbe, traffic] = await Promise.all([
      website(main, (url, init) => env.WEBSITE.fetch(url, init)),
      website(pages, fetch),
      analytics(env, timestamp).catch((err: unknown) => {
        console.warn('Cloudflare analytics unavailable', err instanceof Error ? err.message : 'Unknown');
        return undefined;
      }),
    ]);
    const report: WebReport = {
      version: 1,
      timestamp,
      website: { probe: siteProbe, traffic: traffic?.website },
      wiki: { probe: wikiProbe, traffic: traffic?.wiki },
    };
    await send(env, report);
    console.log('Web report delivered', report);
  },
};
