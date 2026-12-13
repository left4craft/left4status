import { useEffect, useState } from 'react';
import { SiteHeader, SiteFooter, ThemeToggle, type ColorTheme } from '@left4craft/ui';
import { Dashboard } from './lib/Dashboard';
import { demo, type InitialData, type Service } from './lib/data';

const links = [
  { label: 'Website', href: 'https://www.left4craft.org/' },
  { label: 'Wiki', href: 'https://wiki.left4craft.org/' },
];

export function App({ selected, initial }: { selected?: Service; initial?: InitialData }) {
  // The first client render must match the server, including the theme icon.
  const [theme, setTheme] = useState<ColorTheme>('dark');
  const [interactive, setInteractive] = useState(false);
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    setInteractive(true);
  }, []);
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
        {demo && !initial && (
          <div className="text-center text-sm font-semibold text-muted">
            Local preview · Simulated data
          </div>
        )}
        <Dashboard selected={selected} initial={initial} interactive={interactive} />
      </main>
      <SiteFooter links={links}>
        Left4Craft · Uptime excludes maintenance and unknown periods. Days use UTC.
      </SiteFooter>
    </>
  );
}
