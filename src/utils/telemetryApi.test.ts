import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import telemetryHandler from '../../api/telemetry/index';
import benchHandler from '../../api/telemetry/bench';
import type { ApiRequest, ApiResponse } from '../../lib/telemetryRedis';

const originalFetch = globalThis.fetch;
const originalEnvironment = {
  apiKey: process.env.PI_TELEMETRY_API_KEY,
  redisUrl: process.env.UPSTASH_REDIS_REST_URL,
  redisToken: process.env.UPSTASH_REDIS_REST_TOKEN,
};

function makeResponse() {
  const result: {
    statusCode: number;
    body: unknown;
    headers: Record<string, string>;
  } = { statusCode: 0, body: undefined, headers: {} };
  const response: ApiResponse = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
    setHeader(name, value) {
      result.headers[name] = value;
    },
  };
  return { result, response };
}

function setRedisEnvironment() {
  process.env.PI_TELEMETRY_API_KEY = 'test-only-api-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-only-redis-token';
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalEnvironment.apiKey === undefined) delete process.env.PI_TELEMETRY_API_KEY;
  else process.env.PI_TELEMETRY_API_KEY = originalEnvironment.apiKey;
  if (originalEnvironment.redisUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = originalEnvironment.redisUrl;
  if (originalEnvironment.redisToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = originalEnvironment.redisToken;
});

test('authenticated Pi telemetry is stored and returns accepted', async () => {
  setRedisEnvironment();
  let commandBody = '';
  globalThis.fetch = async (_input, init) => {
    commandBody = String(init?.body);
    return new Response(JSON.stringify([{ result: 1 }]), { status: 200 });
  };

  const { result, response } = makeResponse();
  const request: ApiRequest = {
    method: 'POST',
    headers: { authorization: 'Bearer test-only-api-key' },
    body: {
      nodeCode: 'JN-001',
      farm_cm: 5,
      canal_cm: 7,
      status: 'ALERT',
      alerts: ['BACKFLOW'],
      rate_farm: 0,
      rate_canal: 0,
    },
  };

  await telemetryHandler(request, response);

  assert.equal(result.statusCode, 202);
  const [[command, hashName, nodeCode, serializedReading]] = JSON.parse(commandBody) as string[][];
  assert.equal(command, 'HSET');
  assert.equal(hashName, 'jalnikaas:pi-telemetry');
  assert.equal(nodeCode, 'JN-001');
  assert.equal(JSON.parse(serializedReading).diff_cm, -2);
});

test('invalid credentials are rejected before contacting storage', async () => {
  setRedisEnvironment();
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return new Response('[]', { status: 200 });
  };

  const { result, response } = makeResponse();
  await telemetryHandler(
    { method: 'POST', headers: { authorization: 'Bearer wrong-key' }, body: {} },
    response
  );

  assert.equal(result.statusCode, 401);
  assert.equal(fetchCalled, false);
});

test('GET returns records from the Redis telemetry hash', async () => {
  setRedisEnvironment();
  const reading = { nodeCode: 'JN-001', farm_cm: 4, canal_cm: 6, receivedAt: '2026-01-01T00:00:00Z' };
  globalThis.fetch = async () =>
    new Response(JSON.stringify([{ result: ['JN-001', JSON.stringify(reading)] }]), {
      status: 200,
    });

  const { result, response } = makeResponse();
  await telemetryHandler({ method: 'GET', headers: {} }, response);

  assert.equal(result.statusCode, 200);
  assert.deepEqual(
    (result.body as { readings: Record<string, unknown> }).readings['JN-001'],
    reading
  );
});

test('bench telemetry poll returns offline nodes instead of a missing route', () => {
  const { result, response } = makeResponse();
  benchHandler({ method: 'GET', headers: {} }, response);

  assert.equal(result.statusCode, 200);
  assert.equal((result.body as { anyConnected: boolean }).anyConnected, false);
  assert.equal(Object.keys((result.body as { nodes: Record<string, unknown> }).nodes).length, 12);
});
