// Storage boxes ("정리 QR"): template → owner adds items → my-boxes search → batch create → label sheet that scans.
// Uses the real api/action.js in-process with in-memory Blob/KV. Run: node tools/tests/box.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, check, done } from './_lib.mjs';
import { blobs } from './_fakes.mjs';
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
await ctx.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} window.__printed = 0; window.print = () => { window.__printed++; }; });

// ---- one box from the template ----
const pg = await ctx.newPage(); watch(pg);
await pg.goto(B + '/qr-studio.html?lang=ko#action'); await pg.waitForTimeout(900);
check('no box panel before any box', !(await pg.isVisible('#aqBoxes')));
await pg.click('[data-tpl="box"]'); await pg.waitForTimeout(300);
check('box template shows number + location fields', await pg.isVisible('#aqBoxF') && (await pg.inputValue('#aqBoxNo')) === 'B-01');
await pg.fill('#aqBoxLoc', '베란다 창고 2번 선반'); await pg.click('#aqSave'); await pg.waitForTimeout(1500);
const id = await pg.evaluate(() => JSON.parse(localStorage.getItem('aq_mine'))[0].id);
const key = await pg.evaluate((i) => localStorage.getItem('aqk_' + i), id);
check('saved box appears in "my boxes"', await pg.isVisible('#aqBoxes') && (await pg.textContent('#aqBxList')).includes('B-01'));

// ---- owner scans the box and adds an item; the list refreshes in place ----
const op = await ctx.newPage(); watch(op);
await op.goto(B + '/action.html?i=' + id + '&lang=ko#k=' + key); await op.waitForTimeout(900);
check('box page shows number and location', /B-01/.test(await op.textContent('#boxMeta')) && /베란다/.test(await op.textContent('#boxMeta')));
check('owner sees contents first, then the add form', (await op.$$('#acts > div')).length === 2 && !!(await op.$('#acts > div:first-child .grid, #acts > div:first-child .muted')));
await op.fill('[data-t]', '캠핑 랜턴, 버너'); await op.click('[data-s]'); await op.waitForTimeout(900);
check('added item shows in the contents without reload', (await op.textContent('#acts > div:first-child')).includes('캠핑 랜턴'));
check('contents count shown', /1개/.test(await op.textContent('#acts > div:first-child h2')));

// visitor (family) scans
const vis = await br.newContext({ viewport: { width: 390, height: 800 } }); await vis.route('**/api/action**', apiRoute);
const vp = await vis.newPage(); watch(vp); await vp.goto(B + '/action.html?i=' + id + '&lang=ko'); await vp.waitForTimeout(900);
check('visitor sees what is inside, no add form', (await vp.textContent('#out')).includes('캠핑 랜턴') && !(await vp.$('[data-s]')));
const sw = await vp.evaluate(() => document.documentElement.scrollWidth); check('box page fits 390px', sw <= 390, String(sw));

// ---- batch create + search + labels ----
await pg.bringToFront(); await pg.click('#aqBxMake'); await pg.fill('#aqBxN', '3'); await pg.fill('#aqBxLoc', '다용도실'); await pg.click('#aqBxGo'); await pg.waitForTimeout(3000);
const rows = await pg.$$('#aqBxList .aq-bx'); check('batch create adds 3 boxes (4 total)', rows.length === 4, String(rows.length));
check('numbers continue B-02…B-04', /B-02/.test(await pg.textContent('#aqBxList')) && /B-04/.test(await pg.textContent('#aqBxList')));
check('new boxes are pre-selected for printing', /3개/.test(await pg.textContent('#aqBxPrintT')));
await pg.fill('#aqBxQ', '랜턴'); await pg.waitForTimeout(200);
const hits = await pg.$$('#aqBxList .aq-bx'); check('search by item name finds the right box', hits.length === 1 && (await pg.textContent('#aqBxList')).includes('B-01'));
await pg.fill('#aqBxQ', '다용도실'); await pg.waitForTimeout(200);
check('search by location', (await pg.$$('#aqBxList .aq-bx')).length === 3);
await pg.fill('#aqBxQ', ''); await pg.click('#aqBxPrint'); await pg.waitForTimeout(400);
const lab = await pg.evaluate(async () => { const imgs = [...document.querySelectorAll('#labelSheet .lbl-card img')]; let ok = 0;
  for (const im of imgs) { await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const q = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (q && /\/a\/[a-z2-9]{10}$/.test(q.data)) ok++; }
  return { n: imgs.length, ok, printed: window.__printed, nos: [...document.querySelectorAll('#labelSheet .no')].map((x) => x.textContent) }; });
check('label sheet has the 3 selected boxes and every QR scans', lab.n === 3 && lab.ok === 3, JSON.stringify(lab));
check('print dialog requested', lab.printed === 1);
// index kept in sync on delete
check('search index file exists for the box', [...blobs.keys()].some((k) => k.startsWith('aq/' + id + '/x-')));
const sw2 = await pg.evaluate(() => document.documentElement.scrollWidth); check('builder fits 1280px', sw2 <= 1280);
if (process.env.SHOT_DIR) { await pg.screenshot({ path: process.env.SHOT_DIR + '/box-builder.png' }); await op.screenshot({ path: process.env.SHOT_DIR + '/box-owner.png' }); }
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
