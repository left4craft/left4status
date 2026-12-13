import { useEffect, useRef, useState } from 'react';
import { freshness, read, type History, type Notice, type Snapshot } from './data';

export function useMonitor() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<History>({});
  const [events, setEvents] = useState<Notice[]>();
  const [planned, setPlanned] = useState<Notice[]>([]);
  const [auxiliaryError, setAuxiliaryError] = useState(false);
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [refresh, setRefresh] = useState(0);
  const historyTime = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;

    async function update(force = false) {
      if (pending || document.hidden) return;
      pending = true;
      setBusy(true);
      const fetchHistory = force || Date.now() - historyTime.current >= 240000;
      // A slow timeline must not delay the current service state.
      const extras = Promise.allSettled([
        read<Notice[]>('incidents', signal),
        read<Notice[]>('maintenance', signal),
        fetchHistory ? read<History>('history', signal) : undefined,
      ] as const);
      try {
        const current = await read<Snapshot>('status', signal);
        if (signal.aborted) return;
        setSnapshot(current);
        setFailed(false);
      } catch {
        if (signal.aborted) return;
        setFailed(true);
      }
      setNow(Date.now());

      const [incidents, maintenance, days] = await extras;
      if (signal.aborted) return;
      if (incidents.status === 'fulfilled') setEvents(incidents.value);
      if (maintenance.status === 'fulfilled') setPlanned(maintenance.value);
      if (days.status === 'fulfilled' && days.value) {
        setHistory(days.value);
        historyTime.current = Date.now();
      }
      setAuxiliaryError([incidents, maintenance, days].some((result) => result.status === 'rejected'));
      pending = false;
      setBusy(false);
    }

    function poll() {
      if (document.hidden) return;
      setNow(Date.now());
      void update();
    }
    void update(true);
    const timer = window.setInterval(poll, 60000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [refresh]);

  const at = snapshot?.at ?? 0;
  // Expire stale readings even between polls or when a refresh is still in flight.
  useEffect(() => {
    const remaining = at + freshness - now;
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining);
    return () => window.clearTimeout(timer);
  }, [at, now]);

  const stale = failed || !at || now - at >= freshness;
  return {
    at,
    now,
    history,
    events,
    planned,
    busy,
    auxiliaryError,
    loaded: failed || !!snapshot,
    readings: stale ? undefined : snapshot?.services,
    onRefresh: () => setRefresh((n) => n + 1),
  };
}
