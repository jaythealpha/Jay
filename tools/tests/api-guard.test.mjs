// Abuse guards on the API functions (in-memory Blob/KV fakes, fake Replicate; no network).
// Run: node tools/tests/api-guard.test.mjs
import { check, done } from './_lib.mjs';
import { blobs, kvs, state } from './_fakes.mjs';

// fake Replicate on top of the Blob/KV fakes
const base = globalThis.fetch; let created = 0;
globalThis.fetch = async (url, init = {}) => {
  url = String(url); const J = (o, st = 200) => ({ ok: st < 300, status: st, json: async () => o, arrayBuffer: async () => new ArrayBuffer(8) });
  if (url.startsWith('https://api.replicate.com/v1/models/')) return J({ latest_version: { id: 'v1' } });
  if (url === 'https://api.replicate.com/v1/predictions') { created++; return J({ id: 'pred' + created, status: 'starting' }); }
  if (url.startsWith('https://api.replicate.com/v1/predictions/')) return J({ status: 'succeeded', output: 'https://replicate.delivery/x/out.png' });
  if (url.startsWith('https://replicate.delivery/')) return J({});
  return base(url, init);
};
process.env.REPLICATE_API_TOKEN = 't';
const mkRes = () => { const o = { c: 200, body: null }; return [o, { status(c) { o.c = c; return this; }, json(b) { o.body = b; }, setHeader() {}, end() {} }]; };
const call = async (h, req) => { const [o, res] = mkRes(); await h({ headers: {}, ...req }, res); return o; };
const ip = (a) => ({ 'x-forwarded-for': a });

// ---- validate: no license provider → fail closed ----
const { default: validate } = await import('../../api/validate.js');
let r = await call(validate, { method: 'POST', body: { license_key: 'QRPRO-ABCD-EFGH' } });
check('Pro key rejected when no license provider is configured', r.body.valid === false);

// ---- ar-asset ----
const { default: ar } = await import('../../api/ar-asset.js');
r = await call(ar, { method: 'POST', headers: { ...ip('1.1.1.1'), origin: 'https://evil.example' }, body: { op: 'save', cfg: { k: 'photo' } } });
check('foreign Origin refused', r.c === 403);
r = await call(ar, { method: 'POST', headers: { ...ip('1.1.1.1'), origin: 'https://jay-inky.vercel.app', host: 'jay-inky.vercel.app' }, body: { op: 'save', cfg: { k: 'photo' } } });
check('own Origin allowed', r.c === 200 && r.body.id);
const png = 'data:image/png;base64,' + Buffer.from('x').toString('base64');
let last; for (let i = 0; i < 31; i++) last = await call(ar, { method: 'POST', headers: ip('2.2.2.2'), body: { op: 'upload', data: png } });
check('31st upload of the day from one IP → 429', last.c === 429 && last.body.error === 'limit');
r = await call(ar, { method: 'POST', headers: ip('3.3.3.3'), body: { op: 'upload', data: png } });
check('another IP still uploads', r.c === 200);
const big = 'data:image/png;base64,' + Buffer.alloc(3 * 1024 * 1024 + 10).toString('base64');
r = await call(ar, { method: 'POST', headers: ip('3.3.3.3'), body: { op: 'upload', data: big } });
check('upload over 3MB → 413', r.c === 413);
const before = [...blobs.keys()].filter((k) => k.startsWith('ar/c-')).length;
const p1 = await call(ar, { method: 'GET', query: { id: 'abc123', kind: 'cutout' } });
const p2 = await call(ar, { method: 'GET', query: { id: 'abc123', kind: 'cutout' } });
const after = [...blobs.keys()].filter((k) => k.startsWith('ar/c-')).length;
check('polling a finished job twice stores one copy and returns the same URL', after - before === 1 && p1.body.url === p2.body.url, p1.body.url);
for (let i = 0; i < 6; i++) last = await call(ar, { method: 'POST', headers: ip('4.4.4.4'), body: { op: 'model3d', url: 'https://s.public.blob.vercel-storage.com/ar/i-aaaaaaaaaa.png' } });
check('6th 3D generation of the day → 429', last.c === 429);

// ---- action: password guesses are limited ----
const { default: act } = await import('../../api/action.js');
const c = await call(act, { method: 'POST', body: { op: 'create', def: { t: 's', rules: [{ if: [{ k: 'pass', p: '1234' }], do: [{ a: 'show', title: 'ok' }] }, { if: [], do: [{ a: 'show', title: 'no' }] }] } } });
for (let i = 0; i < 11; i++) last = await call(act, { method: 'POST', headers: ip('5.5.5.5'), body: { op: 'scan', id: c.body.id, dev: 'dev-cccccccccccc', ctx: { pass: '000' + i } } });
check('11th password guess within an hour → 429', last.c === 429 && last.body.error === 'too_many_tries');

// ---- art-qr: with KV the free limit holds; without KV generation is refused ----
const { default: art } = await import('../../api/art-qr.js');
for (let i = 0; i < 4; i++) last = await call(art, { method: 'POST', headers: ip('6.6.6.6'), body: { content: 'https://a.b', prompt: 'p' } });
check('4th free AI art from one IP → 402', last.c === 402 && last.body.error === 'trial_exhausted');
kvs.set('aicredit:CODE1', '1');
const a1 = await call(art, { method: 'POST', headers: ip('7.7.7.7'), body: { content: 'x', prompt: 'p', creditCode: 'code1' } });
const a2 = await call(art, { method: 'POST', headers: ip('7.7.7.7'), body: { content: 'x', prompt: 'p', creditCode: 'code1' } });
check('credit code: one credit → one generation', a1.c === 200 && a2.c === 402 && a2.body.error === 'credits_exhausted');
delete process.env.KV_REST_API_URL; state.kvOn = false;
const { default: art2 } = await import('../../api/art-qr.js?nokv');
r = await call(art2, { method: 'POST', headers: ip('8.8.8.8'), body: { content: 'x', prompt: 'p' } });
check('no KV → AI art refused with a reason', r.c === 503 && r.body.error === 'no_kv');
done();
