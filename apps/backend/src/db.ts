import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { Logger } from '@aws-lambda-powertools/logger';
export const logger = new Logger({ serviceName: 'left4status' });
export const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
export const table = process.env.TABLE!;
export const metrics = process.env.METRICS!;
export const incidents = process.env.INCIDENTS!;
export const key = (pk: string, sk = 'current') => ({ pk, sk });
export async function get<T>(
  pk: string,
  sk = 'current',
  TableName = table,
  signal?: AbortSignal,
): Promise<T | undefined> {
  return (
    await db.send(new GetCommand({ TableName, Key: key(pk, sk), ConsistentRead: true }), {
      abortSignal: signal,
    })
  ).Item?.value;
}
export async function query<T>(
  TableName: string,
  pk: string,
  from = '',
  limit = 1000,
  signal?: AbortSignal,
) {
  const result: T[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await db.send(
      new QueryCommand({
        TableName,
        KeyConditionExpression: from ? 'pk = :pk AND sk >= :from' : 'pk = :pk',
        ExpressionAttributeValues: from ? { ':pk': pk, ':from': from } : { ':pk': pk },
        ExclusiveStartKey: cursor,
        ScanIndexForward: false,
        Limit: limit - result.length,
      }),
      { abortSignal: signal },
    );
    for (const item of page.Items ?? []) result.push(item.value);
    cursor = page.LastEvaluatedKey;
  } while (cursor && result.length < limit);
  return result;
}
const ssm = new SSMClient({});
const secrets = new Map<string, { until: number; value: string }>();
export async function secret(name: string) {
  const hit = secrets.get(name);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = (
    await ssm.send(
      new GetParameterCommand({ Name: process.env.PARAM_PREFIX + '/' + name, WithDecryption: true }),
    )
  ).Parameter?.Value;
  if (!value) throw new Error('Missing parameter');
  secrets.set(name, { until: Date.now() + 300000, value });
  return value;
}
