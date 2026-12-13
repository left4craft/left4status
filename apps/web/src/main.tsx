import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SiteHeader, SiteFooter, ThemeToggle, type ColorTheme } from '@left4craft/ui';
import { Dashboard } from './lib/Dashboard';
import { demo, services } from './lib/data';
import './app.css';

const id = location.pathname.match(/^\/services\/([^/]+)(?:\/(?:index\.html)?)?$/)?.[1];
const selected = services.find((service) => service.id === id);
if (selected) document.title = selected.name + ' · Left4Craft Status';
const links = [
  { label: 'Website', href: 'https://www.left4craft.org/' },
  { label: 'Wiki', href: 'https://wiki.left4craft.org/' },
];

function App() {
  const [theme, setTheme] = useState<ColorTheme>(
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  );
  function changeTheme(next: ColorTheme) {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem('theme', next);
    } catch {}
  }
  return (
    <>
      <SiteHeader
        brand={
          <>
            <img src="/logo.png" alt="" />
            Left4Craft <span className="text-ember">Status</span>
          </>
        }
        links={links}
        actions={<ThemeToggle theme={theme} onChange={changeTheme} />}
      />
      <main className="mx-auto flex min-h-[70vh] w-[92%] max-w-[1160px] flex-col gap-6 pt-5 pb-16 md:pt-9">
        {demo && (
          <div className="text-center text-sm font-semibold text-muted">
            Local preview · Simulated data
          </div>
        )}
        <Dashboard selected={selected} />
      </main>
      <SiteFooter links={links}>
        Left4Craft · Uptime excludes maintenance and unknown periods. Days use UTC.
      </SiteFooter>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
