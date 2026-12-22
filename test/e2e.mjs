// Uses the app in Chromium through the real page:  node test/e2e.mjs  (needs Playwright)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
// The server answers the way GitHub Pages does: a browser may keep each file for ten minutes, and asks again by its
// ETag. `net` is the connection: 'up', 'down' (the server drops every connection), 'stalled' (a train, a captive
// wifi: it takes each request and holds on to it), 'files stalled' (it answers for a page, then holds on to the files
// the page loads) or 'scripts stalled' (it holds on to the scripts only). With `release` set it serves the next
// release (see the end); with `release` 'files', a next release that changes the css and js but not index.html.
let net = 'up', release = false;
const held = [];
const server = createServer((req, res) => {
  lastAsked = Date.now();
  const path = new URL(req.url, 'http://x').pathname;
  if (net === 'down') { req.socket.destroy(); return; }
  if (net === 'stalled' || (net === 'files stalled' && !/(\/|\.html)$/.test(path)) || (net === 'scripts stalled' && path.endsWith('.js'))) {
    held.push([req, res]);
    return;
  }
  serve(req, res);
}).listen(0);
async function serve(req, res) {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  let body;
  try { body = await readFile(join(root, path)); } catch { res.writeHead(404); res.end(); return; }
  if (release && path === '/sw.js') body = Buffer.from(String(body).replace(/const FILES = '[0-9a-f]*'/, "const FILES = 'next'"));
  else if (release && /\.(css|js)$/.test(path)) body = Buffer.concat([body, Buffer.from('\n/* the next release */\n')]);
  if (release === true && path === '/index.html') body = Buffer.concat([body, Buffer.from('<!-- the next release -->\n')]);
  const etag = `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`;
  const head = { etag, 'cache-control': 'max-age=600', 'content-type': TYPES[extname(path)] || 'text/html' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); res.end(); return; }
  res.writeHead(200, head);
  res.end(body);
}
const base = `http://localhost:${server.address().port}/`;
// The connection comes back: the held requests are answered (as things are now, before `release` next changes).
let lastAsked = 0;
const unstall = async () => {
  net = 'up';
  await Promise.all(held.splice(0).map(([req, res]) => serve(req, res)));
  for (const end = Date.now() + 10000; Date.now() - lastAsked < 500 && Date.now() < end;) await new Promise(r => setTimeout(r, 100));
};
// Marks the open sheet, so stillOpen() can tell whether a tap kept it (the same element, no slide-in running, scrolled
// where it was) or rebuilt it.
const markSheet = () => page.evaluate(() => { const s = document.querySelector('.sheet'); s.dataset.mark = 'kept'; return s.scrollTop; });
const stillOpen = () => page.evaluate(() => {
  const s = document.querySelector('.sheet');
  return { kept: s?.dataset.mark === 'kept', top: s?.scrollTop, sliding: !!s?.getAnimations().some(a => a.animationName === 'rise' && a.playState === 'running') };
});
// Waits for ok() to come true, for up to ms, or fails saying what didn't happen.
const until = async (ok, ms, what) => {
  for (const end = Date.now() + ms; !(await ok());) { assert.ok(Date.now() < end, what); await new Promise(r => setTimeout(r, 100)); }
};

const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', e => problems.push(e.message));
page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
page.on('requestfailed', r => problems.push('failed: ' + r.url()));
page.on('request', r => { if (!r.url().startsWith(base)) problems.push('left the site: ' + r.url()); });

await page.goto(base);
await page.evaluate(() => document.fonts.ready);


// A run starts on the title screen. Every run of this test plays the same town and the same house (the game is
// deterministic from its seed), so a step that depends on what turns up behaves the same each time.
const SEED = 20261206;
// A finger on a before/after picture, through the browser's own touch handling (so an up-or-down swipe scrolls): it
// lands at fx across, moves dx, dy in steps, and lifts. Returns where the divider is, in percent.
const cdp = await ctx.newCDPSession(page);
async function touchSwipe(sel, fx, dx, dy, steps = 8) {
  const r = await page.$eval(sel, e => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  const x = r.x + r.w * fx, y = r.y + r.h * 0.6;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / steps, y: y + dy * i / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(250);
  return Math.round(parseFloat(await page.$eval(sel, e => e.style.getPropertyValue('--p'))));
}
assert.ok(await page.isVisible('text=Buy it, fix it, sell it'), 'no title screen');
await page.click('[data-act="new"]');
// Start a run asks how hard, on one screen with three plain choices; with no past runs, Easier is where to start.
assert.equal((await page.$$('[data-act="start-run"]')).length, 3, 'Start a run didn\'t ask how hard');
assert.ok(await page.isVisible('[data-mode="easy"] >> text=Start here'), 'Easier isn\'t marked as the place to start');
await page.click('[data-act="start-run"][data-mode="standard"]');
assert.deepEqual(await page.evaluate(() => [window.__asis.G.mode, window.__asis.G.cash, window.__asis.ui.screen]), ['standard', 110000, 'town'], 'choosing As-Is didn\'t start an As-Is run');
// As-Is offers the guided first flip; taken, reading a neighborhood's sales is its first step, and dismissed it stays gone.
assert.ok(await page.isVisible('.coach >> text=First flip? Get it step by step.'), 'As-Is didn\'t offer the steps');
await page.tap('.coach [data-act="coach-on"]');
assert.ok(await page.isVisible('.coach >> text=1 of 7'), 'Show me didn\'t start the steps');
await page.tap('.hood [data-act="hood"]');
assert.ok(await page.isVisible('.coach >> text=2 of 7'), 'reading a neighborhood\'s sales didn\'t move the steps on');
await page.tap('.coach [data-act="coach-off"]');
assert.ok(!await page.$('.coach') && await page.evaluate(() => JSON.parse(localStorage.getItem('as-is.v1')).coach) === 'off', 'dismissing the steps didn\'t stick');
await page.tap('.hood [data-act="hood"]');
await page.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed); A.commit(); }, SEED);
assert.ok((await page.$$('.card')).length >= 5, 'no listings');
// On a phone, the first house for sale is on the first screen, under a line that says what to do first.
assert.ok(await page.evaluate(() => document.querySelector('.card').getBoundingClientRect().bottom < 0.6 * innerHeight), 'the first house for sale is not on the first screen');
assert.ok(await page.isVisible('.first-run'), 'no line on what to do first');
// Each card's picture is 4:3 whatever the card's height, so it keeps the whole house (at least 333 of its 400 units).
for (const [w, h] of [[390, 844], [320, 568]]) {
  await page.setViewportSize({ width: w, height: h });
  const ratios = await page.$$eval('.card .thumb', ts => ts.map(t => { const b = t.getBoundingClientRect(); return b.width / b.height; }));
  assert.ok(ratios.every(r => Math.abs(r - 4 / 3) < 0.03), `at ${w} px the listing pictures aren't 4:3: ${ratios.map(r => r.toFixed(2))}`);
}
await page.setViewportSize({ width: 390, height: 844 });

// Fix 1 and 2 for edge swipes: no sideways overscroll, and the slider's grab area clear of the screen's sides.
assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorX), 'none');

