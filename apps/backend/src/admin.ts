import { DeleteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { db, incidents, key } from './db';
import { notice, DAY } from '../../../packages/contracts';
const [kind, start, end, ids, title] = process.argv.slice(2);
if (!incidents) throw new Error('Set INCIDENTS to the new stack IncidentTable output');
const at = Date.parse(start);
if (!Number.isFinite(at)) throw new Error('Provide the UTC start time');
if (kind === 'cancel') {
  await db.send(
    new DeleteCommand({
      TableName: incidents,
      Key: key('manual', String(at)),
      ConditionExpression: 'attribute_exists(pk)',
    }),
  );
} else {
  const value = notice.parse({ kind, start: at, end: Date.parse(end), ids: ids?.split(','), title });
  if (value.end - at > 90 * DAY || value.end <= Date.now())
    throw new Error('Expected an active or upcoming notice of at most 90 days');
  await db.send(
    new PutCommand({
      TableName: incidents,
      Item: { ...key('manual', String(at)), value },
      ConditionExpression: 'attribute_not_exists(pk)',
    }),
  );
}
console.log('Notice updated', start);
