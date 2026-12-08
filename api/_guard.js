// Shared helpers for the API functions (files starting with "_" are not deployed as endpoints).
//   kv(path), kvOn() — Upstash/KV REST
//
//   hit(req, bucket, max, windowSec) → {ok, n, max}
//     Counts one request for this client IP in `bucket`. With Upstash/KV it is a real shared counter
//     (per IP per window); without KV it falls back to a per-instance in-memory counter, which only
//     slows a single client down — set up KV (and a spending cap on Replicate) for real protection.
//   kvOn() → whether a KV store is configured.
//   foreignOrigin(req) → true when a browser sent an Origin from another site (blocks other pages
//     from spending our quota through visitors' browsers; requests without Origin are allowed).
// Upstash Redis REST (Vercel KV exposes KV_REST_API_*; Upstash's own integration UPSTASH_REDIS_REST_*).
const kvUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const kvTok = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
export const kvOn = () => !!(kvUrl() && kvTok());
//   kv("incr/<key>") → result, or null when KV is not configured or unreachable
export async function kv(path) {
  if (!kvOn()) return null;
  try { const r = await fetch(kvUrl() + "/" + path, { headers: { Authorization: "Bearer " + kvTok() } }); const d = await r.json(); return d && "result" in d ? d.result : null; }
  catch (e) { return null; }
}
export function clientIp(req) {
  const h = (req && req.headers) || {};
  return String(h["x-real-ip"] || (h["x-forwarded-for"] || "").split(",")[0] || "").trim() || "anon";
}
const mem = new Map();
export async function hit(req, bucket, max, windowSec = 86400) {
  const slot = Math.floor(Date.now() / 1000 / windowSec);
  const key = "rl:" + bucket + ":" + clientIp(req) + ":" + slot;
  let n = null;
  if (kvOn()) {
    n = await kv("incr/" + encodeURIComponent(key));
    if (n === 1) await kv("expire/" + encodeURIComponent(key) + "/" + (windowSec + 60));
  }
  if (n === null) {   // no KV (or KV down): best-effort per instance
    if (mem.size > 5000) mem.clear();
    n = (mem.get(key) || 0) + 1; mem.set(key, n);
  }
  return { ok: n <= max, n, max };
}
export function foreignOrigin(req) {
  const h = (req && req.headers) || {};
  const o = String(h.origin || "");
  if (!o || o === "null") return false;
  let host = ""; try { host = new URL(o).host; } catch (e) { return true; }
  const own = String(h["x-forwarded-host"] || h.host || "");
  if (host === own) return false;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return false;
  if (/\.vercel\.app$/.test(host) && /^jay[-.]/.test(host)) return false;
  const extra = String(process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return !extra.includes(host);
}
// env number with default
export const envInt = (name, def) => { const v = parseInt(process.env[name] || "", 10); return Number.isFinite(v) && v >= 0 ? v : def; };