// A listing shows the house, inside and out, with every area tappable. Its plan's figure and Make an offer are on the
// first screen, in the bar pinned to its foot, and so on its plan.
await page.click('.card');
const offerOnScreen = () => page.evaluate(() => { scrollTo(0, 0); const r = document.querySelector('main [data-act="offer"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
assert.ok(await offerOnScreen(), 'Make an offer is off the first screen of a listing');
assert.ok((await page.$$('svg.art g.hot')).length >= 9, 'the cutaway should have a tappable region for each area');
await page.click('.seg [data-tab="outside"]');
assert.ok((await page.$$('svg.art g.hot')).length >= 2, 'the outside should have the roof and the yard');
await page.click('.seg [data-tab="inside"]');
// Everything you tap is at least 44 px each way on a 390 px phone: the menu button, the tabs, Back, Outside/Inside,
// and the condition rows.
const tooSmall = sels => page.evaluate(sels => sels.flatMap(sel => [...document.querySelectorAll(sel)].map(e => { const r = e.getBoundingClientRect(); return [sel, Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w && (w < 44 || h < 44))), sels);
assert.deepEqual(await tooSmall(['.brand', '.tabs button', '.back', '.seg button', '.cond-row']), [], 'controls under 44 px on a listing');
// And every tap area in the drawing holds a 44 px square a thumb can hit, counting only what's on top where they meet,
// outside and inside, for every house style: a bounding box can be big while what's in it is a sliver (a roof narrows
// to nothing at the eaves, and a ranch's roof is low). Each style's drawing is put where the listing's is, at its
// size on the page, and every point in it is asked what a tap there lands on.
{
  const kinds = [['ranch', 'maple'], ['ranch', 'maple', ['Carport, no garage']], ['ranch', 'ridgeline'], ['colonial', 'brookfield'], ['colonial', 'brookfield', ['Three-car garage']], ['colonial', 'ridgeline'], ['bungalow', 'railside'], ['bungalow', 'railside', ['Detached garage']], ['cape', 'railside']];
  const thin = [];
  for (const view of ['exterior', 'cutaway']) for (const [style, hood, fs = []] of kinds) {
    const best = await page.evaluate(async ([view, style, hood, fs]) => {
      const A = window.__asis, art = await import('./js/art.js');
      const l = A.G.listings.find(x => x.id === A.ui.listing), h = { ...l.house, style, hood, stories: style === 'colonial' ? 2 : style === 'cape' ? 1.5 : 1, features: fs.map(x => [x, 0]) };
      document.querySelector('main .art-wrap svg.art').outerHTML = art[view](h, Object.fromEntries(A.AREA_IDS.map(a => [a, 2])), { tappable: true });
      const svg = document.querySelector('main .art-wrap svg.art');
      svg.scrollIntoView({ block: 'center' });
      const r = svg.getBoundingClientRect(), W = Math.floor(r.width), H = Math.floor(r.height), best = {};
      let prev = new Array(W).fill(0), above = new Array(W).fill(null);
      for (let y = 0; y < H; y++) {
        const cur = new Array(W).fill(0), top = new Array(W);
        for (let x = 0; x < W; x++) {
          const g = document.elementFromPoint(r.left + x + 0.5, r.top + y + 0.5)?.closest('g.hot'), on = g && svg.contains(g) ? g.dataset.area : null;
          top[x] = on;
          cur[x] = !on ? 0 : x && on === top[x - 1] && on === above[x] && on === above[x - 1] ? 1 + Math.min(prev[x], cur[x - 1], prev[x - 1]) : 1;
          if (on) best[on] = Math.max(best[on] || 0, cur[x]);
        }
        prev = cur; above = top;
      }
      return best;
    }, [view, style, hood, fs]);
    assert.ok(best.roof && (view === 'cutaway' || best.curb), `${view}, ${style}: a tap area is missing`);
    for (const [area, side] of Object.entries(best)) if (side < 44) thin.push(`${view} ${style} in ${hood}${fs.length ? `, ${fs}` : ''}: ${area} ${side} px`);
  }
  assert.deepEqual(thin, [], 'tap areas in the drawing that hold less than a 44 px square on a phone');
  // The listing's own drawing back.
  await page.evaluate(() => { document.getElementById('main').dataset.keys = ''; window.__asis.render(); scrollTo(0, 0); });
}

// On the listing itself, tapping a room opens its sheet with the tiers to choose from.
await page.click('svg.art g.hot[data-area="kitchen"]');
assert.ok((await page.$$('.sheet .tier')).length === 4, 'tapping a room on a listing should open its choices');
assert.deepEqual(await tooSmall(['.sheet .x', '.sheet .ba-knob']), [], 'controls under 44 px on an area sheet');
await page.click('.sheet .btn.primary');

// Plan the kitchen: the sheet shows a before/after slider once a tier is picked, and the plan's numbers update.
await page.click('[data-act="plan"]');
assert.ok(await offerOnScreen(), 'Make an offer is off the first screen of a listing\'s plan');
await page.click('.row[data-area="kitchen"]');
await page.click('.tier[data-t="1"]');
const ba = await page.$('.sheet [data-ba]');
assert.ok(ba, 'no before/after slider');
assert.equal(await ba.evaluate(el => getComputedStyle(el).touchAction), 'pan-y pinch-zoom');
const box = await ba.boundingBox();
assert.ok(box.x >= 24 && box.x + box.width <= 390 - 24, `the slider's grab area reaches within 24 px of the side (${box.x}, ${box.x + box.width})`);
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
assert.ok(Math.abs(parseFloat(await ba.evaluate(el => el.style.getPropertyValue('--p'))) - 80) < 2, 'the slider did not follow the tap');
// A thumb that scrolls the sheet from on top of the picture leaves the divider (and where the sheet keeps it) alone.
assert.equal(await touchSwipe('.sheet [data-ba]', 0.3, 0, -160), 80, 'scrolling the sheet with a thumb on the picture moved the divider');
assert.equal(await page.evaluate(() => window.__asis.ui.split), 80, 'scrolling the sheet with a thumb on the picture changed where the sheet keeps the divider');
// Choosing another tier changes the sheet in place: it doesn't slide in again or jump back to the top.
for (const t of [2, 1]) {
  const top = await markSheet();
  await page.tap(`.sheet .tier[data-t="${t}"]`);
  await page.waitForTimeout(60);
  const now = await stillOpen();
  assert.ok(now.kept && !now.sliding && now.top === top, `a tier tap rebuilt the sheet (${JSON.stringify(now)}, was at ${top})`);
}
// ...and the slider stays where it was put.
assert.ok(Math.abs(parseFloat(await page.$eval('.sheet [data-ba]', el => el.style.getPropertyValue('--p'))) - 80) < 2, 'a tier tap moved the slider back');
await page.click('.sheet .btn.primary');
// On a system's sheet the slider starts through the middle of the equipment (the furnace is at the far left of the
// basement), so the old one shows on one side and the new one on the other.
await page.click('.row[data-area="hvac"]');
await page.tap('.sheet .tier:not([disabled]):not(.on)');
assert.equal(await page.$eval('.sheet [data-ba]', el => el.style.getPropertyValue('--p')), '14%', 'the heating sheet\'s slider should start through the furnace');
await page.tap('.sheet .tier[data-t="0"]');
await page.click('.sheet .btn.primary');
assert.ok(await page.isVisible('.row[data-area="kitchen"] >> text=Refresh'), 'the plan did not take the kitchen tier');

// Offer well over asking with hard money: it's accepted (or countered and taken), and the house is yours.
await page.click('.actions [data-act="offer"]');
assert.deepEqual(await tooSmall(['.sheet .x', '.sheet .chips button', '.sheet .stepper button']), [], 'controls under 44 px on the offer sheet');
// Scrolled down to the inspection choices, a tap on one keeps the sheet still.
await page.$eval('.sheet', s => { s.scrollTop = s.scrollHeight; });
await page.locator('.sheet [data-act="insp"][data-i="full"]').scrollIntoViewIfNeeded();
const offerTop = await markSheet();
assert.ok(offerTop > 50, `the offer sheet should scroll on a phone (scrollTop ${offerTop})`);
await page.tap('.sheet [data-act="insp"][data-i="full"]');
await page.waitForTimeout(60);
const offerNow = await stillOpen();
assert.ok(offerNow.kept && !offerNow.sliding && offerNow.top === offerTop, `tapping an inspection choice rebuilt the offer sheet (${JSON.stringify(offerNow)}, was at ${offerTop})`);
assert.equal(await page.evaluate(() => window.__asis.ui.offer.inspection), 'full');
// Type an amount, then one tap on +1K adds a thousand to what was typed, and one tap on Send sends it: the tap that
// leaves the field isn't swallowed. (Well over asking with the inspection waived, so the seller takes it.)
const typedOffer = await page.evaluate(() => { const { ui, G } = window.__asis; const l = G.listings.find(x => x.id === ui.listing); return Math.round(l.asking * 1.12 / 500) * 500; });
await page.tap('.sheet [data-act="insp"][data-i="none"]');
await page.fill('[data-input="amount"]', String(typedOffer - 1000));
assert.equal(await page.$eval('.sheet [data-live="pct"]', e => e.textContent), await page.evaluate(a => `${Math.round(a / window.__asis.G.listings.find(x => x.id === window.__asis.ui.listing).asking * 100)}% of asking`, typedOffer - 1000), 'the percentage did not follow the typing');
await page.tap('.sheet [data-act="amt"][data-d="1000"]');
assert.equal(await page.evaluate(() => window.__asis.ui.offer.amount), typedOffer, 'the first tap on +1K after typing did not add a thousand');
await page.fill('[data-input="amount"]', typedOffer.toLocaleString('en-US'));
await page.tap('[data-act="send-offer"]');
assert.ok(await page.evaluate(() => !!window.__asis.G.deal || window.__asis.ui.offer?.result), 'typing an amount and tapping Send once sent nothing');
if (await page.$('[data-act="take-counter"]')) await page.click('[data-act="take-counter"]');
assert.ok(await page.evaluate(() => !!window.__asis.G.deal?.owned), 'the offer did not buy the house');
// With the inspection waived it closes at once, and says so.
assert.match(await page.$eval('#toast', t => t.textContent), /^Accepted at \$[\d,]+ and closed\. You own it\.$/);
// The top bar says the cash and what's owed side by side, and to whom. On a phone, only that line (and the goal under
// it) stays pinned: scrolled down, the tabs and the line on who it's owed to have gone up with the page. On a computer
// the whole bar stays.
assert.match(await page.$eval('.pin .owe', e => e.textContent), /^Owe\$\d+K$/);
assert.match(await page.$eval('.owing', e => e.textContent), /^Hard money \$\d+K on /);
const pinned = () => page.evaluate(() => { scrollTo(0, 500); const r = s => document.querySelector(s).getBoundingClientRect(); return { pin: Math.round(r('.pin').top), pinH: Math.round(r('.pin').height), tabs: Math.round(r('.tabs').bottom) }; });
let pin = await pinned();
assert.ok(pin.pin === 0 && pin.pinH <= 64 && pin.tabs <= 0, `on a phone the cash line should stay and the tabs go: ${JSON.stringify(pin)}`);
await page.setViewportSize({ width: 1280, height: 800 });
pin = await pinned();
assert.ok(pin.pin === 0 && pin.tabs > pin.pinH, `on a computer the tabs should stay: ${JSON.stringify(pin)}`);
await page.setViewportSize({ width: 390, height: 844 });
await page.evaluate(() => scrollTo(0, 0));

// Once it's yours, the plan is still open: a row opens the sheet with its tiers, and a choice shows in the list.
await page.click('.row[data-area="baths"]');
assert.ok((await page.$$('.sheet .tier:not([disabled])')).length >= 2, 'no tier choices on your own house before work starts');
await page.click('.sheet .tier:not([disabled]):not(.on)');
await page.click('.sheet .btn.primary');
assert.ok(await page.isVisible('.row[data-area="baths"] >> text=/Refresh|Update|High-end/'), 'the tier chosen on your own house did not take');
// The same from the dollhouse: tapping a room opens its sheet with choices.
await page.click('svg.art g.hot[data-area="paint"]');
assert.ok((await page.$$('.sheet .tier')).length === 4, 'tapping a room in the cutaway should open its choices');
await page.click('.sheet .btn.primary');

// Build it, sell it, and get a ledger whose lines add up to the cash that moved. (A failing system is repaired, so the
// house can be rented out: a tenant needs heat, plumbing, a roof and wiring.)
await page.evaluate(() => { const { G, S } = window.__asis; for (const a of ['hvac', 'plumbing', 'roof', 'electric']) if (G.deal.levels[a] < 2) S.setTier(G, G.deal, a, 1); window.__asis.commit(); });
await page.click('[data-act="start"]');
// On the job site the week clock is on the screen without scrolling, and stays there down to the notes.
const clockInView = () => page.evaluate(() => { const r = document.querySelector('[data-act="run"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
await page.evaluate(() => scrollTo(0, 0));
assert.ok(await clockInView(), 'Keep going is below the fold on the job site');
await page.evaluate(() => document.querySelector('.log').scrollIntoView());
assert.ok(await clockInView(), 'Keep going scrolled away on the way to the notes');
await page.evaluate(() => scrollTo(0, 0));
// Opening a room while Keep going runs pauses it: no weeks pass behind the sheet.
await page.tap('[data-act="run"]');
await page.tap('svg.art g.hot[data-area="kitchen"]');
const weekAtOpen = await page.evaluate(() => window.__asis.G.week);
await page.waitForTimeout(1000);
assert.deepEqual(await page.evaluate(() => [window.__asis.G.week, window.__asis.ui.running]), [weekAtOpen, false], 'weeks kept passing behind an open room');
await page.click('.sheet .btn.primary');
// At the end of the page the bar sits under the last note, not over it.
await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
assert.ok(await page.evaluate(() => { const notes = document.querySelectorAll('main section[data-k="log"] .log li'); return notes[notes.length - 1].getBoundingClientRect().bottom <= document.querySelector('main > section[data-k="clock"]').getBoundingClientRect().top; }), 'the week clock covers the last note');
await page.evaluate(() => scrollTo(0, 0));
let foldChecked = false, doneChecked = false, acceptChecked = false;
const tags = sel => page.$$eval(`${sel} .ba-tag`, els => els.map(e => e.textContent));
// The top of an element is on the screen: below the top bar, and above the pinned bar at the bottom if there is one.
const inView = sel => page.evaluate(s => {
  const r = document.querySelector(s)?.getBoundingClientRect(), pin = document.querySelector('main > section[data-k="clock"], main > section[data-k="act"]');
  const floor = pin ? Math.min(innerHeight, pin.getBoundingClientRect().top) : innerHeight;
  return !!r && r.top >= window.__asis.pinnedBottom() - 1 && r.top + Math.min(r.height, 40) <= floor;
}, sel);
for (let i = 0; i < 400; i++) {
  const state = await page.evaluate(() => { const d = window.__asis.G.deal; return d ? `${d.phase}:${d.pending?.kind || ''}` : 'none'; });
  if (state === 'closed:') break;
  if (state === 'ready:done' && !doneChecked) {
    // The work is done: the house as bought against as it is now, inside or out, with the weeks, the money and the
    // agent's number under it.
    doneChecked = true;
    assert.deepEqual(await tags('.sheet .reveal'), ['Bought', 'Done'], 'the work-done sheet has no Bought/Done slider');
    assert.match(await page.$eval('.sheet .done-tiles', e => e.innerText.replace(/\s+/g, ' ')), /Weeks \d+ estimate \d+ Spent \$[\d.]+[KM] of \$[\d.]+[KM] planned Worth \$[\d.]+[KM] \$[\d.]+[KM]?–\$?[\d.]+[KM]/i, 'the work-done sheet has no tiles');
    await page.tap('.sheet .reveal [data-tab="outside"]');
    assert.equal(await page.$eval('.sheet .reveal .ba-after svg', e => e.getAttribute('viewBox')), '0 0 400 250', 'the slider did not go outside');
    await page.tap('.sheet .reveal [data-tab="inside"]');
    assert.equal(await page.$eval('.sheet .reveal .ba-after svg', e => e.getAttribute('viewBox')), '0 0 400 300', 'the slider did not come back inside');
  }
  if (state.endsWith(':') && state.startsWith('ready')) {
    // The ready screen opens at its top, with the house as bought against as it is now.
    await until(() => page.evaluate(() => scrollY === 0), 3000, 'the ready screen did not open at its top');
    assert.deepEqual(await tags('main .art-wrap'), ['Bought', 'Now'], 'the ready screen has no Bought/Now slider');
    // Tap 'Rent it out' once (it asks to be sure) and tick Stage it, then list instead: neither carries over.
    await page.tap('[data-details="later"] summary');
    await page.tap('[data-act="rent"]');
    assert.ok(await page.evaluate(() => window.__asis.ui.confirmRent), 'Rent it out did not ask first');
    // (Before the first sale, staging is folded under More.)
    assert.ok(!await page.isVisible('[data-input="stage"]'), 'Stage it shows before the first sale');
    await page.tap('[data-details="stage"] summary');
    await page.tap('[data-input="stage"]');
    // Type a list price, then one tap on 'List it' lists it at that price; its label followed the typing.
    const price = await page.evaluate(() => { const { G, S } = window.__asis; return S.agentRange(G, G.deal).mid + 2000; });
    const madeAtMid = await page.$eval('[data-live="lp-net"]', e => e.textContent);
    assert.match(madeAtMid, /^At this price you'd (make|lose) about \$[\d,]+ on this flip/);
    await page.fill('[data-input="listPrice"]', String(price));
    assert.equal(await page.$eval('[data-act="list"]', e => e.textContent), `List it at $${price.toLocaleString('en-US')}`, 'the List it button did not follow the typing');
    assert.notEqual(await page.$eval('[data-live="lp-net"]', e => e.textContent), madeAtMid, 'what the list price makes did not follow the typing');
    await page.tap('[data-act="list"]');
    assert.deepEqual(await page.evaluate(() => [window.__asis.G.deal.phase, window.__asis.G.deal.sale?.price]), ['listed', price], 'typing a price and tapping List it once did not list it');
    assert.ok(await page.evaluate(() => window.__asis.G.deal.staged), 'Stage it was ticked but the house was listed without staging');
    assert.equal(await page.$eval('#toast', t => (t.hidden ? '' : t.textContent)), `Listed at $${price.toLocaleString('en-US')}.`, 'listing it said nothing');
    assert.match(await page.$eval('[data-act="rent"]', e => e.textContent), /^Rent it out at about/, 'the listed screen opened with the rent confirmation armed');
    assert.equal(await page.evaluate(() => window.__asis.ui.stage), false, 'Stage it stays ticked for the next house');
    assert.ok(!await page.$('main .art-wrap .ba'), 'the house listed still shows the Bought/Now slider');
    // The page was scrolled down to List it: the listed screen opens at its top, with the house and its sign in view.
    await until(() => inView('main .art-wrap'), 3000, 'listing it left the house off the screen');
    continue;
  }
  // Taking an offer (from far down the page, in the notes) brings the contract's steps into view.
  if (state === 'listed:offer' && !acceptChecked) {
    acceptChecked = true;
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.click('.decide [data-act="resolve"][data-c="accept"]');
    await until(() => inView('main .steps'), 3000, 'taking an offer left the contract\'s steps off the screen');
    continue;
  }
  // When the house sells, the ledger opens at its top, with the verdict in view, however far down you were.
  if (state === 'contract:') await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const choice = await page.$('.decide .opts .btn.primary');
  if (choice) { await choice.click(); continue; }
  if (state === 'listed:' && !foldChecked) {
    // A folded section opened on the listed screen stays open when the week moves on.
    foldChecked = true;
    const otherOpen = () => page.evaluate(() => !!document.querySelector('[data-details="other"]')?.open);
    if (!await otherOpen()) await page.tap('[data-details="other"] summary, details:has([data-act="rent"]) summary');
    await until(otherOpen, 3000, '"Rent it out or sell it as-is" did not open');
    await page.click('[data-act="step"]');
    // (and when the month turns and the rent it would fetch changes with the market)
    await page.evaluate(() => { window.__asis.G.market.index *= 1.02; window.__asis.render(); });
    assert.ok(await page.$eval('details:has([data-act="rent"])', e => e.open), '"Rent it out or sell it as-is" folded up again when the week moved on');
    continue;
  }
  await page.click('[data-act="step"]');
}
assert.ok(await page.isVisible('.verdict .stamp'), 'no ledger at the end of the flip');
assert.ok(doneChecked, 'the job ended without the work-done sheet');
assert.ok(await page.$('.verdict.land'), 'the stamp should come down on a ledger that just closed');
await until(() => page.evaluate(() => { const r = document.querySelector('.verdict').getBoundingClientRect(); return r.top >= window.__asis.pinnedBottom() && r.bottom <= innerHeight; }), 3000, 'the ledger opened with its verdict off the screen');
const ledger = await page.evaluate(() => { const s = window.__asis.G.deal.summary; return { sum: s.lines.reduce((t, l) => t + l.amount, 0), profit: s.profit }; });
assert.ok(Math.abs(ledger.sum - ledger.profit) < 30, `the ledger adds to ${ledger.sum} but the cash moved ${ledger.profit}`);
// The ledger's before and after opens on the inside, where this flip's work was, and goes outside and back.
const ledgerBox = () => page.$eval('main .art-wrap .ba-after svg', e => e.getAttribute('viewBox'));
assert.deepEqual([await ledgerBox(), await tags('main .art-wrap')], ['0 0 400 300', ['Bought', 'Sold']], 'the ledger\'s picture didn\'t open inside, where the work was');
await page.tap('main .art-wrap [data-tab="outside"]');
assert.equal(await ledgerBox(), '0 0 400 250', 'the ledger\'s picture did not go outside');
await page.tap('main .art-wrap [data-tab="inside"]');
assert.equal(await ledgerBox(), '0 0 400 300', 'the ledger\'s picture did not come back inside');
// On the ledger's picture too: a thumb scrolling the page leaves the divider where it was, a sideways drag moves it,
// and a tap jumps it.
const ledgerAt = Math.round(parseFloat(await page.$eval('main [data-ba]', e => e.style.getPropertyValue('--p'))));
assert.equal(await touchSwipe('main [data-ba]', 0.8, 0, -200), ledgerAt, 'scrolling the page with a thumb on the ledger\'s picture moved the divider');
await page.evaluate(() => scrollTo(0, 0));
const dragged = await touchSwipe('main [data-ba]', 0.8, -120, 0);
assert.ok(dragged < 60 && dragged > 20, `a sideways drag on the ledger's picture didn't move the divider (${dragged}%)`);
assert.equal(await touchSwipe('main [data-ba]', 0.8, 0, 0, 0), 80, 'a tap on the ledger\'s picture didn\'t move the divider there');
const madeMoney = await page.evaluate(() => window.__asis.G.deal.summary.profit > 2000);
await page.click('[data-act="finish"]');
assert.equal(await page.evaluate(() => window.__asis.G.flips.length), 1);
// The first flip that made money is a milestone, naming its neighborhood, said as the listings come back.
if (madeMoney) assert.match(await page.$eval('#toast', t => t.textContent), /^Milestones?: your first flip that made money, in (Railside|Maple Heights|Brookfield|Ridgeline)[.;]/);
else assert.ok(await page.$eval('#toast', t => t.hidden || !/^Milestone/.test(t.textContent)), 'a milestone for a flip that didn\'t make money');

// A hot listing takes one sealed offer. Losing it says so, and the one button goes back to the listings.
const hot = await page.evaluate(() => {
  const { G, S } = window.__asis;
  const l = G.listings.find(x => S.offerTerms(G, x, Math.round(x.asking / 500) * 500, 'hard', 'general').ok);
  l.kind = 'hot'; l.reserve = l.asking * 1.5; window.__asis.render();
  return l.id;
});
await page.tap(`.card[data-id="${hot}"]`);
await page.tap('.actions [data-act="offer"]');
// A hot listing's offer starts 3% over asking (at asking it could never win), and the sheet says why.
assert.equal(await page.evaluate(id => window.__asis.ui.offer.amount === Math.round(window.__asis.G.listings.find(l => l.id === id).asking * 1.03 / 500) * 500, hot), true, 'a hot listing\'s offer should start 3% over asking');
assert.ok(await page.isVisible('.sheet >> text=Several buyers, one sealed round. Asking rarely wins.'), 'the hot listing\'s sheet doesn\'t say how it works');
await page.tap('[data-act="send-offer"]');
assert.ok(await page.isVisible('.sheet >> text=went to another buyer'), 'a lost hot offer showed no result');
await page.tap('.sheet [data-act="go"][data-to="town"]');
assert.deepEqual(await page.evaluate(id => [window.__asis.ui.screen, window.__asis.ui.offer, window.__asis.G.listings.some(l => l.id === id)], hot), ['town', null, false], 'Back to the listings did not go back to the listings');
// The houses that got away, opened, stay open when a month goes by and the listings turn over.
await page.tap('details.passed summary');
await page.tap('[data-act="wait"]');
assert.ok(await page.$eval('details.passed', e => e.open), '"Houses that got away" folded up again when the month turned');

// Keep going stops when a listing reaches six weeks with no offer, with the agent's range today, and again when the
// hard-money loan runs past its term. (A house bought for nothing to do and listed at three times the agent's number.)
const beforeListing = await page.evaluate(() => JSON.stringify(window.__asis.G));
await page.evaluate(() => {
  const A = window.__asis, { G, S } = A;
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
  l.draft = { plan: Object.fromEntries(A.AREA_IDS.map(a => [a, 0])), contractor: 'gc' };
  S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
  S.startWork(G);
  while (G.deal.pending) S.resolve(G, 'leave');
  S.listHouse(G, S.agentRange(G, G.deal).mid * 3, false);
  A.ui.screen = 'deal'; A.commit();
});
const keepGoing = async () => {
  await page.tap('[data-act="run"]');
  for (let i = 0; i < 6; i++) {
    await until(() => page.evaluate(() => !window.__asis.ui.running), 12000, 'Keep going never stopped');
    if (!await page.evaluate(() => !!window.__asis.G.deal.pending)) return;
    // A leak that showed itself while listed: leave it, and keep going.
    await page.evaluate(() => { const A = window.__asis; A.S.resolve(A.G, 'leave'); A.commit(); });
    await page.tap('[data-act="run"]');
  }
};
await keepGoing();
assert.equal(await page.evaluate(() => window.__asis.G.deal.sale.weeks), 6, 'Keep going ran past six weeks with no offer');
assert.match(await page.$eval('#toast', t => (t.hidden ? '' : t.textContent)), /^Six weeks, no offers\. The agent('s range today is \$[\d,]+–\$[\d,]+| would drop it to \$[\d,]+)\.$/);
await page.evaluate(() => { const { G } = window.__asis; G.deal.loan.start = G.week - 51; });
await keepGoing();
assert.equal(await page.evaluate(() => window.__asis.G.deal.loan.ext), 1);
assert.match(await page.$eval('#toast', t => (t.hidden ? '' : t.textContent)), /hard-money loan hit its one-year term/, 'Keep going ran on past the loan\'s term without saying so');
// A market headline while it's listed: Keep going stops on it and says it, it's in the notes, and the market line
// under the agent's range says where rates stand against when it was listed. (The dice are set so the next month
// brings one.)
const headline = await page.evaluate(() => {
  const A = window.__asis, { G, S } = A, end = G.week + 4 - (G.week % 4);
  for (let r = 1; r < 20000; r++) {
    const g = JSON.parse(JSON.stringify(G));
    g.rng = r;
    while (g.week < end && !g.deal.pending) S.tick(g);
    if (g.week === end && !g.deal.pending && g.news[0]?.w === end) { G.rng = r; A.commit(); return { week: end, text: g.news[0].text }; }
  }
  return null;
});
assert.ok(headline, 'no month with a headline found');
await keepGoing();
assert.equal(await page.evaluate(() => window.__asis.G.week), headline.week, 'Keep going ran past a market headline while the house was listed');
assert.equal(await page.$eval('#toast', t => (t.hidden ? '' : t.textContent)), headline.text, 'the headline wasn\'t said');
assert.ok(await page.isVisible(`.log >> text=${headline.text}`), 'the headline isn\'t in the notes');
assert.match(await page.$eval('.market-line', e => e.textContent), /^Market (booming|steady|cooling|in a bust) · rates \d+\.\d\d%, (unchanged|(up|down) \d\.\d) since you listed$/);
// Keep going stops again thirteen weeks after the last offer (one turned down ten weeks ago, here), and every thirteen
// weeks after twelve with none at all, so a listing priced over what buyers pay doesn't run on for years.
const quiet = async (setup, want) => {
  const target = await page.evaluate(setup);
  for (let i = 0; i < 3 && await page.evaluate(() => window.__asis.G.deal.sale.weeks) < target; i++) await keepGoing();
  assert.equal(await page.evaluate(() => window.__asis.G.deal.sale.weeks), target, `Keep going didn't stop at week ${target} of the listing`);
  assert.match(await page.$eval('#toast', t => (t.hidden ? '' : t.textContent)), want);
};
await quiet(() => { const A = window.__asis, s = A.G.deal.sale; s.offers = 1; s.lastOfferWeek = s.weeks - 10; A.commit(); return s.weeks + 3; },
  /Thirteen weeks since the last offer\. The agent('s range today is \$[\d,]+–\$[\d,]+| would drop it to \$[\d,]+)\.$/);
await quiet(() => { const A = window.__asis, s = A.G.deal.sale; s.offers = 0; delete s.lastOfferWeek; s.weeks = 22; A.commit(); return 25; },
  /25 weeks, no offers\. The agent('s range today is \$[\d,]+–\$[\d,]+| would drop it to \$[\d,]+)\.$/);
await page.evaluate(saved => { const A = window.__asis; A.G = JSON.parse(saved); A.ui.screen = 'town'; A.commit(); }, beforeListing);

// The run is saved: a reload offers to continue it.
await page.reload();
await page.evaluate(() => document.fonts.ready);
await page.click('[data-act="title"]');
assert.ok(await page.isVisible('[data-act="continue"]'), 'the run did not survive a reload');
// Starting over asks first, on the page (the Artifact viewer ignores confirm()).
await page.click('[data-act="new"]');
assert.ok(await page.isVisible('[data-act="keep-run"]'), 'starting over should ask first');
await page.click('[data-act="keep-run"]');
await page.click('[data-act="continue"]');
assert.equal(await page.evaluate(() => window.__asis.G.flips.length), 1, 'keeping the run lost it');

// Going broke: the end card's 'Look at the record' shows the record with nothing over it, a past ledger opens, and
// a new run starts from there. After a reload, the title still leads to the finished run's record.
await page.evaluate(() => { const A = window.__asis; A.G.cash = 4000; A.G.over = { week: A.G.week, reason: 'broke' }; A.ui.screen = 'town'; A.commit(); });
assert.ok(await page.isVisible('.sheet >> text=Out of the business'), 'no end card on going broke');
await page.tap('.sheet [data-act="go"][data-to="record"]');
assert.ok(await page.$eval('#layer', l => l.hidden), 'the end card stayed over the record');
await page.tap('.flips button');
assert.ok(await page.isVisible('.verdict .stamp') && await page.$eval('#layer', l => l.hidden), 'a past ledger did not open, or the end card covered it');
assert.ok(!await page.$('.verdict.land'), 'a past ledger\'s stamp should just sit there');
await page.tap('[data-act="go"][data-to="record"]');
await page.reload();
await page.evaluate(() => document.fonts.ready);
await page.tap('.title [data-act="go"][data-to="record"]');
assert.ok(await page.isVisible('.flips button'), 'after a reload the finished run\'s record could not be reached');
await page.tap('.actions [data-act="new-now"]');
await page.tap('[data-act="start-run"][data-mode="easy"]');
assert.deepEqual(await page.evaluate(() => [!!window.__asis.G.over, window.__asis.G.flips.length, window.__asis.ui.screen]), [false, 0, 'town'], 'Start a new run on the record did not start one');

// Fits a phone: nothing scrolls sideways.
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'the page scrolls sideways on a phone');

// Up to here every request should have worked and nothing gone wrong. The offline checks below drop connections on
// purpose, so from there on a failed request is expected.
assert.deepEqual(problems, [], 'problems while playing');

// The checks below each start in a browser of their own (its own site data), set up before the page loads.
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true };
async function fresh(saved = {}, init = null, opts = phone) {
  const c = await browser.newContext(opts);
  // Only on the first load, so a reload sees what the page itself saved.
  await c.addInitScript(s => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } }, saved);
  if (init) await c.addInitScript(init);
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base);
  return { c, p, errors };
}
const stored = (p, k) => p.evaluate(key => localStorage.getItem(key), k);

// A save the page can't play (not JSON, nothing in it, a listed house with no listing) opens the title, says so, and
// keeps the text, under its own key, before a new run is saved over it. A new run starts from there.
const listedSave = await readFile(join(root, 'test/fixtures/listed.json'), 'utf8');
const noSale = JSON.parse(listedSave);
delete noSale.deal.sale;
for (const [what, text] of [['not JSON', '{"v":1,"cash":'], ['{v:1}', '{"v":1}'], ['a listed house with no listing', JSON.stringify(noSale)]]) {
  const { c, p, errors } = await fresh({ 'as-is.v1': text });
  assert.ok(await p.isVisible('.title >> text=Your saved run couldn\'t be opened. It\'s kept in this browser in case a later version can read it, and Copy the saved run, below, makes a code of it.'), `${what}: the title doesn't say the save couldn't be opened`);
  assert.equal(await stored(p, 'as-is.v1.unreadable'), text, `${what}: the save's text wasn't kept`);
  await p.tap('[data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  assert.ok((await p.$$('.card')).length >= 5, `${what}: Start a run didn't start one`);
  assert.equal(await stored(p, 'as-is.v1.unreadable'), text, `${what}: the kept text was written over`);
  assert.deepEqual(errors, [], `${what}: errors on the page`);
  await c.close();
}

// A screen that fails to draw shows a plain panel with a way off it; an action that fails partway goes back to the run
// as it was saved and says so.
{
  const { c, p, errors } = await fresh({ 'as-is.v1': listedSave });
  const logged = [];
  p.on('console', m => { if (m.type() === 'error') logged.push(m.text()); });
  await p.evaluate(() => { const A = window.__asis; A.G.news = null; A.ui.screen = 'town'; A.render(); });
  assert.ok(await p.isVisible('.broken >> text=Something on this screen didn\'t draw. Your run is saved as it was.'), 'no panel for a screen that failed to draw');
  assert.ok(logged.length === 1, `the drawing error wasn't logged once (${logged.length})`);
  await p.tap('.broken [data-act="title"]');
  assert.ok(await p.isVisible('[data-act="continue"]'), 'Menu on the panel did not reach the title');
  await p.evaluate(() => { const A = window.__asis; A.G = A.S.loadSave(localStorage.getItem('as-is.v1')); A.G.deal = null; A.commit(); A.ui.screen = 'town'; A.render(); });
  const week = await p.evaluate(() => window.__asis.G.week);
  await p.evaluate(() => { window.__asis.G.market.history = null; });
  await p.tap('[data-act="wait"]');
  assert.equal(await p.$eval('#toast', t => t.textContent), 'That didn\'t go through. Your run is back where it was saved.');
  assert.deepEqual(await p.evaluate(() => [window.__asis.G.week, Array.isArray(window.__asis.G.market.history)]), [week, true], 'the run did not go back to where it was saved');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// A browser that won't keep site data: the title says the run ends when the page closes, the first save says it once,
// and past runs last the session. In the Artifact viewer (a stand-in here) its snapshot keeps the run and past runs
// across a reload, so neither says so.
const blocked = () => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
const NO_STORE = 'This browser isn\'t keeping site data, so this run ends when the page closes.';
{
  const { c, p, errors } = await fresh({}, blocked);
  assert.ok(await p.isVisible(`.title >> text=${NO_STORE}`), 'the title doesn\'t say site data isn\'t being kept');
  await p.tap('[data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  assert.equal(await p.$eval('#toast', t => t.textContent), NO_STORE, 'the first save that wasn\'t kept said nothing');
  await p.tap('[data-act="wait"]');
  assert.notEqual(await p.$eval('#toast', t => t.textContent), NO_STORE, 'it said so again on the next save');
  await p.evaluate(() => { const A = window.__asis; A.G.flips.push({ address: '1 Test St', hood: 'maple', weeks: 10, profit: 5000, how: 'sold' }); A.commit(); });
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="new"]');
  await p.tap('.confirm [data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  await p.tap('[data-act="title"]');
  assert.ok(await p.isVisible('.runs >> text=Started over'), 'past runs were lost within the session');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}
{
  const viewer = () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
    window.claude = { hot: { snapshot(fn) { window.__snapshot = fn; }, ready(cb) { cb(JSON.parse(sessionStorage.getItem('hot') || '{}')); } } };
  };
  const { c, p, errors } = await fresh({}, viewer);
  assert.ok(!await p.isVisible(`text=${NO_STORE}`), 'the viewer\'s title says the run ends when the page closes');
  await p.tap('[data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  assert.notEqual(await p.$eval('#toast', t => (t.hidden ? '' : t.textContent)), NO_STORE, 'in the viewer, the first save said it wasn\'t kept');
  await p.evaluate(() => { const A = window.__asis; A.G.flips.push({ address: '1 Test St', hood: 'maple', weeks: 10, profit: 5000, how: 'sold' }); A.commit(); });
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="new"]');
  await p.tap('.confirm [data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  const seed = await p.evaluate(() => { sessionStorage.setItem('hot', JSON.stringify(window.__snapshot())); return window.__asis.G.seed; });
  await p.reload();
  assert.equal(await p.evaluate(() => window.__asis.G?.seed), seed, 'the viewer\'s snapshot did not hand the run back');
  await p.tap('[data-act="title"]');
  assert.ok(await p.isVisible('.runs >> text=Started over'), 'the viewer\'s snapshot did not hand past runs back');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}
// Two tabs on one run (or the installed app beside a browser tab): a month waited in one shows in the other without a
// reload, and a tap in a tab that missed it (asleep in the background) takes up the other's run instead of writing
// its old one over it.
{
  const c = await browser.newContext(phone);
  const a = await c.newPage(), b = await c.newPage();
  const errors = [];
  for (const p of [a, b]) p.on('pageerror', e => errors.push(e.message));
  await a.goto(base);
  await a.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed); A.ui.screen = 'town'; A.commit(); }, SEED);
  await b.goto(base);
  assert.ok((await b.$$('.card')).length >= 5, 'the second tab did not open the run');
  const weekOf = p => p.evaluate(() => window.__asis.G.week);
  const savedWeek = () => a.evaluate(() => JSON.parse(localStorage.getItem('as-is.v1')).week);
  await a.tap('[data-act="wait"]');
  const month = await weekOf(a);
  assert.ok(month > 0, 'Wait a month did not move the first tab on');
  await until(async () => await weekOf(b) === month, 3000, 'the second tab did not show the month the first one waited');
  assert.equal(await b.$eval('#toast', t => t.textContent), 'This run moved on in another tab. Here\'s where it stands.');
  assert.ok(await b.isVisible(`.when >> text=${await a.$eval('.when', e => e.textContent)}`), 'the second tab\'s screen still shows the old month');
  // The run moves on two more months without the second tab hearing about it (a page isn't told about its own writes,
  // so the second tab writes the later save itself, the way a sleeping tab would miss another's).
  const laterSave = await a.evaluate(() => { const A = window.__asis, g = A.S.loadSave(JSON.stringify(A.G)); A.S.waitMonth(g); A.S.waitMonth(g); return JSON.stringify(g); });
  await b.evaluate(t => localStorage.setItem('as-is.v1', t), laterSave);
  const later = JSON.parse(laterSave).week;
  await b.waitForTimeout(300);
  assert.equal(await weekOf(b), month, 'the second tab heard about the month after all (the check below would prove nothing)');
  await until(async () => await weekOf(a) === later, 3000, 'the first tab did not take up the later month');
  await b.tap('[data-act="wait"]');
  assert.equal(await savedWeek(), later, 'a tap in a tab that was behind wrote its old run over the other tab\'s');
  assert.equal(await weekOf(b), later, 'the tab that was behind did not take up the run as it stands');
  assert.equal(await b.$eval('#toast', t => t.textContent), 'This run moved on in another tab. Here\'s where it stands.');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Plays the house you own through to its ledger (buying the cheapest one first, for cash with the inspection waived,
// if you own none): no work, listed at the agent's number, taking whatever comes.
const sellIt = p => p.evaluate(() => {
  const A = window.__asis, { G, S } = A;
  if (!G.deal) {
    const l = G.listings.slice().sort((x, y) => x.asking - y.asking).find(x => x.kind !== 'hot');
    if (S.makeOffer(G, l.id, Math.round(l.asking * 1.15 / 500) * 500, 'cash', 'none').status === 'countered') S.takeCounter(G, l.id);
  }
  const answer = { offer: 'accept', final: 'accept', buyerInspection: 'credit', fha: 'fix', appraisal: 'match', issue: 'leave', crisis: 'sell', wholesale: 'sell' };
  for (let i = 0; i < 500 && G.deal?.phase !== 'closed'; i++) {
    const d = G.deal;
    if (d.pending) S.resolve(G, answer[d.pending.kind] || 'ok');
    else if (d.phase === 'plan') S.startWork(G);
    else if (d.phase === 'ready') S.listHouse(G, S.agentRange(G, d).mid, false);
    else S.tick(G);
  }
  A.ui.screen = 'deal'; A.commit();
  return G.deal?.phase;
});
const runsIn = p => p.evaluate(() => JSON.parse(localStorage.getItem('as-is.runs') || '[]'));

// Past runs keep the whole career: a run that makes $1M, keeps flipping and is started over later is one row, with
// the win and where it ended, and the fastest win is shown first.
{
  const { c, p, errors } = await fresh();
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed); A.G.cash = 1500000; A.ui.screen = 'town'; A.commit(); }, SEED);
  assert.equal(await sellIt(p), 'closed');
  await p.tap('[data-act="finish"]');
  await p.tap('.sheet [data-act="keep-going"]');
  let runs = await runsIn(p);
  assert.deepEqual(runs.map(r => [r.seed, r.result, r.flips, r.end?.result]), [[SEED, 'won', 1, null]], 'Keep flipping did not record the win');
  assert.equal(await sellIt(p), 'closed');
  await p.tap('[data-act="finish"]');
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="new"]');
  await p.tap('.confirm [data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  runs = await runsIn(p);
  assert.deepEqual(runs.map(r => [r.seed, r.result, r.flips, r.end?.result, r.end?.flips]), [[SEED, 'won', 1, 'quit', 2]], 'Start over after a win did not finish its row');
  await p.tap('[data-act="title"]');
  assert.ok(await p.isVisible('.runs >> text=kept going: 2 flips, ended with'), 'past runs don\'t show the flips after the win');
  assert.ok(await p.isVisible('.best >> text=Best:'), 'no Best line over past runs');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// A run that ends keeps its record, under its own key: its line in Past runs opens it, read-only, with its chart and
// its flips, and each flip's ledger; the run's line is stored as it always was. With site data full, the run being
// played is saved first: past runs' records go, oldest first, to make room.
{
  const { c, p, errors } = await fresh();
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed, { mode: 'standard' }); A.ui.screen = 'town'; A.commit(); }, SEED);
  assert.equal(await sellIt(p), 'closed');
  await p.tap('[data-act="finish"]');
  const address = await p.evaluate(() => window.__asis.G.flips[0].address);
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="new"]');
  await p.tap('.confirm [data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  const runs = await runsIn(p);
  assert.deepEqual(Object.keys(runs[0]).sort(), ['at', 'cash', 'end', 'flips', 'mode', 'result', 'seed', 'weeks'], 'the line in Past runs is stored differently');
  assert.deepEqual((await p.evaluate(() => JSON.parse(localStorage.getItem('as-is.records')))).map(e => [e.seed, e.result, e.flips.length]), [[SEED, 'quit', 1]], 'the run that ended kept no record');
  const openPast = async () => {
    await p.tap(`.runs [data-act="past"][data-seed="${SEED}"]`);
    assert.ok(await p.isVisible('h2 >> text=A past run') && await p.isVisible('.headline >> text=Started over') && await p.isVisible('svg.chart'), 'the past run\'s record didn\'t open');
    assert.ok(await p.$eval('#top', t => t.hidden) && !await p.$('.coach'), 'the top bar or the steps are over a past run\'s record');
  };
  await p.tap('[data-act="title"]');
  await openPast();
  await p.tap('.flips [data-act="past-flip"]');
  assert.ok(await p.isVisible(`h2 >> text=${address}`) && await p.isVisible('.verdict .stamp'), 'a past flip\'s ledger didn\'t open');
  await p.tap('.actions [data-act="past"]');
  assert.ok(await p.isVisible('h2 >> text=A past run'), 'the ledger didn\'t lead back to its run');
  await p.tap('.back[data-act="title"]');
  assert.ok(await p.isVisible('.runs'), 'Menu didn\'t lead back to the title');
  await p.reload();
  await p.tap('[data-act="title"]');
  await openPast();
  await p.tap('.back[data-act="title"]');
  // Site data full: five big records, and the rest filled. A save that grows still goes through.
  const full = await p.evaluate(() => {
    const A = window.__asis, rec = JSON.parse(localStorage.getItem('as-is.records'))[0];
    localStorage.setItem('as-is.records', JSON.stringify(Array.from({ length: 5 }, (_, i) => ({ ...rec, seed: 1000 + i, flips: Array(120).fill(rec.flips[0]) }))));
    window.dispatchEvent(new StorageEvent('storage', { key: 'as-is.records' }));
    let chunk = 'x'.repeat(1 << 20), n = 0;
    while (chunk.length > 64) { try { localStorage.setItem(`fill${n}`, chunk); n++; } catch { chunk = chunk.slice(chunk.length / 2); } }
    for (let i = 0; i < 4000; i++) A.G.history.push({ w: i, c: 110000 + i });
    A.commit();
    const saved = localStorage.getItem('as-is.v1') === JSON.stringify(A.G), left = JSON.parse(localStorage.getItem('as-is.records') || '[]').map(e => e.seed);
    for (let i = 0; i < n; i++) localStorage.removeItem(`fill${i}`);
    return { saved, left };
  });
  assert.ok(full.saved, 'with site data full, the run wasn\'t saved');
  assert.ok(full.left.length < 5 && full.left.every((s, i) => s === 1000 + i), `the records didn't make room oldest first: ${full.left}`);
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// A run started over while its last sale's ledger is still on screen keeps that flip: the record counts it (its row
// opens the ledger), Start over says it keeps its ledger, and Past runs' record has it. (It used to drop the flip from
// past runs, and the Record tab left it out while the cash already had the sale in it.)
{
  const { c, p, errors } = await fresh();
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed, { mode: 'standard' }); A.ui.screen = 'town'; A.commit(); }, SEED);
  assert.equal(await sellIt(p), 'closed');
  const address = await p.evaluate(() => window.__asis.G.deal.summary.address);
  await p.tap('.tabs [data-to="record"]');
  assert.match(await p.$eval('.headline p', e => e.textContent), /^1 flip in /, 'the record leaves out the house just sold');
  assert.ok(await p.isVisible(`.flips >> text=${address}`), 'the house just sold isn\'t among the flips');
  await p.tap(`.flips button:has-text("${address}")`);
  assert.ok(await p.isVisible(`h2 >> text=${address}`) && await p.isVisible('.verdict .stamp'), 'its row didn\'t open its ledger');
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="new"]');
  assert.ok(await p.isVisible('.confirm >> text=Past runs keeps it, with its record and its 1 ledger'), 'Start over doesn\'t say it keeps the ledger');
  await p.tap('.confirm [data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  assert.deepEqual((await p.evaluate(() => JSON.parse(localStorage.getItem('as-is.records')))).map(e => [e.seed, e.flips.map(f => f.address)]), [[SEED, [address]]], 'Past runs lost the flip whose ledger was up');
  assert.equal((await runsIn(p))[0].flips, 1, 'the run\'s line in Past runs leaves out the flip');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Play the same town again: a past run's page starts a run in its town, asking first when a run is in progress. Share
// this town copies a link (or, with no clipboard, shows it to copy) that starts a run there in another browser, after
// asking on the title; the link leaves the address once read.
{
  const c = await browser.newContext({ ...phone, permissions: ['clipboard-read', 'clipboard-write'] });
  await c.addInitScript(() => { delete Navigator.prototype.share; });
  const p = await c.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base);
  const board = q => q.evaluate(() => { const G = window.__asis.G; return JSON.stringify([G.mode, G.listings.map(l => [l.house.address, l.asking]), G.comps]); });
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed, { mode: 'standard' }); A.ui.screen = 'town'; A.commit(); }, SEED);
  const first = await board(p);
  assert.equal(await sellIt(p), 'closed');
  await p.tap('[data-act="finish"]');
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="new"]');
  await p.tap('.confirm [data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="standard"]');
  assert.notEqual(await board(p), first, 'a new run started in the last run\'s town');
  await p.evaluate(() => { window.__asis.G.cash = 400000; });
  assert.equal(await sellIt(p), 'closed');
  await p.tap('[data-act="finish"]');
  await p.tap('[data-act="title"]');
  await p.tap(`.runs [data-act="past"][data-seed="${SEED}"]`);
  await p.tap('[data-act="share-town"]');
  const link = await p.evaluate(() => navigator.clipboard.readText());
  assert.equal(link, `${base}?town=${SEED}&mode=standard`, 'Share this town didn\'t copy its link');
  assert.equal(await p.$eval('#toast', t => t.textContent), 'Link copied. Whoever opens it starts in this town.');
  await p.tap('[data-k="again"] [data-act="replay"]');
  assert.ok(await p.isVisible('[data-k="again"] .confirm >> text=Play this town again? Your run in progress ends here.'), 'playing the town again didn\'t ask first');
  await p.tap('[data-k="again"] .confirm [data-act="replay"]');
  assert.deepEqual(await p.evaluate(() => [window.__asis.G.town, window.__asis.ui.screen, window.__asis.G.flips.length]), [SEED, 'town', 0], 'Play it again didn\'t start a run in the town');
  assert.equal(await board(p), first, 'the town played again has other houses for sale or other sales');
  assert.equal((await runsIn(p)).length, 2, 'the run that ended for it isn\'t in Past runs');
  // In a browser of its own, the link asks on the title, and starts the same town.
  const c2 = await browser.newContext({ ...phone });
  await c2.addInitScript(() => { delete Navigator.prototype.share; navigator.clipboard.writeText = () => Promise.reject(new DOMException('No', 'NotAllowedError')); });
  const q = await c2.newPage();
  q.on('pageerror', e => errors.push(e.message));
  await q.goto(link);
  assert.equal(q.url(), base, 'the link stayed in the address');
  assert.ok(await q.isVisible('.shared >> text=A town someone shared, in As-Is:'), 'the link didn\'t offer its town');
  await q.tap('.shared [data-act="replay"]');
  assert.equal(await board(q), first, 'the shared link started another town');
  // With no clipboard, the link is shown to copy.
  await q.evaluate(() => { const A = window.__asis; A.G.cash = 4000; A.G.over = { week: 0, reason: 'broke' }; A.commit(); });
  await q.tap('[data-act="new-now"]');
  await q.tap('[data-act="start-run"][data-mode="hard"]');
  await q.tap('[data-act="title"]');
  await q.tap('.runs [data-act="past"]');
  await q.tap('[data-act="share-town"]');
  assert.equal(await q.$eval('.share-link input', i => i.value), link, 'with no clipboard, the link wasn\'t shown');
  assert.ok(await q.$eval('.share-link input', i => document.activeElement === i && i.selectionEnd - i.selectionStart === i.value.length), 'the link shown isn\'t selected to copy');
  assert.deepEqual(errors, [], 'errors on the page');
  await c2.close();
  await c.close();
}

// Copy a run to another device: Copy this run puts a code on the clipboard; in another browser, Open a run takes it,
// checks it (a cut-off code or other text says so), asks on the page before it replaces a run in progress, and opens
// it as it was, with the run it replaced in Past runs. Opened in its own browser, it says it's the same run. With no
// clipboard the code is shown to copy, and a saved run that couldn't be opened can be copied too.
{
  const clip = { ...phone, permissions: ['clipboard-read', 'clipboard-write'] };
  const a = await browser.newContext(clip), b = await browser.newContext(clip);
  const p = await a.newPage(), q = await b.newPage(), errors = [];
  for (const x of [p, q]) { x.on('pageerror', e => errors.push(e.message)); await x.goto(base); }
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed, { mode: 'standard' }); A.ui.screen = 'town'; A.commit(); }, SEED);
  assert.equal(await sellIt(p), 'closed');
  await p.tap('[data-act="finish"]');
  await p.tap('[data-act="title"]');
  await p.tap('[data-act="copy-run"]');
  await until(async () => /^Copied: a code for this run, \d+ KB\./.test(await p.$eval('#toast', t => t.textContent)), 5000, 'Copy this run didn\'t say it copied');
  const code = await p.evaluate(() => navigator.clipboard.readText()), saved = await stored(p, 'as-is.v1');
  assert.match(code, /^asis1z\.[A-Za-z0-9_-]+$/, 'the clipboard has no code');
  // The other browser has a run of its own going.
  await q.evaluate(() => { const A = window.__asis; A.G = A.S.newGame(7, { mode: 'easy' }); A.G.cash = 400000; A.ui.screen = 'town'; A.commit(); });
  assert.equal(await sellIt(q), 'closed');
  await q.tap('[data-act="finish"]');
  await q.tap('[data-act="title"]');
  await q.tap('[data-act="open-run"]');
  for (const [bad, said] of [[code.slice(0, -30), 'That isn\'t a whole code.'], ['{"v":9}', 'That\'s a run this version can\'t open']]) {
    await q.fill('[data-input="code"]', bad);
    await q.tap('[data-act="carry-read"]');
    await until(() => q.isVisible(`.carry .warn >> text=${said}`), 5000, `a bad code didn't say: ${said}`);
  }
  await q.fill('[data-input="code"]', code);
  await q.tap('[data-act="carry-read"]');
  await until(() => q.isVisible('.carry >> text=Open this run? As-Is ·'), 5000, 'a good code didn\'t ask before replacing the run');
  assert.ok(await q.isVisible('.carry >> text=Your run in progress ends here.'), 'it doesn\'t say the run in progress ends');
  await q.tap('[data-act="carry-open"]');
  assert.equal(await stored(q, 'as-is.v1'), saved, 'the run opened isn\'t the one copied');
  assert.deepEqual(await q.evaluate(() => [window.__asis.G.seed, window.__asis.ui.screen]), [SEED, 'town'], 'the run copied didn\'t open on its listings');
  assert.match(await q.$eval('#toast', t => t.textContent), /^Opened: As-Is · \$[\d,]+ in cash, \w+ \d{4} · 1 flip\.$/);
  assert.deepEqual((await runsIn(q)).map(r => [r.seed, r.result]), [[7, 'quit']], 'the run it replaced isn\'t in Past runs');
  // Back in its own browser, the same run says so.
  await p.tap('[data-act="open-run"]');
  await p.fill('[data-input="code"]', code);
  await p.tap('[data-act="carry-read"]');
  await until(() => p.isVisible('.carry >> text=It\'s the run in this browser'), 5000, 'the same run isn\'t said to be the same');
  await p.tap('[data-act="carry-cancel"]');
  assert.deepEqual(errors, [], 'errors on the page');
  await a.close(); await b.close();
  // No clipboard: the code is shown, selected. A saved run that couldn't be opened copies as itself.
  const later = '{"v":2,"note":"a run from a later version"}';
  const { c, p: r, errors: e2 } = await fresh({ 'as-is.v1': later }, () => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('No', 'NotAllowedError')); navigator.clipboard.write = () => Promise.reject(new DOMException('No', 'NotAllowedError')); });
  await r.tap('[data-act="copy-run"] >> text=Copy the saved run');
  await until(() => r.isVisible('.code-shown textarea'), 5000, 'with no clipboard, the code wasn\'t shown');
  const shown = await r.$eval('.code-shown textarea', t => [t.value, document.activeElement === t && t.selectionEnd - t.selectionStart === t.value.length]);
  assert.ok(shown[1], 'the code shown isn\'t selected');
  assert.equal(await r.evaluate(code => window.__asis.S.readCode(code), shown[0]), later, 'the saved run that couldn\'t be opened didn\'t copy as itself');
  assert.deepEqual(e2, [], 'errors on the page');
  await c.close();
}

