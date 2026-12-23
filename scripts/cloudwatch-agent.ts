import { isAbsolute, join } from 'node:path';
import { isMinecraft, services } from '../config/services';

export function agentConfig(mappings: string[], root = '/var/lib/pterodactyl/volumes') {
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
  // left4backup logs to the systemd journal. Requires agent 1.300070.0 or newer.
  const backups = [...ids].map((id) => ({
    units: [`left4backup@${id}.service`],
    log_group_name: '/left4status-v3/servers',
    log_stream_name: `backup-${id}`,
  }));
  return {
    agent: { region: 'ca-central-1' },
    logs: {
      logs_collected: { files: { collect_list: files }, journald: { collect_list: backups } },
    },
  };
}
