// Every gallery preset must scan (AGENTS.md rule 4). Thumbnails are decoded with jsQR; a thumbnail that
// does not decode is opened in the studio and the full 1024px preview must decode instead.
// Run: node tools/tests/gallery-scan.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, check, done } from './_lib.mjs';
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 900 } });
await pg.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
const open = async (cat) => { await pg.goto(B + '/qr-studio.html?lang=ko'); await pg.waitForTimeout(900); await pg.click('[data-cat="' + cat + '"]'); await pg.waitForTimeout(2500); };
const cats = (await (async () => { await open('standard'); return pg.$$eval('[data-cat]', (bs) => bs.map((b) => b.dataset.cat)); })())
  .filter((c) => !['poster', 'motion', 'myqr'].includes(c));   // poster/motion have their own pages, myqr is user data
let total = 0;
for (const cat of cats) {
  await open(cat);
  const r = await pg.evaluate(() => [...document.querySelectorAll('#galGrid .gal-card')].map((card, i) => {
    const cv = card.querySelector('canvas'), g = cv.getContext('2d'), d = g.getImageData(0, 0, cv.width, cv.height);
    const q = jsQR(d.data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' });
    return { i, name: card.querySelector('.name').textContent, ok: !!(q && q.data) };
  }));
  total += r.length; const bad = [];
  for (const it of r.filter((x) => !x.ok)) {   // thumbnails are tiny and tightly cropped: check the real render
    await open(cat); await pg.click(`#galGrid .gal-card:nth-child(${it.i + 1})`); await pg.waitForTimeout(1200);
    const full = await pg.evaluate(() => { const c = document.getElementById('preview'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height);
      const q = jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' }); return !!(q && q.data); });
    if (!full) bad.push(it.name);
  }
  check(`gallery "${cat}": all ${r.length} presets scan`, r.length > 0 && !bad.length, bad.join(' | '));
}
check('presets checked', total > 100, String(total));
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
