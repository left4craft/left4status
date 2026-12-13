import { agentConfig } from './cloudwatch-agent';
console.log(JSON.stringify(agentConfig(process.argv.slice(2), process.env.WINGS_VOLUMES), null, 2));
