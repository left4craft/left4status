import { useEffect, useState } from 'react';
import {
  ActivityList,
  ButtonLink,
  Callout,
  ServiceSprite,
  Panel,
  RefreshBar,
  ServiceGroup,
  ServiceRow,
  StatusHero,
  StatusWindow,
  type MonitorReading,
} from '@left4craft/ui';
import { ArrowLeft, Clock3, RefreshCw } from 'lucide-react';
import { services, when, utc, type InitialData, type Notice, type Service } from './data';
import { Metrics } from './Metrics';
import { useMonitor } from './useMonitor';

const serviceName = (id: string) => services.find((service) => service.id === id)?.name ?? id;

function Updated({ at, loaded }: { at: number; loaded: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!at) return loaded ? 'Waiting for monitor' : 'Fetching live data';
  const age = Math.max(0, Math.floor((now - at) / 1000));
  if (age > 180) return 'Last update ' + when(at);
  return age < 5 ? 'Updated just now' : `Updated ${age}s ago`;
}

export function Dashboard({
  selected,
  initial,
  interactive,
}: {
  selected?: Service;
  initial?: InitialData;
  interactive: boolean;
}) {
  const formatTime = interactive ? when : utc;
  const { readings, at, now, loaded, history, planned, events, busy, onRefresh, auxiliaryError } =
    useMonitor(initial);
  const mode = !loaded ? 'loading' : readings ? 'ready' : 'stale';
  const rows = (selected ? [selected] : services).map((service) => {
    const reading: MonitorReading = readings?.find((r) => r.id === service.id) ?? {
      id: service.id,
      state: 'unknown',
      reason: 'No data',
    };
    return { service, reading };
  });
  const groups = selected
    ? [{ title: 'Availability', members: rows }]
    : [
        { title: 'Minecraft', members: rows.filter(({ service }) => service.type !== 'web') },
        { title: 'Websites', members: rows.filter(({ service }) => service.type === 'web') },
      ];
  const relevant = (notice: Notice) => !selected || notice.ids.includes(selected.id);
  return (
    <>
      {selected && (
        <ButtonLink className="self-start" size="small" href="/">
          <ArrowLeft size={16} /> All services
        </ButtonLink>
      )}
      <div className="flex flex-col gap-2">
        <StatusHero
          mode={mode}
          serviceName={selected?.name}
          readings={rows.map(({ reading }) => reading)}
        />
        {interactive ? (
          <RefreshBar busy={busy} onRefresh={onRefresh}>
            <Updated at={at} loaded={loaded} />
          </RefreshBar>
        ) : (
          <div className="l4c-refresh">
            <span>
              <Clock3 size={16} />
              {at ? 'Updated ' + utc(at) : 'Waiting for monitor'}
            </span>
            <a href={selected ? `/services/${selected.id}/` : '/'}>
              <RefreshCw size={15} aria-hidden />
              Refresh
            </a>
          </div>
        )}
      </div>
      {auxiliaryError && (
        <Callout tone="warning">Some history or notices could not be refreshed.</Callout>
      )}
      {planned.filter(relevant).map((notice) => (
        <StatusWindow
          key={notice.start}
          notice={notice}
          formatTime={formatTime}
          serviceName={serviceName}
        />
      ))}
      {groups.map(({ title, members }) => (
        <ServiceGroup key={title} title={title}>
          {members.map(({ service, reading }) => (
            <ServiceRow
              key={service.id}
              icon={<ServiceSprite service={service.id} />}
              name={service.name}
              state={reading.state}
              reason={reading.reason}
              href={selected ? service.url : `/services/${service.id}/`}
              external={!!selected}
              players={service.type === 'web' ? undefined : (reading.players ?? null)}
              tps={service.type === 'paper' ? (reading.tps ?? null) : undefined}
              mspt={selected && service.type === 'paper' ? (reading.mspt ?? null) : undefined}
              days={history[service.id] ?? []}
              now={now}
            />
          ))}
        </ServiceGroup>
      ))}
      {interactive && selected && selected.type !== 'web' && (
        <Metrics id={selected.id} proxy={selected.type === 'proxy'} />
      )}
      <Panel id="incidents">
        <h2>Recent activity</h2>
        <ActivityList
          notices={events?.filter(relevant).slice(0, 6) ?? []}
          formatTime={formatTime}
          serviceName={serviceName}
          empty={
            events
              ? 'No recent status changes'
              : auxiliaryError
                ? 'No activity data available'
                : 'Loading activity…'
          }
        />
      </Panel>
    </>
  );
}
