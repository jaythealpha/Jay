// Image AR assets for AR Events (Vercel Serverless Function).
//
//   GET  /api/ar-asset?status=1                → {blob, ai}           (what is configured)
//   POST /api/ar-asset {op:"upload", data}     → {url}                (data URL → Vercel Blob)
//   POST /api/ar-asset {op:"cutout", url}      → {id}                 (background removal, Replicate)
//   POST /api/ar-asset {op:"model3d", url}     → {id}                 (image → 3D GLB, Replicate)
//   GET  /api/ar-asset?id=…&kind=cutout|model3d → {status, url?}      (poll; on success the result is
//                                                                      copied to Blob so it never expires)
//   POST /api/ar-asset {op:"save", cfg}        → {id}                 (event config → short link /event.html?e=id)
//   GET  /api/ar-asset?e=…                     → cfg JSON
//   POST /api/ar-asset {op:"ev", id, n, …}     → 204   (funnel event beacon from event.html; counted in KV when configured)
//   GET  /api/ar-asset?stats=<eventId>         → {kv, total:{name:n}, days:{date:{name:n}}}  (last 14 days)
//   POST /api/ar-asset {op:"delete", url}      → {ok} (removes an uploaded original — only ar/i-* in our store)
//
// Env vars (Vercel → Settings → Environment Variables):
//   BLOB_READ_WRITE_TOKEN  (required) — added automatically when a Blob store is connected to the project
//   REPLICATE_API_TOKEN    (required for cutout / 3D)
//   AR_CUTOUT_MODEL        (optional) default "851-labs/background-remover"   (input field AR_CUTOUT_FIELD, default "image")
//   AR_3D_MODEL            (optional) default "firtoz/trellis"
//   AR_3D_INPUT            (optional) JSON input template for the 3D model; "{url}" is replaced by the image URL
//   Per-IP daily limits (shared counter with KV, per-instance best effort without):
//   AR_3D_DAILY_LIMIT (5) · AR_CUTOUT_DAILY_LIMIT (20) · AR_UPLOAD_DAILY_LIMIT (30) · AR_SAVE_DAILY_LIMIT (60)
import { hit, foreignOrigin, envInt } from "./_guard.js";
const BLOB_API = "https://blob.vercel-storage.com";
const RE = "https://api.replicate.com/v1";
const MAX_UPLOAD = 3 * 1024 * 1024;   // base64 of this stays under Vercel's 4.5MB request limit

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
async function kv(path) {
  if (!KV_URL || !KV_TOK) return null;
  try { const r = await fetch(KV_URL + "/" + path, { headers: { Authorization: "Bearer " + KV_TOK } }); const d = await r.json(); return d && "result" in d ? d.result : null; }
  catch (e) { return null; }
}

