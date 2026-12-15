import type { ApiRequest, ApiResponse } from '../../lib/telemetryRedis';

const BENCH_NODE_KEYS = Array.from({ length: 12 }, (_, index) => `N${index + 1}`);
const BENCH_CONNECTION_WINDOW_MS = 15_000;

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ success: false, message: 'Method not allowed.' });
    return;
  }

  const nodes = Object.fromEntries(
    BENCH_NODE_KEYS.map((nodeKey, index) => {
      const nodeCode = `JN-${String(index + 1).padStart(3, '0')}`;
      return [
        nodeKey,
        {
          nodeKey,
          nodeCode,
          connected: false,
          status: 'disconnected',
          ageMs: null,
          reading: null,
          historyCount: 0,
        },
      ];
    })
  );

  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2, stale-while-revalidate=5');
  res.status(200).json({
    success: true,
    connectionWindowMs: BENCH_CONNECTION_WINDOW_MS,
    serverTime: new Date().toISOString(),
    anyConnected: false,
    activeNodeKeys: [],
    latestNodeKey: null,
    latest: null,
    nodes,
  });
}