// A code and a link are text from somewhere else. A code whose run would add to the page (markup in a house's address)
// or can't be drawn is refused, saying so, and leaves the run here as it was; a link's mode is one of the game's own by
// name, so one that names a word every object answers to offers the town in As-Is.
{
  const { c, p, errors } = await fresh();
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed, { mode: 'standard' }); A.ui.screen = 'town'; A.commit(); }, SEED);
  const mine = await stored(p, 'as-is.v1');
  await p.tap('[data-act="title"]');
  const marked = JSON.parse(mine), broken = JSON.parse(mine);
  marked.seed = 5; marked.listings[0].house.address += '"><img src=x onerror="window.__pwn=1">';
  broken.seed = 6; broken.listings = [{}];
  for (const save of [marked, broken]) {
    await p.tap('[data-act="open-run"]');
    await p.fill('[data-input="code"]', await p.evaluate(t => window.__asis.S.runCode(t), JSON.stringify(save)));
    await p.tap('[data-act="carry-read"]');
    await until(() => p.isVisible('.carry .warn >> text=That\'s a run this version can\'t open'), 5000, 'a code that adds to the page, or can\'t be drawn, wasn\'t refused');
    await p.tap('[data-act="carry-cancel"]');
  }
  assert.equal(await p.evaluate(() => window.__pwn), undefined, 'a code ran on the page');
  assert.equal(await stored(p, 'as-is.v1'), mine, 'a refused code changed the run here');
  assert.deepEqual(await runsIn(p), [], 'a refused code ended the run here');
  await p.goto(`${base}?town=${SEED}&mode=constructor`);
  assert.ok(await p.isVisible('.shared >> text=A town someone shared, in As-Is:'), 'a link naming a mode the game hasn\'t got offered it');
  await p.tap('.shared [data-act="replay"]');
  assert.deepEqual(await p.evaluate(() => [window.__asis.G.mode, window.__asis.G.cash, window.__asis.G.town]), ['standard', 110000, SEED], 'a link naming a mode the game hasn\'t got started a run in it');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Save the before and after: a ledger's button makes a 1200 px picture of the house as bought and as sold, with the
