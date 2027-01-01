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
    ? `Check the live status of the Left4Craft ${name} Minecraft server, including players online, 90-day uptime history and recent incidents.`
    : `Check the live status of ${name} on Left4Craft, including 90-day uptime history, scheduled maintenance and recent incidents.`;
  // The page and Open Graph tags repeat the same title, address and description.
  return template
    .replace(/<title>|property="og:title"\s+content="/g, (start) => `${start}${name} · `)
    .replaceAll(`"${canonical()}"`, `"${canonical(service)}"`)
    .replace(
      /((?:name="|property="og:)description"\s+content=")[^"]*/g,
      (_, start: string) => start + description,
    );
}
