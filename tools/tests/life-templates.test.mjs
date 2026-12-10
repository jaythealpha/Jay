// Everyday action-QR templates: appliance card (info + care log) and guest Wi-Fi / house guide.
// Real api/action.js in-process with in-memory Blob/KV. Run: node tools/tests/life-templates.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, check, done } from './_lib.mjs';
import './_fakes.mjs';
const { default: handler } = await import('../../api/action.js');
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox'] });
async function apiRoute(route) {
  const rq = route.request(), u = new URL(rq.url()); let out = { c: 200, body: {} };
  const res = { status(c) { out.c = c; return this; }, json(o) { out.body = o; }, setHeader() {}, end() {} };
  await handler(rq.method() === 'GET' ? { method: 'GET', query: Object.fromEntries(u.searchParams), headers: {} } : { method: 'POST', body: rq.postData() || '{}', headers: {} }, res);
  await route.fulfill({ status: out.c, contentType: 'application/json', body: JSON.stringify(out.body) });
}
const errs = []; const watch = (pg) => pg.on('pageerror', (e) => errs.push(e.message));
const ctx = await br.newContext({ viewport: { width: 1280, height: 1400 } }); await ctx.route('**/api/action**', apiRoute);
await ctx.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
const vis = await br.newContext({ viewport: { width: 390, height: 844 } }); await vis.route('**/api/action**', apiRoute);
const pg = await ctx.newPage(); watch(pg);
await pg.goto(B + '/qr-studio.html?lang=ko#action'); await pg.waitForTimeout(900);
const save = async (tpl) => { await pg.click(`[data-tpl="${tpl}"]`, { force: true }); await pg.waitForTimeout(300); pg.once('dialog', (d) => d.accept());
  await pg.click('#aqSave'); await pg.waitForTimeout(1500); const id = await pg.evaluate(() => JSON.parse(localStorage.getItem('aq_mine'))[0].id);
  return { id, key: await pg.evaluate((i) => localStorage.getItem('aqk_' + i), id) }; };

// ---- appliance card ----
check('appliance and guest templates listed', await pg.isVisible('[data-tpl="appliance"]') && await pg.isVisible('[data-tpl="guest"]'));
const ap = await save('appliance');
const op = await ctx.newPage(); watch(op); await op.goto(B + '/action.html?i=' + ap.id + '&lang=ko#k=' + ap.key); await op.waitForTimeout(900);
const info = await op.textContent('#acts > div:first-child');
check('owner sees the appliance info card', /보증 만료/.test(info) && /A\/S/.test(info));
check('service number is a tappable tel: link', await op.$eval('#acts > div:first-child a[href^="tel:"]', (a) => a.getAttribute('href')).catch(() => '') === 'tel:15880000');
check('owner has info, care log and add form', (await op.$$('#acts > div')).length === 3 && !!(await op.$('[data-s]')));
await op.fill('[data-t]', '필터 청소'); await op.click('[data-s]'); await op.waitForTimeout(900);
const log = await op.textContent('#acts > div:nth-child(2)');
check('record appears in the care log with "logged today"', /필터 청소/.test(log) && /오늘 기록했어요/.test(log), log.slice(0, 80));
const vp = await vis.newPage(); watch(vp); await vp.goto(B + '/action.html?i=' + ap.id + '&lang=en'); await vp.waitForTimeout(900);
const vt = await vp.textContent('#out');
check('family sees info + log, no add form', /필터 청소/.test(vt) && /Logged today/.test(vt) && !(await vp.$('[data-s]')));

// ---- guest Wi-Fi + house guide ----
const gu = await save('guest');
const gp = await vis.newPage(); watch(gp); await gp.goto(B + '/action.html?i=' + gu.id + '&lang=ko'); await gp.waitForTimeout(900);
const gt = await gp.textContent('#out');
check('guest sees Wi-Fi name and password', /MyHome_5G/.test(gt) && /welcome1234/.test(gt));
check('guest sees the house guide with tappable urgent number', /분리수거/.test(gt) && await gp.$eval('a[href^="tel:"]', (a) => a.getAttribute('href')).catch(() => '') === 'tel:01000000000');
check('guest page is not redirected by the map link', /action\.html/.test(gp.url()));
const sw = await gp.evaluate(() => document.documentElement.scrollWidth); check('guest page fits 390px', sw <= 390, String(sw));
await pg.click('[data-tpl="guest"]', { force: true }).catch(() => {}); await pg.waitForTimeout(200);
await pg.goto(B + '/qr-studio.html?lang=ja#action'); await pg.waitForTimeout(800);
check('template names translated (ja)', /家電の履歴カード/.test(await pg.textContent('#aqTpls')) && /ゲストWi-Fi/.test(await pg.textContent('#aqTpls')));
if (process.env.SHOT_DIR) { await op.screenshot({ path: process.env.SHOT_DIR + '/appliance-owner.png' }); await gp.screenshot({ path: process.env.SHOT_DIR + '/guest.png', fullPage: true }); }
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
