import { useEffect, useState } from 'react';
import { PerformanceChart } from '@left4craft/ui';
import { read, type Point } from './data';

export function Metrics({ id, proxy }: { id: string; proxy: boolean }) {
  const [range, setRange] = useState(1);
  const [points, setPoints] = useState<Point[]>([]);
  const [now, setNow] = useState(Date.now);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const samples = await read<Point[]>(`metrics/${id}?days=${range}`, signal);
        if (signal.aborted) return;
        setPoints(samples);
        setNow(Date.now());
        setError(undefined);
      } catch {
        if (!signal.aborted) setError('Performance history unavailable.');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }

    setLoading(true);
    void load();
    const timer = window.setInterval(() => void load(), 300000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [id, range]);

  return (
    <PerformanceChart
      proxy={proxy}
      now={now}
      range={range}
      onRange={setRange}
      points={points}
      loading={loading}
      error={error}
    />
  );
}
