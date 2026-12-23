import { expect, test } from 'vitest';
import { agentConfig } from '../../scripts/cloudwatch-agent';
import { readFileSync } from 'node:fs';
import { services } from '../../config/services';

test('collect only the mapped logs, without filtering their contents', () => {
  const uuid = '12345678-1234-1234-1234-123456789abc';
  const config = agentConfig(['hub=' + uuid], '/data');
  expect(config.agent.region).toBe('ca-central-1');
  expect(config.logs.logs_collected.files.collect_list).toEqual([
    {
      file_path: '/data/' + uuid + '/logs/latest.log',
      log_group_name: '/left4status-v3/servers',
      log_stream_name: 'hub',
      encoding: 'utf-8',
    },
  ]);
  expect(config.logs.logs_collected).not.toHaveProperty('journald');
  const units = agentConfig(['hub=' + uuid], '/data', 'example@{id}.service=example-{id}');
  expect(units.logs.logs_collected).toMatchObject({
    files: config.logs.logs_collected.files,
    journald: {
      collect_list: [
        {
          units: ['example@hub.service'],
          log_group_name: '/left4status-v3/servers',
          log_stream_name: 'example-hub',
        },
      ],
    },
  });
  for (const bad of ['example', 'example.service=example-{id}', '{id}=example', '{id}={id}={id}'])
    expect(() => agentConfig(['hub=' + uuid], '/data', bad)).toThrow();
  for (const bad of [
    [],
    ['hub=*'],
    ['website=' + uuid],
    ['left4bot=' + uuid],
    ['hub=' + uuid, 'proxy=' + uuid],
  ])
    expect(() => agentConfig(bad)).toThrow();
  expect(() => agentConfig(['hub=' + uuid], '/data/*')).toThrow();
});

test('dashboard includes the bot only in readiness metrics', () => {
  const template = readFileSync('infrastructure/template.yaml', 'utf8');
  const body = template.split('DashboardBody: !Sub |')[1].split('\nOutputs:')[0];
  const dashboard = JSON.parse(body);
  for (const name of ['Players', 'HeapUsed', 'Ready', 'TPS', 'MSPT']) {
    const widget = dashboard.widgets.find(
      (w: { properties: { metrics: string[][] } }) => w.properties.metrics[0][1] === name,
    );
    const ids = widget.properties.metrics.map((m: string[]) => m[3]);
    expect(ids).toEqual(
      services
        .filter(
          (s) =>
            s.type === 'paper' ||
            (s.type === 'proxy' && !['TPS', 'MSPT'].includes(name)) ||
            (s.type === 'bot' && name === 'Ready'),
        )
        .map((s) => s.id),
    );
  }
});
