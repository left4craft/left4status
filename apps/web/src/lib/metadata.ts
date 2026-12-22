import { isMinecraft } from '../../../../config/services';
import type { Service } from '../../../../packages/contracts';

export function canonical(service?: Service) {
  const origin = 'https://status.left4craft.com/';
  return service ? origin + 'services/' + service.id + '/' : origin;
}

// Amplify's static entries and the live dashboard share the overview template.
export function servicePage(template: string, service: Service) {
  const { name } = service;
  const description = isMinecraft(service)
    ? `Check the Left4Craft ${name} Minecraft server status, online player count, uptime and recent incidents.`
    : `Check the status of ${name} on Left4Craft, including uptime, scheduled maintenance and recent incidents.`;
  return template
    .replace('<title>', () => `<title>${name} · `)
    .replace(`rel="canonical" href="${canonical()}"`, `rel="canonical" href="${canonical(service)}"`)
    .replace(
      /name="description"\s+content="[^"]*"/,
      () => `name="description" content="${description}"`,
    );
}
