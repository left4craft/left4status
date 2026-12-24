import { expect, test } from 'vitest';
import { statusReply } from '../../apps/backend/src/ping';

const reply = (json: object) => {
  const text = Buffer.from(JSON.stringify(json));
  return Buffer.concat([Buffer.from([text.length + 2, 0, text.length]), text]);
};
const status = { version: { name: 'x' }, description: 'x' };

test('only an answer from Velocity itself counts as online', () => {
  expect(statusReply(reply(status))).toBe(true);
  expect(statusReply(reply({ ...status, restarting: true }))).toBe(false);
  expect(statusReply(reply({ version: {} }))).toBe(false);
  expect(statusReply(reply(status).subarray(0, 9))).toBeUndefined();
});
