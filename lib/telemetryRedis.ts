export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  status(code: number): this;
  json(body: unknown): this;
  setHeader(name: string, value: string): void;
}

export interface RedisConfiguration {
  url: string;
  token: string;
}

interface RedisReply {
  result: unknown;
  error?: string;
}

function isRedisReply(value: unknown): value is RedisReply {
  return (
    typeof value === 'object' &&
    value !== null &&
    'result' in value
  );
}

export function getRedisConfiguration(): RedisConfiguration | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) return null;

  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:') {
    throw new Error('The Redis REST endpoint must use HTTPS.');
  }

  return { url: parsedUrl.toString().replace(/\/$/, ''), token };
}

export async function runRedisPipeline(
  config: RedisConfiguration,
  commands: string[][]
): Promise<unknown[]> {
  const response = await fetch(`${config.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });

  if (!response.ok) {
    throw new Error(`Redis REST request failed with HTTP ${response.status}.`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload) || payload.length !== commands.length) {
    throw new Error('Redis REST returned an invalid pipeline response.');
  }

  return payload.map((reply) => {
    if (!isRedisReply(reply)) {
      throw new Error('Redis REST returned an invalid command response.');
    }
    if (reply.error) {
      throw new Error(`Redis command failed: ${reply.error}`);
    }
    return reply.result;
  });
}
