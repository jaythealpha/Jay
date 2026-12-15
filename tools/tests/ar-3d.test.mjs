// AR runtime parts that depend on browser features: model-viewer 4.x sheet (GLB fixture) and the native
// BarcodeDetector path (faked here, since desktop Linux Chromium has none). Run: node tools/tests/ar-3d.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, enc, check, done } from './_lib.mjs';
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];

// ---- 3D sheet: model-viewer 4.4 loads the GLB, AR attributes set, no auto-rotate on AR viewers ----
{ const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await ctx.route('**/api/ar-asset**', (r) => r.fulfill({ status: 204, body: '' }));
  await pg.goto(B + '/event.html?lang=ko#c=' + enc({ k: 'image', t: '큐브', c: '0f766e', gl: B + '/tools/tests/fixtures/cube.glb' }));
  await pg.waitForTimeout(500); await pg.click('#noCam');
  const r = await pg.waitForFunction(() => { const m = document.querySelector('#panel model-viewer'); return m && m.loaded ? m : null; }, null, { timeout: 20000 }).then(() => true).catch(() => false);
  check('model-viewer sheet loads the GLB', r);
  const a = await pg.evaluate(() => { const m = document.querySelector('#panel model-viewer'); return { ar: m.hasAttribute('ar'), modes: m.getAttribute('ar-modes'), rot: m.hasAttribute('auto-rotate'), tm: m.getAttribute('tone-mapping'), usdz: m.getAttribute('ar-usdz-max-texture-size'), vis: m.modelIsVisible }; });
  check('AR viewer: modes, no auto-rotate, aces tone mapping, USDZ texture cap', a.ar && /quick-look/.test(a.modes) && !a.rot && a.tm === 'aces' && a.usdz === '1024', JSON.stringify(a));
  await ctx.close(); }

// ---- native BarcodeDetector: used when it supports qr_code; jsQR is then never downloaded ----
{ const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await ctx.route('**/api/ar-asset**', (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.addInitScript(() => {
    window.__bd = 0;
    window.BarcodeDetector = class { static getSupportedFormats() { return Promise.resolve(['qr_code', 'ean_13']); }
      detect() { window.__bd++; return Promise.resolve([{ rawValue: 'x', cornerPoints: [{ x: 120, y: 140 }, { x: 330, y: 150 }, { x: 320, y: 360 }, { x: 110, y: 350 }] }]); } };
    navigator.mediaDevices.getUserMedia = () => { const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d');
      setInterval(() => { g.fillStyle = '#888'; g.fillRect(0, 0, 640, 480); }, 50); return Promise.resolve(c.captureStream(20)); };
  });
  await pg.goto(B + '/event.html?lang=ko#c=' + enc({ k: 'coupon', t: '쿠폰', c: 'ff4d8d', rx: '음료 1잔' }));
  await pg.waitForTimeout(500); await pg.click('#go'); await pg.waitForTimeout(3500);
  const st = await pg.evaluate(() => ({ calls: window.__bd, jsqr: !!window.jsQR || !!document.getElementById('jsqrJs'), hint: document.getElementById('cHint').textContent }));
  check('native detector drives the scan', st.calls > 3, JSON.stringify(st));
  check('jsQR not downloaded when the native detector works', !st.jsqr);
  check('QR found → reveal', st.hint.length > 0 && (await pg.isVisible('#panel')), st.hint);
  await ctx.close(); }

// ---- detector without qr_code support → jsQR fallback ----
{ const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await ctx.addInitScript(() => { window.BarcodeDetector = class { static getSupportedFormats() { return Promise.resolve(['ean_13']); } detect() { return Promise.resolve([]); } };
    navigator.mediaDevices.getUserMedia = () => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(0, 0, 64, 48); return Promise.resolve(c.captureStream(5)); }; });
  await pg.goto(B + '/event.html?lang=ko#c=' + enc({ k: 'coupon', t: '쿠폰' })); await pg.waitForTimeout(400); await pg.click('#go'); await pg.waitForTimeout(1500);
  check('no qr_code support → jsQR is loaded', await pg.evaluate(() => !!document.getElementById('jsqrJs')));
  await ctx.close(); }

// ---- return visit: camera permission already granted → starts without the tap; builder preview never auto-starts ----
{ const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); await ctx.grantPermissions(['camera'], { origin: B });
  await ctx.route('**/api/ar-asset**', (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.addInitScript(() => { window.__gum = 0; navigator.mediaDevices.getUserMedia = () => { window.__gum++; const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(0, 0, 64, 48); return Promise.resolve(c.captureStream(5)); }; });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(B + '/event.html?lang=ko#c=' + enc({ k: 'coupon', t: '쿠폰' })); await pg.waitForTimeout(2200);
  check('granted camera → auto start (no tap)', await pg.evaluate(() => window.__gum > 0 && document.getElementById('cam').classList.contains('on')));
  check('QR decoder warmed up on the landing', await pg.evaluate(() => !!document.getElementById('jsqrJs')));
  const pv = await ctx.newPage(); await pv.goto(B + '/event.html?pv=1&lang=ko#c=' + enc({ k: 'coupon', t: '쿠폰' })); await pv.waitForTimeout(2000);
  check('builder preview does not auto-start the camera', await pv.evaluate(() => window.__gum === 0));
  await ctx.close(); }
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
