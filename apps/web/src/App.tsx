import { useEffect, useState } from 'react';
import { ButtonLink, SiteHeader, SiteFooter, ThemeToggle, type ColorTheme } from '@left4craft/ui';
import { ArrowRight } from 'lucide-react';
import { Dashboard } from './lib/Dashboard';
import { demo, type InitialData, type Service } from './lib/data';

const portal = 'https://www.left4craft.com';
const wiki = 'https://wiki.left4craft.com/';
const navigation = [
  { label: 'Game modes', href: portal + '/#survival' },
  { label: 'Vote', href: portal + '/vote' },
  { label: 'Shop', href: portal + '/shop' },
  { label: 'Wiki', href: wiki },
  { label: 'Discord', href: 'https://l4c.link/discord' },
];
const resources = [
  { label: 'Website', href: portal + '/' },
  { label: 'Wiki', href: wiki },
  { label: 'Status', href: '/' },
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
      <a className="absolute top-[-100px] left-3 z-10 bg-panel px-4 py-2 focus:top-3" href="#main">
        Skip to content
      </a>
      <SiteHeader
        href={portal + '/'}
        brand={
          <>
            <img src="/logo.png" width="39" height="39" draggable={false} alt="" />
            Left4Craft
          </>
        }
        links={navigation}
        actions={
          <ButtonLink href={portal + '/join'} variant="primary" size="small">
            Play now
            <ArrowRight size={17} strokeWidth={2.5} aria-hidden />
          </ButtonLink>
        }
      />
      <main
        id="main"
        className="mx-auto flex min-h-[70vh] w-[92%] max-w-[1160px] flex-col gap-6 pt-5 pb-16 md:pt-9"
      >
        {demo && !initial && (
          <div className="text-center text-sm font-semibold text-muted">
            Local preview · Simulated data
          </div>
        )}
        <Dashboard selected={selected} initial={initial} interactive={interactive} />
      </main>
      <SiteFooter links={resources}>
        <div className="flex items-center justify-between gap-2">
          <span>Left4Craft Status · Uptime excludes maintenance and unknown periods. Days use UTC.</span>
          <ThemeToggle theme={theme} onChange={changeTheme} />
        </div>
      </SiteFooter>
    </>
  );
}
