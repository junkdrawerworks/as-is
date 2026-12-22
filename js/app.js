// The controller: the saved run, what's on screen, and what every button does.
import * as S from './sim.js';
import * as V from './views.js';
import { guardEdges } from './edge-guard.js';
import { AREA_IDS, MODE_IDS, HOODS } from './data.js';

const KEY = 'as-is.v1', RUNS = 'as-is.runs', UNREADABLE = 'as-is.v1.unreadable', RECORDS = 'as-is.records';
// The screens that aren't about the run being played: no top bar, no guided line, no sheet over them.
const OFF_RUN = ['title', 'help', 'modes', 'past', 'past-ledger'];
// Site data can be blocked (a private window, a browser set not to keep it) or full: every read and write is tried.
const store = {
  raw(k) { try { return localStorage.getItem(k); } catch { return null; } },
  put(k, text) { try { localStorage.setItem(k, text); return true; } catch { return false; } },
  get(k) { try { return JSON.parse(store.raw(k)); } catch { return null; } },
  set(k, v) { return store.put(k, JSON.stringify(v)); },
  del(k) { try { localStorage.removeItem(k); } catch { /* nothing to remove */ } },
};
// Whether this browser keeps site data at all: one test write. Without it, and outside the Artifact viewer (whose
// snapshot hands the run back after a reload), a run lasts as long as the page, and the title says so.
const keeps = store.put('as-is.check', '1');
store.del('as-is.check');
const NO_STORE = 'This browser isn\'t keeping site data, so this run ends when the page closes.';

// The saved run is checked before it's played. One that can't be played (damaged, or from another version) is copied
// to its own key before anything can write over it, in case a later version can read it, and the title says so.
let lastText = store.raw(KEY); // the save as this page last read or wrote it
let G = S.loadSave(lastText);
let committed = G ? lastText : null; // the run as last saved, to go back to if an action breaks partway
let unreadable = null;
if (lastText && !G) {
  const kept = store.raw(UNREADABLE);
  unreadable = { kept: kept === lastText || (!kept && store.put(UNREADABLE, lastText)) };
}
// A link to a town someone shared (?town=123&mode=standard, from Share this town): the title offers to start a run in
// it. The address loses the town at once, so a reload or an icon saved to the home screen doesn't offer it again.
const SITE = 'https://as-is.junkdrawer.works/';
const shared = (() => {
  try {
    const q = new URLSearchParams(location.search), t = q.get('town');
    if (!/^\d{1,10}$/.test(t || '') || !S.isTown(+t)) return null;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* the address stays */ }
    return { town: +t, mode: MODE_IDS.includes(q.get('mode')) ? q.get('mode') : 'standard' };
  } catch { return null; }
})();
// The link to a town: at this address, or the game's own from the one-file copy (shown inside another site).
const townLink = (town, mode) => `${!document.documentElement.hasAttribute('data-single') && /^https?:$/.test(location.protocol) ? location.origin + location.pathname : SITE}?town=${town}&mode=${mode}`;
const ui = {
  shared, single: document.documentElement.hasAttribute('data-single'),
  screen: G && !G.over && !shared ? 'home' : 'title', prev: null, tab: 'inside', view: 'after', listing: null, area: null, preview: null,
  hood: null, pick: null, offer: null, running: false, listPrice: null, stage: false, flip: null, open: {}, unreadable,
  noStore: !keeps && !window.claude?.hot ? NO_STORE : '',
};
if (ui.screen === 'home') ui.screen = G.deal ? 'deal' : 'town';

const top = document.getElementById('top'), main = document.getElementById('main'), layer = document.getElementById('layer');
const guard = guardEdges({ surfaces: [] });
const watched = new WeakSet();

// ---------- Drawing ----------
// A screen, and a sheet, is a list of named parts. Each part sits in its own element and is replaced only when its
// HTML changes, so what didn't change keeps its place, its scroll and its focus.
const drawn = new WeakMap();
function patch(box, parts, tag = 'section') {
  const keys = parts.map(s => s[0]).join('|');
  let last = drawn.get(box);
  if (!last || box.dataset.keys !== keys) {
    box.dataset.keys = keys;
    box.innerHTML = parts.map(([k]) => `<${tag} data-k="${k}"></${tag}>`).join('');
    drawn.set(box, last = new Map());
  }
  for (const [k, html] of parts) {
    if (last.get(k) === html) continue;
    const el = box.querySelector(`:scope > [data-k="${k}"]`);
    // Never replace a field while someone is typing in it: only the bits marked data-live (a percentage, a button
    // that carries the typed number) follow along, and the rest of the part is redrawn once the field is left.
    const typing = document.activeElement?.matches?.('input[data-input], textarea[data-input="code"]') && el.contains(document.activeElement);
    if (typing) { live(el, html); continue; }
    last.set(k, html);
    el.innerHTML = html;
  }
}
function live(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  for (const n of t.content.querySelectorAll('[data-live]')) {
    const o = el.querySelector(`[data-live="${n.dataset.live}"]`);
    if (!o) continue;
    if (o.innerHTML !== n.innerHTML) o.innerHTML = n.innerHTML;
    if ('disabled' in o) o.disabled = n.hasAttribute('disabled');
  }
}

// The screen's parts, with the guided first flip's line on top while it's on.
function screen() {
  const parts = screenParts(), c = G && !OFF_RUN.includes(ui.screen) ? V.coach(G, ui) : '';
  return c ? [['coach', c], ...parts] : parts;
}
function screenParts() {
  switch (ui.screen) {
    case 'title': return V.title(G, ui, getRuns(), getRecords());
    case 'modes': return V.modes(G, ui, getRuns());
    case 'help': return V.help(G);
    case 'town': return V.town(G, ui);
    case 'listing': return V.listing(G, ui);
    case 'plan': return V.plan(G, ui);
    case 'deal': return V.deal(G, ui);
    case 'record': return V.record(G);
    case 'ledger': return V.ledger(G, ui, G.flips[ui.flip], false);
    // A past run's record and its ledgers (gone, if another tab's runs pushed it out: the menu).
    // (Its line, without a kept record; then its town.)
    case 'past': case 'past-ledger': {
      const rec = getRecords().find(e => e.seed === ui.past), row = getRuns().find(r => r.seed === ui.past);
      if (!row || (ui.screen === 'past-ledger' && !rec?.flips[ui.flip])) { ui.screen = 'title'; return V.title(G, ui, getRuns(), getRecords()); }
      return ui.screen === 'past-ledger' ? V.ledger(rec, ui, rec.flips[ui.flip], false, true) : [...(rec ? V.record(rec, row) : V.pastHead(row)), ...V.townAgain(G, ui, row)];
    }
    default: return V.town(G, ui);
  }
}

