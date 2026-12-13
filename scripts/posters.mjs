// Render frame zero from the installed design package, once per release.
// A transparent canvas shows this background until React paints over it.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function posters() {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: resolve('apps/web'),
      contents: `
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import { StatusHero, statusLabels } from '@left4craft/ui';
        flushSync(() => createRoot(document.body).render(
          Object.keys(statusLabels).map(state => createElement(StatusHero, {
            key: state, animated: false, readings: [{ id: 'proxy', state }]
          }))
        ));
      `,
    },
    bundle: true,
    write: false,
    minify: true,
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0].text });
    const frames = await page
      .locator('canvas[data-scene]')
      .evaluateAll((nodes) => nodes.map((node) => [node.dataset.scene, node.toDataURL().split(',')[1]]));
    if (!frames.length) throw new Error('Missing status landscapes');
    const rules = [];
    for (const [state, png] of frames) {
      const bytes = Buffer.from(png, 'base64');
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
      const name = state + '-' + hash + '.png';
      await writeFile('apps/web/build/_app/' + name, bytes);
      rules.push(
        `canvas[data-scene="${state}"]{background:url(/_app/${name}) 72% center/cover no-repeat}`,
      );
    }
    return '<style>' + rules.join('') + '</style>';
  } finally {
    await browser.close();
  }
}
