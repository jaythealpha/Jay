import { hit, foreignOrigin, envInt, clientIp } from "./_guard.js";
// AI art-QR generation proxy (Vercel Serverless Function).
// Keeps REPLICATE_API_TOKEN server-side; the browser never sees it.
//
//   POST /api/art-qr        {content, prompt, scale}  → {id, status}   (starts a prediction)
//   GET  /api/art-qr?id=…                             → {status, output, detail}  (poll)
//
// Env vars (Vercel → Settings → Environment Variables):
//   REPLICATE_API_TOKEN   (required)  — from replicate.com/account/api-tokens
//   REPLICATE_MODEL       (optional)  — "owner/name" QR-ControlNet model.
//                                       default "zylim0702/qr_code_controlnet"
//   REPLICATE_VERSION     (optional)  — pin an exact version hash (skips lookup)
//   REPLICATE_CONTENT_FIELD (optional)— input field that receives the URL/text.
//                                       default "url"  (nateraw model uses "qr_code_content")
//   REPLICATE_SCALE_FIELD (optional)  — conditioning-scale field name.
//                                       default "qr_conditioning_scale"
//                                       (some models use "controlnet_conditioning_scale")
const RE = "https://api.replicate.com/v1";

// ---- server-side free-trial enforcement (optional) ---------------------------------------
// Uses the Upstash Redis REST API (KV_REST_API_URL + KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_*).
// Without a KV store generation is refused (503 no_kv), because nothing could count usage.
//   AI_FREE_LIMIT        (default 3)  — free AI-art generations per IP
//   AI_LIMIT_WINDOW_SEC  (default 0)  — 0 = lifetime; else the counter resets after N seconds
//   AI_ALLOW_WITHOUT_KV  (testing only) "1" = allow without KV, limited per server instance
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const KV_TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
async function kv(path) {
  if (!KV_URL || !KV_TOK) return null;
  try {
    const r = await fetch(KV_URL + "/" + path, { headers: { Authorization: "Bearer " + KV_TOK } });
    const d = await r.json();
    return (d && "result" in d) ? d.result : null;
  } catch (e) { return null; }
}
export default async function handler(req, res) {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) { res.status(503).json({ error: "no_token" }); return; }
  const H = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  try {
    if (req.method === "GET") {
      const id = (req.query && req.query.id) || "";
      if (!/^[\w-]+$/.test(id)) { res.status(400).json({ error: "missing_id" }); return; }
      const r = await fetch(RE + "/predictions/" + id, { headers: H });
      const d = await r.json();
      let output = null;
      if (d.status === "succeeded") {
        output = Array.isArray(d.output) ? d.output[d.output.length - 1] : d.output;
      }
      res.status(200).json({ status: d.status || "unknown", output, detail: d.error || null });
      return;
    }
    if (req.method !== "POST") { res.status(405).json({ error: "method" }); return; }

    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const content = String(b.content || "").slice(0, 512);
    const prompt = String(b.prompt || "").slice(0, 600);
    if (!content || !prompt) { res.status(400).json({ error: "missing_params" }); return; }
    const scale = Math.min(3, Math.max(0.8, +b.scale || 1.5));

    // ---- gate: AI runs on CREDITS (decoupled from Pro). Needs a KV store: without one there is no
    //      way to count use, so generation is refused (set AI_ALLOW_WITHOUT_KV=1 only for testing).
    // 1) A credit-pack code decrements its own server balance (aicredit:<code>), populated by the
    //    MoR purchase webhook. 2) Otherwise a visitor gets AI_FREE_LIMIT free generations per IP.
    if (foreignOrigin(req)) { res.status(403).json({ error: "origin" }); return; }
    const creditCode = String(b.creditCode || b.credit_code || "").trim().toUpperCase().slice(0, 64);
    if (!(KV_URL && KV_TOK)) {
      if (process.env.AI_ALLOW_WITHOUT_KV !== "1") {
        res.status(503).json({ error: "no_kv", detail: "AI 사용량을 셀 저장소(KV)가 연결되지 않아 AI 생성을 잠시 막아 두었습니다." }); return;
      }
      const g = await hit(req, "ai-art", envInt("AI_FREE_LIMIT", 3));
      if (!g.ok) { res.status(402).json({ error: "trial_exhausted", limit: g.max }); return; }
    } else if (creditCode) {
      // decrement first, then check: two parallel requests can no longer both spend the last credit
      const ckey = "aicredit:" + creditCode;
      if ((await kv("get/" + encodeURIComponent(ckey))) === null) { res.status(402).json({ error: "invalid_code", detail: "유효하지 않은 크레딧 코드입니다." }); return; }
      const left = await kv("decr/" + encodeURIComponent(ckey));
      if (left === null || left < 0) {
        if (left !== null) await kv("incr/" + encodeURIComponent(ckey));
        res.status(402).json({ error: "credits_exhausted", detail: "AI 크레딧을 모두 사용했습니다. 크레딧 팩을 구매하세요." }); return;
      }
    } else {
      const FREE = envInt("AI_FREE_LIMIT", 3);
      const WIN = envInt("AI_LIMIT_WINDOW_SEC", 0);
      const key = "aiq:" + clientIp(req);
      const n = await kv("incr/" + encodeURIComponent(key));
      if (n === null) { res.status(503).json({ error: "kv_down" }); return; }
      if (WIN > 0 && n === 1) { await kv("expire/" + encodeURIComponent(key) + "/" + WIN); }
      if (n > FREE) {
        res.status(402).json({ error: "trial_exhausted", limit: FREE,
          detail: "AI 무료 체험 " + FREE + "회를 모두 사용했습니다. 크레딧 팩을 구매하세요." });
        return;
      }
    }

    const model = process.env.REPLICATE_MODEL || "zylim0702/qr_code_controlnet";
    let version = process.env.REPLICATE_VERSION || "";

    // Community models are NOT reachable via /models/{owner}/{name}/predictions — we must
    // resolve the latest version hash and call /predictions with it.
    if (!version) {
      const mr = await fetch(RE + "/models/" + model, { headers: H });
      if (!mr.ok) {
        res.status(502).json({ error: "model_not_found",
          detail: "모델 '" + model + "' 조회 실패 (HTTP " + mr.status + "). Vercel 환경변수 REPLICATE_MODEL을 실존하는 QR ControlNet 모델로 지정하세요 (예: zylim0702/qr_code_controlnet)." });
        return;
      }
      const md = await mr.json();
      version = md && md.latest_version && md.latest_version.id;
      if (!version) {
        res.status(502).json({ error: "no_version", detail: "모델 '" + model + "'에 배포된 버전이 없습니다." });
        return;
      }
    }

    const contentField = process.env.REPLICATE_CONTENT_FIELD || "url";
    const scaleField = process.env.REPLICATE_SCALE_FIELD || "qr_conditioning_scale";
    const input = {
      prompt: prompt,
      negative_prompt: "ugly, disfigured, low quality, blurry, nsfw, text, watermark, deformed",
      num_inference_steps: 40,
      guidance_scale: 7.5,
      batch_size: 1
    };
    input[contentField] = content;
    input[scaleField] = scale;

    const r = await fetch(RE + "/predictions", {
      method: "POST", headers: H, body: JSON.stringify({ version, input })
    });
    const d = await r.json();
    if (!r.ok || !d.id) {
      res.status(502).json({ error: "replicate",
        detail: (d && (d.detail || d.title)) || ("HTTP " + r.status) });
      return;
    }
    res.status(200).json({ id: d.id, status: d.status });
  } catch (e) {
    console.error("art-qr", e); res.status(500).json({ error: "server" });
  }
}