// The sheet over the screen, if any, and whether tapping outside it closes it.
function sheet() {
  if (!G || OFF_RUN.includes(ui.screen)) return [null];
  // The end card stays off the record and its ledgers, which it offers to show.
  if ((G.over || (G.won && !G.wonSeen)) && !G.deal && !['record', 'ledger'].includes(ui.screen)) return [V.endCard(G)];
  if (G.deal?.pending && ['deal', 'plan'].includes(ui.screen) && !ui.listing) return [V.decision(G, ui)];
  if (ui.offer) return [V.offerSheet(G, ui), true];
  if (ui.area) return [V.areaSheet(G, ui), true];
  return [null];
}

// The same sheet stays on screen while it's open: a tap inside it patches its parts and leaves its scroll alone.
// Only a sheet that wasn't there before slides in.
let layerKey = null;
function drawLayer(s, closable) {
  if (!s) {
    if (layerKey !== null) { layer.innerHTML = ''; layer.hidden = true; document.body.classList.remove('locked'); layerKey = null; }
    return;
  }
  let box = layer.querySelector('.sheet');
  if (s.key !== layerKey) {
    layer.innerHTML = `<div class="scrim"></div><div class="sheet opening${s.cls ? ` ${s.cls}` : ''}" role="dialog" aria-modal="true" tabindex="-1"></div>`;
    layer.hidden = false;
    document.body.classList.add('locked');
    layerKey = s.key;
    box = layer.querySelector('.sheet');
    box.addEventListener('animationend', e => { if (e.target === box) box.classList.remove('opening'); });
  }
  layer.querySelector('.scrim').dataset.act = closable ? 'close' : '';
  box.setAttribute('aria-label', s.label);
  patch(box, s.parts, 'div');
  if (document.activeElement === document.body || !layer.contains(document.activeElement)) box.focus({ preventScroll: true });
}

let lastTop = '', rendering = false, again = false;
// Drawing can set off events that ask for another drawing (a field that loses focus as it's replaced): those wait
// for this one to finish, then it draws once more.
function render() {
  if (rendering) { again = true; return; }
  rendering = true;
  try {
    for (let i = 0; i < 3; i++) { again = false; draw(); if (!again) break; }
  } catch (err) {
    console.error(err);
    broken();
  } finally { rendering = false; }
}
// A screen that fails to draw gets a plain panel with a way off it, not a blank page. Drawing never saves, so the run
// is as it was.
function broken() {
  drawLayer(null);
  delete main.dataset.keys;
  main.innerHTML = `<div class="page broken"><p>Something on this screen didn't draw. Your run is saved as it was.</p>
    <div class="actions"><button class="btn" data-act="title">Menu</button><button class="btn primary" data-act="go" data-to="town">Back to the listings</button></div></div>`;
}
let lastArea = null, lastDeal;
// When the house moves on (bought, listed, sold) or a different house comes along, the last screen's choices don't
// carry over: no rent confirmation left armed, no staging ticked for the next house, no typed price, no open folds.
// The house's screen then opens at its top, with the house in view: its FOR SALE sign once listed, the contract's
// steps once an offer is taken, the plan, the ledger. (The screen it came from was often scrolled down to the button
// that moved it on, and the next one would otherwise open on old notes.)
function dealMoved() {
  const d = G?.deal, now = d ? `${d.listingId}:${d.phase}` : '';
  const moved = lastDeal !== undefined && now !== lastDeal;
  lastDeal = now;
  if (!moved) return false;
  Object.assign(ui, { confirmRent: false, confirmSell: null, listPrice: null, stage: false, open: {} });
  return !!d && (ui.screen === 'deal' || (ui.screen === 'plan' && !ui.listing));
}
function draw() {
  if (ui.area !== lastArea) { ui.split = null; lastArea = ui.area; }
  const toTop = dealMoved();
  if (G && !OFF_RUN.includes(ui.screen)) {
    if (ui.screen === 'deal' && !G.deal) ui.screen = 'town';
    if (ui.screen === 'plan' && !ui.listing && G.deal?.phase !== 'plan') ui.screen = 'deal';
  }
  document.body.classList.toggle('show-foot', OFF_RUN.includes(ui.screen));
  const t = V.header(G, ui);
  if (t !== lastTop) { top.innerHTML = t; lastTop = t; }
  top.hidden = !t;
  // While the same sheet stays open, what's behind it waits: a tier tap doesn't also redraw the plan and the house
  // under the scrim (on a slow phone that was most of the tap's time). It's drawn when a sheet opens and when it closes.
  const [s, closable] = sheet();
  if (!s || s.key !== layerKey) patch(main, screen());
  drawLayer(s, closable);
  if (toTop) window.scrollTo({ top: 0, behavior: motion() });
  for (const ba of document.querySelectorAll('[data-ba]')) if (!watched.has(ba)) { watched.add(ba); guard.watch(ba); }
}

// Saving checks first that the save is still the one this page last read or wrote. Another tab (or the installed app
// beside a browser tab) may have moved the run on: then this page takes that run up instead of writing over it, and
// what it was about to save is dropped. Returns false when it did that.
function save() {
  if (!G) return true;
  const text = JSON.stringify(G);
  if (caughtUp(text)) return false;
  committed = text;
  if (putSave(text)) lastText = text; else unsaved();
  return true;
}
// The run being played comes first: with site data full, the past runs' records stored beside it make room for it,
// oldest first.
function putSave(text) {
  if (store.put(KEY, text)) return true;
  for (let recs = S.readRecords(store.get(RECORDS)); recs.length;) {
    recs = recs.slice(0, -1);
    if (!store.set(RECORDS, recs)) store.del(RECORDS);
    memRecords = recs;
    if (store.put(KEY, text)) return true;
  }
  return false;
}
// The first save in a run that the browser won't keep says so, once (the viewer's snapshot keeps it there).
let warned = null;
function unsaved() {
  if (window.claude?.hot || warned === G.seed) return;
  warned = G.seed;
  toast(NO_STORE);
}
// Going broke is recorded here, in one place, however it came about (a sale, walking away after an inspection).
function commit() { const saved = save(); if (G?.over) recordRun(G.over.reason === 'priced-out' ? 'priced-out' : 'broke'); render(); return saved; }

