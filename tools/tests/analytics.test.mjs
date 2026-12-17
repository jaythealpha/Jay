// Vercel Web Analytics wiring: studio tabs become separate pages, customer pages are counted but the builder's
// preview frames are not, and hashes / extra query (event config, owner keys) are never sent.
// The real /_vercel/insights/script.js only exists on Vercel, so a small stand-in replays the same queue
// commands (beforeSend, pageview, auto pageview on load and pushState). Run: node tools/tests/analytics.test.mjs
import { chromium } from 'playwright-core'; import { serve, findChrome, enc, check, done } from './_lib.mjs';
const srv = await serve(8099); const B = 'http://127.0.0.1:8099';
const br = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox'] });
const FAKE = `(function(){ var bs=null, sent=window.__sent=[];
  function send(ev){ if(bs) ev=bs(ev); if(ev) sent.push(ev); }
  function run(a){ var c=a[0]; if(c==="beforeSend") bs=a[1]; else if(c==="pageview") send({type:"pageview",url:location.origin+((a[1]&&a[1].path)||location.pathname)}); else if(c==="event") send({type:"event",url:location.href}); }
  (window.vaq||[]).forEach(run); window.va=function(){ run(arguments); };
  send({type:"pageview",url:location.href});
  var ps=history.pushState; history.pushState=function(){ ps.apply(this,arguments); send({type:"pageview",url:location.href}); }; })();`;
const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.route('**/_vercel/insights/script.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE }));
await ctx.route('**/api/**', (r) => r.fulfill({ status: 204, body: '' }));
await ctx.addInitScript(() => { try { localStorage.setItem('aqr_onboarded_v1', '1'); } catch (e) {} });
const errs = []; const page = async (u, wait = 1200) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(B + u); await p.waitForTimeout(wait); return p; };
const urls = (p) => p.evaluate(() => (window.__sent || []).filter((e) => e.type === 'pageview').map((e) => e.url.replace(location.origin, '')));

// studio
const st = await page('/qr-studio.html?lang=en');
check('studio first view counted once, no query', JSON.stringify(await urls(st)) === '["/"]', JSON.stringify(await urls(st)));
await st.click('[data-view="ar"]'); await st.waitForTimeout(300);
await st.click('[data-view="action"]'); await st.waitForTimeout(300);
await st.click('[data-view="gallery"]'); await st.waitForTimeout(300);
const su = await urls(st);
check('each tab is its own page, counted once', JSON.stringify(su.slice(1)) === '["/ar","/action","/"]', JSON.stringify(su));
check('no hash or query ever sent from the studio', su.every((u) => !/[#?]/.test(u)));
const root = await page('/index.html#ar');
check('opening a tab link directly counts that tab', (await urls(root)).includes('/ar'), JSON.stringify(await urls(root)));

// customer pages
const ev = await page('/event.html?lang=ko#c=' + enc({ k: 'coupon', t: '쿠폰', rx: '음료' }), 900);
check('event page counted, without the #c= config', JSON.stringify(await urls(ev)) === '["/event.html"]', JSON.stringify(await urls(ev)));
const ev2 = await page('/event.html?e=abc12345&lang=ko', 900);
check('saved event keeps only ?e=<id>', JSON.stringify(await urls(ev2)) === '["/event.html?e=abc12345"]', JSON.stringify(await urls(ev2)));
const pv = await page('/event.html?pv=1&demo=1&lang=ko#c=' + enc({ k: 'coupon', t: 'x' }), 900);
check('builder preview frame is not counted', await pv.evaluate(() => !document.querySelector('script[src*="_vercel/insights"]') && !window.__sent));
const ac = await page('/action.html?i=abcdefgh23&lang=ko#k=SECRETOWNERKEY', 900);
const au = await urls(ac);
check('action page counted without the owner key', au.length === 1 && au[0] === '/action.html' && !JSON.stringify(await ac.evaluate(() => window.__sent)).includes('SECRET'), JSON.stringify(au));
const ap = await page('/action.html?i=abcdefgh23&preview=1', 900);
check('action preview frame is not counted', await ap.evaluate(() => !window.__sent));
check('no page errors', !errs.length, errs.join(' | '));
await br.close(); srv.close(); done();