// stamp and the profit under them, shows it, and offers it to the share sheet (where it takes files) or as a download.
{
  const { c, p, errors } = await fresh({}, () => {
    window.__shared = [];
    navigator.canShare = d => !!d?.files?.length;
    navigator.share = d => { window.__shared.push(d.files.map(f => [f.name, f.type, f.size])); return Promise.resolve(); };
  });
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed, { mode: 'standard' }); A.ui.screen = 'town'; A.commit(); }, SEED);
  assert.equal(await sellIt(p), 'closed');
  const address = await p.evaluate(() => window.__asis.G.deal.summary.address);
  await p.locator('[data-act="save-pic"]').scrollIntoViewIfNeeded();
  await p.tap('[data-act="save-pic"]');
  await until(() => p.$eval('.save-pic img', i => i.complete && i.naturalWidth > 0).catch(() => false), 10000, 'the picture didn\'t show');
  const pic = await p.$eval('.save-pic img', i => [i.naturalWidth, i.naturalHeight, i.alt]);
  assert.equal(pic[0], 1200, 'the picture isn\'t 1200 px wide');
  assert.ok(pic[1] > 600 && pic[1] < 900, `the picture is ${pic[1]} px tall`);
  assert.ok(pic[2].startsWith(`${address}, when you bought it and when you sold it: `), 'the picture says nothing to a screen reader');
  const link = await p.$eval('.save-pic a[download]', a => [a.getAttribute('download'), a.href.startsWith('blob:')]);
  assert.ok(/^as-is-[a-z0-9-]+\.png$/.test(link[0]) && link[1], `the download isn't the picture: ${link}`);
  await p.tap('[data-act="share-pic"]');
  const shared = await p.evaluate(() => window.__shared);
  assert.equal(shared.length, 1, 'Share it didn\'t open the share sheet');
  assert.deepEqual(shared[0].map(([n, t]) => [n, t]), [[link[0], 'image/png']]);
  assert.ok(shared[0][0][2] > 20000, 'the picture shared is nearly empty');
  // Its pixels: the house on both sides, light behind it.
  const px = await p.evaluate(async () => {
    const img = document.querySelector('.save-pic img'), cv = document.createElement('canvas');
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const x = cv.getContext('2d'); x.drawImage(img, 0, 0);
    const at = (a, b) => [...x.getImageData(a, b, 1, 1).data].slice(0, 3);
    return { corner: at(4, 4), left: at(300, 200), right: at(900, 200) };
  });
  assert.deepEqual(px.corner, [243, 238, 228], 'the picture\'s background isn\'t the page\'s light one');
  assert.notDeepEqual(px.left, px.corner, 'nothing drawn on the left');
  assert.notDeepEqual(px.right, px.corner, 'nothing drawn on the right');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// The seller's counter stays open: closing the offer sheet, or a reload, brings it back with Take it and Walk away,