const MOVED = 'This run moved on in another tab. Here\'s where it stands.';
function caughtUp(text) {
  const now = store.raw(KEY);
  if (!now || now === lastText || now === text) return false;
  const other = S.loadSave(now);
  // A save this version can't read (a newer version, in another tab) is kept like any other before it's written over.
  if (!other) { if (!store.raw(UNREADABLE)) store.put(UNREADABLE, now); return false; }
  adopt(other, now);
  return true;
}
// Take up the run as another tab left it: the clock stops, open sheets and half-made choices go, and the screen is
// that run's house or the listings (the title, help and the record stay where they are).
function adopt(next, text) {
  if (timer) { clearInterval(timer); timer = 0; }
  ui.running = false;
  G = next; lastText = committed = text;
  Object.assign(ui, { area: null, offer: null, preview: null, confirmNew: false, confirmRent: false, confirmSell: null, listPrice: null });
  if (![...OFF_RUN, 'record'].includes(ui.screen) && !(ui.screen === 'ledger' && G.flips[ui.flip])) { ui.listing = null; ui.screen = G.deal ? 'deal' : 'town'; }
  render();
  toast(MOVED);
}
window.addEventListener('storage', e => {
  if (e.key === KEY) {
    if (!e.newValue || e.newValue === lastText) return;
    const next = S.loadSave(e.newValue);
    if (next) adopt(next, e.newValue);
  } else if (e.key === RUNS || e.key === RECORDS) { memRuns = null; memRecords = null; if (['title', 'modes', 'past', 'past-ledger'].includes(ui.screen)) render(); }
});

// An action (or a week on the clock) that throws partway could leave the run half-changed: it goes back to the run as
// last saved, so nothing half-done is kept.
function guarded(fn) {
  try { fn(); } catch (err) {
    console.error(err);
    if (timer) { clearInterval(timer); timer = 0; }
    ui.running = false;
    const back = committed && S.loadSave(committed);
    if (back) G = back;
    Object.assign(ui, { area: null, offer: null, preview: null, confirmNew: false, confirmRent: false, listPrice: null });
    render();
    toast('That didn\'t go through. Your run is back where it was saved.');
  }
}

// ---------- Moving between screens ----------
function go(to) {
  stop();
  ui.area = null; ui.offer = null; ui.preview = null; ui.pick = null; ui.confirmNew = false; ui.confirmRent = false; ui.confirmSell = null;
  if (to === 'town') { ui.listing = null; ui.screen = 'town'; }
  else if (to === 'deal') { ui.listing = null; ui.screen = G.deal ? 'deal' : 'town'; ui.view = 'after'; }
  else ui.screen = to;
  render();
  window.scrollTo(0, 0);
}

// ---------- Time ----------
let timer = 0;
function stop() { if (timer) { clearInterval(timer); timer = 0; } if (ui.running) { ui.running = false; render(); } }
// Weeks worth stopping for though nothing needs deciding: a listing that reaches six and then twelve weeks with no
// offer (and every thirteen weeks after that), or six and then thirteen weeks since its last offer (and every thirteen
// after); a hard-money loan running past its term (each extra quarter costs a point); and a market headline while it's listed
// (rates move buyers). Says what happened. Without these, Keep going on a listing priced over what buyers pay ran on
// for years.
function before() { const d = G.deal; return d && { d, week: G.week, weeks: d.sale?.weeks, ext: d.loan?.ext || 0 }; }
function milestone(b) {
  const d = G.deal;
  if (!b || d !== b.d) return '';
  if (d.phase === 'listed' && d.sale.weeks !== b.weeks) {
    const s = d.sale, a = S.agentRange(G, d), drop = S.dropTo(G, d), range = drop ? `The agent would drop it to ${S.money(drop)}.` : `The agent's range today is ${S.money(a.lo)}–${S.money(a.hi)}.`;
    if (!s.offers && [6, 12].includes(s.weeks)) return `${s.weeks === 6 ? 'Six' : 'Twelve'} weeks, no offers. ${range}`;
    if (!s.offers && s.weeks > 12 && (s.weeks - 12) % 13 === 0) return `${s.weeks} weeks, no offers. ${range}`;
    // A save from before the week of the last offer was kept counts from the listing.
    const since = s.weeks - (s.lastOfferWeek ?? 0);
    if (s.offers && since > 0 && (since === 6 || since % 13 === 0)) return `${since === 6 ? 'Six' : since === 13 ? 'Thirteen' : since} weeks since the last offer. ${range}`;
  }
  // A lease that ended this week: the house is back, ready to list.
  if (d.phase === 'ready' && d.rental?.end === G.week) return d.log[d.log.length - 1]?.text || 'The lease is up.';
  if ((d.loan?.ext || 0) > b.ext) return d.log.slice().reverse().find(e => e.w === G.week && /hard-money loan/.test(e.text))?.text || 'Your hard-money loan is past its term.';
  return '';
}
// A market headline that came out this week, whatever the house is doing (it's in its notes too).
function headline(b) { const n = G.news[0]; return b && n && n.w === G.week && G.week > b.week ? n.text : ''; }
// A week on the clock: what to say about it, and whether Keep going should stop for it.
function week() {
  const b = before();
  S.tick(G);
  const said = milestone(b), news = headline(b);
  return { text: [news, said].filter(Boolean).join(' '), stop: !!said || (!!news && G.deal?.phase === 'listed') };
}
function run() {
  if (!S.canTick(G)) return;
  ui.running = true;
  const phase = G.deal.phase;
  const tickOnce = () => {
    if (!G.deal || !S.canTick(G) || G.deal.phase !== phase) { stop(); commit(); return; }
    const said = week();
    const d = G.deal;
    if (said.stop || !d || d.pending || d.phase !== phase || !S.canTick(G)) { clearInterval(timer); timer = 0; ui.running = false; }
    if (commit() && said.text) toast(said.text);
  };
  tickOnce();
  if (ui.running) timer = setInterval(() => guarded(tickOnce), motion() === 'auto' ? 120 : 380);
}

