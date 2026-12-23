import { agentConfig } from './cloudwatch-agent';
const { WINGS_VOLUMES, JOURNAL_UNITS } = process.env;
console.log(JSON.stringify(agentConfig(process.argv.slice(2), WINGS_VOLUMES, JOURNAL_UNITS), null, 2));