async function blobPut(pathname, body, contentType, random) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const r = await fetch(BLOB_API + "/?" + new URLSearchParams({ pathname }), {
    method: "PUT", body,
    headers: { authorization: "Bearer " + token, "x-api-version": "9", "x-content-type": contentType,
      "x-add-random-suffix": random ? "1" : "0", "x-cache-control-max-age": "31536000" }
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.url) throw new Error("blob_put " + r.status + " " + ((d.error && d.error.message) || ""));
  return d.url;
}
async function blobDel(url) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const r = await fetch(BLOB_API + "/delete", { method: "POST",
    headers: { authorization: "Bearer " + token, "x-api-version": "9", "content-type": "application/json" }, body: JSON.stringify({ urls: [url] }) });
  return r.ok;
}
// funnel events (see docs/ar-concept.md §5). Names are whitelisted so the KV keyspace stays bounded.
const EV_NAMES = ["land", "inapp", "escape", "cam_start", "cam_ok", "cam_fail", "found", "sheet", "nocam", "shot", "share", "save", "redeem", "place", "link"];
const evDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // KST date
async function blobFind(prefix) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const r = await fetch(BLOB_API + "/?" + new URLSearchParams({ prefix, limit: "1" }), {
    headers: { authorization: "Bearer " + token, "x-api-version": "9" } });
  const d = await r.json().catch(() => ({}));
  return (d.blobs && d.blobs[0] && d.blobs[0].url) || null;
}
function rid(n) { const a = "abcdefghijkmnopqrstuvwxyz23456789"; let s = ""; for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
const isOurBlob = (u) => /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\//i.test(String(u || ""));

async function replicateVersion(model, H) {
  const mr = await fetch(RE + "/models/" + model, { headers: H });
  if (!mr.ok) throw new Error("model_not_found " + model);
  const md = await mr.json();
  const v = md && md.latest_version && md.latest_version.id;
  if (!v) throw new Error("no_version " + model);
  return v;
}
// find the first URL in any output shape (string, array, {model_file:…}, …), optionally by extension
function findUrl(o, ext) {
  if (!o) return null;
  if (typeof o === "string") return /^https?:\/\//.test(o) && (!ext || o.split("?")[0].toLowerCase().endsWith(ext)) ? o : null;
  if (Array.isArray(o)) { for (const x of o) { const u = findUrl(x, ext); if (u) return u; } return null; }
  if (typeof o === "object") { for (const k of Object.keys(o)) { const u = findUrl(o[k], ext); if (u) return u; } }
  return null;
}

export default async function handler(req, res) {
  const hasBlob = !!process.env.BLOB_READ_WRITE_TOKEN, rtoken = process.env.REPLICATE_API_TOKEN;
  const H = { Authorization: "Bearer " + rtoken, "Content-Type": "application/json" };
  try {
    if (req.method === "GET") {
      const q = req.query || {};
      if (q.status) { res.status(200).json({ blob: hasBlob, ai: !!rtoken, kv: !!(KV_URL && KV_TOK) }); return; }
      if (q.stats) {
        const id = String(q.stats); if (!/^[a-z0-9]{6,16}$/.test(id)) { res.status(400).json({ error: "bad_id" }); return; }
        if (!KV_URL || !KV_TOK) { res.status(200).json({ kv: false }); return; }
        const days = []; for (let i = 0; i < 14; i++) days.push(new Date(Date.now() + 9 * 3600e3 - i * 864e5).toISOString().slice(0, 10));
        const keys = EV_NAMES.map((n) => "evs:" + id + ":" + n).concat(...days.map((d) => EV_NAMES.map((n) => "evs:" + id + ":" + n + ":" + d)));
        const vals = await kv("mget/" + keys.map(encodeURIComponent).join("/")) || [];
        const total = {}, byDay = {};
        EV_NAMES.forEach((n, i) => { total[n] = parseInt(vals[i] || "0", 10) || 0; });
        days.forEach((d, di) => { const o = {}; let any = false; EV_NAMES.forEach((n, i) => { const v = parseInt(vals[EV_NAMES.length * (di + 1) + i] || "0", 10) || 0; if (v) { o[n] = v; any = true; } }); if (any) byDay[d] = o; });
        res.setHeader("Cache-Control", "no-store"); res.status(200).json({ kv: true, total, days: byDay }); return;
      }
      if (!hasBlob) { res.status(503).json({ error: "no_blob" }); return; }
      if (q.e) {   // short-link event config
        const id = String(q.e); if (!/^[a-z0-9]{6,16}$/.test(id)) { res.status(400).json({ error: "bad_id" }); return; }
        const u = await blobFind("ev/" + id + ".json");
        if (!u) { res.status(404).json({ error: "not_found" }); return; }
        const cfg = await (await fetch(u)).json();
        res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
        res.status(200).json(cfg); return;
      }
      const id = String(q.id || ""), kind = q.kind === "model3d" ? "model3d" : "cutout";
      if (!/^[\w-]+$/.test(id) || !rtoken) { res.status(400).json({ error: "missing_id" }); return; }
      const d = await (await fetch(RE + "/predictions/" + id, { headers: H })).json();
      if (d.status !== "succeeded") { res.status(200).json({ status: d.status || "unknown", detail: d.error || null }); return; }
      const out = kind === "model3d" ? (findUrl(d.output, ".glb") || findUrl(d.output)) : findUrl(d.output);
      if (!out) { res.status(200).json({ status: "failed", detail: "no_output" }); return; }
      // one copy per prediction: repeated polls of a finished job return the same file
      const path = kind === "model3d" ? "ar/m-" + id.toLowerCase() + ".glb" : "ar/c-" + id.toLowerCase() + ".png";
      const have = await blobFind(path);
      if (have) { res.status(200).json({ status: "succeeded", url: have }); return; }
      const f = await fetch(out); const buf = Buffer.from(await f.arrayBuffer());
      const url = await blobPut(path, buf, kind === "model3d" ? "model/gltf-binary" : "image/png", false);
      res.status(200).json({ status: "succeeded", url }); return;
    }
    if (req.method !== "POST") { res.status(405).json({ error: "method" }); return; }
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    if (b.op === "ev") {   // works without Blob; counted only when KV is configured
      const id = String(b.id || ""), n = String(b.n || "");
      if (/^[a-z0-9]{6,16}$/.test(id) && EV_NAMES.includes(n)) {
        if (KV_URL && KV_TOK) { const k = "evs:" + id + ":" + n; await kv("incr/" + encodeURIComponent(k)); const kd = k + ":" + evDay(); const c = await kv("incr/" + encodeURIComponent(kd)); if (c === 1) await kv("expire/" + encodeURIComponent(kd) + "/" + 40 * 86400); }
        else console.log("ar-ev", id, n, String(b.k || ""), String(b.ia || ""));
      }
      res.status(204).end(); return;
    }
    if (!hasBlob) { res.status(503).json({ error: "no_blob" }); return; }
    if (foreignOrigin(req)) { res.status(403).json({ error: "origin" }); return; }
    const LIM = { upload: envInt("AR_UPLOAD_DAILY_LIMIT", 30), save: envInt("AR_SAVE_DAILY_LIMIT", 60), cutout: envInt("AR_CUTOUT_DAILY_LIMIT", 20), model3d: envInt("AR_3D_DAILY_LIMIT", 5) };
    if (LIM[b.op] !== undefined) {
      const g = await hit(req, "ar-" + b.op, LIM[b.op]);
      if (!g.ok) { res.status(429).json({ error: "limit", limit: g.max }); return; }
    }
    if (b.op === "delete") {
      const url = String(b.url || "");
      if (!isOurBlob(url) || !/\/ar\/i-[a-z0-9]{10}\.(png|jpg|webp)$/.test(url)) { res.status(400).json({ error: "bad_url" }); return; }
      res.status(200).json({ ok: await blobDel(url) }); return;
    }

    if (b.op === "upload") {
      const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ""));
      if (!m) { res.status(400).json({ error: "bad_image" }); return; }
      const buf = Buffer.from(m[2], "base64");
      if (buf.length > MAX_UPLOAD) { res.status(413).json({ error: "too_large" }); return; }
      const ext = m[1] === "image/png" ? "png" : m[1] === "image/webp" ? "webp" : "jpg";
      res.status(200).json({ url: await blobPut("ar/i-" + rid(10) + "." + ext, buf, m[1], false) }); return;
    }
    if (b.op === "save") {
      const cfg = b.cfg && typeof b.cfg === "object" ? b.cfg : null; const s = JSON.stringify(cfg || {});
      if (!cfg || s.length > 20000) { res.status(400).json({ error: "bad_cfg" }); return; }
      const id = rid(8); await blobPut("ev/" + id + ".json", s, "application/json", false);
      res.status(200).json({ id }); return;
    }
    if (b.op === "cutout" || b.op === "model3d") {
      if (!rtoken) { res.status(503).json({ error: "no_ai" }); return; }
      const url = String(b.url || ""); if (!isOurBlob(url)) { res.status(400).json({ error: "bad_url" }); return; }
      let model, input;
      if (b.op === "cutout") {
        model = process.env.AR_CUTOUT_MODEL || "851-labs/background-remover";
        input = { [process.env.AR_CUTOUT_FIELD || "image"]: url };
      } else {
        model = process.env.AR_3D_MODEL || "firtoz/trellis";
        const tpl = process.env.AR_3D_INPUT ||
          '{"images":["{url}"],"generate_model":true,"generate_color":false,"generate_normal":false,"save_gaussian_ply":false,"texture_size":1024,"mesh_simplify":0.95}';
        input = JSON.parse(tpl.split("{url}").join(url));
      }
      const version = await replicateVersion(model, H);
      const r = await fetch(RE + "/predictions", { method: "POST", headers: H, body: JSON.stringify({ version, input }) });
      const d = await r.json();
      if (!r.ok || !d.id) { res.status(502).json({ error: "replicate", detail: (d && (d.detail || d.title)) || ("HTTP " + r.status) }); return; }
      res.status(200).json({ id: d.id }); return;
    }
    res.status(400).json({ error: "bad_op" });
  } catch (e) {
    console.error("ar-asset", e); res.status(500).json({ error: "server" });
  }
}