// ---------- Runs ----------
// A new run starts on the screen that asks how hard (modes), then here with the mode chosen.
function chooseMode() { stop(); ui.confirmNew = false; ui.screen = 'modes'; render(); window.scrollTo(0, 0); }
// town: another run's, to play it again (sim.js newGame).
function newRun(mode, town) {
  // A run another tab has moved on is taken up, not ended from an old copy of it.
  if (caughtUp()) return;
  if (V.hasRun(G)) recordRun('quit');
  G = S.newGame(undefined, { mode, town });
  Object.assign(ui, { screen: 'town', listing: null, area: null, offer: null, hood: null, tab: 'inside', view: 'after', listPrice: null, stage: false });
  commit();
  window.scrollTo(0, 0);
}
// Past runs, one line each. Anything in the stored list that isn't a run is left out.
// They're kept in memory too, as this page last wrote them, so they last the session in a browser that won't store them.
let memRuns = null;
function getRuns() { const r = memRuns ?? store.get(RUNS); return Array.isArray(r) ? r.filter(x => x && typeof x === 'object') : []; }
function putRuns(list) { memRuns = list; store.set(RUNS, list); }
// A run that ended (not one that made $1M and plays on) keeps its record too, for the last five. A house sold with its
// ledger still on screen is finished first, so the run keeps that flip and its ledger (its milestones aren't said: the
// run is ending).
function recordRun(result) {
  S.finishDeal(G);
  const at = Date.now(), runs = S.recordRun(getRuns(), G, result, at);
  if (!runs) return;
  putRuns(runs);
  if (result !== 'won') putRecords(S.archiveRun(getRecords(), G, result, at));
}
// Past runs' records, the same way (sim.js archiveRun). With site data full, the oldest go until the rest fit.
let memRecords = null;
function getRecords() { return S.readRecords(memRecords ?? store.get(RECORDS)); }
function putRecords(list) {
  memRecords = list;
  for (let l = list; !store.set(RECORDS, l) && l.length;) l = l.slice(0, -1);
}