// and the listing says it.
{
  const { c, p, errors } = await fresh();
  const found = await p.evaluate(() => {
    const A = window.__asis, S = A.S;
    for (let seed = 1; seed < 400; seed++) {
      const G = S.newGame(seed);
      for (const l of G.listings.filter(x => x.kind !== 'hot')) {
        for (const k of [0.9, 0.92, 0.94, 0.96]) {
          const amount = Math.round(l.asking * k / 500) * 500;
          if (!S.offerTerms(G, l, amount, 'hard', 'general').ok) continue;
          const r = S.makeOffer(JSON.parse(JSON.stringify(G)), l.id, amount, 'hard', 'general');
          if (r.status === 'countered') { A.G = G; A.ui.screen = 'town'; A.commit(); return { id: l.id, amount, counter: r.amount }; }
        }
      }
    }
    return null;
  });
  assert.ok(found, 'no listing found that counters');
  const takeIt = `Take it at $${found.counter.toLocaleString('en-US')}`;
  const openOffer = async () => { await p.tap(`.card[data-id="${found.id}"]`); await p.tap('.actions [data-act="offer"]'); };
  await openOffer();
  await p.fill('[data-input="amount"]', String(found.amount));
  await p.tap('[data-act="send-offer"]');
  assert.ok(await p.isVisible(`.sheet >> text=${takeIt}`), 'no counter');
  await p.tap('.sheet [data-act="close"]');
  assert.ok(await p.isVisible(`text=The seller countered at $${found.counter.toLocaleString('en-US')}.`), 'the listing doesn\'t say the seller countered');
  await p.tap('.actions [data-act="offer"]');
  assert.ok(await p.isVisible(`.sheet >> text=${takeIt}`), 'closing the sheet lost the counter');
  await p.reload();
  await openOffer();
  assert.ok(await p.isVisible(`.sheet >> text=${takeIt}`), 'a reload lost the counter');
  await p.tap(`.sheet [data-act="take-counter"]`);
  assert.equal(await p.evaluate(() => window.__asis.G.deal?.price), found.counter, 'taking the counter did not buy the house at it');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// The guided first flip in Easier, on a phone, the way a newcomer plays it: one button plans it the way buyers expect,
// the coach's 70% number is the one the plan and the offer sheet say, and an offer at it reads green, within the rule. When the seller turns it down, the coach
// says to go up or try another house. (A house whose seller turns that number down flat, found from the start of a
// run in Easier.)
{
  const { c, p, errors } = await fresh();
  const found = await p.evaluate(async () => {
    const A = window.__asis, S = A.S, V = await import('./js/views.js');
    for (let seed = 1; seed < 300; seed++) {
      const G = S.newGame(seed, { mode: 'easy' });
      for (const l of G.listings.filter(x => x.kind !== 'hot').sort((a, b) => a.asking - b.asking)) {
        const plan = S.advisedPlan(G, l.house), p = S.projections(G, l.house, l.house.levels, plan, 'gc', l.asking, S.payWith(G, l.asking)), line = V.ruleLine(p);
        if (line >= l.asking || p.profit < 0 || !S.offerTerms(G, l, line, S.payWith(G, line), 'general').ok) continue;
        const T = JSON.parse(JSON.stringify(G));
        T.listings.find(x => x.id === l.id).draft = { plan, contractor: 'gc' };
        if (S.makeOffer(T, l.id, line, S.payWith(T, line), 'general').status !== 'rejected') continue;
        G.coach = 'sales';
        A.G = G; A.ui.screen = 'town'; A.commit();
        return { id: l.id, line, plan };
      }
    }
    return null;
  });
  assert.ok(found, 'no house in Easier whose seller turns down the 70% rule\'s number');
  const money = n => `$${n.toLocaleString('en-US')}`;
  const coachSays = () => p.$eval('.coach p', e => e.textContent);
  // Planning it is one button on the plan screen, as the coach says, and every tile is still there to change.
  await p.tap(`.card[data-id="${found.id}"]`);
  assert.equal(await coachSays(), '3 of 7 Tap Plan the work, then Plan it the way that pays best.');
  await p.tap('.actions [data-act="plan"]');
  assert.equal(await coachSays(), '3 of 7 Tap Plan it the way that pays best, then look it over.');
  await p.tap('[data-act="plan-expected"]');
  assert.deepEqual(await p.evaluate(id => window.__asis.G.listings.find(x => x.id === id).draft?.plan, found.id), found.plan, 'the button didn\'t fill in the plan buyers expect');
  assert.equal(await coachSays(), `4 of 7 Offer ${money(found.line)} or less: the 70% rule.`, 'the coach doesn\'t say the 70% rule\'s number');
  assert.ok(await p.isVisible(`.page >> text=For this plan that's ${money(found.line)}`), 'the plan says another number');
  await p.tap('.row[data-area="kitchen"]');
  assert.ok((await p.$$('.sheet .tier:not([disabled])')).length >= 2, 'the tiles can\'t be changed after the button');
  await p.tap('.sheet [data-act="close"]');
  await p.tap('.actions [data-act="offer"]');
  await p.fill('[data-input="amount"]', String(found.line));
  await p.locator('[data-input="amount"]').blur();
  assert.equal(await p.$eval('[data-verdict]', e => e.dataset.verdict), 'good', 'an offer at the coach\'s number isn\'t green');
  assert.match(await p.$eval('.offer-live', e => e.textContent), /, within the 70% rule ·/, 'the line under the amount doesn\'t say it\'s within the rule');
  assert.ok(await p.isVisible('.sheet .coach >> text=5 of 7'), 'the coach didn\'t move on at its own number');
  // This seller turns it down flat. Try again brings the sheet back on the same amount, and the coach says to go up or
  // try another house, not to send it again; going up is the next step.
  await p.tap('[data-act="send-offer"]');
  assert.ok(await p.isVisible(`.sheet .result >> text=The seller turned down ${money(found.line)} flat.`), 'the seller didn\'t turn it down');
  await p.tap('.sheet [data-act="offer-again"]');
  const coachLine = () => p.$eval('.sheet .coach p', e => e.textContent);
  assert.equal(await coachLine(), '4 of 7 Turned down. Go up, or try another house: every lowball makes the seller firmer.', 'after a turn-down the coach said to send the same amount again');
  await p.tap('.sheet [data-act="amt"][data-d="5000"]');
  assert.equal(await coachLine(), '5 of 7 Pick an inspection, then send it.', 'going up wasn\'t the next step');
  await p.tap('.sheet [data-act="close"]');
  assert.match(await p.$eval('.coach p', e => e.textContent), /^4 of 7 Turned down\. Go up/, 'the listing\'s coach forgot the turn-down');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// A choice whose outcome is only a note says it: a counter the buyer walks away from leaves the listed screen as it
// was, so the toast tells you. A buyer who turns down half the credit brings back the same sheet without that choice,
// and it says they turned it down. (From the saved listing, with the dice set so each goes that way.)
{
  const { c, p, errors } = await fresh({ 'as-is.v1': listedSave });
  // Plays the saved run on a copy with the generator at r: offers taken until stop(G) says so, anything else answered.
  const search = (want) => p.evaluate(kind => {
    const A = window.__asis, S = A.S, base = JSON.stringify(A.G);
    for (let r = 1; r < 400; r++) {
      const G = JSON.parse(base);
      G.rng = r;
      for (let i = 0; i < 60 && G.deal && ['listed', 'contract'].includes(G.deal.phase); i++) {
        const q = G.deal.pending;
        const t = q && JSON.parse(JSON.stringify(G));
        if (kind === 'counter' && q?.kind === 'offer' && q.amount < G.deal.sale.price) {
          S.resolve(t, 'list');
          if (!t.deal.pending && /^The buyer walked away from the counter\.$/.test(t.deal.log[t.deal.log.length - 1].text)) { A.G = G; A.ui.screen = 'deal'; A.commit(); return q.amount; }
          break;
        }
        if (kind === 'half' && q?.kind === 'buyerInspection') {
          S.resolve(t, 'half');
          if (t.deal.pending?.halfTried) { A.G = G; A.ui.screen = 'deal'; A.commit(); return q.amount; }
          break;
        }
        if (q) { S.resolve(G, { offer: 'accept', final: 'accept', issue: 'leave' }[q.kind] || 'ok'); continue; }
        S.tick(G);
      }
    }
    return null;
  }, want);
  assert.ok(await search('counter'), 'no offer found whose buyer walks from a counter');
  await p.tap('.sheet [data-act="resolve"][data-c="list"]');
  assert.ok(await p.$eval('#layer', l => l.hidden), 'a sheet stayed up after the buyer walked');
  assert.equal(await p.$eval('#toast', t => (t.hidden ? '' : t.textContent)), 'The buyer walked away from the counter.', 'the buyer walked away without a word');
  await p.evaluate(text => { const A = window.__asis; A.G = A.S.loadSave(text); A.commit(); }, listedSave);
  const asked = await search('half');
  assert.ok(asked, 'no buyer\'s inspection found that turns down half');
  const dollars = n => `$${n.toLocaleString('en-US')}`;
  await p.tap('.sheet [data-act="resolve"][data-c="half"]');
  assert.ok(await p.isVisible(`.sheet .warn >> text=They turned down ${dollars(Math.round(asked / 200) * 100)}. They want the full ${dollars(asked)}.`), 'the sheet came back without saying the buyer turned down half');
  assert.ok(!await p.$('.sheet [data-c="half"]'), 'the sheet still offers half');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Renting a finished house out (asked twice) puts it on your rentals, under the market on the listings, with a line on
// what it rents for and clears a month, and the listings come up for the next house. Once the year's lease is up,
// Sell it (asked twice) brings it back as your house, ready to list.
{
  const { c, p, errors } = await fresh();
  const ready = await p.evaluate(seed => {
    const A = window.__asis, { S } = A;
    for (let s = seed; s < seed + 40; s++) {
      const G = S.newGame(s);
      const l = G.listings.slice().sort((x, y) => x.asking - y.asking).find(x => x.kind !== 'hot' && S.offerTerms(G, x, Math.round(x.asking * 1.15 / 500) * 500, 'cash', 'none').ok);
      if (!l || S.makeOffer(G, l.id, Math.round(l.asking * 1.15 / 500) * 500, 'cash', 'none').status !== 'accepted') continue;
      for (const a of ['hvac', 'plumbing', 'roof', 'electric']) if (G.deal.levels[a] < 2) S.setTier(G, G.deal, a, 1);
      S.startWork(G);
      for (let i = 0; i < 300 && G.deal && !['ready', 'closed'].includes(G.deal.phase); i++) { if (G.deal.pending) S.resolve(G, { crisis: 'sell', issue: 'fix', sloppy: 'keep', walkoff: 'gc' }[G.deal.pending.kind] || 'ok'); else S.tick(G); }
      while (G.deal?.pending) S.resolve(G, 'ok');
      if (G.deal?.phase !== 'ready' || !S.rentTerms(G).ok) continue;
      A.G = G; A.ui.screen = 'deal'; A.commit();
      return G.deal.house.address;
    }
    return null;
  }, SEED);
  assert.ok(ready, 'no house ready to rent');
  await p.tap('[data-details="later"] summary');
  await p.tap('[data-act="rent"]');
  assert.equal(await p.$eval('[data-act="rent"]', e => e.textContent), 'Yes: rent it out', 'Rent it out did not ask first');
  await p.tap('[data-act="rent"]');
  assert.deepEqual(await p.evaluate(() => [window.__asis.ui.screen, !!window.__asis.G.deal, window.__asis.G.rentals.length]), ['town', false, 1], 'renting it didn\'t bring up the listings');
  assert.match(await p.$eval('#toast', t => t.textContent), new RegExp(`^${ready} is rented out at \\$[\\d,]+ a month\\.`));
  assert.match(await p.$eval('.rentals li', e => e.textContent.replace(/\s+/g, ' ')), /Rents for \$[\d,]+ (and (clears|loses) about \$[\d,]+ a month|a month and about breaks even)\. So far [−+]\$[\d,]+\. Empty until .* You can sell it once the lease is up/);
  assert.equal(await p.$eval('.rent-note', e => e.textContent), 'What each clears is after the mortgage, tax, insurance, upkeep and repairs.');
  assert.match(await p.$eval('.wait p:last-child', e => e.textContent), /your rentals run while you wait\.$/, 'the wait line says waiting costs nothing, with rentals running');
  assert.ok(!await p.$('[data-act="sell-rental"]'), 'Sell it before the lease is up');
  assert.ok(!await p.$('nav.tabs [data-to="deal"]'), 'a Your house tab with no house on the go');
  // (With cash enough that the rental doesn't come back to be sold for want of it while the year goes by.)
  await p.evaluate(() => { const A = window.__asis; A.G.cash = Math.max(A.G.cash, 100000); for (let i = 0; i < 20 && !A.S.leaseUp(A.G.rentals[0]); i++) A.S.waitMonth(A.G); A.commit(); });
  await p.tap('[data-act="sell-rental"]');
  assert.equal(await p.$eval('[data-act="sell-rental"]', e => e.textContent), 'Yes: sell it', 'Sell it did not ask first');
  await p.tap('[data-act="sell-rental"]');
  assert.deepEqual(await p.evaluate(() => [window.__asis.ui.screen, window.__asis.G.deal?.phase, window.__asis.G.rentals.length]), ['deal', 'ready', 0], 'Sell it didn\'t bring the house back to list');
  assert.ok(await p.isVisible('.phase >> text=Ready to list') && await p.isVisible('[data-act="list"]'), 'no Ready to list screen');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Looking at a room on a listing, or opening its plan without choosing anything, makes no plan: no 'Your plan: $0 of
// work' on its card. Choosing a tier does.
{
  const { c, p, errors } = await fresh();
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed); A.ui.screen = 'town'; A.commit(); }, SEED);
  const id = await p.$eval('.card', e => +e.dataset.id);
  const draft = () => p.evaluate(i => window.__asis.G.listings.find(l => l.id === i).draft, id);
  await p.tap(`.card[data-id="${id}"]`);
  await p.tap('svg.art g.hot[data-area="kitchen"]');
  await p.tap('.sheet [data-act="close"]');
  await p.tap('[data-act="plan"]');
  await p.tap('.back[data-act="listing"]');
  await p.tap('.back[data-act="go"]');
  assert.equal(await draft(), undefined, 'looking made a plan');
  assert.ok(!await p.$(`.card[data-id="${id}"] .draft`), 'the card shows a plan nobody made');
  await p.tap(`.card[data-id="${id}"]`);
  await p.tap('[data-act="plan"]');
  await p.tap('.row[data-area="kitchen"]');
  await p.tap('.sheet .tier[data-t="1"]');
  await p.tap('.sheet [data-act="close"]');
  await p.tap('.back[data-act="listing"]');
  await p.tap('.back[data-act="go"]');
  assert.equal((await draft())?.plan.kitchen, 1, 'choosing a tier made no plan');
  assert.ok(await p.$(`.card[data-id="${id}"] .draft`), 'the card doesn\'t show the plan');
  // When it sells to another buyer in a month you wait, the month's note says so, and it's with the houses that got away.
  await p.evaluate(i => { const A = window.__asis; A.G.listings.find(l => l.id === i).kind = 'hot'; A.commit(); }, id);
  const listed = () => p.evaluate(i => window.__asis.G.listings.some(l => l.id === i), id);
  for (let i = 0; i < 12 && await listed(); i++) await p.tap('[data-act="wait"]');
  assert.ok(!await listed(), 'the planned house never sold');
  assert.match(await p.$eval('#toast', t => t.textContent), / 1 house you planned sold\.$/, 'the month\'s note doesn\'t say the planned house sold');
  assert.ok(await p.$eval('details.passed', e => e.textContent.includes('Sold to another buyer before you made an offer.')), 'the planned house isn\'t with the houses that got away');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Going broke by walking away after an inspection reaches past runs, and the end card says it, not a note on the fee.
{
  const { c, p, errors } = await fresh();
  const seed = await p.evaluate(() => {
    const A = window.__asis, S = A.S;
    for (let s = 1; s < 300; s++) {
      const G = S.newGame(s);
      G.flips.push({ address: '1 Test St', hood: 'maple', weeks: 20, profit: -5000, how: 'sold' });
      G.cash = 21000;
      const l = G.listings.find(x => x.kind !== 'hot' && S.offerTerms(G, x, x.asking, 'hard', 'full').ok);
      if (!l) continue;
      S.makeOffer(G, l.id, l.asking, 'hard', 'full');
      if (G.deal?.pending?.kind === 'inspection') { A.G = G; A.ui.screen = 'deal'; A.commit(); return s; }
    }
    return null;
  });
  assert.ok(seed, 'no house found to walk away from');
  await p.tap('.sheet [data-act="insp-choice"][data-c="walk"]');
  assert.ok(await p.isVisible('.sheet >> text=Out of the business'), 'walking away into broke showed no end card');
  assert.ok(!/inspection fee is gone/.test(await p.$eval('#toast', t => (t.hidden ? '' : t.textContent))), 'a note about the fee over the end card');
  assert.ok((await runsIn(p)).some(r => r.seed === seed && r.result === 'broke'), 'going broke by walking away never reached past runs');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// On a small phone a toast is as wide as its words allow, at the bottom, off the date and the cash. A month waited says
// the day it is now and what changed on the board, and the page goes up to the listings. Changing the price says
// what it's now, and going ahead after an inspection says the house is yours.
{
  const { c, p, errors } = await fresh({}, null, { ...phone, viewport: { width: 320, height: 568 } });
  await p.evaluate(seed => { const A = window.__asis; A.G = A.S.newGame(seed); A.ui.screen = 'town'; A.commit(); }, SEED);
  const before = await p.evaluate(() => window.__asis.G.listings.map(l => [l.id, l.asking]));
  await p.tap('[data-act="wait"]');
  const after = await p.evaluate(() => window.__asis.G.listings.map(l => [l.id, l.asking]));
  const had = new Map(before), has = new Map(after);
  const board = [[before.filter(([id]) => !has.has(id)).length, 'sold'], [after.filter(([id]) => !had.has(id)).length, 'new'],
    [after.filter(([id, a]) => had.has(id) && a < had.get(id)).length, 'price cut']].filter(([n]) => n).map(([n, w]) => `${n} ${w}${w === 'price cut' && n > 1 ? 's' : ''}`).join(', ');
  const said = await p.$eval('#toast', t => t.textContent);
  assert.ok(said.startsWith(`Mar 29, 2027: ${board}.`), `the month's toast doesn't say the day and what changed (${said}; ${board})`);
  const where = await p.evaluate(() => {
    const t = document.getElementById('toast').getBoundingClientRect(), c = document.querySelector('.top .cash').getBoundingClientRect();
    return { width: t.width, height: t.height, over: t.top < c.bottom && t.bottom > c.top, onScreen: t.bottom <= innerHeight };
  });
  // Squeezed means wrapped in a narrow box: one line, or at least 250 px wide.
  assert.ok((where.width >= 250 || where.height <= 44) && !where.over && where.onScreen, `the toast is squeezed, over the cash or off the screen (${JSON.stringify(where)}: ${said})`);
  await until(() => p.evaluate(() => {
    const h = document.querySelector('section[data-k="listings"] h2').getBoundingClientRect().top, bar = window.__asis.pinnedBottom();
    return h >= bar - 1 && h < bar + 40;
  }), 3000, 'after waiting a month the listings weren\'t brought up under the top bar');
  // Changing the price.
  await p.evaluate(text => { const A = window.__asis; A.G = A.S.loadSave(text); A.ui.screen = 'deal'; A.ui.open = { price: true }; A.commit(); }, listedSave);
  const was = await p.evaluate(() => window.__asis.G.deal.sale.price);
  await p.tap('[data-act="lp"][data-d="-5000"]');
  await p.tap('[data-act="reprice"]');
  assert.equal(await p.$eval('#toast', t => t.textContent), `Dropped the price to $${(was - 5000).toLocaleString('en-US')}.`, 'a price drop said nothing');
  // At 320 px a price field shows all of a seven-figure price, and a price that rounds to the agent's number says so.
  const fits = sel => p.$eval(sel, e => e.scrollWidth <= e.clientWidth);
  await p.evaluate(() => { const A = window.__asis; A.ui.open.price = true; A.ui.listPrice = 2250000; A.render(); });
  assert.ok(await fits('[data-input="listPrice"]'), 'at 320 px the list price field cuts off $2,250,000');
  await p.evaluate(() => { const A = window.__asis, mid = A.S.agentRange(A.G, A.G.deal).mid; A.ui.listPrice = mid - 400; A.render(); return mid; });
  const vsAgent = await p.$eval('[data-live="rp-pct"], [data-live="lp-pct"]', e => e.textContent);
  assert.equal(vsAgent, 'at the agent\'s number', `a price just under the agent's number says '${vsAgent}'`);
  await p.evaluate(() => {
    const A = window.__asis, G = A.G = A.S.newGame(2024);
    G.cash = 3000000;
    const l = G.listings[0];
    Object.assign(A.ui, { screen: 'listing', listing: l.id, offer: { amount: 2250000, financing: 'hard', inspection: 'general', result: null, address: l.house.address, asking: l.asking } });
    A.commit();
  });
  assert.ok(await fits('[data-input="amount"]'), 'at 320 px the offer field cuts off $2,250,000');
  await p.evaluate(() => { const A = window.__asis; A.ui.offer = null; A.ui.listing = null; A.ui.screen = 'town'; A.render(); });
  // Going ahead after the inspection.
  const address = await p.evaluate(() => {
    const A = window.__asis, S = A.S;
    for (let s = 1; s < 300; s++) {
      const G = S.newGame(s);
      const l = G.listings.find(x => x.kind !== 'hot' && S.offerTerms(G, x, x.asking, 'hard', 'general').ok);
      if (!l) continue;
      S.makeOffer(G, l.id, l.asking, 'hard', 'general');
      if (G.deal?.pending?.kind === 'inspection') { A.G = G; A.ui.screen = 'deal'; A.commit(); return l.house.address; }
    }
    return null;
  });
  assert.ok(address, 'no house found with an inspection to go ahead from');
  await p.tap('.sheet [data-act="insp-choice"][data-c="proceed"]');
  assert.equal(await p.$eval('#toast', t => t.textContent), `Closed. You own ${address}.`, 'going ahead after the inspection said nothing');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// With the keyboard up (the screen 508 px tall), the offer sheet keeps what the typed amount makes and leaves on the
// screen, under the field, and Send stays at the sheet's foot. The chip for the amount set is marked.
{
  const { c, p, errors } = await fresh({}, null, { ...phone, viewport: { width: 390, height: 508 } });
  const asking = await p.evaluate(seed => {
    const A = window.__asis, G = A.S.newGame(seed);
    const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => x.kind !== 'hot');
    l.draft = { plan: Object.fromEntries(A.AREA_IDS.map(a => [a, 0])), contractor: 'gc' };
    l.draft.plan.kitchen = 1;
    A.G = G; Object.assign(A.ui, { screen: 'listing', listing: l.id }); A.commit();
    return l.asking;
  }, SEED);
  await p.tap('.actions [data-act="offer"]');
  await p.tap('.sheet [data-act="amt-set"]:last-child');
  assert.deepEqual(await p.$$eval('.sheet [data-act="amt-set"]', els => els.map(e => e.getAttribute('aria-pressed'))), ['false', 'false', 'false', 'true'], 'the Asking chip isn\'t marked once the offer is at asking');
  const was = await p.$eval('[data-live="offer-net"]', e => e.textContent);
  const amount = Math.round(asking * 0.8 / 1000) * 1000;
  await p.tap('[data-input="amount"]');
  await p.keyboard.type(String(amount), { delay: 10 });
  const seen = await p.evaluate(() => {
    const on = el => { const r = el.getBoundingClientRect(), s = document.querySelector('.sheet').getBoundingClientRect(); return r.top >= Math.max(0, s.top) && r.bottom <= Math.min(innerHeight, s.bottom); };
    const line = document.querySelector('[data-live="offer-net"]');
    return { focused: document.activeElement?.dataset.input, line: on(line), text: line.textContent, send: on(document.querySelector('[data-act="send-offer"]')) };
  });
  const left = await p.evaluate(a => { const { G, S, ui } = window.__asis; return S.offerTerms(G, G.listings.find(l => l.id === ui.listing), a, 'hard', 'general').left; }, amount);
  assert.equal(seen.focused, 'amount', 'the amount field lost the focus while typing');
  assert.ok(seen.line && seen.send, `with the keyboard up, the offer's result or Send is off the screen (${JSON.stringify(seen)})`);
  assert.ok(seen.text !== was && seen.text.endsWith(`leaves $${left.toLocaleString('en-US')}`) && /^(Makes|Loses) about \$[\d,]+ at this price/.test(seen.text), `the offer's result didn't follow the typing (${seen.text}; was ${was})`);
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// While Keep going runs, the week's news is on the screen: the newest note, in the bar over the buttons, while it's
// from this week or last (each week is checked as it's drawn). A tap on it goes to the notes. (A long job by the
// budget crew, which has plenty to say.)
{
  const { c, p, errors } = await fresh();
  await p.evaluate(() => {
    const A = window.__asis, S = A.S, G = S.newGame(4242);
    const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => x.kind !== 'hot');
    l.draft = { plan: Object.fromEntries(A.AREA_IDS.map(a => [a, l.house.levels[a] < 3 ? 2 : 0])), contractor: 'budget' };
    const r = S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
    if (r.status === 'countered') S.takeCounter(G, l.id);
    S.startWork(G);
    A.G = G; A.ui.screen = 'deal'; A.commit();
    window.__weeks = [];
    new MutationObserver(() => {
      const { G: g, ui } = window.__asis, d = g.deal, e = d?.log[d.log.length - 1];
      if (!ui.running || d?.phase !== 'reno' || window.__weeks.some(w => w.week === g.week)) return;
      const t = document.querySelector('.ticker'), b = t?.getBoundingClientRect();
      window.__weeks.push({ week: g.week, fresh: !!e && e.w >= g.week - 1, text: e?.text, shown: t?.textContent || '', on: !!b && b.top >= 0 && b.bottom <= innerHeight });
    }).observe(document.getElementById('main'), { childList: true, subtree: true, characterData: true });
  });
  // The job's first note (when the crew starts) is in the bar: a tap goes to the notes.
  await p.tap('.ticker[data-act="notes"]');
  await until(() => p.evaluate(() => {
    const h = document.getElementById('notes').getBoundingClientRect(), bar = window.__asis.pinnedBottom();
    return h.top >= bar - 1 && h.bottom <= document.querySelector('main > section[data-k="clock"]').getBoundingClientRect().top && (h.top < bar + 40 || scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
  }), 3000, 'a tap on the week\'s news didn\'t go to the notes');
  await p.evaluate(() => scrollTo(0, 0));
  for (let i = 0; i < 24; i++) {
    const s = await p.evaluate(() => ({ phase: window.__asis.G.deal?.phase, pending: window.__asis.G.deal?.pending?.kind, fresh: window.__weeks.filter(w => w.fresh).length }));
    if (s.phase !== 'reno' || s.fresh >= 6) break;
    // A decision is settled, and the next round looks again (another can be waiting, or the work can be done).
    if (s.pending) { await p.evaluate(() => { const A = window.__asis; A.S.resolve(A.G, { sloppy: 'keep', walkoff: 'gc', crisis: 'borrow', issue: 'leave' }[A.G.deal.pending.kind] || 'ok'); A.commit(); }); continue; }
    await p.tap('[data-act="run"]');
    await until(() => p.evaluate(() => !window.__asis.ui.running), 20000, 'Keep going never stopped');
  }
  const weeks = await p.evaluate(() => window.__weeks);
  const news = weeks.filter(w => w.fresh);
  assert.ok(news.length >= 3, `too few weeks with news to check (${weeks.length} weeks)`);
  assert.deepEqual(news.filter(w => !w.on || !w.shown.includes(w.text)), [], 'a week\'s news wasn\'t on the screen while Keep going ran');
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// With the keyboard up (here the screen shrunk to 508 px, as Android's keyboard does), the price field you're typing in
// isn't left under the pinned week clock: the clock lets go while a field has the focus.
{
  const { c, p, errors } = await fresh({ 'as-is.v1': listedSave }, null, { ...phone, viewport: { width: 390, height: 508 } });
  await p.evaluate(() => { const A = window.__asis; A.ui.screen = 'deal'; A.ui.open = { price: true }; A.render(); });
  // The field just above the bottom of the screen, where the clock is, then focused and brought into view the way a
  // browser does it.
  await p.evaluate(() => { const f = document.querySelector('[data-input="listPrice"]'); scrollBy(0, f.getBoundingClientRect().bottom - innerHeight + 10); });
  const where = await p.evaluate(() => {
    const f = document.querySelector('[data-input="listPrice"]');
    f.focus(); f.scrollIntoView({ block: 'nearest' });
    const r = f.getBoundingClientRect(), k = document.querySelector('main > section[data-k="clock"]').getBoundingClientRect();
    return { field: [Math.round(r.top), Math.round(r.bottom)], clock: Math.round(k.top), focused: document.activeElement === f };
  });
  assert.ok(where.focused && where.field[0] >= 0 && where.field[1] <= Math.min(508, where.clock), `the focused price field is under the week clock (${JSON.stringify(where)})`);
  assert.deepEqual(errors, [], 'errors on the page');
  await c.close();
}

// Works offline once it has been opened. The server goes down as well as the browser: in some Chromium builds the
// browser's offline switch alone doesn't stop the service worker's own requests, and this passed with no copy at all.
await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 });
const title = await page.title();
// The page opened from a link with a query string (a shared link's ?fbclid=…) is kept in the copy under its plain
// address: see the release below.
await page.goto(base + '?x=1');
await page.goto(base);
net = 'down';
await ctx.setOffline(true);
await page.reload();
assert.equal(await page.title(), title, 'the page did not open offline');
await ctx.setOffline(false);

// On a connection that's up but not answering, it opens from the copy too, after the worker's few seconds' wait for
// the network: the page and every file it loads (were any of them left waiting on the network, it wouldn't open).
net = 'stalled';
const t0 = Date.now();
await page.reload({ timeout: 10000 }).catch(() => {});
const took = Date.now() - t0;
assert.ok(took < 8000, `the page took ${took} ms to open on a stalled connection`);
assert.equal(await page.title(), title, 'the page did not open on a stalled connection');
await unstall();

// On a connection that answers for the page but then holds on to the files it loads, it opens too: after the same
// wait, a file the copy has comes from it, and the rest of that page's files come from it straight away.
net = 'files stalled';
const t1 = Date.now();
await page.reload({ timeout: 10000 }).catch(() => {});
const took1 = Date.now() - t1;
assert.ok(took1 < 7000 && await page.evaluate(() => document.readyState) === 'complete', `the page took ${took1} ms to open when the files it loads stalled`);
await unstall();

// But never as a mix of two releases: a page the network has started sending newer files than the copy's (here the
// next release's css, the page itself unchanged), or a page newer than the copy's, waits on for the network.
const waitsForNetwork = async what => {
  await page.reload({ timeout: 5500 }).catch(() => {});
  assert.notEqual(await page.evaluate(() => document.readyState), 'complete', what);
};
release = 'files';
net = 'scripts stalled';
await waitsForNetwork("the copy's scripts opened a page beside the next release's css");
release = false;
await unstall();
await page.waitForFunction(() => document.readyState === 'complete');
release = true;
net = 'files stalled';
await waitsForNetwork("the copy's files opened the next release's page");
await unstall();
await page.waitForFunction(() => document.readyState === 'complete');

// A new release: every file in the new copy comes from the server, though the browser still has its own copies of
// the old ones for ten minutes. (The next release changes index.html, and so FILES in sw.js, as a real one does.)
release = true;
await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
await until(() => page.evaluate(async () => !!(await (await caches.match('index.html'))?.text())?.includes('<!-- the next release -->')),
  10000, "the new release's offline copy kept the old index.html");
// With the network down, the page opens from the new release's copy, not from an old page kept under ?x=1 (which
// would run the old index.html with the new release's files).
net = 'down';
await ctx.setOffline(true);
await page.reload();
assert.equal(await page.evaluate(() => [...document.childNodes].some(n => n.nodeType === Node.COMMENT_NODE && n.data.includes('the next release'))), true,
  'offline after a release, the page opened from an old copy kept under its query string');
assert.deepEqual(await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r => r.url).filter(u => u.includes('?'))), [],
  'the copy kept a page under its query string');
await ctx.setOffline(false);
net = 'up';
release = false;

assert.deepEqual(problems.filter(p => !p.startsWith('failed:')), [], 'problems while using it');

// The one-file copy (npm run build) still builds and runs: opened from a file, it starts a run with nothing going
// wrong, knows it's the one-file copy, and registers no service worker. Skipped, saying so, without esbuild.
let esbuild = true;
try { require.resolve('esbuild', { paths: [root] }); } catch { esbuild = false; }
if (!esbuild) console.log('Skipped the one-file copy: esbuild isn\'t installed (npm install).');
else {
  execSync('node scripts/build.mjs', { cwd: root, stdio: 'pipe' });
  const c = await browser.newContext(phone);
  await c.addInitScript(() => {
    const sw = navigator.serviceWorker;
    if (sw) { const register = sw.register.bind(sw); sw.register = (...a) => { window.__swAsked = true; return register(...a); }; }
  });
  const p = await c.newPage();
  const errors = [], elsewhere = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('request', r => { if (!/^(file|data):/.test(r.url())) elsewhere.push(r.url()); });
  await p.goto(pathToFileURL(join(root, 'dist/as-is.html')).href);
  await p.tap('[data-act="new"]');
  await p.tap('[data-act="start-run"][data-mode="easy"]');
  assert.ok((await p.$$('.card')).length >= 5, 'the one-file copy didn\'t start a run');
  await p.tap('.card');
  assert.ok((await p.$$('svg.art g.hot')).length >= 9, 'the one-file copy didn\'t open a listing');
  assert.ok(await p.evaluate(() => document.documentElement.hasAttribute('data-single')), 'the one-file copy doesn\'t know it\'s the one-file copy');
  // Its host may block downloads: a ledger has no Save the before and after.
  assert.equal(await p.evaluate(() => window.__asis.ui.single), true, 'the one-file copy would offer to save a picture');
  assert.equal(await p.evaluate(async () => !!window.__swAsked || (await navigator.serviceWorker?.getRegistrations().catch(() => []))?.length > 0), false, 'the one-file copy registered a service worker');
  assert.deepEqual(errors, [], 'errors in the one-file copy');
  assert.deepEqual(elsewhere, [], 'the one-file copy loaded something from elsewhere');
  await c.close();
}

await browser.close();
server.close();

// sw.js changes whenever a file it keeps does, so a release replaces the whole offline copy at once: FILES in sw.js is
// a fingerprint of every file in SHELL (sha1 of each, in the list's order, an address like './' read as its
// index.html; the first 8 hex of the sha1 of those).
const sw = await readFile(join(root, 'sw.js'), 'utf8');
const shell = [...sw.match(/SHELL = \[([^\]]*)\]/)[1].replace(/\/\/.*/g, '').matchAll(/'([^']*)'/g)].map(m => m[1]);
const all = createHash('sha1');
for (const f of shell) all.update(createHash('sha1').update(await readFile(join(root, f.endsWith('/') ? f + 'index.html' : f))).digest());
const files = all.digest('hex').slice(0, 8);
assert.equal(sw.match(/const FILES = '([0-9a-f]*)'/)?.[1], files, `a file sw.js keeps for offline has changed: set FILES in sw.js to '${files}'`);
console.log('all good');
