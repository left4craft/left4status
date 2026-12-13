import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import { services, type InitialData } from './lib/data';
import './app.css';

const id = location.pathname.match(/^\/services\/([^/]+)(?:\/(?:index\.html)?)?$/)?.[1];
const selected = services.find((service) => service.id === id);
if (selected) document.title = selected.name + ' · Left4Craft Status';

const root = document.getElementById('root')!;
const seed = document.getElementById('status-data')?.textContent;
if (seed) {
  const initial: InitialData = JSON.parse(seed);
  hydrateRoot(root, <App selected={selected} initial={initial} />);
} else {
  // Local development and the static Amplify fallback.
  createRoot(root).render(<App selected={selected} />);
}
