const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, "");
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
let redisUnavailableUntil = 0;
const redisConfigured = () => Boolean(redisUrl && redisToken && Date.now() >= redisUnavailableUntil);
const markRedisUnavailable = () => { redisUnavailableUntil = Date.now() + 10_000; };

async function command(...parts) {
  if (!redisConfigured()) return null;
  try {
    const response = await fetch(`${redisUrl}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify([parts]),
      signal: AbortSignal.timeout(900),
    });
    if (!response.ok) { markRedisUnavailable(); return null; }
    const results = await response.json();
    return results?.[0]?.result ?? null;
  } catch { markRedisUnavailable(); return null; }
}

async function pipeline(commands) {
  if (!redisConfigured()) return null;
  try {
    const response = await fetch(`${redisUrl}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(900),
    });
    if (!response.ok) { markRedisUnavailable(); return null; }
    return await response.json();
  } catch { markRedisUnavailable(); return null; }
}

export async function getCacheVersion(businessId) {
  return Number(await command("GET", `coolflow:v:${businessId}`)) || 0;
}

export async function readVersionedCache(businessId, path) {
  const key = `coolflow:data:${businessId}:${path}`;
  const results = await pipeline([["GET", `coolflow:v:${businessId}`], ["GET", key]]);
  if (!results) return null;
  const version = Number(results[0]?.result) || 0;
  const raw = results[1]?.result;
  if (typeof raw !== "string") return null;
  try {
    const entry = JSON.parse(raw);
    return entry.version === version ? entry.value : null;
  } catch { return null; }
}

export async function writeVersionedCache(businessId, path, value, seconds) {
  const version = await getCacheVersion(businessId);
  await command("SET", `coolflow:data:${businessId}:${path}`, JSON.stringify({ version, value }), "EX", String(seconds));
}

export async function invalidateBusinessCache(businessId) {
  if (businessId) await command("INCR", `coolflow:v:${businessId}`);
}