// ---------- Actions ----------
const num = s => Number(String(s).replace(/[^0-9.-]/g, '')) || 0;
const asAmount = v => Math.max(1000, Math.round(num(v) / 100) * 100);
const asPrice = v => Math.max(10000, Math.round(num(v) / 100) * 100);
// A number typed and not yet left: the action that uses it takes it as it stands.
function typed() {
  const el = document.activeElement, k = el?.dataset?.input;
  if (k === 'amount' && ui.offer) ui.offer.amount = asAmount(el.value);
  if (k === 'listPrice') ui.listPrice = asPrice(el.value);
}
const actions = {
  title: () => { stop(); Object.assign(ui, { confirmTown: false, shareLink: null, carry: null, codeShown: null }); ui.prev = ui.screen === 'title' ? ui.prev : ui.screen; ui.screen = 'title'; render(); window.scrollTo(0, 0); },
  continue: () => go(G.deal ? 'deal' : 'town'),
  new: () => { if (V.hasRun(G) && !ui.confirmNew) { ui.confirmNew = true; render(); return; } chooseMode(); },
  'keep-run': () => { ui.confirmNew = false; ui.confirmTown = false; render(); },
  // A past run's town (or a shared one), played again from the start: asked first when it ends a run in progress.
  replay: el => {
    if (V.hasRun(G) && !el.dataset.sure) { ui.confirmTown = true; render(); return; }
    stop();
    Object.assign(ui, { shared: null, confirmTown: false, shareLink: null });
    newRun(el.dataset.mode, +el.dataset.town);
    if (G.town === +el.dataset.town) toast('The same town: the same first houses for sale and the same recent sales.');
  },
  'shared-no': () => { ui.shared = null; render(); },
  // This run as a code on the clipboard (or shown to copy by hand); a saved run that couldn't be opened, the same way.
  'copy-run': async () => {
    const text = G ? JSON.stringify(G) : store.raw(UNREADABLE);
    if (!text) return;
    ui.codeShown = null;
    const code = S.runCode(text);
    if (await copy(code)) { toast(`Copied: a code for this run, ${Math.max(1, Math.round((await code).length / 1024))} KB. On the other device, tap Open a run on this menu and paste it.`); render(); return; }
    ui.codeShown = await code; render();
    const box = main.querySelector('.code-shown textarea');
    if (box) { box.focus(); box.select(); }
  },
  'open-run': () => { ui.carry = { text: '' }; ui.codeShown = null; render(); main.querySelector('[data-input="code"]')?.focus(); },
  'carry-cancel': () => { ui.carry = null; render(); },
  // The code read and checked; a run that can be played opens, or with a run in progress, is asked about first.
  'carry-read': async () => {
    const text = main.querySelector('[data-input="code"]')?.value ?? ui.carry?.text ?? '';
    const save = await S.readCode(text), next = save && S.loadCopy(save);
    if (!ui.carry) return;
    ui.carry.text = text;
    if (!next || !drawable(next)) { ui.carry.error = save ? 'That\'s a run this version can\'t open: from a newer version, or damaged.' : 'That isn\'t a whole code. Copy it again on the other device, and paste all of it.'; render(); return; }
    if (V.hasRun(G) || G?.seed === next.seed) { Object.assign(ui.carry, { next, save, error: null }); render(); return; }
    openCopy(next, save);
  },
  'carry-open': () => { if (ui.carry?.next) openCopy(ui.carry.next, ui.carry.save); },
  // The ledger's before and after as a picture, then offered to the share sheet or as a download.
  'save-pic': async el => {
    const sum = ledgerOpen();
    if (!sum || ui.picking) return;
    ui.picking = true; render();
    try { setPic(await picture(sum), el.dataset.key); } catch (err) { console.error(err); toast('The picture didn\'t draw. Try again.'); } finally { ui.picking = false; render(); }
  },
  'share-pic': async () => {
    const p = ui.pic;
    if (!p) return;
    try { await navigator.share({ files: [p.file], title: p.title }); } catch (e) { if (e?.name !== 'AbortError') toast('The share sheet didn\'t open: Download it instead.'); }
  },
  // Shared through the phone's share sheet, else copied; failing both, the link is shown to copy by hand.
  'share-town': async el => {
    const url = townLink(+el.dataset.town, el.dataset.mode);
    ui.shareLink = null;
    if (navigator.share) {
      try { await navigator.share({ title: 'As-Is', text: 'A town to flip houses in', url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('Link copied. Whoever opens it starts in this town.'); return; } catch { /* shown instead */ }
    ui.shareLink = url; render();
    main.querySelector('.share-link input')?.focus();
  },
  'new-now': () => chooseMode(),
  'start-run': el => newRun(el.dataset.mode),
  'keep-going': () => { G.wonSeen = true; recordRun('won'); commit(); },
  back: () => go(G ? (ui.prev && ui.prev !== 'help' && ui.prev !== 'title' ? ui.prev : 'title') : 'title'),
  go: el => { if (el.dataset.to === 'help') ui.prev = ui.screen; go(el.dataset.to); },
  // Reading a neighborhood's sales is the guided first flip's first step.
  hood: el => { ui.hood = ui.hood === el.dataset.id ? null : el.dataset.id; if (ui.hood && G.coach === 'on') { G.coach = 'sales'; commit(); } else render(); },
  'coach-on': () => { G.coach = 'on'; commit(); },
  'coach-off': () => { G.coach = 'off'; commit(); },
  listing: el => { stop(); ui.listing = +el.dataset.id; ui.screen = 'listing'; ui.pick = null; ui.area = null; render(); window.scrollTo(0, 0); },
  tab: el => { ui.tab = el.dataset.tab; render(); },
  // The ledger's picture keeps its own outside-or-inside, for the ledger it was chosen on.
  'ledger-tab': el => { ui.ledgerTab = { key: el.dataset.key, tab: el.dataset.tab }; render(); },
  view: el => { ui.view = el.dataset.v; render(); },
  area: el => {
    // Opening a room pauses Keep going: the weeks shouldn't pass behind the sheet, with Pause under it.
    stop();
    const a = el.dataset.area;
    ui.area = a; ui.preview = null; render();
  },
  // A listing's plan is kept from its first choice (looking at it keeps nothing).
  tier: el => {
    const t = V.planTarget(G, ui);
    if (!t) return;
    if (t.listing) t.listing.draft ||= t.obj;
    S.setTier(G, { plan: t.plan, levels: t.levels, house: t.house }, el.dataset.area, +el.dataset.t);
    ui.preview = null;
    commit();
  },
  // The plan that pays best, filled in (sim.js advisedPlan), every tile still adjustable.
  'plan-expected': () => {
    const t = V.planTarget(G, ui);
    if (!t) return;
    if (t.listing) t.listing.draft ||= t.obj;
    const plan = S.advisedPlan(G, t.house, t.levels, t.deal, t.contractor);
    for (const a of AREA_IDS) S.setTier(G, { plan: t.plan, levels: t.levels, house: t.house }, a, plan[a]);
    commit();
  },
  crew: el => { const t = V.planTarget(G, ui); if (!t) return; if (t.listing) t.listing.draft ||= t.obj; t.obj.contractor = el.dataset.c; commit(); },
  close: () => { ui.area = null; ui.offer = null; ui.preview = null; render(); },
  plan: () => { ui.screen = 'plan'; ui.view = 'after'; render(); window.scrollTo(0, 0); },
  offer: () => {
    const l = G.listings.find(x => x.id === ui.listing);
    if (!l || G.deal) return;
    ui.area = null;
    // A counter from the seller stands until you take it, walk away or the month turns: the sheet opens on it, after a
    // close or a reload. (One over a price the seller has since cut is past: the sheet starts fresh.)
    const c = l.counter;
    if (c && c.amount <= l.asking) {
      ui.offer = { amount: c.amount, financing: c.financing, inspection: c.inspection, result: { status: 'countered', amount: c.amount, text: S.counterText(c) }, address: l.house.address, asking: l.asking };
      render();
      return;
    }
    // A hot listing's sellers take the best of several sealed offers, always above asking: the offer starts 3% over.
    // Over the lender's limit for now, cash.
    ui.offer = { amount: S.startingOffer(l), financing: S.payWith(G, S.startingOffer(l)), inspection: 'general', result: null, address: l.house.address, asking: l.asking };
    render();
  },
  amt: el => { ui.offer.amount = Math.max(1000, ui.offer.amount + num(el.dataset.d)); render(); },
  'amt-set': el => { ui.offer.amount = num(el.dataset.v); render(); },
  fin: el => { ui.offer.financing = el.dataset.f; render(); },
  insp: el => { ui.offer.inspection = el.dataset.i; render(); },
  'offer-again': () => { ui.offer.result = null; render(); },
  'send-offer': () => {
    typed();
    const o = ui.offer;
    const r = S.makeOffer(G, ui.listing, o.amount, o.financing, o.inspection);
    afterOffer(r);
  },
  'take-counter': () => afterOffer(S.takeCounter(G, ui.listing)),
  'walk-counter': () => { S.walkCounter(G, ui.listing); ui.offer = null; commit(); },
  // Walking away can end the run: then the end card says so, not a note about the fee.
  // Going ahead (or a credit agreed) closes at once: the toast says so, with the address.
  'insp-choice': el => {
    const r = S.inspectionChoice(G, el.dataset.c);
    const said = [r?.text, G.deal?.owned && `Closed. You own ${G.deal.house.address}.`].filter(Boolean).join(' ');
    if (said && !G.over) toast(said);
    if (!G.deal) { ui.screen = 'town'; }
    commit();
  },
  start: () => { S.startWork(G); ui.tab = 'inside'; ui.screen = 'deal'; commit(); window.scrollTo(0, 0); },
  step: () => { stop(); if (S.canTick(G)) { const said = week(); if (commit() && said.text) toast(said.text); } },
  run: () => run(),
  pause: () => stop(),
  // The week's news in the clock bar: a tap goes to the notes.
  notes: () => underTop(document.getElementById('notes')),
  // A choice whose outcome is only a note (the buyer walked away from the counter, took half the credit, let it go; the
  // private lender paid out) says it, unless another sheet comes up to say what happened. The work-done card and the
  // news card are what happened.
  resolve: el => {
    const d = G.deal, kind = d?.pending?.kind, last = d?.log[d.log.length - 1];
    S.resolve(G, el.dataset.c);
    if (G.deal?.phase === 'ready') { ui.listPrice = null; }
    // (A rental the cash ran out on and you borrowed against is back on your rentals: the toast says so over the listings.)
    const said = d && (G.deal === d || S.rentalsOf(G).includes(d)) && d.phase !== 'closed' && !d.pending && !['done', 'news'].includes(kind) ? d.log.slice(d.log.lastIndexOf(last) + 1).pop() : null;
    if (commit() && said) toast(said.text);
  },
  lp: el => { const d = G.deal; const base = ui.listPrice ?? (d.sale?.price || S.agentRange(G, d).mid); ui.listPrice = Math.max(10000, base + num(el.dataset.d)); ui.open.price = true; render(); },
  'lp-set': el => { ui.listPrice = num(el.dataset.v); ui.open.price = true; render(); },
  list: () => { typed(); const d = G.deal; S.listHouse(G, ui.listPrice ?? S.agentRange(G, d).mid, ui.stage); ui.listPrice = null; ui.tab = 'outside'; if (commit()) toast(`Listed at ${S.money(d.sale.price)}.`); },
  'drop-to': () => { const d = G.deal, to = d && S.dropTo(G, d); if (!to) return; S.listHouse(G, to, false); ui.listPrice = null; if (commit()) toast(`Dropped the price to ${S.money(to)}.`); },
  reprice: () => {
    typed();
    const s = G.deal.sale, was = s.price;
    if (ui.listPrice) S.listHouse(G, ui.listPrice);
    ui.listPrice = null; ui.open.price = false;
    if (commit() && s.price !== was) toast(s.price < was ? `Dropped the price to ${S.money(s.price)}.` : `Raised it to ${S.money(s.price)}.`);
  },
  // Rented out, the house goes on your rentals and the listings come up, for the next one.
  rent: () => {
    if (!ui.confirmRent) { ui.confirmRent = true; render(); return; }
    ui.confirmRent = false;
    const d = G.deal;
    S.rentOut(G);
    if (G.deal) { commit(); return; }
    ui.screen = 'town'; ui.listing = null;
    if (commit()) toast(`${d.house.address} is rented out at ${S.money(d.rental.rent)} a month. It's on your rentals, under the market.`);
    window.scrollTo(0, 0);
  },
  // Selling a rental (asked twice): the tenant moves out and it comes back as your house, ready to list.
  'sell-rental': el => {
    const id = +el.dataset.id;
    if (ui.confirmSell !== id) { ui.confirmSell = id; render(); return; }
    ui.confirmSell = null;
    if (!S.sellRental(G, id)) { render(); return; }
    ui.screen = 'deal'; ui.listing = null; ui.tab = 'outside';
    if (commit()) toast(`The tenant moved out. ${G.deal.house.address} is ready to list.`);
    window.scrollTo(0, 0);
  },
  asis: () => { stop(); S.offerAsIs(G); ui.screen = 'deal'; commit(); },
  finish: () => {
    const marks = S.finishDeal(G);
    // (Back to the listings, unless the cash ran out and a rental came back to be sold.)
    ui.tab = 'inside'; ui.screen = G.deal ? 'deal' : 'town'; ui.listing = null;
    if (commit() && marks.length && !G.over && !(G.won && !G.wonSeen)) toast(milestones(marks));
    window.scrollTo(0, 0);
  },
  // A month on: the toast says the day it is now and what changed on the board ('Mar 29, 2027: 2 sold, 3 new, 1 price
  // cut.'), then any headline and any house you'd planned that sold, and the page goes up to the listings.
  wait: () => {
    if (G.deal) return;
    const from = G.week, was = new Map(G.listings.map(l => [l.id, l.asking]));
    const kept = () => S.rentalsOf(G).reduce((s, r) => s + r.ledger.rent - r.ledger.rentCosts, 0), keptFrom = kept();
    const ups = S.rentalsOf(G).filter(r => !S.leaseUp(r));
    const marks = S.waitMonth(G) || [];
    // Out of cash, the rental worth the most comes up, with the decision: borrow against it, its tenant still in, or sell
    // it (or, once the private lender has lent on it, or when its loan wouldn't cover what you're short, it has to be
    // sold).
    if (G.deal) { ui.screen = 'deal'; ui.listing = null; if (commit()) toast(G.deal.phase === 'renting' ? `Out of cash: borrow against ${G.deal.house.address}, or sell it.` : `Out of cash: ${G.deal.house.address} has to be sold.`); window.scrollTo(0, 0); return; }
    const now = new Map(G.listings.map(l => [l.id, l.asking]));
    const sold = [...was.keys()].filter(id => !now.has(id)).length, added = [...now.keys()].filter(id => !was.has(id)).length;
    const cut = [...now].filter(([id, a]) => was.has(id) && a < was.get(id)).length;
    const board = [sold && `${sold} sold`, added && `${added} new`, cut && V.plural(cut, 'price cut')].filter(Boolean).join(', ') || 'no change';
    // Only a house you'd planned that sold goes on the list in a month you wait.
    const planned = G.passed.filter(p => p.w > from).length;
    // What the rentals cleared over the month, and any whose first lease came up.
    const rented = S.rentalsOf(G).length ? Math.round(kept() - keptFrom) : null, nowUp = ups.filter(r => S.leaseUp(r));
    const rentNews = rented == null ? '' : ` Your rentals ${rented >= 0 ? `cleared ${S.money(rented)}` : `cost ${S.money(-rented)}`}.${nowUp.map(r => ` The lease on ${r.house.address} is up: you can sell it.`).join('')}`;
    toast(`${V.fullDay(G.week)}: ${board}.${G.market.news ? ` ${G.market.news}` : ''}${planned ? ` ${planned === 1 ? '1 house' : `${planned} houses`} you planned sold.` : ''}${rentNews}${marks.length ? ` ${milestones(marks)}` : ''}`);
    if (commit()) underTop(main.querySelector('section[data-k="listings"] h2'));
  },
  flip: el => { ui.flip = +el.dataset.i; ui.screen = 'ledger'; render(); window.scrollTo(0, 0); },
  // A past run's record, and one of its ledgers.
  past: el => { stop(); Object.assign(ui, { past: +el.dataset.seed, screen: 'past', confirmTown: false, shareLink: null }); render(); window.scrollTo(0, 0); },
  'past-flip': el => { ui.flip = +el.dataset.i; ui.screen = 'past-ledger'; render(); window.scrollTo(0, 0); },
};

// A run copied from another device takes the place of the one here (which, unless it's the same run, ends like a run
// started over), and is saved.
function openCopy(next, text) {
  if (caughtUp()) return;
  if (V.hasRun(G) && G.seed !== next.seed) recordRun('quit');
  stop();
  G = S.reopened(getRuns(), S.loadCopy(text), (Math.random() * 2 ** 32) >>> 0);
  Object.assign(ui, { carry: null, codeShown: null, shared: null, confirmNew: false, listing: null, area: null, offer: null, screen: G.over ? 'record' : G.deal ? 'deal' : 'town' });
  commit();
  toast(`Opened: ${V.runSummary(G)}.`);
  window.scrollTo(0, 0);
}
// A run from a code is drawn once, off the page, before it's offered: one that passes the checks but can't be drawn
// (damaged, or made by hand) would otherwise take the place of the run here and open on a screen that can't be drawn.
function drawable(R) {
  const u = { ...ui, open: {}, carry: null, codeShown: null, shared: null, listing: null, area: null, offer: null, preview: null, pick: null, flip: null, screen: 'town' };
  try {
    V.header(R, u); V.town(R, u); V.record(R); V.title(R, u, getRuns(), getRecords());
    if (R.deal) { V.deal(R, u); if (R.deal.pending) V.decision(R, u); }
    if (R.over || R.won) V.endCard(R);
    return true;
  } catch { return false; }
}
// Text onto the clipboard (a promise of it: the clipboard is asked at once, while the tap still counts, and given the
// text when it's ready). Returns whether it went.
async function copy(textP) {
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': textP.then(t => new Blob([t], { type: 'text/plain' })) })]);
      return true;
    }
  } catch { /* writeText, then */ }
  try { await navigator.clipboard.writeText(await textP); return true; } catch { return false; }
}

// ---------- The before and after, as a picture ----------
// The ledger on screen: a past run's, this run's, or the one just closed.
function ledgerOpen() {
  if (ui.screen === 'past-ledger') return getRecords().find(e => e.seed === ui.past)?.flips[ui.flip] || null;
  if (ui.screen === 'ledger') return G?.flips[ui.flip] || null;
  return G?.deal?.phase === 'closed' ? G.deal.summary : null;
}
// Its picture: 1200 px wide, the house as bought and as sold side by side (outside or in, as the ledger shows it), the
// stamp, the profit, the address, the neighborhood and the weeks under them, and the game's name and address at the foot.
// Light, whatever the page's theme, since it's going elsewhere. Resolves to a PNG blob and its size.
const HOOD_NAME = id => HOODS[id]?.name || '';
const PIC = { bg: '#f3eee4', card: '#fffdf8', ink: '#23211e', muted: '#6d675d', line: '#ded5c5', up: '#2c7a4b', thin: '#9a5b12', down: '#b23b2b', even: '#6d675d' };
// A drawing as an image to paint, at the size given (from a blob: the same site's, so the picture can still be saved).
const svgImage = async (svg, w, h) => {
  const img = new Image(), url = URL.createObjectURL(new Blob([svg.replace('<svg ', `<svg width="${w}" height="${h}" `)], { type: 'image/svg+xml' }));
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  return img;
};
async function picture(sum) {
  const art = V.beforeAfter(sum, V.ledgerTab(ui, sum)), verdict = S.verdictOf(sum), tone = PIC[S.VERDICT_TONE[verdict] || 'even'];
  const W = 1200, pad = 44, gap = 24, pw = (W - 2 * pad - gap) / 2, ph = Math.round(pw * art.aspect), top = pad;
  const H = top + ph + 400;
  await Promise.all(['800 40px Bricolage', '700 40px Bricolage', '400 20px "Public Sans"', '600 20px "Public Sans"'].map(f => document.fonts.load(f).catch(() => null)));
  const [before, after] = await Promise.all([svgImage(art.before, pw * 2, ph * 2), svgImage(art.after, pw * 2, ph * 2)]);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const display = '"Bricolage", "Avenir Next", "Segoe UI", system-ui, sans-serif', body = '"Public Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
  const round = (x, y, w, h, r) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); };
  c.fillStyle = PIC.bg; c.fillRect(0, 0, W, H);
  [[before, 'Bought'], [after, 'Sold']].forEach(([img, tag], i) => {
    const x = pad + i * (pw + gap);
    c.save(); round(x, top, pw, ph, 18); c.clip(); c.drawImage(img, x, top, pw, ph); c.restore();
    c.font = `700 22px ${body}`;
    const tw = c.measureText(tag).width + 28;
    c.fillStyle = 'rgba(35, 33, 30, .82)'; round(x + 14, top + 14, tw, 38, 10); c.fill();
    c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(tag, x + 28, top + 34);
  });
  // The stamp, tilted as the ledger's is.
  const cx = W / 2, y0 = top + ph + 30;
  c.save();
  c.translate(cx, y0 + 34); c.rotate(-4 * Math.PI / 180);
  c.font = `800 34px ${display}`; if ('letterSpacing' in c) c.letterSpacing = '5px';
  const word = verdict.toUpperCase(), sw = c.measureText(word).width + 44;
  c.strokeStyle = tone; c.lineWidth = 5; round(-sw / 2, -30, sw, 60, 10); c.stroke();
  c.fillStyle = tone; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(word, 0, 2);
  c.restore();
  if ('letterSpacing' in c) c.letterSpacing = '0px';
  c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.fillStyle = tone; c.font = `800 96px ${display}`;
  c.fillText(`${sum.profit >= 0 ? '' : '−'}${S.money(Math.abs(sum.profit))}`, cx, y0 + 168);
  c.fillStyle = PIC.ink; c.font = `700 40px ${display}`;
  c.fillText(sum.address, cx, y0 + 222);
  c.fillStyle = PIC.muted; c.font = `400 26px ${body}`;
  c.fillText(`${HOOD_NAME(sum.hood)} · ${V.plural(sum.weeks, 'week')} from closing to closing`, cx, y0 + 262);
  c.strokeStyle = PIC.line; c.lineWidth = 2; c.beginPath(); c.moveTo(pad, H - 58); c.lineTo(W - pad, H - 58); c.stroke();
  c.fillStyle = PIC.muted; c.font = `600 22px ${body}`;
  c.fillText('As-Is · as-is.junkdrawer.works', cx, H - 24);
  const blob = await new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
  return { blob, w: W, h: H };
}
// The picture, kept for the ledger it was made for (the last one's address let go), and whether the share sheet takes
// files here.
function setPic({ blob, w, h }, key) {
  const sum = ledgerOpen();
  if (!sum) return;
  if (ui.pic) URL.revokeObjectURL(ui.pic.url);
  const name = `as-is-${sum.address.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  ui.pic = { key, url: URL.createObjectURL(blob), w, h, name, file, title: `${sum.address}: ${S.verdictOf(sum)}`, share: !!navigator.canShare?.({ files: [file] }) };
}

// Milestones reached, in a toast: 'Milestone: your first flip that made money.'
const milestones = list => `${list.length > 1 ? 'Milestones' : 'Milestone'}: ${list.map(t => (t[0] === '$' ? t : t[0].toLowerCase() + t.slice(1))).join('; ')}.`;
function afterOffer(r) {
  ui.offer.result = r;
  if (r.status === 'accepted') {
    ui.offer = null; ui.listing = null; ui.screen = 'deal'; ui.view = 'after'; ui.tab = 'inside';
    toast(r.text);
    commit(); window.scrollTo(0, 0);
    return;
  }
  commit();
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const a = actions[el.dataset.act];
  if (!a) return;
  e.preventDefault();
  guarded(() => a(el));
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (ui.area || ui.offer)) { guarded(actions.close); return; }
  const hot = e.target.closest?.('g.hot');
  if (hot && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); guarded(() => actions.area(hot)); }
});
// Which of the folded sections (Change the price, Or don't sell it yet...) are open, so a redraw (every week while
// the house is listed) doesn't fold them up again.
document.addEventListener('toggle', e => { const k = e.target.dataset?.details; if (k) ui.open[k] = e.target.open; }, true);
// Typing a number updates everything that depends on it as you type. Leaving the field only tidies the number:
// it doesn't redraw, because the tap that left it (on Send, on List it, on +1K) is about to land on a button that
// has to still be there.
document.addEventListener('input', e => {
  const k = e.target.dataset?.input;
  if (k === 'code' && ui.carry) ui.carry.text = e.target.value;
  if (k === 'amount' && ui.offer) { ui.offer.amount = asAmount(e.target.value); render(); }
  if (k === 'listPrice') { ui.listPrice = asPrice(e.target.value); ui.open.price = true; render(); }
});
document.addEventListener('change', e => {
  const k = e.target.dataset?.input;
  if (k === 'amount' && ui.offer) { ui.offer.amount = asAmount(e.target.value); e.target.value = ui.offer.amount.toLocaleString('en-US'); }
  if (k === 'listPrice') { ui.listPrice = asPrice(e.target.value); e.target.value = ui.listPrice.toLocaleString('en-US'); }
  if (k === 'stage') { ui.stage = e.target.checked; render(); }
});
// Tapping into a number selects it, so a new one can be typed straight over it; Done (Enter) puts the keyboard away.
document.addEventListener('focusin', e => {
  const el = e.target;
  if (!el.matches?.('input[data-input]') || el.type !== 'text') return;
  el.select();
  // The tap's own mouseup would drop the selection for a caret.
  const keep = ev => ev.preventDefault();
  el.addEventListener('mouseup', keep, { once: true });
  setTimeout(() => el.removeEventListener('mouseup', keep), 600);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('input[data-input]')) e.target.blur(); });

// ---------- The before/after slider ----------
// A finger that lands on the picture may be starting to scroll the page past it, so the divider waits: for a move
// sideways (the browser takes an up-or-down swipe for the scroll, with pointercancel), or for the finger to lift within
// a few pixels, a tap, which jumps it there. A mouse, a pen and a finger on the knob slide it at once.
let drag = null;
document.addEventListener('pointerdown', e => {
  const ba = e.target.closest('[data-ba]');
  if (!ba) return;
  const wait = e.pointerType === 'touch' && !e.target.closest('.ba-knob');
  drag = { ba, id: e.pointerId, x: e.clientX, y: e.clientY, wait };
  ba.setPointerCapture?.(e.pointerId);
  if (!wait) slide(e);
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.wait && Math.abs(e.clientX - drag.x) <= Math.abs(e.clientY - drag.y)) return;
  drag.wait = false;
  slide(e);
});
const end = e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (e.type === 'pointerup' && drag.wait && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) slide(e);
  drag = null;
};
document.addEventListener('pointerup', end);
document.addEventListener('pointercancel', end);
function slide(e) {
  const r = drag.ba.getBoundingClientRect();
  const p = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
  setSlide(drag.ba, p);
}
function setSlide(ba, p) {
  ba.style.setProperty('--p', `${p.toFixed(1)}%`);
  ba.querySelector('.ba-knob')?.setAttribute('aria-valuenow', Math.round(p));
  // The slider on an area's sheet stays where you put it while the sheet is open, through tier choices.
  if (ba.closest('.sheet')) ui.split = +p.toFixed(1);
}
document.addEventListener('keydown', e => {
  const k = e.target.closest?.('.ba-knob');
  if (!k || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const ba = k.closest('[data-ba]');
  const p = parseFloat(getComputedStyle(ba).getPropertyValue('--p')) || 50;
  setSlide(ba, Math.max(0, Math.min(100, p + (e.key === 'ArrowLeft' ? -5 : 5))));
});

// ---------- Toasts ----------
let toastTimer = 0;
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text; t.hidden = false; t.classList.remove('out');
  // A new toast over one still showing fades in again.
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('out');
    toastTimer = setTimeout(() => { t.hidden = true; t.classList.remove('out'); }, 200);
  }, 3800);
}
// Smooth scrolling, or at once with reduced motion.
function motion() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }
// Where what's pinned at the top ends: the whole top bar, or on a phone only its cash line (the top bar's box is gone
// there, and its parts lay out on their own).
const pinnedBottom = () => (getComputedStyle(top).display === 'contents' ? top.querySelector('.pin') : top)?.getBoundingClientRect().bottom || 0;
// Scrolls so an element sits just under the sticky top bar.
function underTop(el) {
  if (!el) return;
  window.scrollTo({ top: Math.max(0, scrollY + el.getBoundingClientRect().top - pinnedBottom() - 8), behavior: motion() });
}

// ---------- Start ----------
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
// In the Artifact viewer, a reload of the page hands the run back, and past runs with it.
function start(data) {
  const back = !G && data?.G ? S.loadSave(data.G) : null;
  if (back) { G = back; committed = JSON.stringify(G); ui.screen = G.over ? 'title' : G.deal ? 'deal' : 'town'; }
  if (Array.isArray(data?.runs) && !Array.isArray(store.get(RUNS))) memRuns = data.runs;
  if (Array.isArray(data?.records) && !Array.isArray(store.get(RECORDS))) memRecords = data.records;
  render();
}
window.claude?.hot?.snapshot?.(() => ({ G, runs: getRuns(), records: getRecords() }));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
if (!document.documentElement.hasAttribute('data-single') && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// For tests and screenshots.
window.__asis = { get G() { return G; }, set G(v) { G = v; render(); }, ui, render, S, AREA_IDS, commit, pinnedBottom };
