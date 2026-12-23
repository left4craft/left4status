import { expect, test, vi } from 'vitest';
import { evaluateJobs, parseJobs, type Mark } from '../../apps/backend/src/jobs';
import { receiver } from '../../apps/backend/src/ingest';

const HOUR = 3600000;
const token = 'a'.repeat(64);
const config = {
  webhook: 'https://example.invalid/private',
  jobs: { report: { name: 'Example job', token, hours: 10 } },
};
const { jobs } = config;

test('a job alerts once on failure, again when overdue, and once on recovery', () => {
  const start = 1000 * HOUR;
  let marks: Mark[] = [];
  let state = {};
  const step = (hours: number) => {
    const result = evaluateJobs(jobs, marks, state, start + hours * HOUR);
    state = result.state;
    return result;
  };
  const mark = (result: Mark['result'], hours: number) => {
    marks = [
      ...marks.filter((m) => m.result !== result),
      { id: 'report', result, at: start + hours * HOUR },
    ];
  };
  expect(step(0)).toMatchObject({ alert: false, message: '' });
  mark('succeeded', 1);
  expect(step(1).message).toBe('');
  mark('failed', 9);
  expect(step(9)).toMatchObject({ alert: true, message: expect.stringContaining('failed') });
  mark('failed', 9.2);
  expect(step(9.2).message).toBe('');
  expect(step(11).message).toBe('');
  expect(step(11.1)).toMatchObject({ alert: true, message: expect.stringContaining('10 hours') });
  expect(step(20).message).toBe('');
  mark('succeeded', 21);
  expect(step(21)).toMatchObject({ alert: false, message: expect.stringContaining('recovered') });
  expect(step(22).message).toBe('');
});

test('a job that never reports alerts after one window', () => {
  const { state } = evaluateJobs(jobs, [], {}, 0);
  expect(evaluateJobs(jobs, [], state, 10 * HOUR).alert).toBe(false);
  expect(evaluateJobs(jobs, [], state, 10 * HOUR + 1).alert).toBe(true);
});

test('a failure before the first evaluation still alerts', () => {
  const marks: Mark[] = [{ id: 'report', result: 'failed', at: 5 }];
  expect(evaluateJobs(jobs, marks, {}, 10).alert).toBe(true);
});

test('invalid configuration is rejected without quoting it', () => {
  for (const text of [
    'secret-value',
    '{"webhook":"secret-value","jobs":{}}',
    JSON.stringify({ ...config, webhook: 'http://example.invalid/secret-value' }),
    JSON.stringify({ ...config, jobs: { report: { ...jobs.report, token: 'secret-value' } } }),
  ]) {
    expect(() => parseJobs(text)).toThrow(/^Invalid jobs parameter$/);
  }
});

test('only a POST with a known token records a result', async () => {
  const store = vi.fn(async () => {});
  const app = receiver(async () => JSON.stringify(config), undefined, undefined, store);
  const request = async (path: string, method = 'POST') =>
    (await app.request('/v1/jobs/' + path, { method })).status;
  for (const path of [
    'b'.repeat(64),
    'A'.repeat(64),
    token.slice(1),
    token + '/other',
    token + '/fail/x',
    'report',
    '__proto__',
  ])
    expect(await request(path)).toBe(404);
  expect(await request(token, 'GET')).toBe(404);
  expect(await request(token, 'HEAD')).toBe(404);
  expect(store).not.toHaveBeenCalled();
  expect(await request(token)).toBe(204);
  expect(await request(token + '/fail')).toBe(204);
  expect(store.mock.calls).toMatchObject([
    [{ id: 'report', result: 'succeeded' }],
    [{ id: 'report', result: 'failed' }],
  ]);
});
