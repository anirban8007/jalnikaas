import { timingSafeEqual } from 'node:crypto';
import {
  getRedisConfiguration,
  runRedisPipeline,
  type ApiRequest,
  type ApiResponse,
} from '../../lib/telemetryRedis.js';

const BENCH_NODE_KEYS = Array.from({ length: 12 }, (_, index) => `N${index + 1}`);
const BENCH_CONNECTION_WINDOW_MS = 15_000;
const BENCH_STALE_WINDOW_MS = 60_000;
const BENCH_HASH = 'jalnikaas:bench-telemetry';
const VALID_BOX_STATUSES = /^(FAULT|NO_ALERT_BAND|RED_ALERT|GREEN_ALERT)(?: \([^)]{1,48}\))?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function toNodeCode(nodeKey: string): string {
  return `JN-${String(Number(nodeKey.slice(1))).padStart(3, '0')}`;
}

function readHash(value: unknown): Record<string, Record<string, unknown>> {
  if (value === null) return {};
  const entries: Array<[string, unknown]> = [];
  if (Array.isArray(value)) {
    if (value.length % 2 !== 0) throw new Error('Redis returned an invalid bench telemetry hash.');
    for (let index = 0; index < value.length; index += 2) {
      if (typeof value[index] !== 'string') {
        throw new Error('Redis returned an invalid bench node key.');
      }
      entries.push([value[index] as string, value[index + 1]]);
    }
  } else if (isRecord(value)) {
    entries.push(...Object.entries(value));
  } else {
    throw new Error('Redis returned an invalid bench telemetry hash.');
  }

  const readings: Record<string, Record<string, unknown>> = {};
  for (const [nodeKey, serialized] of entries) {
    if (!BENCH_NODE_KEYS.includes(nodeKey) || typeof serialized !== 'string') {
      throw new Error('Redis returned an invalid bench telemetry entry.');
    }
    const reading: unknown = JSON.parse(serialized);
    if (!isRecord(reading)) throw new Error('Redis returned an invalid bench telemetry reading.');
    readings[nodeKey] = reading;
  }
  return readings;
}

function checkAuthorization(req: ApiRequest, res: ApiResponse): boolean {
  const expectedKey = process.env.PI_TELEMETRY_API_KEY;
  if (!expectedKey) {
    res.status(503).json({
      success: false,
      message: 'Pi telemetry authentication is not configured on this server.',
    });
    return false;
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
    return false;
  }
  return true;
}

function getBoxStatus(
  level: number | null,
  redBelow: number,
  greenMin: number,
  greenMax: number
): string {
  if (level === null) return 'FAULT';
  if (level < redBelow) return `RED_ALERT (<${redBelow} cm)`;
  if (level > greenMin && level <= greenMax) {
    return `GREEN_ALERT (${greenMin}-${greenMax} cm)`;
  }
  return 'NO_ALERT_BAND';
}

