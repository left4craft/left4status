import type { WebService, WebSample } from '../packages/contracts';

// Read only the start of the HTML.
async function matchesTitle(body: ReadableStream<Uint8Array>, expected: string) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let remaining = 64 * 1024;
  let html = '';
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.byteLength;
      if (/<\/title\s*>/i.test(html)) break;
    }
    const title = /<title\b[^>]*>([^<]*)<\/title\s*>/i.exec(html)?.[1];
    // Permit the page tagline to change independently of the site name.
    return (
      title
        ?.split(/\s+[-–—|:]\s+/)[0]
        .trim()
        .toLowerCase() === expected.toLowerCase()
    );
  } finally {
    reader.releaseLock();
  }
}

export async function website(site: WebService, request: typeof fetch): Promise<WebSample['probe']> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 1000));
    const started = Date.now();
    const signal = AbortSignal.timeout(6000);
    let response: Response | undefined;
    let reason: string;
    try {
      response = await request(site.url, {
        signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'Left4Status/3.0', Accept: 'text/html' },
      });
      const { headers, status, body } = response;
      if (headers.get('cf-mitigated') === 'challenge' || status === 403 || status === 429) {
        reason = 'blocked';
      } else if (site.id === 'links') {
        const location = headers.get('location');
        if (
          [301, 302, 303, 307, 308].includes(status) &&
          location &&
          URL.parse(location, site.url)?.href === site.redirectTo
        )
          return 'up';
        reason = 'redirect';
      } else if (status !== 200) {
        reason = 'http';
      } else if (!body || !/^text\/html\s*(;|$)/i.test(headers.get('content-type') ?? '')) {
        reason = 'content-type';
      } else if (await matchesTitle(body, site.title)) {
        return 'up';
      } else {
        reason = 'title';
      }
    } catch {
      reason = signal.aborted ? 'timeout' : 'network';
    } finally {
      void response?.body?.cancel().catch(() => {});
    }
    console.warn('Web check failed', {
      serviceId: site.id,
      attempt,
      reason,
      status: response?.status,
      elapsedMs: Date.now() - started,
    });
    // A blocked probe tells us nothing about availability to players. Don't retry it.
    if (reason === 'blocked') return 'blocked';
  }
  return 'down';
}
