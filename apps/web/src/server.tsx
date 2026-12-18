import { renderToString } from 'react-dom/server';
import { App } from './App';
import type { InitialData, Service } from './lib/data';
import { servicePage } from './lib/metadata';

export function renderPage(template: string, data: InitialData, selected?: Service) {
  const html = renderToString(<App selected={selected} initial={data} />);
  // Notice titles are plain text. Never allow one to close the JSON script element.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return (selected ? servicePage(template, selected) : template).replace(
    /<div id="root">[\s\S]*?<\/div>/,
    () =>
      `<div id="root">${html}</div><script id="status-data" type="application/json">${json}</script>`,
  );
}
