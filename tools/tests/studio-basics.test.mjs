// Studio switches that depend on server setup: Pro/credit sales off, AI art only with KV+AI, card AI OCR
// only with a vision key; removed features stay gone. Run: node tools/tests/studio-basics.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, check, done } from './_lib.mjs';
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox'] });
const errs = [];
async function open(status) {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
  await ctx.route('**/api/ar-asset?status=1', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(status.ar) }));
  await ctx.route('**/api/card-ocr?status=1', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(status.ocr) }));
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(B + '/qr-studio.html?lang=ko'); await pg.waitForTimeout(1500); return { ctx, pg };
}
// servers not set up (today's production): KV off, no vision key
{ const { ctx, pg } = await open({ ar: { blob: true, ai: true, kv: false }, ocr: { ok: false } });
  check('Pro button hidden while sales are off', !(await pg.isVisible('#proBtn')));
  check('exports are not in "free" (watermark) mode', await pg.$eval('.export-opts', (e) => !e.classList.contains('free')).catch(() => true));
  await pg.goto(B + '/qr-studio.html?lang=ko&pro=1'); await pg.waitForTimeout(1200);
  check('?pro=1 no longer opens a purchase dialog', !(await pg.$eval('#proMask', (e) => e.classList.contains('show'))));
  check('AI art hidden without KV', !(await pg.$eval('#grpAI', (e) => e.offsetParent !== null || getComputedStyle(e).display !== 'none')));
  check('card AI reading hidden without a vision key', await pg.$eval('#cardOcrAi', (e) => getComputedStyle(e).display === 'none'));
  check('gallery has no unreachable "animation" category code', await pg.evaluate(() => !document.querySelector('[data-cat="animation"]') && typeof window.startGalAnim === 'undefined'));
  await pg.goto(B + '/qr-studio.html?lang=ko#ar'); await pg.waitForTimeout(1000);
  check('AR builder has no hidden info-card group', !(await pg.$('#evIt')) && !(await pg.$('details[data-ev="info"]')));
  await ctx.close(); }
// servers set up: both features appear
{ const { ctx, pg } = await open({ ar: { blob: true, ai: true, kv: true }, ocr: { ok: true } });
  check('AI art shown when KV and AI are connected', await pg.$eval('#grpAI', (e) => getComputedStyle(e).display !== 'none'));
  check('card AI reading shown when a vision key exists', await pg.$eval('#cardOcrAi', (e) => getComputedStyle(e).display !== 'none'));
  await ctx.close(); }
// motion lab: no watermark note while sales are off
{ const pg = await br.newPage(); pg.on('pageerror', (e) => errs.push(e.message)); await pg.goto(B + '/motion.html?lang=ko'); await pg.waitForTimeout(1200);
  check('motion lab hides the watermark / upgrade note', await pg.$eval('#proNote', (e) => getComputedStyle(e).display === 'none').catch(() => true));
  await pg.close(); }
// the old "info" event type still opens for QR codes already printed
{ const pg = await br.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await pg.goto(B + '/event.html?lang=ko#c=' + enc({ k: 'info', t: '영업 안내', it: '영업 시간', i: '평일 10–21' })); await pg.waitForTimeout(800);
  check('printed info-type QR still works', (await pg.textContent('#lTitle')) === '영업 안내');
  await pg.close(); }
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
