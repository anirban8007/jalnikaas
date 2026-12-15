import { timingSafeEqual } from 'node:crypto';
import {
  getRedisConfiguration,
  runRedisPipeline,
  type ApiRequest,
  type ApiResponse,
} from '../../lib/telemetryRedis.js';

const TELEMETRY_HASH = 'jalnikaas:pi-telemetry';
const validNodeCodes = new Set(
  Array.from({ length: 12 }, (_, index) => `JN-${String(index + 1).padStart(3, '0')}`)
);
const validAlerts = new Set(['BACKFLOW', 'FAST_RISE', 'CRITICAL', 'SENSOR_FAULT']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidLevel(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000)
  );
}

function decodeReadings(value: unknown): Record<string, Record<string, unknown>> {
  if (value === null) return {};

  const entries: Array<[string, unknown]> = [];
  if (Array.isArray(value)) {
    if (value.length % 2 !== 0) {
      throw new Error('Redis returned an invalid telemetry hash.');
    }
    for (let index = 0; index < value.length; index += 2) {
      const field = value[index];
      if (typeof field !== 'string') {
        throw new Error('Redis returned an invalid telemetry node code.');
      }
      entries.push([field, value[index + 1]]);
    }
  } else if (isRecord(value)) {
    entries.push(...Object.entries(value));
  } else {
    throw new Error('Redis returned an invalid telemetry hash.');
  }

  const readings: Record<string, Record<string, unknown>> = {};
  for (const [nodeCode, serialized] of entries) {
    if (!validNodeCodes.has(nodeCode) || typeof serialized !== 'string') {
      throw new Error('Redis returned an invalid telemetry entry.');
    }
    const reading: unknown = JSON.parse(serialized);
    if (!isRecord(reading)) {
      throw new Error('Redis returned an invalid telemetry reading.');
    }
    readings[nodeCode] = reading;
  }
  return readings;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'GET') {
    const config = getRedisConfiguration();
    if (!config) {
      res.status(503).json({
        success: false,
        message: 'Telemetry storage is not configured on this server.',
      });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2, stale-while-revalidate=5');
    const [storedReadings] = await runRedisPipeline(config, [['HGETALL', TELEMETRY_HASH]]);
    res.status(200).json({ success: true, readings: decodeReadings(storedReadings) });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ success: false, message: 'Method not allowed.' });
    return;
  }

  const expectedKey = process.env.PI_TELEMETRY_API_KEY;
  if (!expectedKey) {
    res.status(503).json({
      success: false,
      message: 'Pi telemetry authentication is not configured on this server.',
    });
    return;
  }

  const authorization = req.headers.authorization;
  const suppliedKey =
    typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7)
      : '';
  const expected = Buffer.from(expectedKey);
  const supplied = Buffer.from(suppliedKey);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    res.status(401).json({ success: false, message: 'Invalid telemetry credentials.' });
    return;
  }

  const body = req.body;
  if (!isRecord(body)) {
    res.status(400).json({ success: false, message: 'JSON object payload required.' });
    return;
  }

  const { nodeCode, farm_cm, canal_cm, status, alerts, rate_farm, rate_canal } = body;
  if (
    typeof nodeCode !== 'string' ||
    !validNodeCodes.has(nodeCode) ||
    !isValidLevel(farm_cm) ||
    !isValidLevel(canal_cm) ||
    (status !== 'NORMAL' && status !== 'ALERT') ||
    !Array.isArray(alerts) ||
    alerts.length > validAlerts.size ||
    !alerts.every((alert) => typeof alert === 'string' && validAlerts.has(alert)) ||
    typeof rate_farm !== 'number' ||
    !Number.isFinite(rate_farm) ||
    typeof rate_canal !== 'number' ||
    !Number.isFinite(rate_canal)
  ) {
    res.status(400).json({ success: false, message: 'Invalid telemetry payload.' });
    return;
  }

  const receivedAt = new Date().toISOString();
  const reading = {
    nodeCode,
    farm_cm,
    canal_cm,
    diff_cm:
      farm_cm === null || canal_cm === null
        ? null
        : Number((farm_cm - canal_cm).toFixed(1)),
    status,
    alerts,
    rate_farm,
    rate_canal,
    receivedAt,
  };
  const config = getRedisConfiguration();
  if (!config) {
    res.status(503).json({
      success: false,
      message: 'Telemetry storage is not configured on this server.',
    });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  await runRedisPipeline(config, [
    ['HSET', TELEMETRY_HASH, nodeCode, JSON.stringify(reading)],
  ]);
  res.status(202).json({ success: true, receivedAt });
}
