import { renderToString } from 'react-dom/server';
import { App } from './App';
import type { InitialData, Service } from './lib/data';

export function renderPage(template: string, data: InitialData, selected?: Service) {
  const html = renderToString(<App selected={selected} initial={data} />);
  // Notice titles are plain text. Never allow one to close the JSON script element.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  const title = selected ? selected.name + ' · Left4Craft Status' : 'Left4Craft Status';
  return template
    .replace('<title>Left4Craft Status</title>', () => '<title>' + title + '</title>')
    .replace(
      /<div id="root">[\s\S]*?<\/div>/,
      () =>
        `<div id="root">${html}</div><script id="status-data" type="application/json">${json}</script>`,
    );
}
