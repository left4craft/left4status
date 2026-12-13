import type { Service } from '../packages/contracts';
export const freshness = 150000;
export const minecraft = { host: 'mc.left4craft.org', port: 25565 };
const homepage = 'https://www.left4craft.org/';
export const services: Service[] = [
  { id: 'proxy', type: 'proxy', name: 'Velocity' },
  { id: 'hub', type: 'paper', name: 'Hub' },
  { id: 'survival', type: 'paper', name: 'Survival' },
  { id: 'creative', type: 'paper', name: 'Creative' },
  { id: 'partygames', type: 'paper', name: 'Party Games' },
  {
    id: 'website',
    type: 'web',
    name: 'Main website',
    url: homepage,
    title: 'Left4Craft',
  },
  {
    id: 'wiki',
    type: 'web',
    name: 'Wiki',
    url: 'https://wiki.left4craft.org/',
    title: 'Left4Craft Wiki',
  },
  {
    id: 'links',
    type: 'web',
    name: 'Short links',
    url: 'https://l4c.link/',
    redirectTo: homepage,
  },
  {
    id: 'downloads',
    type: 'web',
    name: 'Downloads',
    url: 'https://left4craft.download/',
    title: 'Left4Craft Downloads',
  },
];
