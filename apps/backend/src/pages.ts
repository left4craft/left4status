import type { Handler } from 'hono';
import { freshness, services } from '../../../packages/contracts';
import type { InitialData } from '../../web/src/lib/data';
import { renderPage } from '../../web/src/server';

// Share one set of public reads between the overview and all detail pages.
// The cache lives only within a warm Lambda and is bounded by the service list.
export function pages(template: () => string, load: () => Promise<InitialData>): Handler {
  const html = new Map<string, string>();
  let data: InitialData | undefined;
  let until = 0;
  return async (c) => {
    const path = c.req.path.slice('/pages'.length).replace(/\/(?:index\.html)?$/, '');
    const selected = services.find((s) => path === '/services/' + s.id);
    if (path && !selected) return c.notFound();

    if (!data || Date.now() >= until) {
      data = await load();
      html.clear();
      until = Math.min(data.now + 15000, data.snapshot.at + freshness);
    }
    const key = selected?.id ?? '';
    let body = html.get(key);
    if (!body) {
      body = renderPage(template(), data, selected);
      html.set(key, body);
    }
    const ttl = Math.floor((until - Date.now()) / 1000);
    c.header(
      'Cache-Control',
      ttl > 0 ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : 'no-store',
    );
    return c.html(body);
  };
}
