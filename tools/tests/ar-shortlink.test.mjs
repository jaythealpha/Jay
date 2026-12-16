// Every AR event gets a short link (/event.html?e=<id>) once the organiser edits it; edits update the same id;
// "my events" reopens a saved event in the builder (PIN kept). Real api/ar-asset.js in-process, in-memory Blob.
// Run: node tools/tests/ar-shortlink.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, check, done } from './_lib.mjs';
import './_fakes.mjs';
const { default: handler } = await import('../../api/ar-asset.js');
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox'] });
let saves = 0;
async function apiRoute(route) {
  const rq = route.request(), u = new URL(rq.url()); let out = { c: 200, body: {} };
  const res = { status(c) { out.c = c; return this; }, json(o) { out.body = o; }, setHeader() {}, end() {} };
  const body = rq.method() === 'GET' ? null : JSON.parse(rq.postData() || '{}'); if (body && body.op === 'save') saves++;
  await handler(rq.method() === 'GET' ? { method: 'GET', query: Object.fromEntries(u.searchParams), headers: {} } : { method: 'POST', body, headers: {} }, res);
  await route.fulfill({ status: out.c, contentType: 'application/json', body: out.c === 204 ? '' : JSON.stringify(out.body) });
}
const errs = []; const watch = (pg) => pg.on('pageerror', (e) => errs.push(e.message));
const ctx = await br.newContext({ viewport: { width: 1280, height: 1400 }, acceptDownloads: true }); await ctx.route('**/api/ar-asset**', apiRoute);
await ctx.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
const pg = await ctx.newPage(); watch(pg);
await pg.goto(B + '/qr-studio.html?lang=ko#ar'); await pg.waitForTimeout(1500);
check('just looking does not save anything', saves === 0 && /#c=/.test(await pg.getAttribute('#evTry', 'href')));
const fullLen = await pg.textContent('#evLen');
await pg.click('#evTypes [data-k="coupon"]'); await pg.fill('#evT', '가을 쿠폰');
check('optional dates/PIN are folded at first', !(await pg.isVisible('#evPin')));
await pg.click('#evPin >> xpath=ancestor::details[1]/summary'); await pg.fill('#evPin', '2580'); await pg.waitForTimeout(2500);
const href = await pg.getAttribute('#evTry', 'href'); const id = (/[?&]e=([a-z0-9]+)/.exec(href) || [])[1];
check('first edit → short link', !!id, href);
const v = +((/QR 버전 (\d+)/.exec(await pg.textContent('#evLen')) || [])[1] || 99), v0 = +((/QR 버전 (\d+)/.exec(fullLen) || [])[1] || 0);
check('short link QR is much smaller than the full link', v <= 5 && v0 >= 9, `short v${v} vs full v${v0}`);
check('builder says it can be edited after printing', /인쇄한 뒤에도/.test(await pg.textContent('#evLen')));
await pg.fill('#evRx', '아메리카노 1잔'); await pg.waitForTimeout(2000);
check('later edits keep the same link', (await pg.getAttribute('#evTry', 'href')).endsWith('e=' + id));
const mine = await pg.evaluate(() => JSON.parse(localStorage.getItem('ev_mine') || '[]'));
check('event remembered once in "my events"', mine.length === 1 && mine[0].id === id && mine[0].k === 'coupon');
const cfg1 = await (await ctx.request.get(B + '/api/ar-asset?e=' + id)).json().catch(() => null);
const cp = await ctx.newPage(); watch(cp); await cp.goto(B + '/event.html?e=' + id + '&lang=ko'); await cp.waitForTimeout(900);
check('customer page loads the saved event', (await cp.textContent('#lTitle')) === '가을 쿠폰');

// reopen after a reload
await pg.goto(B + '/qr-studio.html?lang=ko#ar'); await pg.waitForTimeout(1500);
check('"my events" shows the saved event', await pg.isVisible('#evMine') && (await pg.textContent('#evMineList')).includes('가을 쿠폰'));
await pg.click(`#evMineList [data-evopen="${id}"]`); await pg.waitForTimeout(1200);
check('reopen restores type and fields', (await pg.inputValue('#evT')) === '가을 쿠폰' && (await pg.inputValue('#evRx')) === '아메리카노 1잔' && await pg.$eval('#evTypes [data-k="coupon"]', (b) => b.classList.contains('on')));
check('reopened event keeps the short link, no new save yet', (await pg.getAttribute('#evTry', 'href')).endsWith('e=' + id));
check('folded section with a kept PIN opens by itself', await pg.isVisible('#evPin'));
check('PIN field says the current PIN is kept', /유지/.test(await pg.getAttribute('#evPin', 'placeholder')));
await pg.fill('#evT', '겨울 쿠폰'); await pg.waitForTimeout(2200);
await cp.goto(B + '/event.html?e=' + id + '&lang=ko&r=1'); await cp.waitForTimeout(900);
check('edit after reopen updates the same QR', (await cp.textContent('#lTitle')) === '겨울 쿠폰');
const stored = await pg.evaluate(async (i) => (await (await fetch('/api/ar-asset?e=' + i)).json()), id);
check('sealed PIN survives the edit', /^s:/.test(stored.pn || ''), stored.pn);

// a new event from scratch: the QR PNG button saves first, so the download already has the short link
await pg.click('#evMineList [data-evnew]'); await pg.waitForTimeout(500);
check('new event starts without a saved link', /#c=/.test(await pg.getAttribute('#evTry', 'href')));
const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 8000 }).catch(() => null), pg.click('#evQrPng')]);
await pg.waitForTimeout(500);
const href2 = await pg.getAttribute('#evTry', 'href'), id2 = (/[?&]e=([a-z0-9]+)/.exec(href2) || [])[1];
check('QR PNG on an untouched event saves it first', !!dl && !!id2 && id2 !== id, href2);
check('two events in "my events"', (await pg.evaluate(() => JSON.parse(localStorage.getItem('ev_mine')).length)) === 2);

// delete
pg.once('dialog', (d) => d.accept()); await pg.click('#evDel'); await pg.waitForTimeout(800);
const gone = await pg.evaluate(async (i) => (await fetch('/api/ar-asset?e=' + i)).status, id2);
check('delete removes the event and its chip', gone === 404 && !(await pg.textContent('#evMineList')).includes(id2));
void cfg1;
const sw = await pg.evaluate(() => document.documentElement.scrollWidth); check('builder fits 1280px', sw <= 1280);
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
