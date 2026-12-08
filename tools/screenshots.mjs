// Renders the README screenshots (docs/*.png) and the link preview (og.png):  node tools/screenshots.mjs
// The game is seeded, so the same pictures come out every time.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let body;
  try { body = await readFile(join(root, path === '/' ? 'index.html' : path)); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' });
  res.end(body);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const SEED = 2024;
const browser = await pw.chromium.launch();
await mkdir(join(root, 'docs'), { recursive: true });

// With reduced motion the page skips its sheet and stamp animations, and settle() waits out anything still running,
// so no picture catches something halfway (the ledger's stamp was caught half faded).
async function open(viewport, deviceScaleFactor) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: true, serviceWorkers: 'block', colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

const settle = page => page.evaluate(() => Promise.race([
  Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))),
  new Promise(r => setTimeout(r, 3000)),
]));

// Plays the seeded run up to a moment worth a picture, through the game's own functions.
const setup = (page, until) => page.evaluate(async ({ seed, until }) => {
  const A = window.__asis, S = A.S;
  const M = await import('./js/model.js');
  // An Easier run, the one a new player is pointed to, with its guided first flip.
  const G = S.newGame(seed, { mode: 'easy' });
  A.G = G;
  // The listing whose numbers look best, the way a careful player would pick. The town is shown as a new player sees
  // it, before any plan; the plan goes on that listing after.
  let l = null, best = -Infinity, plan = null;
  for (const x of G.listings) {
    const bp = M.bestPlan(x.house, x.house.levels, G.market);
    const p = S.projections(G, x.house, x.house.levels, bp, 'gc', x.asking * 0.96, 'hard');
    if (S.offerTerms(G, x, x.asking, 'hard', 'general').ok && p.profit > best) { best = p.profit; l = x; plan = bp; }
  }
  A.ui.area = null; A.ui.offer = null;
  if (until === 'town') { A.ui.screen = 'town'; return A.commit(); }
  l.draft = { plan, contractor: 'gc' };
  if (until === 'sheet') { Object.assign(A.ui, { screen: 'plan', listing: l.id, area: 'kitchen', tab: 'inside' }); l.draft.plan.kitchen = 2; return A.commit(); }
  let r = S.makeOffer(G, l.id, Math.round(l.asking * 0.97 / 500) * 500, 'hard', 'general');
  if (r.status === 'countered') S.takeCounter(G, l.id);
  if (G.deal.pending) S.inspectionChoice(G, 'proceed');
  S.startWork(G);
  Object.assign(A.ui, { screen: 'deal', listing: null, tab: 'inside' });
  const stopAt = until === 'job' ? 7 : 999;
  for (let i = 0; i < 300 && G.deal.phase !== 'closed'; i++) {
    const d = G.deal;
    if (d.phase === 'reno' && G.week - d.renoStart >= stopAt && !d.pending) break;
    if (d.pending) { S.resolve(G, { issue: 'fix', sloppy: 'redo', walkoff: 'gc', done: 'ok', offer: 'accept', final: 'accept', buyerInspection: 'credit', fha: 'fix', appraisal: 'match', news: 'ok', crisis: 'borrow', wholesale: 'keep' }[d.pending.kind] || 'ok'); continue; }
    if (d.phase === 'ready') { S.listHouse(G, S.agentRange(G, d).mid, true); continue; }
    if (d.phase === 'listed' && d.sale.weeks && d.sale.weeks % 4 === 0 && d.sale.cut !== d.sale.weeks) { d.sale.cut = d.sale.weeks; S.listHouse(G, Math.round(d.sale.price * 0.97 / 1000) * 1000); }
    S.tick(G);
  }
  A.commit();
}, { seed: SEED, until });

// Phone screenshots for the README.
{
  const page = await open({ width: 390, height: 844 }, 2);
  for (const [name, until, scroll] of [['town', 'town', 0], ['plan', 'sheet', 0], ['job', 'job', 0], ['ledger', 'ledger', 0]]) {
    await setup(page, until);
    await page.waitForTimeout(300);
    await page.evaluate(y => scrollTo(0, y), scroll);
    await settle(page);
    await page.screenshot({ path: join(root, `docs/phone-${name}.png`) });
  }
  await page.context().close();
}

// Link preview, 1200 x 630: the name and a line on the left, a house before and after on the right.
{
  const page = await open({ width: 1200, height: 630 }, 1);
  const art = await page.evaluate(async () => {
    const { exterior } = await import('./js/art.js');
    const h = { id: 5, style: 'bungalow', stories: 1, address: '23 Coal Row', colors: { siding: '#9fb3a6', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
    const lv = n => ({ kitchen: n, baths: n, floors: n, paint: n, curb: n, roof: n, hvac: n, electric: n, plumbing: n, foundation: n });
    return [exterior(h, lv(1)), exterior(h, lv(4), { phase: 'sold' })];
  });
  const font = async f => `data:font/woff2;base64,${(await readFile(join(root, 'fonts', f))).toString('base64')}`;
  await page.setContent(`<!doctype html><style>
    @font-face { font-family: B; src: url(${await font('bricolage.woff2')}); font-weight: 200 800; }
    @font-face { font-family: P; src: url(${await font('public-sans.woff2')}); font-weight: 100 900; }
    body { margin: 0; width: 1200px; height: 630px; background: #f3eee4; display: grid; grid-template-columns: 430px 1fr; align-items: center; font-family: P; color: #23211e; overflow: hidden; }
    .l { padding: 0 0 0 72px; }
    h1 { font: 800 150px/0.9 B; letter-spacing: -6px; margin: 0; }
    p { font-size: 30px; line-height: 1.3; margin: 22px 0 0; color: #4d473f; }
    .r { position: relative; margin-right: 56px; border-radius: 22px; overflow: hidden; box-shadow: 0 10px 40px rgba(60,45,20,.18); height: 452px; }
    .r svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .r > div:not(.line) { position: absolute; inset: 0; }
    .b { clip-path: inset(0 52% 0 0); }
    .line { position: absolute; top: 0; bottom: 0; left: 48%; width: 5px; margin-left: -2.5px; background: #fff; }
    .tag { position: absolute; top: 18px; padding: 4px 14px; border-radius: 8px; background: rgba(25,22,18,.75); color: #fff; font: 700 22px P; }
    .stamp { position: absolute; right: 30px; bottom: 34px; transform: rotate(-6deg); border: 5px solid #2c7a4b; color: #2c7a4b; background: rgba(255,253,248,.92); border-radius: 10px; padding: 6px 18px; font: 800 34px B; letter-spacing: 3px; text-transform: uppercase; }
    .stamp small { display: block; font: 800 22px B; letter-spacing: 0; text-transform: none; }
  </style>
  <div class="l"><h1>As-Is</h1><p>Buy it, fix it, sell it, and see what's left.</p></div>
  <div class="r"><div>${art[1]}</div><div class="b">${art[0]}</div><div class="line"></div>
    <span class="tag" style="left:18px">Bought</span><span class="tag" style="right:18px">Sold</span>
    <span class="stamp">Flipped<small>+$38,400</small></span></div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(root, 'og.png') });
  await page.context().close();
}

await browser.close();
server.close();
console.log('screenshots written');