function connectionState(reading: Record<string, unknown> | undefined, nowMs: number) {
  if (!reading || typeof reading.receivedAt !== 'string') {
    return { connected: false, status: 'disconnected' as const, ageMs: null };
  }
  const receivedAtMs = Date.parse(reading.receivedAt);
  if (!Number.isFinite(receivedAtMs)) {
    return { connected: false, status: 'disconnected' as const, ageMs: null };
  }
  const ageMs = Math.max(0, nowMs - receivedAtMs);
  if (ageMs <= BENCH_CONNECTION_WINDOW_MS) {
    return { connected: true, status: 'connected' as const, ageMs };
  }
  if (ageMs <= BENCH_STALE_WINDOW_MS) {
    return { connected: false, status: 'stale' as const, ageMs };
  }
  return { connected: false, status: 'disconnected' as const, ageMs };
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ success: false, message: 'Method not allowed.' });
    return;
  }

  if (req.method === 'POST') {
    if (!checkAuthorization(req, res)) return;
    const config = getRedisConfiguration();
    if (!config) {
      res.status(503).json({
        success: false,
        message: 'Telemetry storage is not configured on this server.',
      });
      return;
    }
    const body = req.body;
    if (!isRecord(body)) {
      res.status(400).json({ success: false, message: 'JSON object payload required.' });
      return;
    }

    const nodeKey = typeof body.nodeKey === 'string' ? body.nodeKey.trim().toUpperCase() : '';
    const farmLevelCm = body.farmLevelCm;
    const downstreamLevelCm = body.downstreamLevelCm;
    const optionalNumbers = [
      body.farmDistanceCm,
      body.downstreamDistanceCm,
    ];
    if (
      !BENCH_NODE_KEYS.includes(nodeKey) ||
      !isNullableNumber(farmLevelCm) ||
      !isNullableNumber(downstreamLevelCm) ||
      optionalNumbers.some((value) => value !== undefined && !isNullableNumber(value)) ||
      (body.sensorFault !== undefined && typeof body.sensorFault !== 'boolean') ||
      (body.simulated !== undefined && typeof body.simulated !== 'boolean') ||
      ['greenLedOn', 'redLedOn', 'buzzerOn'].some(
        (field) => body[field] !== undefined && typeof body[field] !== 'boolean'
      ) ||
      ['boxAStatus', 'boxBStatus'].some(
        (field) => body[field] !== undefined &&
          (typeof body[field] !== 'string' || !VALID_BOX_STATUSES.test(body[field] as string))
      ) ||
      (body.junctionDetail !== undefined &&
        (typeof body.junctionDetail !== 'string' || body.junctionDetail.length > 500)) ||
      (body.faultReason !== undefined && body.faultReason !== null &&
        (typeof body.faultReason !== 'string' || body.faultReason.length > 500)) ||
      (body.timestamp !== undefined &&
        (typeof body.timestamp !== 'string' || !Number.isFinite(Date.parse(body.timestamp))))
    ) {
      res.status(400).json({ success: false, message: 'Invalid bench telemetry payload.' });
      return;
    }

    if (body.simulated === true) {
      res.status(202).json({ success: true, accepted: false, simulated: true });
      return;
    }

    const boxAStatus =
      typeof body.boxAStatus === 'string'
        ? body.boxAStatus
        : getBoxStatus(farmLevelCm, 3.0, 3.0, 4.5);
    const boxBStatus =
      typeof body.boxBStatus === 'string'
        ? body.boxBStatus
        : getBoxStatus(downstreamLevelCm, 4.5, 3.0, 7.0);
    const hasRedAlert =
      boxAStatus.startsWith('RED_ALERT') || boxBStatus.startsWith('RED_ALERT');
    const hasGreenAlert =
      boxAStatus.startsWith('GREEN_ALERT') || boxBStatus.startsWith('GREEN_ALERT');
    const reading = {
      nodeKey,
      nodeCode: toNodeCode(nodeKey),
      farmLevelCm,
      downstreamLevelCm,
      farmDistanceCm: body.farmDistanceCm ?? null,
      downstreamDistanceCm: body.downstreamDistanceCm ?? null,
      differentialCm:
        farmLevelCm === null || downstreamLevelCm === null
          ? null
          : Number((farmLevelCm - downstreamLevelCm).toFixed(2)),
      sensorFault:
        body.sensorFault ?? (farmLevelCm === null || downstreamLevelCm === null),
      faultReason: typeof body.faultReason === 'string' ? body.faultReason : undefined,
      greenLedOn: body.greenLedOn ?? (!hasRedAlert && hasGreenAlert),
      redLedOn: body.redLedOn ?? hasRedAlert,
      buzzerOn: body.buzzerOn ?? hasRedAlert,
      boxAStatus,
      boxBStatus,
      junctionDetail:
        typeof body.junctionDetail === 'string' ? body.junctionDetail : undefined,
      timestamp:
        typeof body.timestamp === 'string' && Number.isFinite(Date.parse(body.timestamp))
          ? new Date(body.timestamp).toISOString()
          : new Date().toISOString(),
      receivedAt: new Date().toISOString(),
    };
    await runRedisPipeline(config, [
      ['HSET', BENCH_HASH, nodeKey, JSON.stringify(reading)],
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.status(202).json({ success: true, accepted: true, receivedAt: reading.receivedAt });
    return;
  }

  const config = getRedisConfiguration();
  if (!config) {
    res.status(503).json({
      success: false,
      message: 'Telemetry storage is not configured on this server.',
    });
    return;
  }

  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2, stale-while-revalidate=5');
  const [storedReadings] = await runRedisPipeline(config, [['HGETALL', BENCH_HASH]]);
  const readings = readHash(storedReadings);
  const nowMs = Date.now();
  const nodes = Object.fromEntries(
    BENCH_NODE_KEYS.map((nodeKey) => {
      const reading = readings[nodeKey] ?? null;
      const connection = connectionState(reading ?? undefined, nowMs);
      return [
        nodeKey,
        {
          nodeKey,
          nodeCode: toNodeCode(nodeKey),
          ...connection,
          reading,
          historyCount: reading ? 1 : 0,
        },
      ];
    })
  );
  const activeNodeKeys = BENCH_NODE_KEYS.filter((nodeKey) => nodes[nodeKey].connected);
  const latestNodeKey =
    BENCH_NODE_KEYS.filter((nodeKey) => readings[nodeKey]).sort(
      (left, right) =>
        Date.parse(String(readings[right].receivedAt)) -
        Date.parse(String(readings[left].receivedAt))
    )[0] ?? null;

  res.status(200).json({
    success: true,
    connectionWindowMs: BENCH_CONNECTION_WINDOW_MS,
    serverTime: new Date(nowMs).toISOString(),
    anyConnected: activeNodeKeys.length > 0,
    activeNodeKeys,
    latestNodeKey,
    latest: latestNodeKey ? readings[latestNodeKey] : null,
    nodes,
  });
}
