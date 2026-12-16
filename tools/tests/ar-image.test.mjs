// Image AR builder → customer flow with a mocked /api/ar-asset: consent gate, upload, cutout,
// original deletion, short-link save, stats panel, event.html loading the short link.
import { chromium } from 'playwright-core'; import path from 'path'; import { serve, findChrome, check, done, ROOT } from './_lib.mjs';
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox'] });
const ops = []; let saved = null; const saves = [];
const ctx = await br.newContext({ viewport: { width: 1280, height: 1600 } });
await ctx.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
await ctx.route('**/api/ar-asset**', (r) => { const u = new URL(r.request().url()); const J = (o) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
  if (u.searchParams.get('status')) return J({ blob: true, ai: true, kv: true });
  if (u.searchParams.get('e')) return saved ? J(saved) : r.fulfill({ status: 404, body: '{}' });
  if (u.searchParams.get('stats')) return J({ kv: true, total: { land: 10, cam_start: 8, cam_ok: 7, found: 6, sheet: 5, redeem: 2 } });
  if (u.searchParams.get('kind') === 'cutout') return J({ status: 'succeeded', url: B + '/assets/logos/l077.webp' });
  const b = JSON.parse(r.request().postData() || '{}'); if (b.op === 'ev') return r.fulfill({ status: 204 }); ops.push(b.op);
  if (b.op === 'upload') return J({ url: 'https://abc.public.blob.vercel-storage.com/ar/i-abcdefghij.webp' });
  if (b.op === 'cutout') return J({ id: 'c1' }); if (b.op === 'delete') return J({ ok: true });
  if (b.op === 'save') { saved = b.cfg; saves.push(b); return J({ id: 'abcd1234', key: b.key || 'owner-key-1' }); }
  if (b.op === 'evdel') return J({ ok: true }); if (b.op === 'pin.seal') return J({ pn: 's:sealed000000000000' });
  if (b.op === 'pin.check') return J({ ok: b.pin === '2580' && b.pn === 's:sealed000000000000' }); return J({}); });
const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
await pg.goto(B + '/qr-studio.html?lang=ko#ar'); await pg.waitForTimeout(700);
await pg.click('#evTypes [data-k="image"]'); await pg.waitForTimeout(400);
await pg.setInputFiles('#evImFile', path.join(ROOT, 'assets/logos/l076.webp')); await pg.waitForTimeout(1200);
check('no upload before consent', !ops.includes('upload'));
await pg.check('#evConsent'); await pg.waitForTimeout(4000);
check('consent → upload, cutout, delete original, save', ['upload', 'cutout', 'delete', 'save'].every((o) => ops.includes(o)), ops.join(','));
const href = await pg.getAttribute('#evTry', 'href'); check('short link used', /event\.html\?e=abcd1234$/.test(href), href);
check('saved config uses the cut-out', saved && /l077\.webp$/.test(saved.im));
await pg.fill('#evT', '수정한 제목'); await pg.waitForTimeout(1800);
check('editing keeps the same link and updates with the owner key', (await pg.getAttribute('#evTry', 'href')).endsWith('?e=abcd1234') && saves.length >= 2 && saves[saves.length - 1].id === 'abcd1234' && saves[saves.length - 1].key === 'owner-key-1', JSON.stringify(saves.map((x) => x.id || '-')));
check('owner can delete the event', await pg.isVisible('#evDel'));
await pg.click('#evStats summary'); await pg.waitForTimeout(600);
check('stats panel renders funnel', /페이지 방문/.test(await pg.textContent('#evStatsBody')));
const p2 = await ctx.newPage(); p2.on('pageerror', (e) => errs.push(e.message)); await p2.goto(B + '/event.html?e=abcd1234&lang=ko'); await p2.waitForTimeout(800);
check('event.html loads short-link config', (await p2.textContent('#lTitle')) === saved.t);
pg.once('dialog', (d) => d.accept()); await pg.click('#evDel'); await pg.waitForTimeout(600);
check('delete → evdel sent, button hidden', ops.includes('evdel') && !(await pg.isVisible('#evDel')));
// sealed staff PIN: the server decides (wrong → stays, right → used)
const p3 = await ctx.newPage(); p3.on('pageerror', (e) => errs.push(e.message));
await p3.goto(B + '/event.html?lang=ko#c=' + Buffer.from(JSON.stringify({ k: 'coupon', t: '카페', c: 'ff4d8d', pn: 's:sealed000000000000' })).toString('base64url'));
await p3.waitForTimeout(600); await p3.click('#noCam'); await p3.waitForTimeout(800);
let pinTry = '1111'; p3.on('dialog', (d) => d.type() === 'prompt' ? d.accept(pinTry) : d.accept()); await p3.click('.staff'); await p3.waitForTimeout(700);
check('wrong sealed PIN keeps the reward unused', !(await p3.$('.used')));
pinTry = '2580'; await p3.click('.staff'); await p3.waitForTimeout(700);
check('right sealed PIN (server check) marks it used', !!(await p3.$('.used')));
check('no-camera view uses the landing backdrop', await p3.evaluate(() => document.getElementById('cam').classList.contains('nocam')));
// ---- quick start: "one photo" card on top (consent gate, then image AR with cut-out and short link) ----
{ const q = await ctx.newPage(); q.on('pageerror', (e) => errs.push(e.message)); ops.length = 0; saved = null;
  await q.goto(B + '/qr-studio.html?lang=ko#ar'); await q.waitForTimeout(900);
  check('quick start card is the first thing in the AR tab', await q.isVisible('#evQuick'));
  await q.click('#evQBtn'); await q.waitForTimeout(200);
  check('quick start asks for consent first', /동의/.test(await q.textContent('#evQStat')) && !ops.includes('upload'));
  await q.check('#evQConsent');
  check('consent mirrors to the image group', await q.isChecked('#evConsent'));
  await q.setInputFiles('#evQFile', path.join(ROOT, 'assets/logos/l076.webp')); await q.waitForTimeout(4500);
  check('one photo → image AR type, upload, cut-out, saved short link', await q.$eval('#evTypes [data-k="image"]', (b) => b.classList.contains('on')) && ['upload', 'cutout', 'save'].every((o) => ops.includes(o)) && /e=abcd1234$/.test(await q.getAttribute('#evTry', 'href')), ops.join(','));
  check('quick card shows progress', (await q.textContent('#evQStat')).length > 0);
  const w = await q.evaluate(() => document.documentElement.scrollWidth); check('fits 1280px', w <= 1280);
  await q.close(); }
const m = await br.newContext({ viewport: { width: 390, height: 844 } }); await m.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
const mp = await m.newPage(); await mp.goto(B + '/qr-studio.html?lang=en#ar'); await mp.waitForTimeout(900);
check('quick start fits 390px and is translated', (await mp.evaluate(() => document.documentElement.scrollWidth)) <= 390 && /one photo/i.test(await mp.textContent('#evQuick')));
if (process.env.SHOT_DIR) { await mp.screenshot({ path: process.env.SHOT_DIR + '/quick-390.png' }); }
await m.close();
check('no page errors', !errs.length, errs.join(';'));
await br.close(); srv.close(); done();
