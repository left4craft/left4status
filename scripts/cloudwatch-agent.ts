import { isAbsolute, join } from 'node:path';
import { isMinecraft, services } from '../config/services';

export function agentConfig(mappings: string[], root = '/var/lib/pterodactyl/volumes', journal = '') {
  if (!mappings.length || !isAbsolute(root) || /[*?{}[\]]/.test(root))
    throw new Error('Specify a literal absolute volume root and at least one server=uuid');
  const ids = new Set<string>();
  const volumes = new Set<string>();
  const files = mappings.map((mapping) => {
    const [id, uuid, extra] = mapping.split('=');
    if (
      extra !== undefined ||
      !services.some((s) => s.id === id && isMinecraft(s)) ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(uuid ?? '') ||
      ids.has(id) ||
      volumes.has(uuid)
    )
      throw new Error('Each game server and full lowercase volume UUID must be valid and unique');
    ids.add(id);
    volumes.add(uuid);
    return {
      file_path: join(root, uuid, 'logs/latest.log'),
      log_group_name: '/left4status-v3/servers',
      log_stream_name: id,
      encoding: 'utf-8',
    };
  });
  // Optionally collect a systemd unit per server, given as UNIT=STREAM with {id} in both.
  // Requires agent 1.300070.0 or newer.
  const [unit, stream, more] = journal.split('=');
  if (journal && (more !== undefined || !unit.includes('{id}') || !stream?.includes('{id}')))
    throw new Error('Specify journal units as UNIT=STREAM, with {id} in both');
  const units = [...ids].map((id) => ({
    units: [unit.replace('{id}', id)],
    log_group_name: '/left4status-v3/servers',
    log_stream_name: stream?.replace('{id}', id),
  }));
  return {
    agent: { region: 'ca-central-1' },
    logs: {
      logs_collected: {
        files: { collect_list: files },
        ...(journal && { journald: { collect_list: units } }),
      },
    },
  };
}
