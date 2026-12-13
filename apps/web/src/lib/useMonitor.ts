import { useEffect, useRef, useState } from 'react';
import { freshness, read, type InitialData, type History, type Notice, type Snapshot } from './data';

export function useMonitor(initial?: InitialData) {
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>(initial?.snapshot);
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<History>(initial?.history ?? {});
  const [events, setEvents] = useState<Notice[] | undefined>(initial?.events);
  const [planned, setPlanned] = useState<Notice[]>(initial?.planned ?? []);
  const incomplete = !!initial && (!initial.history || !initial.events || !initial.planned);
  const [auxiliaryError, setAuxiliaryError] = useState(incomplete);
  const [busy, setBusy] = useState(!initial);
  const [now, setNow] = useState(initial?.now ?? Date.now);
  const [refresh, setRefresh] = useState(0);
  const historyTime = useRef(initial?.history ? initial.now : 0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;

    async function update(force = false) {
      if (pending || document.hidden) return;
      pending = true;
      // Keep the refresh control stable during automatic revalidation.
      if (force) setBusy(true);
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
    // Fresh server data already covers this poll. Recheck the clock on hydration
    // so time spent in a cache or in transit does not extend freshness.
    const mounted = Date.now();
    setNow(mounted);
    if (!initial || refresh) void update(true);
    else if (incomplete || mounted - initial.snapshot.at >= 60000) void update();
    const timer = window.setInterval(poll, 60000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [initial, incomplete, refresh]);

  const at = snapshot?.at ?? 0;
  // Expire stale readings even between polls or when a refresh is still in flight.
  useEffect(() => {
    const remaining = at + freshness - Date.now();
    if (remaining <= 0) {
      if (at && now - at < freshness) setNow(Date.now());
      return;
    }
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
