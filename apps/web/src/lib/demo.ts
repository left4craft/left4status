import { services, date, DAY } from '../../../../packages/contracts';
export function fixture(path: string) {
  const now = Date.now();
  if (path === 'status')
    return {
      at: now,
      services: services.map((s, i) => ({
        id: s.id,
        state: 'online',
        reason: 'Operational',
        since: now - DAY * 3,
        players: [24, 3, 12, 5, 4][i],
        tps: s.type === 'paper' ? 19.99 : undefined,
        mspt: s.type === 'paper' ? 18.4 : undefined,
      })),
    };
  if (path === 'history')
    return Object.fromEntries(
      services.map((s, i) => [
        s.id,
        Array.from({ length: 90 }, (_, j) => ({
          date: date(now - (89 - j) * DAY),
          counts:
            i === 2 && j === 70
              ? { online: 1412, offline: 28 }
              : i === 0 && j === 33
                ? { online: 1425, degraded: 15 }
                : { online: 1440 },
        })),
      ]),
    );
  if (path.startsWith('metrics')) {
    const size = 288 * Number(path.split('=')[1]);
    return Array.from({ length: size }, (_, i) => [
      now - (size - i) * 300000,
      Math.round(10 + Math.sin(i / 19) * 6 + Math.cos(i / 4)),
      19.95 + Math.sin(i / 11) * 0.05,
      14 + Math.sin(i / 9) * 4,
    ]);
  }
  if (path === 'incidents')
    return [
      { ids: ['survival'], start: now - DAY * 19, kind: 'incident', title: 'Survival — Operational' },
    ];
  return [];
}
