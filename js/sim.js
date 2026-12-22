// The game itself: a run is a bankroll, a town of listings, one house on the go at a time, and any rentals you keep.
// Every function here changes the game object G in place and is deterministic given G (its rng lives in G.rng),
// so the same choices from the same save always play out the same way.
import { Rng } from './rng.js';
import {
  HOODS, HOOD_IDS, AREAS, AREA_IDS, FINISHES, SYSTEMS, CONTRACTORS, ISSUES, TIER_TARGET,
  START_CASH, GOAL, BROKE_BELOW, LENDER, MODES, MODE_IDS, OLD_MODE, isSystem, levelName, tierName,
} from './data.js';
import {
  clamp, round, value, bestPlan, levelsAfter, planCraft, crafted, planCost, tierCost, tierWeeks, tierUseful, issueCost, investorPrice, hiddenOdds, HIDDEN,
  makeListing, makeComps, pickRemark, normalAsking, newMarket, stepMarket, seasonOf, moodOf, MOODS, demand, workWeek, makeTasks, estimateWeeks, weeklyHolding, sumObj,
  needsPermit, crewRate, hmRate, BUY_CLOSING, COMMISSION, SELL_CLOSING, HM,
} from './model.js';

const withRng = (G, fn) => { const rng = new Rng(G.rng); try { return fn(rng); } finally { G.rng = rng.s; } };
// What a seller counts an all-cash offer, and one that waives the inspection, as worth: each, a share of the price.
export const SELLER_EDGE = 0.015;
export const INSPECTIONS = {
  none: { name: 'Waive it', fee: 0, blurb: `Worth about ${+(SELLER_EDGE * 100).toFixed(1)}% of the price to a seller. You find out what's wrong after you own it.` },
  general: { name: 'General inspection', fee: 450, blurb: 'Finds a good share of what\'s hiding, not all of it.' },
  full: { name: 'Full inspection + sewer scope', fee: 1100, blurb: 'Adds a camera down the sewer line and a structural look.' },
};
// Staging, priced by the size of the house: $1.10 a square foot up front and 3 cents a square foot a week while it's
// listed. A house staged in a save from before it was priced by size goes on paying the $70 a week it was staged at.
export const STAGING = { upfront: 1.1, weekly: 0.03, oldWeekly: 70 };
export const stagingCost = h => ({ upfront: round(STAGING.upfront * h.sqft, 100), weekly: round(STAGING.weekly * h.sqft, 1) });
const stagedWeekly = d => d.stageWeekly ?? STAGING.oldWeekly;
// What an FHA lender's scrape-and-repaint of peeling paint costs, as a share of that area's Refresh.
export const PEELING = 0.6;

// ---------- A new run ----------
// opts.mode: how hard (data.js MODES), kept on the run with what it started with (start), and the guided first flip
// (coach: 'on' where the mode starts with it, 'offer' where it's offered; views.js coach). Without one, the run is the
// game as it was before modes, as a run saved then is: Hard's numbers, from START_CASH, and no coach.
// opts.town: another run's town (townOf), to play it again: its random numbers start where that run's did, so in the
// same mode it has the same first houses for sale and the same recent sales, until the choices made take it elsewhere.
// It's kept on the run (G.town); the run keeps a seed of its own, by which Past runs knows it.
export const isTown = t => Number.isInteger(t) && t >= 0 && t < 2 ** 32;
export const townOf = x => (isTown(x.town) ? x.town : x.seed);
export function newGame(seed = (Math.random() * 2 ** 32) >>> 0, opts = {}) {
  // (By its own name only: a link can carry any word, and 'constructor' is a key of every object.)
  const mode = MODE_IDS.includes(opts.mode) ? opts.mode : null, cash = mode ? MODES[mode].cash : START_CASH;
  const town = isTown(opts.town) ? opts.town : null;
  const G = {
    v: 1, seed, rng: town ?? seed, week: 0, cash, nextId: 1,
    market: newMarket(), comps: {}, listings: [], deal: null, flips: [], passed: [],
    history: [{ w: 0, c: cash }], won: null, over: null, news: [],
    ...(mode ? { mode, start: cash, coach: MODES[mode].coach ? 'on' : 'offer' } : {}),
    ...(town != null ? { town } : {}),
  };
  withRng(G, rng => {
    G.comps = makeComps(rng, G.market, null, modeOf(G).work);
    refill(G, rng, true);
  });
  return G;
}

// The run's numbers (data.js MODES): its mode's, or Hard's for a run from before modes. What it started with.
export const modeOf = G => MODES[G?.mode] || MODES[OLD_MODE];
export const startCash = G => G?.start ?? START_CASH;

// Every address the run has dealt to a house for sale (G.addresses), so no address is dealt twice: a house that got
// away, sold or became yours keeps its street number. A save from before it was kept starts from the houses it knows:
// for sale, yours, your rentals, your flips and the ones that got away.
function dealt(G) {
  if (!Array.isArray(G.addresses)) {
    const known = [...G.listings.map(l => l.house?.address), G.deal?.house?.address, ...rentalsOf(G).map(r => r.house?.address), ...G.flips.map(f => f.address), ...G.passed.map(p => p.address)];
    G.addresses = [...new Set(known.filter(a => typeof a === 'string'))];
  }
  return G.addresses;
}
// An address a new house can't have: one the run has dealt, or a recent sale's in the comps.
const takenBy = G => {
  const used = new Set(dealt(G));
  for (const list of Object.values(G.comps || {})) for (const c of list) used.add(c.address);
  return used;
};

// Keep five to seven houses on the market, with something affordable while the bankroll is small (at least three cheap
// ones). Of the starter houses, the run's share are in Maple Heights (data.js MODES maple) and the rest in Railside. The
// first board has a house in each neighborhood.
function refill(G, rng, first = false) {
  const want = first ? 6 : rng.int(5, 7), used = takenBy(G), mode = modeOf(G);
  const cheap = ['railside', 'maple'];
  while (G.listings.length < want) {
    let hood;
    const cheapCount = G.listings.filter(l => cheap.includes(l.house.hood)).length;
    if (first && G.listings.length < 4) hood = HOOD_IDS[G.listings.length];
    else if (G.cash < 220000 && cheapCount < 3) hood = rng.float() < 1 - mode.maple ? 'railside' : 'maple';
    else hood = rng.weighted({ railside: 6 * (1 - mode.maple), maple: 6 * mode.maple, brookfield: 2.2, ridgeline: 1.2 });
    const l = makeListing(rng, hood, G.market, G.week, G.nextId++, G.listings, a => used.has(a), mode);
    G.listings.push(l);
    used.add(l.house.address);
    dealt(G).push(l.house.address);
  }
}

function monthly(G, rng) {
  const shock = stepMarket(G.market, rng, G.week);
  if (G.market.news) {
    G.news.unshift({ w: G.week, text: G.market.news });
    // A headline reaches the house you're on too, in its notes (the page also says it as the week turns): a jump in
    // rates is bad news, a drop good, and a turn in the market as good or bad as where it's going.
    if (G.deal) note(G.deal, G.week, G.market.news, shock ? (shock > 0 ? 'bad' : 'good') : seasonOf(G.market).tone);
  }
  // The comps' recent sales are other houses: none has the address of one the run has dealt.
  const dealtNow = new Set(dealt(G));
  G.comps = makeComps(rng, G.market, a => dealtNow.has(a), modeOf(G).work);
  for (const l of G.listings.slice()) {
    if (G.deal && G.deal.listingId === l.id) continue;
    // A seller's counter is an answer for now, not an option to hold: it lapses when the month turns.
    delete l.counter;
    l.dom += 28;
    const gone = { hot: 0.8, normal: 0.3, motivated: 0.16 }[l.kind];
    if (rng.chance(gone)) {
      G.listings.splice(G.listings.indexOf(l), 1);
      // A house you'd planned goes on the list of the ones that got away.
      if (l.draft && AREA_IDS.some(a => l.draft.plan[a])) G.passed.unshift({ w: G.week, address: l.house.address, text: `Sold to another buyer before you made an offer. It was asking ${money(l.asking)}.` });
      continue;
    }
    // A hot listing still for sale a month later didn't get its bidding war: it's an ordinary listing now. Its seller
    // asks what an ordinary listing's would (a cut, said like any other), takes an offer near that as an ordinary one's
    // does, and its remark no longer says it won't last. (Left at its hot price, it was the one ordinary listing priced
    // like a bidding war, and a player who offered near asking overpaid.)
    if (l.kind === 'hot') {
      l.kind = 'normal';
      const ask = normalAsking(rng, l.house, G.market, modeOf(G).ask);
      if (ask < l.asking) { l.cut = { amount: l.asking - ask, week: G.week }; l.asking = ask; l.reduced = true; }
      l.reserve = modeOf(G).give * l.asking * clamp(rng.float(0.91, 0.99) - l.dom * 0.0005, 0.84, 1);
      l.remark = pickRemark(rng, 'cooled', l.house, G.listings.filter(x => x !== l));
    } else if (rng.chance(Math.min(0.9, (l.kind === 'motivated' ? 0.35 : 0.15) * seasonOf(G.market).cuts))) {
      const cut = rng.float(0.03, 0.06), was = l.asking;
      l.asking = Math.round(l.asking * (1 - cut) / 1000) * 1000 - 100;
      l.reserve *= 1 - cut * 0.8;
      l.reduced = true;
      // The latest cut, by how much and when, so the listings can say what changed this month (older saves go without).
      l.cut = { amount: was - l.asking, week: G.week };
    }
  }
  refill(G, rng);
  G.news = G.news.slice(0, 12);
  G.passed = G.passed.slice(0, 30);
  // With no house, a month in which nothing for sale is within reach counts toward the end of the run (G.dry, the months
  // in a row; a save from before it was kept starts at none). A year of it and the run is over: prices have left the
  // bankroll behind, and waiting can't bring them back. Owning or buying a house starts the count again.
  if (G.deal || rentalsOf(G).length) G.dry = 0;
  else {
    G.dry = G.listings.some(l => withinReach(G, l)) ? 0 : (G.dry || 0) + 1;
    if (G.dry >= DRY_MONTHS && !G.over) G.over = { week: G.week, reason: 'priced-out' };
  }
}
export const DRY_MONTHS = 12;

export const dateOf = week => new Date(Date.UTC(2027, 2, 1) + week * 7 * 864e5);
const monthOf = week => dateOf(week).getUTCMonth();

// ---------- Buying ----------
// What the lender thinks the house will be worth fixed up: the plan a sharp investor would run, at today's market.
export function lenderArv(G, h, levels = h.levels) {
  return value(h, levelsAfter(levels, bestPlan(h, levels, G.market)), G.market, { hidden: false });
}

// The terms of an offer. capped: the price is over what the hard-money lender lends on for now (lenderLimit), so the
// offer can't go with hard money; the loan it would have been is still worked out, for the offer sheet to show.
export function offerTerms(G, listing, amount, financing, inspection) {
  const h = listing.house;
  const fee = INSPECTIONS[inspection].fee;
  const closing = round(amount * BUY_CLOSING, 10);
  let loan = 0, points = 0;
  if (financing === 'hard') {
    loan = round(Math.min(HM.ltv * amount, HM.arvCap * lenderArv(G, h)), 100);
    points = round(loan * HM.points, 10);
  }
  const cashAtClosing = amount - loan + closing + points;
  const need = cashAtClosing + fee;
  // Hard-money lenders want to see about three months of payments left in the bank after closing, at today's rate.
  const reserve = loan ? round(13 * sumObj(weeklyHolding(h, amount, loan, hmRate(G.market))), 1000) : 0;
  const capped = financing === 'hard' && !lends(G, amount) ? lenderLimit(G).cap : 0;
  return { amount, financing, loan, points, closing, fee, cashAtClosing, need, reserve, capped, ok: !capped && need + reserve <= G.cash, left: G.cash - need };
}
// Why an offer's terms don't work, in a sentence (for terms that aren't ok).
export const termsNo = (G, t) => (t.capped ? `${lenderLine(G)} Pay cash, or offer ${money(t.capped)} or less.`
  : t.left < 0 ? 'You don\'t have the cash to close on that.' : 'The lender won\'t fund it without more cash in reserve.');

// ---------- The lender's ladder ----------
// The hard-money lender lends on houses priced up to a limit until you've sold enough at a profit (data.js LENDER):
// a small bankroll starts on smaller houses, and the lender's steps are worth reaching. Counted from the flips, so a
// run saved before the ladder has it as far as its flips go.
export const atProfit = f => f.profit > 2000;
export const soldAtProfit = G => G.flips.filter(atProfit).length;
// The limit for now: the price it lends up to, and how many sales at a profit lift it (null once it lends on anything).
export function lenderLimit(G) {
  const n = soldAtProfit(G), i = LENDER.sold.findIndex(k => n < k);
  return i < 0 ? null : { cap: i ? LENDER.caps[i] : modeOf(G).lend, sold: LENDER.sold[i], have: n };
}
export const lends = (G, amount) => { const l = lenderLimit(G); return !l || amount <= l.cap; };
// How a listing is paid for when nothing says otherwise: hard money, or cash over the lender's limit.
export const payWith = (G, amount) => (lends(G, amount) ? 'hard' : 'cash');
const COUNT = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];
// 'Your lender: houses up to $225,000 until you've sold two at a profit.' (Nothing once it lends on anything.)
export function lenderLine(G) {
  const l = lenderLimit(G);
  return l ? `Your lender: houses up to ${money(l.cap)} until you've sold ${COUNT[l.sold] || l.sold} at a profit.` : '';
}

// The least a listing can be bought for, the cheapest way in: hard money, the inspection waived (which a seller counts
// as worth 1.5% of the price), at the lowest price its seller would take; over the lender's limit, cash (which a seller
// counts as worth another 1.5%). Returns that offer's terms; ok says whether your cash covers it.
export function cheapestBuy(G, l) {
  const reserve = l.kind === 'hot' ? l.reserve : l.reserve * (1 + 0.012 * (l.lowballs || 0));
  const hard = offerTerms(G, l, Math.ceil(reserve / (1 + SELLER_EDGE) / 100) * 100, 'hard', 'none');
  return hard.capped ? offerTerms(G, l, Math.ceil(reserve / (1 + 2 * SELLER_EDGE) / 100) * 100, 'cash', 'none') : hard;
}
export const withinReach = (G, l) => cheapestBuy(G, l).ok;
// Whether this much cash would buy any house for sale now, each the cheapest way in (cheapestBuy).
export const buysAny = (G, cash = G.cash) => G.listings.some(l => cheapestBuy({ ...G, cash }, l).ok);
// The offer the offer sheet starts at: 94% of asking, or 3% over on a hot listing, whose sellers take the best of several
// sealed offers, always above asking (to the $500).
export const startingOffer = l => Math.round(l.asking * (l.kind === 'hot' ? 1.03 : 0.94) / 500) * 500;
// What it takes to close on a listing, as its card says it: the offer sheet's own terms at its starting offer, with hard
// money (cash over the lender's limit) and the inspection waived. need is the cash it takes at closing, and reserve what
// the lender wants left over after it; ok, whether you have both.
export const closeTerms = (G, l) => offerTerms(G, l, startingOffer(l), payWith(G, startingOffer(l)), 'none');

export function makeOffer(G, listingId, amount, financing, inspection) {
  return withRng(G, rng => {
    const l = G.listings.find(x => x.id === listingId);
    if (!l || G.deal) return { status: 'error', text: 'That house isn\'t available.' };
    const t = offerTerms(G, l, amount, financing, inspection);
    if (!t.ok) return { status: 'error', text: termsNo(G, t) };
    const eff = amount * (1 + (financing === 'cash' ? SELLER_EDGE : 0) + (inspection === 'none' ? SELLER_EDGE : 0));
    if (l.kind === 'hot') {
      if (eff >= l.reserve) return accept(G, l, amount, financing, inspection, rng);
      G.listings.splice(G.listings.indexOf(l), 1);
      const sold = Math.round(l.reserve * rng.float(1.0, 1.03) / 1000) * 1000;
      G.passed.unshift({ w: G.week, address: l.house.address, text: `Went to another buyer for about ${money(sold)}.` });
      return { status: 'lost', text: `Highest and best went to another buyer, for about ${money(sold)}.` };
    }
    const reserve = l.reserve * (1 + 0.012 * l.lowballs);
    if (eff >= reserve) return accept(G, l, amount, financing, inspection, rng);
    if (eff >= reserve * 0.93) {
      let counter = Math.min(l.asking, Math.ceil(Math.max(reserve / (eff / amount), (amount + l.asking) / 2) / 1000) * 1000);
      // A hard-money offer isn't countered over the lender's limit when the seller would take the limit: the counter
      // is the limit. When the seller wouldn't, the counter stands, for cash only, and says so (taken with hard money,
      // it only met the lender's limit).
      const cap = financing === 'hard' && !lends(G, counter) ? lenderLimit(G).cap : 0;
      if (cap && cap * (eff / amount) >= reserve) counter = cap;
      // A counter at or under what was offered is no counter (the asking price caps it, and the reserve can have crept
      // over the asking): the seller takes the offer.
      if (counter <= amount) return accept(G, l, amount, financing, inspection, rng);
      const over = cap && counter > cap ? cap : 0;
      l.counter = { amount: counter, financing: over ? 'cash' : financing, inspection, ...(over ? { over } : {}) };
      l.offered = offered(G, l, amount, 'countered', counter);
      return { status: 'countered', amount: counter, cash: !!over, text: counterText(l.counter) };
    }
    l.lowballs++;
    const again = l.offered?.status === 'rejected' && l.offered.amount === amount;
    l.offered = offered(G, l, amount, 'rejected');
    return { status: 'rejected', text: l.lowballs > 1 ? `The seller turned down ${money(amount)} ${again ? 'again' : 'too'}. Every lowball makes them firmer.` : `The seller turned down ${money(amount)} flat.` };
  });
}

// The last offer you made on a listing and what came of it, kept on the listing (l.offered; one from a save before it
// was kept has none) for its card, its page and the offer sheet: the amount, the week, its share of the asking price
// then, and turned down or countered (with the counter). walked: you walked away from the counter.
const offered = (G, l, amount, status, counter) => ({ amount, week: G.week, pct: Math.round(100 * amount / l.asking), status, ...(counter ? { counter } : {}) });
// What a standing counter says: 'The seller countered at $218,000.', or over the lender's limit after a hard-money
// offer (over: the limit), 'Countered at $232,000: over your lender's $225,000 limit, so cash only.'
export const counterText = c => (c.over ? `Countered at ${money(c.amount)}: over your lender's ${money(c.over)} limit, so cash only.` : `The seller countered at ${money(c.amount)}.`);
export function walkCounter(G, listingId) {
  const l = G.listings.find(x => x.id === listingId);
  if (!l) return;
  delete l.counter;
  if (l.offered?.status === 'countered') l.offered.walked = true;
}

export function takeCounter(G, listingId) {
  return withRng(G, rng => {
    const l = G.listings.find(x => x.id === listingId);
    if (!l?.counter) return { status: 'error' };
    const { amount, financing, inspection } = l.counter;
    const t = offerTerms(G, l, amount, financing, inspection);
    if (!t.ok) return { status: 'error', text: t.capped ? termsNo(G, t) : 'You don\'t have the cash to close at that price.' };
    return accept(G, l, amount, financing, inspection, rng);
  });
}

function accept(G, l, amount, financing, inspection, rng) {
  const h = JSON.parse(JSON.stringify(l.house));
  const d = G.deal = {
    listingId: l.id, house: h, asking: l.asking, kind: l.kind, remark: l.remark, dom: l.dom,
    price: amount, offer: amount, financing, inspection, cashStart: G.cash, minCash: G.cash, sideStart: sideCash(G), offerWeek: G.week,
    phase: 'inspection', owned: false,
    levels: { ...h.levels }, startLevels: { ...h.levels },
    issues: Object.fromEntries(h.issues.map(i => [i, { state: 'hidden' }])),
    plan: { ...(l.draft?.plan || Object.fromEntries(AREA_IDS.map(a => [a, 0]))) },
    contractor: l.draft?.contractor || 'gc',
    tasks: [], log: [], pending: null, queue: [], loan: null, privateUsed: false,
    ledger: {
      price: amount, sellerCredit: 0, buyClosing: 0, inspection: 0, points: 0, interest: 0, tax: 0, insurance: 0,
      utilities: 0, staging: 0, reno: {}, surprise: {}, surprises: [], events: [], commission: 0, sellClosing: 0,
      credits: [], sale: 0, rent: 0, rentCosts: 0, how: 'sold',
    },
  };
  G.listings.splice(G.listings.indexOf(l), 1);
  const fee = INSPECTIONS[inspection].fee;
  pay(G, d, fee, 'inspection');
  note(d, G.week, `Offer accepted at ${money(amount)}.`, 'good');
  // With no inspection, nothing stands between the offer and the closing: it closes now (the closing weeks pass).
  if (inspection === 'none') { proceed(G, d, rng); return { status: 'accepted', text: `Accepted at ${money(amount)} and closed. You own it.` }; }
  // The inspection takes a week, on the clock like any other (the month can turn). Nothing is owed on the house yet,
  // and the offer left cash for the fee, so the week costs nothing and can't run you short.
  tick(G, rng);
  const found = [];
  for (const iid of h.issues) {
    const is = ISSUES[iid];
    const p = inspection === 'full' ? Math.min(0.97, (is.scope || is.inspect) + (is.scope ? 0 : 0.2)) : is.inspect;
    if (rng.chance(p)) { d.issues[iid].state = 'known'; d.issues[iid].preBuy = true; found.push({ iid, name: is.name, cost: issueCost(h, iid) }); }
  }
  d.report = found;
  d.pending = { kind: 'inspection', found, asked: false };
  return { status: 'accepted', text: `Accepted at ${money(amount)}. The inspection is done.` };
}

const closeWeeks = d => (d.financing === 'cash' ? 2 : 3);

// After the inspection: go ahead, ask the seller for a credit, or walk away (you lose only the fee).
export function inspectionChoice(G, choice) {
  return withRng(G, rng => {
    const d = G.deal;
    if (d?.pending?.kind !== 'inspection') return;
    const total = d.pending.found.reduce((s, f) => s + f.cost, 0);
    if (choice === 'walk') {
      G.passed.unshift({ w: G.week, address: d.house.address, text: `Walked away after the inspection. Lost the ${money(d.ledger.inspection)} fee.` });
      G.deal = null;
      checkBroke(G);
      return { text: 'You walked away. The inspection fee is gone, nothing else.' };
    }
    if (choice === 'credit' && !d.pending.asked) {
      const p = { motivated: 0.7, normal: 0.5, hot: 0.25 }[d.kind];
      if (rng.chance(p)) {
        const credit = Math.round(total * rng.float(0.45, 0.85) / 500) * 500;
        d.price -= credit; d.ledger.sellerCredit = credit;
        note(d, G.week, `The seller knocked ${money(credit)} off for the inspection findings.`, 'good');
        d.pending = null; proceed(G, d, rng);
        return { text: `The seller agreed to ${money(credit)} off.` };
      }
      d.pending.asked = true; d.pending.refused = true;
      return { text: 'The seller said no. Take it as it is, or walk.' };
    }
    d.pending = null;
    proceed(G, d, rng);
  });
}

function proceed(G, d, rng) {
  d.pending = null;
  d.phase = 'closing';
  for (let i = 0; i < closeWeeks(d); i++) tick(G, rng);
  // Closing.
  const h = d.house;
  const t = offerTerms(G, { house: h }, d.price, d.financing, 'none');
  if (d.financing === 'hard') {
    d.loan = { purchase: t.loan, holdback: 0, reno: 0, priv: 0, rate: hmRate(G.market), start: G.week, ext: 0 };
    pay(G, d, t.points, 'points');
  }
  pay(G, d, d.price - t.loan, 'purchase');
  pay(G, d, t.closing, 'buyClosing');
  d.owned = true; d.ownedWeek = G.week; d.phase = 'plan';
  note(d, G.week, `Closed. You own ${h.address}.`, 'info');
}

// ---------- Planning ----------
// The plan the screens lead a first-time player to, and the one 'Plan it the way that pays best' fills in: each finish
// taken to the tier that leaves the most after its cost, its weeks and the cost of selling (the tile marked Pays best), each failing
// system (Failing or Failed) repaired, the tile marked Passes inspection, and everything else left. With the
// house you own (d), a problem found whose fix needs more (knob-and-tube needs a rewire) gets the tile marked Fixes it.
// Read-only. The newcomer in test/bot.mjs plays it. (It used to take each finish to the first tier that reached what
// buyers expect: in Maple Heights and on Ridgeline that spent far more on kitchens and baths than they added.)
// What's left of a price after the commission and closing costs of selling at it.
export const afterSelling = price => price * (1 - COMMISSION - SELL_CLOSING);
export function advisedPlan(G, h, levels = h.levels, d = null, contractor = 'gc') {
  const lv = levels, plan = Object.fromEntries(AREA_IDS.map(a => [a, 0]));
  for (const a of SYSTEMS) if (lv[a] <= 1 && tierUseful(lv, a, 1)) plan[a] = 1;
  // Room by room, twice over: near the top of the neighborhood, what one room adds depends on the others.
  // The weeks each takes count too, at about what a house here costs to hold.
  const v0 = value(h, levelsAfter(lv, bestPlan(h, lv, G.market, contractor)), G.market, { hidden: false }), week = sumObj(weeklyHolding(h, 0.6 * v0, 0.55 * v0, hmRate(G.market)));
  const keep = p => afterSelling(value(h, levelsAfter(lv, p), G.market, { hidden: false, craft: planCraft(lv, p, contractor) })) - planCost(h, lv, p, contractor) - week * estimateWeeks(h, lv, p, contractor);
  for (let pass = 0; pass < 2; pass++) {
    for (const a of FINISHES) {
      let best = 0, most = -Infinity;
      for (let t = 0; t <= 3; t++) { const k = tierUseful(lv, a, t) ? keep({ ...plan, [a]: t }) : -Infinity; if (k > most + 1) { most = k; best = t; } }
      plan[a] = best;
    }
  }
  if (d && !d.workers) {
    for (const [iid, st] of Object.entries(d.issues || {})) {
      const is = ISSUES[iid];
      if (st.state === 'known' && !st.decided && is?.needs && tierUseful(lv, is.area, is.needs) && plan[is.area] < is.needs) plan[is.area] = is.needs;
    }
  }
  return plan;
}

export function setTier(G, target, area, tier) {
  const plan = target.plan;
  const levels = target.levels || target.house.levels;
  if (!tierUseful(levels, area, tier)) return;
  plan[area] = tier;
}

export function startWork(G) {
  return withRng(G, rng => {
    const d = G.deal;
    if (d?.phase !== 'plan') return;
    const h = d.house, c = CONTRACTORS[d.contractor];
    d.tasks = makeTasks(h, d.levels, d.plan, d.contractor, G.week + rng.int(2, 5));
    for (const t of d.tasks) { t.base = t.cost; t.extra = 0; }
    d.estimate = {
      weeks: estimateWeeks(h, d.levels, d.plan, d.contractor, crewStart(G, d.contractor)),
      cost: d.tasks.reduce((s, t) => s + t.cost, 0),
      arv: value(h, levelsAfter(d.levels, d.plan), G.market, { hidden: false, craft: planCraft(d.levels, d.plan, d.contractor) }),
    };
    if (d.loan) {
      const room = Math.max(0, HM.arvCap * d.estimate.arv - d.loan.purchase);
      d.loan.holdback = round(Math.min(d.estimate.cost, room), 100);
      if (d.loan.holdback) pay(G, d, round(d.loan.holdback * HM.points, 10), 'points');
      if (d.loan.holdback < d.estimate.cost) note(d, G.week, `The lender is funding ${money(d.loan.holdback)} of the work. The rest comes out of your cash.`, 'money');
    }
    d.estimate.cash = Math.round(G.cash); // what you had when the work started, for the ledger if the money runs out
    d.renoStart = G.week;
    const start = crewStart(G, d.contractor);
    d.crewStart = G.week + start;
    d.workers = d.contractor;
    // A problem the inspection found comes up when the crew reaches its part of the house. If no planned work
    // reaches it, it comes up now, so it's decided rather than forgotten.
    for (const [iid, s] of Object.entries(d.issues)) {
      const is = ISSUES[iid];
      if (s.state === 'known' && !s.decided && !d.tasks.some(t => t.area === is.area || (is.also || []).includes(t.area))) foundIssue(G, d, iid);
    }
    if (!d.tasks.length) { d.phase = 'ready'; d.workDone = G.week; return; }
    d.phase = 'reno';
    note(d, G.week, `${c.name} starts in ${start === 1 ? 'a week' : `${start} weeks`}. Permits are filed.`, 'info');
  });
}

// ---------- Crews that remember you ----------
// What you've done with each crew, kept on the run (G.crews: finished jobs, big jobs, and work you made it redo; a run
// saved before it was kept starts with none): three jobs with Northgate and it starts a week sooner, Dale is sloppy less
// often once you've made him redo work, and after a big job Halvorsen fits you in sooner (data.js remember).
function crewLog(G, id) {
  if (!isObj(G.crews)) G.crews = {};
  if (!isObj(G.crews[id])) G.crews[id] = {};
  return G.crews[id];
}
export const crewHistory = (G, id) => ({ jobs: 0, big: 0, redos: 0, ...(isObj(G.crews) && isObj(G.crews[id]) ? G.crews[id] : {}) });
export function remembers(G, id) {
  const r = CONTRACTORS[id]?.remember, k = crewHistory(G, id);
  return !!r && (r.jobs ? k.jobs >= r.jobs : r.redos ? k.redos >= r.redos : r.big ? k.big >= 1 : false);
}
// When a crew can start for you, in weeks from now.
export const crewStart = (G, id) => (remembers(G, id) && CONTRACTORS[id].remember.start != null ? CONTRACTORS[id].remember.start : CONTRACTORS[id].start);
// How often a crew's finished work comes out sloppy.
export const sloppyChance = (G, id) => (remembers(G, id) && CONTRACTORS[id].remember.sloppy != null ? CONTRACTORS[id].remember.sloppy : CONTRACTORS[id].risk.sloppy);

// ---------- Time ----------
export function tick(G, rngIn) {
  const run = rng => {
    G.week++;
    if (G.week % 4 === 0) monthly(G, rng);
    const d = G.deal, active = !!d && !d.pending;
    if (active) {
      if (d.owned) holding(G, d, rng);
      if (d.phase === 'reno') renoWeek(G, d, rng);
      else if (d.phase === 'listed') listedWeek(G, d, rng);
      else if (d.phase === 'contract') contractWeek(G, d, rng);
      else if (d.phase === 'renting') rentingWeek(G, d, rng);
      else if (d.phase === 'wholesale' && G.week >= d.wholesaleWeek) closeSale(G, d, d.wholesalePrice, rng);
      if (d.owned && ['reno', 'ready', 'listed', 'plan'].includes(d.phase)) leaks(G, d, rng);
    }
    // Rentals run on their own, whatever the house on the go is doing.
    for (const r of rentalsOf(G).slice()) rentalWeek(G, r, rng);
    if (active) {
      d.minCash = Math.min(d.minCash, dealCash(G, d));
      crisis(G, d);
    }
    rentalShort(G);
    // Every other week, the cash, and the run's net worth where a house makes it differ (n; points saved before it was
    // kept have none, and read as their cash).
    if (G.week % 2 === 0) { const c = Math.round(G.cash), n = worth(G); G.history.push(n !== c ? { w: G.week, c, n } : { w: G.week, c }); }
  };
  if (rngIn) run(rngIn); else withRng(G, run);
}

// Waiting with no house: the market moves, listings turn over and rentals run. It stops early if a rental comes back
// to be sold (out of cash).
export function waitMonth(G) {
  keepMarks(G);
  withRng(G, rng => { const end = G.week + 4 - (G.week % 4 || 0); while (G.week < end && !G.deal) tick(G, rng); });
  // Rent can carry the cash past the goal while you wait, and past a milestone.
  if (rentalsOf(G).length) checkWon(G);
  return newMarks(G);
}

export function canTick(G) {
  const d = G.deal;
  return !!d && !d.pending && ['reno', 'listed', 'contract', 'renting', 'wholesale'].includes(d.phase);
}

// ---------- Paying for things ----------
function pay(G, d, amount, account, label) {
  if (!amount) return;
  const L = d.ledger;
  if (account === 'reno' || account === 'surprise') {
    // The lender's holdback pays for work first, then your cash.
    const fromLoan = d.loan ? Math.min(amount, d.loan.holdback - d.loan.reno) : 0;
    if (fromLoan > 0) d.loan.reno += fromLoan;
    G.cash -= amount - Math.max(0, fromLoan);
    L[account][label] = (L[account][label] || 0) + amount;
    return;
  }
  G.cash -= amount;
  if (account === 'purchase') return;
  if (account === 'event') { L.events.push({ label, amount }); return; }
  L[account] = (L[account] || 0) + amount;
}

function holding(G, d, rng) {
  const h = d.house;
  if (d.phase === 'renting') return;
  const drawn = d.loan ? d.loan.purchase + d.loan.reno : 0;
  const w = weeklyHolding(h, d.price, drawn, d.loan?.rate);
  if (d.loan?.priv) { w.interest += d.loan.priv * 0.15 / 52; privInterest(d); }
  pay(G, d, w.interest, 'interest');
  pay(G, d, w.tax, 'tax');
  pay(G, d, w.insurance, 'insurance');
  pay(G, d, w.utilities, 'utilities');
  if (d.staged && d.phase === 'listed') pay(G, d, stagedWeekly(d), 'staging');
  // Hard money is a one-year loan. Past that, each extra quarter costs a point.
  if (d.loan && !d.loan.refi && G.week - d.loan.start >= HM.term + 13 * d.loan.ext) {
    const fee = round(drawn * 0.01, 10);
    d.loan.ext++;
    pay(G, d, fee, 'points');
    note(d, G.week, `Your hard-money loan hit its ${d.loan.ext === 1 ? 'one-year term' : 'extension'}. Another quarter: ${money(fee)}.`, 'bad');
  }
  void rng;
}

// A week of the private loan's interest, added to what it has cost so far (kept only from the week it was taken out:
// a loan from a save made before that is worked out at the end instead).
function privInterest(d) { if (d.ledger.privCost != null && d.loan?.priv) d.ledger.privCost += d.loan.priv * 0.15 / 52; }

// Out of cash: borrow or sell. Not under contract, where the closing weeks away settles what's owed (and if the
// buyer walks, the next week asks). rental: a rental the cash ran out on with no house on the go, its tenant still in
// (rentalShort): borrowing keeps it rented.
// What the private lender lends: 8% of what the house would be worth fixed up, and at least $20,000. Whether that, less
// its 3 points, covers what you're short.
const privateAmount = (G, d) => round(Math.max(20000, 0.08 * lenderArv(G, d.house, d.levels)), 1000);
const privateCovers = (G, amount) => amount - round(amount * 0.03, 10) + G.cash >= 0;
function crisis(G, d, rental = false) {
  if (G.cash >= 0 || d.pending || ['closed', 'wholesale', 'contract'].includes(d.phase)) return;
  const amount = privateAmount(G, d), covers = privateCovers(G, amount);
  markCrisis(G, d);
  ask(d, {
    kind: 'crisis', amount,
    offer: round(asIsOffer(G, d), 500),
    // The private lender lends once on a house, and the card offers it only when it covers what you're short: one that
    // doesn't would take its points and still leave the house to be sold as-is (wontCover: the card says so).
    canBorrow: !d.privateUsed && covers,
    ...(!d.privateUsed && !covers ? { wontCover: true } : {}),
    ...(rental ? { rental: true } : {}),
  });
}

// The first time the money runs out on a house, for the ledger: the week, what was going on (and how many weeks in),
// the work still to pay for, the cash, and the lender's share of the work. Kept once: a save from before it was kept
// that already borrowed goes without, so the ledger never calls a second shortfall the first.
function markCrisis(G, d) {
  if (d.crisis || d.privateUsed) return;
  const into = d.phase === 'reno' ? G.week - d.renoStart : d.phase === 'listed' ? d.sale.weeks : d.phase === 'renting' ? d.rental.weeks : 0;
  const left = d.phase === 'reno' ? d.tasks.reduce((s, t) => s + (t.complete ? 0 : t.cost - t.spent), 0) : 0;
  d.crisis = { week: G.week, phase: d.phase, into, left: round(left, 100), cash: Math.round(G.cash), holdback: d.loan?.holdback || 0 };
}

// What an investor would pay for it right now, work half done and all: 72% of what it would be worth fixed up, less the
// work, less each problem you know of, and, on a house bought with the inspection waived, less each one you haven't
// found times the chance a general inspection would have found it. They allow for what an inspection would likely turn
// up, so waiving yours doesn't raise their price. A problem your own inspection missed is one theirs would likely miss
// too, so it isn't taken off again (that would make a house you inspected fetch less than one you didn't).
function asIsOffer(G, d) {
  const h = d.house;
  let p = investorPrice(h, d.levels, G.market, 0.72);
  for (const [iid, s] of Object.entries(d.issues)) {
    if (s.state === 'known') p -= issueCost(h, iid);
    else if (s.state === 'hidden' && d.inspection === 'none') p -= issueCost(h, iid) * ISSUES[iid].inspect;
  }
  return Math.max(p, 0.25 * h.sqft * HOODS[h.hood].ppsf * G.market.index);
}

// ---------- The job ----------
function renoWeek(G, d, rng) {
  const c = CONTRACTORS[d.workers];
  if (G.week < d.crewStart) return;
  const winter = [11, 0, 1].includes(monthOf(G.week));
  const noShow = rng.chance(c.risk.noshow);
  const cold = winter && rng.chance(0.5);
  if (noShow) note(d, G.week, 'The crew didn\'t show up this week.', 'bad');
  const outsideOpen = d.tasks.some(t => !t.complete && ['roof', 'curb'].includes(t.area) && G.week >= t.permitWeek);
  if (cold && outsideOpen && !noShow) note(d, G.week, 'Too cold and wet to work outside this week.', 'bad');
  // One roll for the top crew's Saturday (the crew on the job now, which a walk-off can change), and a quarter more
  // inside work that week. It's said only when that extra day got inside work done.
  const saturday = d.workers === 'premium' && !noShow && rng.chance(0.04);
  const capIn = noShow ? 0 : c.speed * (saturday ? 1.25 : 1);
  const capOut = noShow || cold ? 0 : c.outside;
  const progress = workWeek(d.tasks, G.week, capIn, capOut);
  let inside = 0;

  for (const [t, g] of progress) {
    if (g <= 0) continue;
    // A task starts once: one backordered (it waits at no progress) doesn't start again, and roll for another
    // backorder, when it resumes. (started is new: in an older save a task waiting on a backorder has pausedUntil.)
    const first = t.done === 0 && !t.started && !t.pausedUntil;
    if (first) { t.started = true; startTask(G, d, t, rng); }
    if (G.week < (t.pausedUntil || 0)) continue;
    const was = t.done;
    t.done = Math.min(t.total, t.done + g);
    if (!['roof', 'curb'].includes(t.area)) inside += t.done - was;
    const target = t.cost * Math.min(1, t.done / t.total);
    const spend = Math.max(0, target - t.spent);
    if (spend > 0) {
      const extraShare = t.extra > 0 ? Math.min(spend, Math.max(0, t.extra - (t.extraSpent || 0)) * spend / Math.max(1, t.cost - t.spent)) : 0;
      if (extraShare > 0) { pay(G, d, extraShare, 'surprise', t.area); t.extraSpent = (t.extraSpent || 0) + extraShare; }
      pay(G, d, spend - extraShare, 'reno', t.area);
      t.spent += spend;
    }
    if (!t.checked && t.done >= 0.08 * t.total) { t.checked = true; reveal(G, d, t, rng); }
    if (t.done >= t.total - 1e-6 && !t.complete) finishTask(G, d, t, rng);
  }
  if (saturday && inside > c.speed + 1e-6) note(d, G.week, 'The crew put in a Saturday.', 'good');

  // Bad luck that can hit any job site.
  const working = d.tasks.some(t => !t.complete && t.done > 0);
  if (working) {
    if (rng.chance(0.007)) { const a = round(rng.int(1500, 2600), 100); pay(G, d, a, 'event', 'Copper pipe and tools stolen from the site'); note(d, G.week, `Someone cleaned out the copper and the tools overnight: ${money(a)}.`, 'bad'); }
    if (rng.chance(0.006)) { pay(G, d, 350, 'event', 'City fine for the dumpster'); note(d, G.week, 'A neighbor complained about the dumpster. The city fined you $350.', 'bad'); }
    if (!d.priced && rng.chance(0.012)) {
      d.priced = true;
      let total = 0;
      for (const t of d.tasks) if (!t.complete) { const up = round((t.cost - t.spent) * 0.07, 10); t.cost += up; t.extra += up; total += up; }
      d.ledger.surprises.push({ label: 'Lumber and drywall prices went up 7%', amount: total, kind: 'prices' });
      note(d, G.week, 'Lumber and drywall went up 7%. Everything left on the job costs more.', 'bad');
    }
    if (c.risk.walkoff && rng.chance(c.risk.walkoff)) {
      const left = d.tasks.reduce((s, t) => s + (t.complete ? 0 : t.cost - t.spent), 0);
      const lost = round(left * 0.12, 100);
      pay(G, d, lost, 'event', 'Deposit lost when the crew walked off');
      note(d, G.week, `${c.name} walked off the job and kept the ${money(lost)} deposit.`, 'bad');
      ask(d, { kind: 'walkoff', lost, left });
    }
  }
  checkDone(G, d);
}

function checkDone(G, d) {
  if (d.phase !== 'reno' || !d.tasks.every(t => t.complete) || d.pending || d.queue.length) return;
  d.phase = 'ready'; d.workDone = G.week;
  const spent = d.tasks.reduce((s, t) => s + t.spent, 0);
  // A job finished together, for the crew that finished it (a big one by the work it came to).
  const k = crewLog(G, d.workers), big = CONTRACTORS[d.workers].remember?.big || 100000;
  k.jobs = (k.jobs || 0) + 1;
  if (spent >= big) k.big = (k.big || 0) + 1;
  note(d, G.week, `The work is done: ${G.week - d.renoStart} weeks (the estimate was ${d.estimate.weeks}), ${money(spent)} spent of ${money(d.estimate.cost)} planned.`, 'info');
  ask(d, { kind: 'done', weeks: G.week - d.renoStart, est: d.estimate.weeks, spent, planned: d.estimate.cost });
}

function startTask(G, d, t, rng) {
  const h = d.house;
  if (['kitchen', 'baths'].includes(t.area) && t.tier >= 2 && rng.chance(0.14)) {
    const w = rng.int(1, 3);
    t.pausedUntil = G.week + w;
    note(d, G.week, `${t.area === 'kitchen' ? 'The cabinets are' : 'The tile and vanity are'} backordered: ${w} week${w > 1 ? 's' : ''}.`, 'bad');
  }
  if (t.area === 'floors' && t.base > 0 && h.year < 1960 && d.startLevels.floors <= 2 && !d.hardwood && rng.chance(0.4)) {
    d.hardwood = true;
    // It saves on the floors work that was planned, not on surprises already added to the task (an asbestos crew
    // costs the same either way), so the extra stays as it was.
    const save = round(Math.max(0, t.base - (t.spent - (t.extraSpent || 0))) * 0.4, 100);
    t.cost -= save; t.base -= save;
    d.ledger.hardwood = save;
    note(d, G.week, `Pulled up the carpet: oak floors underneath, ready to refinish. Saved ${money(save)}.`, 'good');
  }
}

function reveal(G, d, t, rng) {
  for (const [iid, s] of Object.entries(d.issues)) {
    if (s.state !== 'hidden' && !(s.state === 'known' && !s.decided)) continue;
    const is = ISSUES[iid];
    const main = is.area === t.area, side = (is.also || []).includes(t.area);
    if (!main && !side) continue;
    const p = main ? (isSystem(t.area) && t.tier === 1 ? 0.6 : 1) : 0.55;
    if (s.state === 'known' || rng.chance(p)) foundIssue(G, d, iid);
  }
}

function foundIssue(G, d, iid) {
  const s = d.issues[iid];
  if (s.decided) return;
  s.decided = true;
  if (s.state === 'hidden') s.state = 'found';
  ask(d, { kind: 'issue', iid, cost: fixCost(d, iid), known: !!s.preBuy });
}

// Fixing an issue: its own cost, plus the work it forces (knob-and-tube means a rewire, whatever you'd planned).
export function fixCost(d, iid) {
  const t = d.tasks.find(x => x.area === ISSUES[iid].area);
  return withForcedWork(d, iid, t ? t.tier : 0, d.workers);
}

// The same before the work starts, from the plan as it stands: what the decision will ask when it comes up.
export function estimateFix(d, iid) {
  const a = ISSUES[iid].area, tier = d.plan[a] || 0;
  return withForcedWork(d, iid, tier && tierUseful(d.levels, a, tier) ? tier : 0, d.workers || d.contractor);
}

function withForcedWork(d, iid, have, crew) {
  const is = ISSUES[iid], h = d.house;
  let c = issueCost(h, iid);
  const at = tier => tierCost(h, is.area, tier, d.startLevels[is.area]) * crewRate(crew, is.area, tier);
  if (is.needs && have < is.needs) c += round(at(is.needs) - at(have), 100);
  return c;
}

// Patching a problem: a third of its own cost, at least $500. It doesn't do the work a proper fix would force.
export const patchCost = (h, iid) => round(Math.max(500, issueCost(h, iid) * 0.3), 100);

function finishTask(G, d, t, rng) {
  const c = CONTRACTORS[d.workers];
  if (t.permit && !t.inspected) {
    t.inspected = true;
    if (rng.chance(c.risk.inspect)) {
      const fee = rng.int(5, 18) * 100;
      t.total += 0.6;
      pay(G, d, fee, 'event', `Failed the ${AREAS[t.area].name.toLowerCase()} inspection`);
      note(d, G.week, `Failed the ${AREAS[t.area].name.toLowerCase()} inspection. Fixes and a re-inspection: ${money(fee)}, another week.`, 'bad');
      return;
    }
  }
  t.complete = true;
  // The planned work is judged once, when it's first finished: not a repair with nothing planned (nothing to redo), and
  // not again when a repair reopens it or the crew has redone it. (judged and reopened are new: a task finished in an
  // older save and reopened since is reopened.)
  const sloppyArea = !isSystem(t.area) || t.area === 'roof';
  if (sloppyArea && t.base > 0 && !t.redone && !t.judged && !t.reopened) {
    t.judged = true;
    if (rng.chance(sloppyChance(G, d.workers))) {
      ask(d, { kind: 'sloppy', area: t.area, redo: round(t.base * 0.22, 100), weeks: Math.max(0.5, round(t.total * 0.4, 0.5)) });
      return;
    }
  }
  d.levels[t.area] = Math.max(d.levels[t.area], TIER_TARGET[t.tier]);
  // The top crew's updates and high-end finishes, kept with the level they left (buyers count them better while they're
  // there: see value).
  if (crafted(d.workers, t.area, t.tier)) (d.craft ||= {})[t.area] = d.levels[t.area];
  // A repair (a task with nothing planned, or one reopened for it) says what was fixed, not that the area is done.
  const repair = (t.fix && !t.tier) || t.reopened;
  note(d, G.week, !repair ? `${AREAS[t.area].name}: done. Now ${levelName(t.area, d.levels[t.area]).toLowerCase()}.`
    : t.fixes?.length ? `Fixed: ${listify(t.fixes.map(i => `the ${ISSUES[i].name.toLowerCase()}`))}.` : `${AREAS[t.area].name}: the repair is done.`, 'good');
}

// Sewer lines and wet basements don't wait to be found.
export const LEAKED = { sewer: 'Sewage backed up into the basement floor drain.', water: 'A heavy rain flooded the basement.' };
function leaks(G, d, rng) {
  for (const [iid, s] of Object.entries(d.issues)) {
    if (s.state !== 'hidden') continue;
    const is = ISSUES[iid];
    if (is.leaks && rng.chance(is.leaks)) {
      note(d, G.week, LEAKED[iid] || LEAKED.water, 'bad');
      if (d.phase === 'reno' || d.phase === 'plan') foundIssue(G, d, iid);
      else { s.state = 'found'; s.decided = true; ask(d, { kind: 'issue', iid, cost: fixCost(d, iid), known: false, late: true }); }
    }
  }
}

// ---------- Decisions ----------
function ask(d, p) { if (d.pending) d.queue.push(p); else d.pending = p; }
function next(d) { d.pending = d.queue.shift() || null; }

export function resolve(G, choice) {
  return withRng(G, rng => {
    const d = G.deal, p = d?.pending;
    if (!p) return;
    const h = d.house;
    switch (p.kind) {
      case 'issue': {
        const is = ISSUES[p.iid], s = d.issues[p.iid];
        // Each fix is kept as known (in the report before you bought) or found, with the work it forced on its area.
        const entry = { label: is.name, amount: p.cost, kind: s.preBuy ? 'known' : 'found', iid: p.iid, forced: Math.max(0, p.cost - issueCost(h, p.iid)) };
        if (choice === 'fix' && d.phase !== 'reno') {
          s.state = 'fixed';
          if (is.needs) d.levels[is.area] = Math.max(d.levels[is.area], TIER_TARGET[is.needs]);
          d.ledger.surprises.push(entry);
          pay(G, d, p.cost, 'surprise', is.area);
          note(d, G.week, `Fixed the ${is.name.toLowerCase()}: ${money(p.cost)}.`, 'money');
        } else if (choice === 'fix') {
          s.state = 'fixed';
          let t = d.tasks.find(x => x.area === is.area);
          if (!t) {
            t = { area: is.area, tier: 0, total: 0, done: 0, cost: 0, spent: 0, base: 0, extra: 0, permit: false, permitWeek: 0, complete: false, checked: true, fix: true };
            d.tasks.push(t);
          }
          const cost = p.cost;
          if (is.needs && t.tier < is.needs) {
            t.total += tierWeeks(h, is.area, is.needs) - tierWeeks(h, is.area, t.tier);
            t.tier = is.needs; t.permit = needsPermit(is.area, t.tier);
            if (t.permit && !t.permitWeek) t.permitWeek = G.week + 2;
          }
          t.total += is.weeks; t.cost += cost; t.extra += cost;
          // A finished task reopened for the repair keeps the fixes since then, for the note when it's done again.
          if (t.complete) { t.complete = false; t.reopened = true; t.fixes = []; }
          (t.fixes ||= []).push(p.iid);
          d.ledger.surprises.push(entry);
          note(d, G.week, `Fixing the ${is.name.toLowerCase()}: ${money(cost)}.`, 'money');
        } else if (choice === 'patch') {
          s.state = 'patched';
          const cost = patchCost(h, p.iid);
          pay(G, d, cost, 'event', `Patched: ${is.name.toLowerCase()}`);
          note(d, G.week, `Patched the ${is.name.toLowerCase()} for ${money(cost)}. A good inspector may still find it.`, 'money');
        } else {
          s.state = 'known';
          note(d, G.week, `Leaving the ${is.name.toLowerCase()}. It has to be disclosed when you sell.`, 'bad');
        }
        break;
      }
      case 'sloppy': {
        const t = d.tasks.find(x => x.area === p.area);
        if (choice === 'redo') {
          const k = crewLog(G, d.workers);
          k.redos = (k.redos || 0) + 1;
          t.redone = true; t.complete = false; t.total += p.weeks; t.cost += p.redo; t.extra += p.redo;
          d.ledger.surprises.push({ label: `Redoing sloppy ${AREAS[p.area].name.toLowerCase()} work`, amount: p.redo, kind: 'crew' });
          note(d, G.week, `Redoing the ${AREAS[p.area].name.toLowerCase()}: ${money(p.redo)}, plus ${weeks(p.weeks)} of work.`, 'money');
        } else {
          d.levels[p.area] = Math.max(d.levels[p.area], TIER_TARGET[t.tier] - 1);
          d.sloppyKept = [...(d.sloppyKept || []), p.area];
          note(d, G.week, `Living with the ${AREAS[p.area].name.toLowerCase()}. It came out ${levelName(p.area, d.levels[p.area]).toLowerCase()}.`, 'bad');
        }
        break;
      }
      case 'walkoff': {
        const to = choice === 'gc' ? 'gc' : 'budget';
        let total = 0;
        for (const t of d.tasks) if (!t.complete) { const up = crewUp(d, t, to); t.cost += up; t.extra += up; total += up; }
        d.workers = to;
        const start = to === 'gc' ? crewStart(G, 'gc') : 2;
        d.crewStart = G.week + start;
        d.ledger.surprises.push({ label: 'A new crew\'s prices for the rest of the job', amount: total, kind: 'crew' });
        note(d, G.week, to === 'gc' ? `Hired Northgate Builders to finish. They start in ${['', 'a week', 'two weeks', 'three weeks'][start]}, at their prices.` : 'Found another handyman. Starts in two weeks.', 'info');
        break;
      }
      case 'done': break;
      case 'crisis': {
        markCrisis(G, d); // a shortfall asked about before the ledger kept it (the same week: nothing moves while it waits)
        if (choice === 'borrow' && p.canBorrow) {
          d.privateUsed = true;
          if (!d.loan) d.loan = { purchase: 0, holdback: 0, reno: 0, priv: 0, rate: 0, start: G.week, ext: 0, refi: true };
          d.loan.priv += p.amount;
          G.cash += p.amount;
          const points = round(p.amount * 0.03, 10);
          pay(G, d, points, 'points');
          // What the private loan costs, for the ledger's lesson only: its points and interest are already in their lines.
          d.ledger.privCost = (d.ledger.privCost || 0) + points;
          note(d, G.week, `Borrowed ${money(p.amount)} from a private lender at 15% and 3 points.${p.rental && G.cash >= 0 ? ' The tenant stays.' : ''}`, 'bad');
          next(d);
          // A rental borrowed on goes back on your rentals with its tenant, the loan and its interest on its own ledger.
          // (Still short, as a card from a save made before the loan had to cover it can leave you, it has to be sold.)
          if (p.rental && G.cash >= 0) { park(G, d); return; }
          if (p.rental) moveOut(G, d, OUT_OF_CASH);
          crisis(G, d);
          return;
        }
        // Selling a rental the cash ran out on: the tenant moves out and it comes back to be sold, with the usual choice
        // (borrow to carry it while it's listed, or sell it as-is).
        if (p.rental) { next(d); moveOut(G, d, OUT_OF_CASH); crisis(G, d); return; }
        dropContract(d);
        d.wholesalePrice = p.offer; d.wholesaleWeek = G.week + 2; d.phase = 'wholesale'; d.forcedSale = true;
        note(d, G.week, `Out of cash. Selling as-is to an investor for ${money(p.offer)}.`, 'bad');
        break;
      }
      case 'wholesale': {
        if (choice === 'sell') {
          d.wholesalePrice = p.offer; d.wholesaleWeek = G.week + 2; d.phase = 'wholesale';
          note(d, G.week, `Selling as-is to an investor for ${money(p.offer)}. Closing in two weeks.`, 'info');
        }
        break;
      }
      case 'offer': case 'final': offerChoice(G, d, p, choice, rng); return;
      case 'buyerInspection': buyerInspectionChoice(G, d, p, choice, rng); return;
      case 'fha': fhaChoice(G, d, p, choice); return;
      case 'appraisal': appraisalChoice(G, d, p, choice, rng); return;
      case 'news': break;
    }
    next(d);
    checkDone(G, d);
  });
}

// A new crew after a walk-off charges for what's left of a task at its own prices against the old crew's (licensed rates
// for permitted work either way, when a crew subs it out), and 10% more for taking over someone else's job.
// newCrewExtra is the whole job's, for the decision's buttons.
const crewUp = (d, t, to) => round((t.cost - t.spent) * ((crewRate(to, t.area, t.tier) / crewRate(d.workers, t.area, t.tier)) * 1.1 - 1), 10);
export const newCrewExtra = (d, to) => d.tasks.reduce((s, t) => s + (t.complete ? 0 : crewUp(d, t, to)), 0);

// ---------- Selling ----------
// What staging adds to what buyers pay.
export const STAGED_LIFT = 1.015;
export function saleValue(G, d, hidden = true) {
  let v = value(d.house, d.levels, G.market, { hidden, craft: d.craft });
  if (d.staged) v *= STAGED_LIFT;
  return v;
}

// The agent's number: what comps say, without the things only buyers notice. On a house that has sat, it comes down
// as buyers' does (staleShare, below), and the agent learns from the showings: from the third week on the market the
// number moves to what buyers are really willing to pay when that's less, all the way by the sixth. (It never learned:
// a house buyers liked less than its comps kept a number they wouldn't pay, 'drop to the agent's number' did nothing,
// and one in ten listed at it sat for a year or more.) The ledger keeps the number from the day it was listed
// (d.sale.agentMid).
export const learned = weeks => clamp((weeks - 2) / 4, 0, 1);
export function agentRange(G, d) {
  let v = saleValue(G, d, false);
  if (d.sale && ['listed', 'contract'].includes(d.phase)) {
    v *= staleShare(d.sale.weeks, d.house);
    v -= Math.max(0, v - listedValue(G, d)) * learned(d.sale.weeks);
  }
  return { lo: round(v * 0.96, 5000), mid: round(v, 1000), hi: round(v * 1.04, 5000) };
}
// The price the agent would drop a listing to: their number as it stands, once it's sat four weeks and is 1% or more
// under the price (null otherwise).
export function dropTo(G, d) {
  if (d?.phase !== 'listed' || d.sale.weeks < 4) return null;
  const { mid } = agentRange(G, d);
  return mid <= 0.99 * d.sale.price ? mid : null;
}

export function listHouse(G, price, staged) {
  const d = G.deal;
  if (!d || !['ready', 'listed'].includes(d.phase)) return;
  if (d.phase === 'ready') {
    // For the ledger (saves from before each was kept go without): agentMid, the agent's number when it was listed;
    // early, the showings and offers in its first four weeks; passed, the best offer you let go (see offerChoice).
    d.sale = { price, start: price, week: G.week, weeks: 0, showings: 0, offers: 0, drops: 0, agentMid: agentRange(G, d).mid, early: { showings: 0, offers: 0 } };
    d.staged = !!staged;
    if (staged) {
      const c = stagingCost(d.house);
      pay(G, d, c.upfront, 'staging');
      d.stageWeekly = c.weekly;
    }
    d.phase = 'listed';
    note(d, G.week, `Listed at ${money(price)}${staged ? ', staged' : ''}.`, 'info');
  } else if (price !== d.sale.price) {
    if (price < d.sale.price) d.sale.drops++;
    note(d, G.week, `${price < d.sale.price ? 'Dropped' : 'Raised'} the price to ${money(price)}.`, 'info');
    d.sale.price = price;
  }
}

// What buyers will pay for a listing, which falls the longer it sits: 0.4% a week after the first five, until it levels
// off at 80% of the house's value, about 55 weeks in. (In Easier it falls half as fast, after eight: data.js ease.) A house that has sat a year still sells low, but not toward
// nothing (with no floor it reached zero at week 255, and a five-year-old listing then drew an offer every week).
export const STALE_FLOOR = 0.8;
export const staleShare = (weeks, h = null) => Math.max(STALE_FLOOR, 1 - (h?.ease?.stale ?? 0.004) * Math.max(0, weeks - (h?.ease?.grace ?? 5)));
export const listedValue = (G, d) => saleValue(G, d) * staleShare(d.sale.weeks, d.house);

// FHA won't insure a loan on a house resold 90 days or less after the seller bought it, counted from the seller's
// closing to the day the new contract is signed (24 CFR 203.37a(b)(2)). The first week an FHA buyer can sign: 13 weeks
// (91 days) after you closed.
export const FHA_WAIT = 90;
const FHA_WEEKS = Math.floor(FHA_WAIT / 7) + 1;
export const fhaFrom = d => d.ownedWeek + FHA_WEEKS;

function listedWeek(G, d, rng) {
  const s = d.sale, hood = HOODS[d.house.hood];
  s.weeks++;
  const P = listedValue(G, d);
  const ratio = s.price / P;
  const heat = hood.heat * demand(G.market) * (d.staged ? 1.15 : 1) * (([11, 0].includes(monthOf(G.week))) ? 0.7 : 1);
  const shows = clamp(rng.poisson(4.5 * heat * Math.exp(-6 * (ratio - 1))), 0, 30);
  s.showings += shows;
  s.lastShowings = shows;
  const early = s.early && s.weeks <= 4 ? s.early : null;
  if (early) early.showings += shows;
  const lambda = 0.42 * heat * Math.exp(-14 * Math.max(0, ratio - 0.985)) * (1 + 3 * Math.max(0, 0.985 - ratio));
  if (!rng.chance(1 - Math.exp(-lambda))) return;
  const type = rng.weighted(Object.fromEntries(Object.entries(hood.buyers).filter(([, w]) => w > 0)));
  // In the first 90 days an FHA buyer can't sign, so the week brings no offer.
  if (type === 'fha' && d.ownedWeek != null && G.week < fhaFrom(d)) return;
  // Whoever made the offer came to see it.
  if (!shows) { s.showings++; s.lastShowings = 1; if (early) early.showings++; }
  // Several buyers bid on a house priced under what they'd pay, more often in a boom and less in a cooling market.
  const multiple = ratio < 0.975 && rng.chance(seasonOf(G.market).bids);
  let amt = P * rng.normal(0.975 + (d.house.ease?.offer ?? 0), 0.02);
  if (multiple) amt = Math.max(amt, s.price * rng.float(1.0, 1.04));
  amt = round(clamp(amt, s.price * 0.86, s.price * (multiple ? 1.06 : 1)), 500);
  const concession = type === 'fha' && rng.chance(0.6) ? round(amt * 0.03, 100) : type === 'conventional' && rng.chance(0.22) ? round(amt * 0.02, 100) : 0;
  const max = Math.max(amt, P * rng.normal(1.0 + (d.house.ease?.offer ?? 0) / 2, 0.015) + (multiple ? 0.02 * P : 0));
  s.offers++;
  s.lastOfferWeek = s.weeks; // for Keep going, which stops when one hasn't come in a while (older saves go without)
  if (early) early.offers++;
  ask(d, { kind: 'offer', type, amount: amt, concession, multiple, max: round(max, 500), weeks: { cash: 3, conventional: 5, fha: 6 }[type] });
  note(d, G.week, `An offer: ${money(amt)} from ${buyerLabel(type)}${multiple ? ', one of several' : ''}.`, 'good');
}

export const buyerName = t => ({ cash: 'cash', conventional: 'conventional-loan', fha: 'FHA-loan' }[t]);
// With its article: 'an FHA-loan buyer', 'a conventional-loan buyer', 'a cash buyer'.
export const buyerLabel = t => `${t === 'fha' ? 'an' : 'a'} ${buyerName(t)} buyer`;

function offerChoice(G, d, p, choice, rng) {
  const s = d.sale;
  const contract = amount => {
    d.contract = { type: p.type, price: amount, concession: p.concession, start: G.week, close: G.week + p.weeks, inspected: false, appraised: p.type === 'cash' };
    d.phase = 'contract';
    note(d, G.week, `Under contract at ${money(amount)}. Closing in ${p.weeks} weeks if all goes well.`, 'good');
    next(d);
  };
  // An offer you let go, by turning it down or countering until the buyer walked, is kept if it's the best so far (by
  // what it would have left after the closing-cost help it asked), for the ledger. One accepted and lost later isn't.
  const passed = how => {
    const old = s.passed;
    if (!old || p.amount - (p.concession || 0) > old.amount - (old.concession || 0)) s.passed = { amount: p.amount, concession: p.concession || 0, week: G.week, listed: s.weeks, how, burn: weeklyBurn(G) };
  };
  if (choice === 'accept') return contract(p.amount);
  if (choice === 'decline') { passed('declined'); note(d, G.week, 'Turned the offer down.', 'info'); return next(d); }
  const c = choice === 'list' ? s.price : round((s.price + p.amount) / 2, 500);
  if (c <= p.max) return contract(c);
  if (p.kind === 'final' || rng.chance(0.5)) { passed('countered'); note(d, G.week, 'The buyer walked away from the counter.', 'bad'); return next(d); }
  d.pending = { ...p, kind: 'final', amount: Math.min(p.max, c - 500), multiple: false };
  note(d, G.week, `The buyer came back with ${money(d.pending.amount)}, their last offer.`, 'info');
}

function contractWeek(G, d, rng) {
  const k = d.contract, h = d.house, asks = modeOf(G).credits;
  if (!k.inspected && G.week >= k.start + 1) {
    k.inspected = true;
    if (k.type === 'cash' && rng.chance(0.35)) { note(d, G.week, 'The cash buyer waived the inspection.', 'good'); return; }
    const items = [], must = [], sys = [], probs = [];
    for (const a of SYSTEMS) {
      const lv = d.levels[a];
      if (lv > 1) continue;
      const item = { label: `${AREAS[a].name}: ${levelName(a, lv).toLowerCase()}`, amount: round(0.8 * asks * tierCost(h, a, 2, lv), 100), area: a, why: 'failing' };
      const safety = lv === 0 || ['roof', 'electric', 'foundation'].includes(a);
      // An FHA lender wants it brought up to standard, not replaced: the Repair tier, which leaves it serviced.
      sys.push(k.type === 'fha' && safety ? [must, { ...item, fix: round(tierCost(h, a, 1, lv), 100) }] : [items, item]);
    }
    // A problem is priced at its real fix, the work it forces included (see realFix).
    for (const [iid, s] of Object.entries(d.issues)) {
      const is = ISSUES[iid], cost = realFix(d, iid);
      let item = null;
      if (s.state === 'known') item = { label: `${is.name} (disclosed)`, amount: round(1.1 * asks * cost, 100), iid, why: 'disclosed' };
      else if (s.state === 'hidden' && rng.chance(k.type === 'fha' ? 0.7 : 0.6)) { s.buyerFound = true; item = { label: is.name, amount: round(1.4 * asks * cost, 100), iid, why: 'found' }; }
      else if (s.state === 'patched' && rng.chance(0.45)) { s.buyerFound = true; item = { label: `${is.name} (patched)`, amount: round(1.2 * asks * cost, 100), iid, why: 'patched' }; }
      if (!item) continue;
      item.fix = cost;
      // The part of the house whose work the price includes, for the card to say so (knob-and-tube: the rewire).
      const forced = forcedArea(d, iid);
      if (forced) item.forced = forced;
      probs.push([k.type === 'fha' && is.safety ? must : items, item]);
    }
    // A failing system whose replacement a problem's fix on the same list already counts (knob-and-tube's rewire)
    // isn't asked twice, and a buyer doesn't ask a credit for one their FHA lender will have replaced (a cracked heat
    // exchanger's new furnace).
    const covered = ([list, i]) => probs.some(([l, p]) => (l === list || l === must) && forcedArea(d, p.iid) === i.area);
    for (const [list, item] of [...sys.filter(x => !covered(x)), ...probs]) list.push(item);
    // Paint on a house built before 1978 may have lead in it: the FHA appraiser checks it, and peeling paint has to be
    // scraped and repainted (or covered) before the loan closes (24 CFR 200.810). It costs part of that area's Refresh,
    // and leaves it clean.
    if (k.type === 'fha' && h.year < 1978) {
      for (const a of ['paint', 'curb']) {
        const lv = d.levels[a];
        if (lv <= 1) must.push({ label: `Peeling paint ${a === 'paint' ? 'inside' : 'outside'} (built before 1978): scrape and repaint`, area: a, why: 'paint', fix: round(PEELING * tierCost(h, a, 1, lv), 100) });
      }
    }
    if (rng.chance(0.35)) items.push({ label: 'A list of small things: outlets, a dripping faucet, a loose railing', amount: round(rng.int(6, 24) * 100 * asks, 100), why: 'small' });
    // What the FHA appraiser will require is settled now, and asked at the appraisal (fhaItems, kept on the contract).
    if (must.length) k.fhaItems = must;
    if (items.length) ask(d, { kind: 'buyerInspection', items, amount: items.reduce((s, i) => s + i.amount, 0) });
    else note(d, G.week, must.length ? 'The buyer\'s inspector didn\'t ask for a credit.' : 'The buyer\'s inspection came back clean.', 'good');
    return;
  }
  if (!k.appraised && G.week >= k.start + 3) {
    k.appraised = true;
    // An appraiser sees the contract and confirms it when recent sales can support it (about 1% over the agent's number,
    // give or take 2.5%); past that, the appraisal is the appraiser's own read of the comps. About one financed sale in
    // ten comes in low, as in the real data (FHFA: 9.2% of purchase appraisals, 2013 to 2023).
    const v = saleValue(G, d, false), supports = v * rng.normal(1.01, 0.025);
    const appraised = k.price <= supports ? k.price : round(v * rng.normal(1.0, 0.02), 500);
    if (k.price > appraised + 1000) ask(d, { kind: 'appraisal', appraised, price: k.price });
    else note(d, G.week, 'The appraisal came in at the contract price.', 'good');
    // The FHA appraiser's required repairs, after a low appraisal is settled. (A save made with the card already
    // asked at the inspection has no list kept, and gets no second card.)
    if (k.type === 'fha' && k.fhaItems?.length) ask(d, { kind: 'fha', items: k.fhaItems, cost: k.fhaItems.reduce((s, i) => s + i.fix, 0) });
    return;
  }
  if (G.week === k.close - 1 && k.type !== 'cash' && !k.financingChecked) {
    k.financingChecked = true;
    if (rng.chance(0.04)) { backOnMarket(d, G.week, 'The buyer\'s financing fell through a week before closing. Back on the market.'); return; }
  }
  if (G.week >= k.close) closeSale(G, d, k.price, rng);
}

function backOnMarket(d, week, text) {
  dropContract(d); d.phase = 'listed';
  note(d, week, text, 'bad');
  ask(d, { kind: 'news', text });
}

// A contract that falls through takes its promises with it: credits agreed with that buyer (tagged with the week
// the contract started) aren't owed to the next one. Credits in older saves carry no tag and stay.
function dropContract(d) {
  const k = d.contract;
  if (k) d.ledger.credits = d.ledger.credits.filter(c => c.k == null || c.k !== k.start);
  d.contract = null;
}

// What a credit was for, item by item (scaled to the credit, so the items add up to it), for the ledger: a failing
// system, a problem you disclosed, one their inspector found, one you'd patched, or the small things.
function creditItems(p, amount) {
  const out = p.items.map(i => ({
    why: i.why || (i.area ? 'failing' : / \(disclosed\)$/.test(i.label) ? 'disclosed' : / \(patched\)$/.test(i.label) ? 'patched' : i.iid ? 'found' : 'small'),
    ...(i.area ? { area: i.area } : {}), ...(i.iid ? { iid: i.iid } : {}),
    amount: round(i.amount * amount / p.amount, 100),
  }));
  const off = amount - out.reduce((s, i) => s + i.amount, 0);
  if (off && out.length) out.reduce((a, b) => (b.amount > a.amount ? b : a)).amount += off;
  return out;
}

function buyerInspectionChoice(G, d, p, choice, rng) {
  const k = d.contract;
  if (choice === 'credit') {
    d.ledger.credits.push({ label: 'Credit for the buyer\'s inspection', amount: p.amount, k: k.start, items: creditItems(p, p.amount) });
    k.credit = (k.credit || 0) + p.amount;
    note(d, G.week, `Gave the buyer ${an(money(p.amount))} ${money(p.amount)} credit.`, 'money');
    return next(d);
  }
  if (choice === 'half') {
    const half = round(p.amount / 2, 100);
    if (rng.chance(0.55)) {
      d.ledger.credits.push({ label: 'Credit for the buyer\'s inspection (negotiated)', amount: half, k: k.start, items: creditItems(p, half) });
      k.credit = (k.credit || 0) + half;
      note(d, G.week, `The buyer took ${money(half)}.`, 'good');
      return next(d);
    }
    d.pending = { ...p, halfTried: true };
    note(d, G.week, 'The buyer wants the full amount.', 'bad');
    return;
  }
  // Refuse.
  const walk = Math.min(0.85, 0.1 + 12 * p.amount / k.price);
  if (rng.chance(walk)) { d.queue = d.queue.filter(x => x.kind !== 'fha'); next(d); return backOnMarket(d, G.week, 'You wouldn\'t budge, so the buyer walked.'); }
  note(d, G.week, 'You held firm, and the buyer let it go.', 'good');
  next(d);
}

function fhaChoice(G, d, p, choice) {
  const k = d.contract;
  if (choice === 'fix') {
    for (const it of p.items) {
      if (it.area) d.levels[it.area] = Math.max(d.levels[it.area], 3);
      // A problem fixed for the lender is fixed properly, and the work it forces brings its part of the house up too.
      if (it.iid) {
        const is = ISSUES[it.iid];
        d.issues[it.iid].state = 'fixed';
        if (is.needs) d.levels[is.area] = Math.max(d.levels[is.area], TIER_TARGET[is.needs]);
      }
      d.ledger.surprises.push({ label: `Required by the buyer's FHA lender: ${it.label.toLowerCase()}`, amount: it.fix, kind: 'fha', ...(it.area ? { area: it.area } : { iid: it.iid }) });
      pay(G, d, it.fix, 'surprise', it.area || ISSUES[it.iid].area);
    }
    k.close += 2;
    note(d, G.week, `Made the repairs the FHA appraiser required: ${money(p.cost)}. Closing pushed back two weeks.`, 'money');
    return next(d);
  }
  d.queue = d.queue.filter(x => x.kind !== 'buyerInspection');
  next(d);
  backOnMarket(d, G.week, 'Without the repairs, the FHA loan can\'t close. The buyer is gone.');
}

function appraisalChoice(G, d, p, choice, rng) {
  const k = d.contract;
  // A price cut to the appraisal is kept on the contract (appraisal: { appraised, price }), for the ledger.
  if (choice === 'match') { k.price = p.appraised; k.appraisal = { appraised: p.appraised, price: p.price }; note(d, G.week, `Dropped the price to the appraisal, ${money(p.appraised)}.`, 'money'); return next(d); }
  // A buyer who walks takes the FHA lender's repair list (waiting behind this card) along.
  const walk = text => { d.queue = d.queue.filter(x => x.kind !== 'fha'); next(d); backOnMarket(d, G.week, text); };
  if (choice === 'split') {
    if (rng.chance(0.6)) { k.price = round((p.price + p.appraised) / 2, 500); k.appraisal = { appraised: p.appraised, price: p.price }; note(d, G.week, `Met the buyer halfway at ${money(k.price)}.`, 'info'); return next(d); }
    return walk('The buyer couldn\'t cover the gap and walked.');
  }
  if (rng.chance(0.3)) { note(d, G.week, 'The buyer brought extra cash to cover the gap.', 'good'); return next(d); }
  walk('You held the price over the appraisal, and the buyer walked.');
}

function closeSale(G, d, price, rng) {
  const L = d.ledger;
  const whole = d.phase === 'wholesale';
  L.sale = price;
  if (whole) { L.how = 'wholesale'; pay(G, d, round(price * 0.01, 10), 'sellClosing'); }
  else {
    pay(G, d, round(price * COMMISSION, 10), 'commission');
    pay(G, d, round(price * SELL_CLOSING, 10), 'sellClosing');
    const k = d.contract;
    if (k?.concession) L.credits.push({ label: 'Closing-cost help for the buyer', amount: k.concession });
  }
  // Sold before the work was done: surprise fixes are listed at what they were agreed at, but only part of that was
  // spent. The difference gets its own item, so the items under Surprises add up to the line.
  const agreed = L.surprises.reduce((s, x) => s + x.amount, 0), spent = Object.values(L.surprise).reduce((s, v) => s + v, 0);
  if (agreed - spent >= 1) L.surprises.push({ label: 'Not finished before the sale', amount: -(agreed - spent), kind: 'unfinished' });
  for (const c of L.credits) G.cash -= c.amount;
  G.cash += price;
  if (d.loan) G.cash -= d.loan.purchase + d.loan.reno + d.loan.priv;
  d.minCash = Math.min(d.minCash, dealCash(G, d));
  d.phase = 'closed'; d.closedWeek = G.week;
  note(d, G.week, `Sold for ${money(price)}.`, 'good');
  d.summary = summarize(G, d);
  void rng;
}

// ---------- What a sale would leave you with ----------
// What the flip comes to if the house sells at this price and closes in so many weeks: the price, less commission and
// closing costs (1% on a sale as-is to an investor), less the credits already agreed and these, less what's owed on
// the loans and the weeks of holding until then, plus the cash already in or out. Read-only: it changes nothing.
export function flipNetAt(G, price, credits = 0, weeksToClose = 0, asIs = false) {
  const d = G.deal;
  if (!d?.owned) return 0;
  const k = d.contract;
  const sell = asIs ? round(price * 0.01, 10) : round(price * COMMISSION, 10) + round(price * SELL_CLOSING, 10);
  // A sale to an investor out of a contract doesn't pay that buyer's credits (see dropContract).
  const agreed = d.ledger.credits.filter(c => !(asIs && k && c.k != null && c.k === k.start)).reduce((s, c) => s + c.amount, 0)
    + (!asIs && k?.concession ? k.concession : 0);
  const owed = d.loan ? d.loan.purchase + d.loan.reno + d.loan.priv : 0;
  return price - sell - agreed - credits - owed + ownCash(G, d) - weeklyBurn(G) * weeksToClose;
}

// What a buyer's inspector would ask credits for, from what's known now: failing systems, and problems left and
// disclosed. The same amounts the buyer's inspection asks (in the run G's mode), a system whose replacement a problem's
// fix counts once.
export function expectedCredits(d, levels = d.levels, G = null) {
  const h = d.house, known = Object.keys(d.issues).filter(iid => d.issues[iid].state === 'known'), ask = modeOf(G).credits;
  const forced = new Set(known.map(iid => forcedArea(d, iid, levels)).filter(Boolean));
  let c = 0;
  for (const a of SYSTEMS) if (levels[a] <= 1 && !forced.has(a)) c += round(0.8 * ask * tierCost(h, a, 2, levels[a]), 100);
  for (const iid of known) c += round(1.1 * ask * realFix(d, iid, levels), 100);
  return c;
}

// What it takes to put a problem right in the house as it stands, which is what a buyer's inspector bills for it and an
// FHA lender requires: its own cost, plus the work it forces (knob-and-tube means a rewire) while that part of the
// house is still below what the fix needs, at a licensed crew's prices.
export function realFix(d, iid, levels = d.levels) {
  const a = forcedArea(d, iid, levels);
  return issueCost(d.house, iid) + (a ? tierCost(d.house, a, ISSUES[iid].needs, levels[a]) : 0);
}
// The part of the house a problem's fix would force work on, if it isn't up to what the fix needs yet.
const forcedArea = (d, iid, levels = d.levels) => {
  const is = ISSUES[iid];
  return is?.needs && levels[is.area] < TIER_TARGET[is.needs] ? is.area : null;
};

// About how long a house takes to sell and close once it's listed at the agent's number, in weeks, from the game's own
// chances (listedWeek and contractWeek). Each week an offer comes with the chance a house at that price draws one: lower
// for a house buyers like less than its comps (which no estimate sees, so it's averaged over how much they might, until the agent has learned it: learned),
// lower as the listing goes stale and higher as prices climb under it, at today's mortgage rates, with fewer buyers in
// December and January. The buyer is of each kind in the neighborhood's mix, none of them FHA before FHA buyers can
// sign (fhaFrom), and takes that kind's weeks to close (cash 3, conventional 5, FHA 6); one financed sale in 25 falls
// through the week before closing, and it starts over. listAt: how many weeks after you bought it the house goes on
// the market. opts: market (today's rates and trend; without one, the ones a run starts with), from (the week it's
// listed, for the months), since (the weeks it has been listed already, priced at the agent's number now), staged, and
// under: the list price against what buyers would pay for it as it's shown (below 1, under it).
const CLOSE_WEEKS = { cash: 3, conventional: 5, fha: 6 };
export const FELL_THROUGH = 0.04;
// How much buyers like a house against its comps (makeHouse factor: about 1, give or take 3%), as five points and their
// weights (Gauss-Hermite).
const LIKED = [[-2.857, 0.0113], [-1.3556, 0.2221], [0, 0.5333], [1.3556, 0.2221], [2.857, 0.0113]];
// December and January's fewer buyers over a year, for a listing whose week isn't known.
const WINTER = 1 - 0.3 * 62 / 365;
export function sellWeeks(h, listAt = Infinity, { market = null, from = null, since = 0, staged = false, under = 1 } = {}) {
  const hood = HOODS[h.hood], mix = Object.entries(hood.buyers).filter(([, w]) => w > 0), fha = hood.buyers.fha || 0;
  const closing = list => list.reduce((s, [t, w]) => s + w * CLOSE_WEEKS[t], 0) / list.reduce((s, [, w]) => s + w, 0);
  const close = closing(mix), closeNoFha = fha < 1 ? closing(mix.filter(([t]) => t !== 'fha')) : close;
  const heat = hood.heat * demand(market || newMarket()) * (staged ? 1.15 : 1), trend = (market || newMarket()).trend;
  let weeks = 0;
  for (const [x, share] of LIKED) {
    const f = clamp(1 + 0.03 * (h.ease?.quirk ?? 1) * (1 - learned(since)) * x, 0.92, 1.08);
    let left = 1, sum = 0;
    for (let t = 1; t <= 260 && left > 1e-5; t++) {
      const winter = from == null ? WINTER : [11, 0].includes(monthOf(from + t)) ? 0.7 : 1;
      const ratio = under * staleShare(since, h) / (f * staleShare(since + t, h) * (1 + trend) ** (t / 4));
      const lambda = 0.42 * heat * winter * Math.exp(-14 * Math.max(0, ratio - 0.985)) * (1 + 3 * Math.max(0, 0.985 - ratio));
      const blocked = listAt + t < FHA_WEEKS, p = (1 - Math.exp(-lambda)) * (blocked ? 1 - fha : 1);
      sum += left * p * (t + (blocked ? closeNoFha : close));
      left *= 1 - p;
    }
    weeks += share * (sum + left * (260 + close));
  }
  const fell = FELL_THROUGH * (1 - (hood.buyers.cash || 0));
  return Math.round((weeks + fell * (close - 1)) / (1 - fell));
}
// The weeks the ready and listed screens count for the sale of the house you own, from now (weeks), and without the
// FHA buyers' wait (usual): listed this week at the agent's number, or on a listing, priced at it as it stands after
// the weeks it has sat. staged: whether it is (on the ready screen, whether it would be). On the ready screen the
// agent's number is before staging, which has buyers pay STAGED_LIFT more: staged at that price, it's listed under
// what they'd pay, and sells sooner.
export function saleWeeksNow(G, d, staged = !!d.staged) {
  const listed = d.phase === 'listed';
  const at = { market: G.market, from: G.week, since: listed ? d.sale?.weeks || 0 : 0, staged, under: staged && !listed && !d.staged ? 1 / STAGED_LIFT : 1 };
  return { weeks: sellWeeks(d.house, G.week - (d.ownedWeek ?? G.week), at), usual: sellWeeks(d.house, Infinity, at) };
}

// A house you own, before the work starts: what the plan would leave you with if it sold at the agent's middle
// number, counting what's already in (the down payment, closing costs, points, the weeks so far). Read-only.
export function ownedNet(G, p) {
  const d = G.deal;
  const holdback = d.loan ? round(Math.min(p.cost, Math.max(0, HM.arvCap * p.arv - d.loan.purchase)), 100) : 0;
  const perWeek = sumObj(weeklyHolding(d.house, d.price, d.loan ? d.loan.purchase + 0.6 * holdback : 0, d.loan?.rate)) + (d.loan?.priv || 0) * 0.15 / 52;
  const credits = expectedCredits(d, levelsAfter(d.levels, d.plan), G);
  return flipNetAt(G, p.arv, credits + p.cost + round(holdback * HM.points, 10)) - perWeek * p.holdWeeks - p.aside - p.haggle;
}

// Sell to an investor as-is, any time before it's under contract.
export function offerAsIs(G) {
  const d = G.deal;
  if (!d || !['plan', 'reno', 'ready', 'listed'].includes(d.phase) || d.pending) return;
  withRng(G, rng => {
    // The investor's own read on the house holds for the month: asking again isn't a fresh roll of the dice.
    const month = Math.floor(G.week / 4);
    if (d.investor?.month !== month) d.investor = { month, mult: rng.normal(1, 0.03) };
    ask(d, { kind: 'wholesale', offer: round(asIsOffer(G, d) * d.investor.mult, 500) });
  });
}

// ---------- Renting it out instead ----------
// The odd repair on a rental: in a week, this chance of one costing $300 to $2,000. On average it comes to about $174 a
// month, which what renting makes a month counts.
export const REPAIRS = { chance: 0.035, hundreds: [3, 20] };
REPAIRS.month = REPAIRS.chance * 50 * (REPAIRS.hundreds[0] + REPAIRS.hundreds[1]) * 52 / 12;
// What has to be fixed before a tenant can move in: heat, plumbing, the roof and the wiring at Old or better, and no
// known safety problem left (knob-and-tube or aluminum wiring, a recalled panel, a cracked heat exchanger, a settling
// foundation). In words, in that order ('the heat', 'the roof', 'the knob-and-tube wiring'); none when it's ready. A
// system a safety problem's fix would bring up is named by the problem.
const TENANT_NEEDS = { hvac: 'the heat', plumbing: 'the plumbing', roof: 'the roof', electric: 'the wiring' };
export function tenantNeeds(d) {
  const probs = Object.keys(d.issues).filter(iid => d.issues[iid].state === 'known' && ISSUES[iid]?.safety);
  const sys = Object.keys(TENANT_NEEDS).filter(a => d.levels[a] < 2 && !probs.some(iid => ISSUES[iid].area === a));
  return [...sys.map(a => TENANT_NEEDS[a]), ...probs.map(iid => `the ${ISSUES[iid].name.toLowerCase()}`)];
}
// The rent button's words when it can't be rented: 'Fix the heat and the roof before a tenant can move in'.
export const tenantLine = needs => `Fix ${listify(needs)} before a tenant can move in`;

export function rentTerms(G) {
  const d = G.deal;
  const h = d.house, hood = HOODS[h.hood];
  const v = saleValue(G, d);
  const owed = d.loan ? d.loan.purchase + d.loan.reno + d.loan.priv : 0;
  // The new mortgage is rounded down to the $1,000, so it's never more than what's owed: the lender pays off the
  // old loans, and you bring the rest. A house rented out before keeps the mortgage it got then (at its rate, with no
  // new costs); a private loan taken since is paid off.
  const kept = !!(d.rental && d.loan && d.loan.refi && !d.loan.holdback && d.loan.purchase);
  const refi = kept ? d.loan.purchase : owed ? Math.floor(Math.min(0.75 * v, owed) / 1000) * 1000 : 0;
  const costs = kept ? 0 : round(refi * 0.02, 10);
  const cashNeeded = Math.max(0, owed - refi) + costs;
  const rent = round(v * hood.rentYield / 12, 25);
  const rate = kept ? round(d.loan.rate * 100, 0.05) : round(G.market.rate + 0.9, 0.05);
  // A month of renting, as a rented week charges it: the new mortgage's interest (none on a house bought with cash), tax,
  // insurance at 0.5%, upkeep at 16% of the rent, and repairs at what the odd one averages.
  const interest = d.loan ? refi * rate / 100 / 12 : 0;
  const monthly = { interest, tax: d.price * hood.tax / 12, insurance: d.price * 0.005 / 12, upkeep: rent * 0.16, repairs: REPAIRS.month };
  monthly.total = sumObj(monthly);
  // ok: it can be rented now, which takes the cash (cash) and a house a tenant can live in (needs, what's missing).
  const needs = tenantNeeds(d), cash = cashNeeded <= G.cash;
  // left: your cash once it's rented, for the next house; short: too little to buy any house for sale now, even the
  // cheapest way in (buysAny).
  const left = G.cash - cashNeeded, short = cash && !buysAny(G, left);
  return { value: v, owed, refi, costs, cashNeeded, rent, rate, kept, monthly, net: rent - monthly.total, cash, left, short, needs, ok: cash && !needs.length };
}

// A week of the rental as rentingWeek will charge the next one: the rent (none while it's empty) against the costs.
export function rentWeek(G) {
  const d = G.deal, r = d?.rental;
  if (d?.phase !== 'renting' || !r) return null;
  const rent = G.week + 1 >= r.vacantUntil ? r.rent * 12 / 52 : 0;
  const interest = d.loan ? d.loan.purchase * d.loan.rate / 52 + (d.loan.priv || 0) * 0.15 / 52 : 0;
  const costs = d.price * HOODS[d.house.hood].tax / 52 + d.price * 0.005 / 52 + r.rent * 12 / 52 * 0.16 + interest;
  return { rent, costs, net: rent - costs };
}

export function rentOut(G) {
  const d = G.deal;
  if (!d || !['ready', 'listed'].includes(d.phase) || d.pending) return;
  const t = rentTerms(G);
  if (!t.ok) return;
  if (d.loan) {
    G.cash -= Math.max(0, t.owed - t.refi);
    pay(G, d, t.costs, 'points');
    d.loan = { purchase: t.refi, holdback: 0, reno: 0, priv: 0, rate: t.kept ? d.loan.rate : t.rate / 100, start: G.week, ext: 0, refi: true };
  }
  // A lease rented again after one ended keeps the weeks it was rented before (prior) and when it was first rented.
  const was = d.rental;
  d.rental = { rent: t.rent, weeks: 0, vacantUntil: G.week + 4, start: G.week, ...(was ? { first: rentFirst(was), prior: rentedWeeks(was, G.week) } : {}) };
  d.phase = 'renting';
  d.ledger.rented = true;
  d.staged = false; // the staging furniture goes back
  note(d, G.week, `Rented out at ${money(t.rent)} a month. It runs on its own while you buy the next house, and you can sell it once the year's lease is up.`, 'info');
  park(G, d);
}

// How long a house has been rented out, over every lease (the one under way counted to week w), and when it was first
// rented. A lease from a save made before its start was kept counts back from its weeks.
export const rentedWeeks = (r, w) => (r.prior || 0) + (r.end ?? w) - (r.start ?? (r.end ?? w) - r.weeks);
const rentFirst = r => r.first ?? r.start;

function rentingWeek(G, d, rng) {
  const r = d.rental, h = d.house, hood = HOODS[h.hood];
  r.weeks++;
  const occupied = G.week >= r.vacantUntil;
  const rent = occupied ? r.rent * 12 / 52 : 0;
  G.cash += rent; d.ledger.rent += rent;
  const interest = d.loan ? d.loan.purchase * d.loan.rate / 52 + (d.loan.priv || 0) * 0.15 / 52 : 0;
  privInterest(d);
  const costs = d.price * hood.tax / 52 + d.price * 0.005 / 52 + r.rent * 12 / 52 * 0.16 + interest;
  G.cash -= costs; d.ledger.rentCosts += costs;
  if (rng.chance(REPAIRS.chance)) {
    const fix = rng.int(...REPAIRS.hundreds) * 100;
    G.cash -= fix; d.ledger.rentCosts += fix;
    note(d, G.week, rng.pick(['The tenant\'s dishwasher died', 'A pipe froze and split', 'The garage door opener quit', 'A storm took down a gutter']) + `: ${money(fix)}.`, 'bad');
  }
  if (r.weeks === 30 && rng.chance(0.2)) { r.vacantUntil = G.week + rng.int(4, 9); note(d, G.week, 'The tenant broke the lease and moved out. It\'s empty until a new one moves in.', 'bad'); }
  if (r.weeks >= 52) {
    // The lease is up and the tenant moves out: it comes back to you on the Ready to list screen, to sell like any other
    // house (offers, the buyer's inspection, the appraisal, the credits), or rent out again. The rent and the year's
    // costs stay in its ledger. (A rental from before this was a 'rental' sale; it's a sale now, rented first.)
    r.end = G.week;
    d.contract = null;
    d.phase = 'ready';
    if (d.ledger.how === 'rental') d.ledger.how = 'sold';
    d.ledger.rented = true;
    note(d, G.week, 'The lease is up and the tenant has moved out. It\'s ready to list.', 'info');
  }
}

// ---------- Rentals you keep ----------
// A house rented out goes on your rentals (G.rentals; a save from before has none) and runs on its own: each week the
// rent comes in (none while it's empty), and the mortgage's interest, tax, insurance, upkeep and the odd repair go out.
// At the end of each year's lease the rent goes to what the house would fetch now, and now and then the tenant moves
// out and it sits empty for a few weeks. Nothing about it asks you anything. Once the first year's lease is up, and
// with no house on the go, you can sell it: the tenant moves out and it comes back as your house, on the Ready to list
// screen, to sell the usual way or rent out again. Run out of cash with no house on the go and the rental worth the
// most comes up, its tenant still in: borrow against it and it keeps renting, or sell it (rentalShort).
// A house's own money is kept apart from the rest of the run's, so each ledger says what that house made: while a
// rental runs on its own, own is the cash it has moved (its purchase, work, rent and costs, as its ledger has them),
// and G.side all the cash rentals have moved in the background, which the house on the go leaves out of its own.
export const rentalsOf = G => (Array.isArray(G.rentals) ? G.rentals : []);
const sideCash = G => G.side || 0;
// The cash a house has moved so far: one on the go, from what the run's cash has done since it started (less what
// rentals did meanwhile); one rented out, what it has kept.
export const ownCash = (G, d) => (d.own != null ? d.own : G.cash - sideCash(G) + (d.sideStart || 0) - d.cashStart);
// The run's cash as the house on the go counts it, for its lowest point (what it tied up).
const dealCash = (G, d) => d.cashStart + ownCash(G, d);

function park(G, d) {
  d.own = ownCash(G, d);
  (G.rentals = rentalsOf(G).slice()).push(d);
  G.deal = null;
}

// Back from the rentals as the house on the go, with its money as it stood: its start moved so that what it has made
// is what it had made (and its lowest point with it). The tenant moves out and it's ready to list (moveOut), or with
// tenant, stays in for the out-of-cash choice (rentalShort): it's still rented out, and nothing runs until it's chosen.
function unpark(G, d, text, tenant = false) {
  if (!rentalsOf(G).includes(d) || G.deal) return false;
  G.rentals = rentalsOf(G).filter(x => x !== d);
  const shift = G.cash - d.own - d.cashStart;
  d.cashStart += shift; d.minCash += shift; d.sideStart = sideCash(G);
  delete d.own;
  G.deal = d;
  G.dry = 0;
  if (!tenant) moveOut(G, d, text);
  return true;
}
function moveOut(G, d, text) {
  d.rental.end = G.week;
  d.contract = null;
  d.phase = 'ready';
  note(d, G.week, text, 'info');
}

// The first year's lease is up: a rental can be sold.
export const leaseUp = d => d.rental.weeks >= 52;
export const leaseUpWeek = (G, d) => G.week + Math.max(0, 52 - d.rental.weeks);
export function sellRental(G, id) {
  const d = rentalsOf(G).find(x => x.listingId === id);
  if (!d || G.deal || !leaseUp(d)) return false;
  return unpark(G, d, 'The tenant moved out. It\'s ready to list.');
}

// A month of a rental as it runs now: the rent, and what rentalWeek charges over 52/12 weeks with repairs at what they
// average (repairs, also on its own); and the week it's empty until.
export function rentalMonth(d) {
  const r = d.rental, hood = HOODS[d.house.hood];
  const interest = d.loan ? (d.loan.purchase * d.loan.rate + (d.loan.priv || 0) * 0.15) / 12 : 0;
  const costs = d.price * hood.tax / 12 + d.price * 0.005 / 12 + r.rent * 0.16 + interest + REPAIRS.month;
  return { rent: r.rent, costs, repairs: REPAIRS.month, net: r.rent - costs, emptyUntil: r.vacantUntil };
}

function rentalWeek(G, d, rng) {
  const r = d.rental, h = d.house, hood = HOODS[h.hood], before = G.cash;
  r.weeks++;
  const rent = G.week >= r.vacantUntil ? r.rent * 12 / 52 : 0;
  G.cash += rent; d.ledger.rent += rent;
  const interest = d.loan ? d.loan.purchase * d.loan.rate / 52 + (d.loan.priv || 0) * 0.15 / 52 : 0;
  privInterest(d);
  const costs = d.price * hood.tax / 52 + d.price * 0.005 / 52 + r.rent * 12 / 52 * 0.16 + interest;
  G.cash -= costs; d.ledger.rentCosts += costs;
  if (rng.chance(REPAIRS.chance)) {
    const fix = rng.int(...REPAIRS.hundreds) * 100;
    G.cash -= fix; d.ledger.rentCosts += fix;
    note(d, G.week, rng.pick(['The tenant\'s dishwasher died', 'A pipe froze and split', 'The garage door opener quit', 'A storm took down a gutter']) + `: ${money(fix)}.`, 'bad');
  }
  const year = r.weeks % 52;
  if (year === 30 && G.week >= r.vacantUntil && rng.chance(0.2)) { r.vacantUntil = G.week + rng.int(4, 9); note(d, G.week, 'The tenant broke the lease and moved out. It\'s empty until a new one moves in.', 'bad'); }
  if (!year) {
    // A new year's lease, at what the house would rent for now.
    r.rent = round(saleValue(G, d) * hood.rentYield / 12, 25);
    const first = r.weeks === 52 ? 'The first year\'s lease is up: you can sell it now. ' : '';
    if (G.week >= r.vacantUntil && rng.chance(0.3)) { r.vacantUntil = G.week + rng.int(3, 8); note(d, G.week, `${first}The tenant moved out when the lease was up. It's empty until a new one moves in, at ${money(r.rent)} a month.`, 'info'); }
    else note(d, G.week, `${first}The tenant signed another year at ${money(r.rent)} a month.`, 'info');
  }
  const moved = G.cash - before;
  G.side = sideCash(G) + moved;
  d.own += moved;
  d.minCash = Math.min(d.minCash, d.cashStart + d.own);
}

// Out of cash with no house on the go: the rental worth the most to you (the agent's number less what's owed) comes up
// with its tenant still in, and the shortfall is asked about: borrow from the private lender, and it goes on renting
// with the loan on its own ledger; or sell it, and the tenant moves out and it comes back to be sold, with the usual
// choice (borrow to carry it while it's listed, or sell it as-is). Once the private lender has lent on it, or when its
// loan wouldn't cover what you're short, it comes back to be sold straight away.
const OUT_OF_CASH = 'Out of cash, so this one has to be sold. The tenant moved out.';
function rentalShort(G) {
  if (G.deal || G.cash >= 0 || !rentalsOf(G).length) return;
  const equity = d => agentRange(G, d).mid - (d.loan ? d.loan.purchase + d.loan.reno + d.loan.priv : 0);
  const d = rentalsOf(G).reduce((a, b) => (equity(b) > equity(a) ? b : a));
  // The tenant stays in for the choice only when borrowing could keep it rented: the private lender hasn't lent on it
  // yet, and its loan, less the points, covers what you're short (after a forced sale that closed for less than was owed,
  // it often doesn't).
  const keep = !d.privateUsed && privateCovers(G, privateAmount(G, d));
  unpark(G, d, OUT_OF_CASH, keep);
  crisis(G, d, keep);
}

// ---------- The ledger ----------
// What kind of cost an item under Surprises is: a problem the inspection found before you bought ('known'), one found
// after ('found'), a repair the buyer's FHA lender required ('fha'), the crew's doing ('crew'), a rise in prices
// ('prices'), or the part of the fixes not finished before an as-is sale ('unfinished'). Items kept before they were
// tagged are told apart by their labels, and a problem by whether it was in your inspection report.
const issueOf = x => x.iid || Object.keys(ISSUES).find(i => ISSUES[i].name === x.label);
export function surpriseKind(d, x) {
  if (x.kind) return x.kind;
  if (x.amount < 0) return 'unfinished';
  if (/^Required by the buyer's FHA lender/.test(x.label)) return 'fha';
  if (/^Redoing sloppy|^A new crew's prices/.test(x.label)) return 'crew';
  if (/^Lumber and drywall/.test(x.label)) return 'prices';
  return d.issues[issueOf(x)]?.preBuy ? 'known' : 'found';
}

export function ledgerLines(d) {
  const L = d.ledger;
  const sum = o => Object.values(o).reduce((s, v) => s + v, 0);
  const lines = [];
  const add = (label, amount, extra = {}) => { if (Math.round(amount)) lines.push({ label, amount: Math.round(amount), ...extra }); };
  add(L.how === 'wholesale' ? 'Sold as-is to an investor' : 'Sale price', L.sale, { strong: true });
  add('Purchase price', -L.price);
  add('Seller credit from your inspection', L.sellerCredit);
  add('Closing costs to buy', -L.buyClosing);
  add('Inspection', -L.inspection);
  add('Loan points and fees', -L.points);
  add('Interest', -L.interest);
  add('Property tax', -L.tax);
  add('Insurance', -L.insurance);
  add('Utilities', -L.utilities);
  add('Renovation', -sum(L.reno), { areas: Object.entries(L.reno).sort(([a], [b]) => AREA_IDS.indexOf(a) - AREA_IDS.indexOf(b)).map(([a, v]) => [AREAS[a].name, Math.round(v)]) });
  add('Surprises', -sum(L.surprise), { items: L.surprises.filter(s => s.amount).map(s => [s.label + (surpriseKind(d, s) === 'known' ? ' (in your inspection report)' : ''), Math.round(s.amount)]) });
  add('Other costs', -L.events.reduce((s, e) => s + e.amount, 0), { items: L.events.map(e => [e.label, -Math.round(e.amount)]) });
  add('Staging', -L.staging);
  add('Rent collected', L.rent);
  add('Rental costs and mortgage interest', -L.rentCosts);
  add('Agent commissions', -L.commission);
  add('Closing costs to sell', -L.sellClosing);
  add('Credits to the buyer', -L.credits.reduce((s, c) => s + c.amount, 0), { items: L.credits.map(c => [c.label, -Math.round(c.amount)]) });
  return lines;
}

// A profit under this share of the sale price is a thin margin.
export const THIN = 0.05;
// A flip's verdict, from what it made and what it sold for: over $2,000 made is Flipped, or Thin when that's under 5%
// of the sale price (it still counts as making money); over $2,000 lost, Flopped; in between, Broke even. A ledger
// from before Thin was kept says Flipped; it's drawn from its numbers, so it reads the same way.
export function verdictOf(s) {
  if (s.profit > 2000) return Number.isFinite(s.sold) && s.profit < THIN * s.sold ? 'Thin' : 'Flipped';
  return s.profit < -2000 ? 'Flopped' : 'Broke even';
}
export const VERDICT_TONE = { Flipped: 'up', Thin: 'thin', Flopped: 'down', 'Broke even': '' };
const pct = x => Math.round(100 * x);
const factorText = h => `Buyers here paid about ${pct(1 - h.factor)}% less for this house than the comps suggested`;

// A house that sold well under the agent's number when it was listed, and why. Buyers who liked this house less than
// its comps (its hidden factor, which no estimate sees) are blamed only when that accounts for at least half the gap;
// then an appraisal that cut the price. When your own price drops got it there, the lesson about how long it sat says
// so. Otherwise only well under (offers arrive a little under value by design), with what got it there. Saves from
// before the number was kept go without. cause and head are for joining it with the lesson on how long it sat.
export function soldUnder(G, d) {
  const L = d.ledger, s = d.sale, k = d.contract, h = d.house;
  const mid = s?.agentMid;
  if (!mid || L.how !== 'sold' || L.sale >= 0.97 * mid) return null;
  const gap = 1 - L.sale / mid, v = mid - L.sale, head = `It sold for ${money(L.sale)}, ${pct(gap)}% under the agent's ${money(mid)}.`;
  if (h.factor < 0.98 && 1 - h.factor >= gap / 2) return { v, cause: 'factor', head, text: `${head} ${factorText(h)}: something no estimate catches.` };
  if (k?.appraisal && k.appraisal.price >= 0.97 * mid) {
    const a = k.appraisal;
    return { v, cause: 'appraisal', head, text: `The appraiser came in at ${money(a.appraised)}, ${money(a.price - a.appraised)} under the contract, and ${L.sale === a.appraised ? 'you dropped to it' : `you met the buyer halfway at ${money(L.sale)}`}.` };
  }
  if (s.drops || L.sale >= 0.95 * mid) return null;
  const listedAt = G.market.history.find(x => x.w >= s.week)?.i, fell = listedAt ? 1 - G.market.index / listedAt : 0;
  const offered = k?.appraisal?.price ?? k?.price;
  const [cause, why] = s.price < 0.97 * mid ? ['listed', `You listed it at ${money(s.price)}.`]
    : offered && offered < 0.97 * s.price ? ['offer', `You took an offer ${money(s.price - offered)} under your list price.`]
      : fell > 0.02 ? ['market', `The market fell ${Math.round(fell * 100)}% while it was listed.`]
        : s.weeks > 5 ? ['stale', `It sat ${s.weeks} weeks, and a listing that's gone stale draws lower offers.`] : ['offers', 'The offers came in under it.'];
  return { v, cause, head, text: `${head} ${why}` };
}

// How long it sat, when that was more than eight weeks, and why. Listed over the agent's number (or in a save from
// before it was kept): price it at the comps. At or under it, on a house buyers liked less than its comps: that's why,
// and the lesson takes in a sale under the agent's number, so only one lesson names the cause. Otherwise the season
// or a rise in rates, when either was at work; else nothing, since the price wasn't the problem.
function satLesson(G, d, under) {
  const s = d.sale, L = d.ledger, h = d.house, mid = s?.agentMid;
  if (!s || s.weeks <= 8) return null;
  const v = s.weeks * 900, drops = s.drops ? ` through ${s.drops} price drop${s.drops > 1 ? 's' : ''}` : '';
  if (!mid || s.start > 1.03 * mid) return { v, text: `It sat ${s.weeks} weeks on the market${drops}. Pricing it at the comps from day one usually sells faster for about the same money.` };
  if (h.factor < 0.98) {
    const atMid = s.start >= 0.97 * mid;
    const listed = atMid ? `Listed at the agent's ${money(mid)}` : `Listed at ${money(s.start)}, under the agent's ${money(mid)}`;
    const sold = L.how === 'sold' && L.sale < 0.97 * mid ? `, and sold for ${money(L.sale)}, ${pct(1 - L.sale / mid)}% under ${atMid ? 'it' : 'the agent\'s number'}` : '';
    const e = s.early, early = e ? `, and the showings said so early: ${e.showings} in the first four weeks${e.offers ? '' : ', no offers'}` : '';
    return { v: Math.max(v, under?.v || 0), merged: true, text: `${listed}, it sat ${s.weeks} weeks${drops}${sold}. ${under?.cause === 'factor' ? factorText(h) : 'Buyers saw something the comps didn\'t'}${early}.` };
  }
  const mo = monthOf(s.week), r0 = G.market.history.find(x => x.w >= s.week)?.r, r1 = G.market.rate;
  const reason = [11, 0].includes(mo) ? `it went on the market in ${mo === 11 ? 'December' : 'January'}, when fewer buyers are out looking`
    : r0 != null && r1 - r0 >= 0.3 ? `mortgage rates rose from ${r0.toFixed(2)}% to ${r1.toFixed(2)}% while it was listed, and higher rates mean fewer buyers` : '';
  return reason ? { v, reason, text: `It sat ${s.weeks} weeks${drops}: ${reason}.` } : null;
}

// How the sale went, against the agent's number and in time on the market: the sale under it and how long it sat, as
// one lesson when they'd tell the same story, so one cause is named once (an appraisal cut is its own).
export function saleLessons(G, d) {
  const under = soldUnder(G, d), sat = satLesson(G, d, under), out = [];
  const say = (kind, v, text) => out.push({ kind, v, text });
  if (sat?.merged) {
    say('sale', sat.v, sat.text);
    if (under?.cause === 'appraisal') say('appraisal', under.v, under.text);
  } else if (sat?.reason && ['stale', 'offers'].includes(under?.cause)) say('sale', Math.max(sat.v, under.v), `${under.head} ${sat.text}`);
  else {
    if (under) say(under.cause === 'appraisal' ? 'appraisal' : 'sale', under.v, under.text);
    if (sat) say('sat', sat.v, sat.text);
  }
  return out;
}

// Everyday names for the systems, for the lessons.
const SYS_NOUN = { roof: 'roof', hvac: 'furnace', electric: 'wiring', plumbing: 'plumbing', foundation: 'foundation' };

// What the buyer's credits were for, largest first, from the items kept on each credit: the systems you left failing,
// problems you disclosed, ones their inspector found, ones you'd patched, the small things, and closing-cost help.
// FHA-required repairs are paid, not credited, so they're never here. Credits from before the items were kept get the
// older wording.
function creditsLesson(d) {
  const L = d.ledger, total = L.credits.reduce((s, c) => s + c.amount, 0);
  if (total <= 0.02 * L.sale) return null;
  const conc = c => /^Closing-cost help/.test(c.label);
  if (L.credits.every(conc)) return { v: total, text: `You agreed to ${money(total)} toward the buyer's closing costs.` };
  const insp = L.credits.filter(c => !conc(c));
  if (insp.every(c => c.items)) {
    const groups = {};
    for (const c of insp) for (const it of c.items) {
      const g = groups[it.why] ||= { amount: 0, names: [] };
      g.amount += it.amount;
      const name = it.area ? SYS_NOUN[it.area] : it.iid ? ISSUES[it.iid].name.toLowerCase() : null;
      if (name && !g.names.includes(name)) g.names.push(name);
    }
    const say = { failing: n => `for the ${n} you left failing`, disclosed: n => `for the ${n} you disclosed`, found: n => `for the ${n} their inspector found`, patched: n => `for the ${n} you'd patched` };
    const parts = Object.entries(groups).map(([why, g]) => [g.amount, `${money(g.amount)} ${why === 'small' || !say[why] ? 'for a list of small things' : say[why](listify(g.names))}`]);
    const help = L.credits.filter(conc).reduce((s, c) => s + c.amount, 0);
    if (help) parts.push([help, `${money(help)} toward their closing costs`]);
    return { v: total, text: `Credits to the buyer came to ${money(total)}: ${parts.sort((a, b) => b[0] - a[0]).map(p => p[1]).join(', ')}.` };
  }
  const buyerFound = Object.entries(d.issues).filter(([, s]) => s.buyerFound).map(([iid]) => ISSUES[iid].name.toLowerCase());
  const knew = [
    ...SYSTEMS.filter(a => d.levels[a] <= 1).map(a => `the ${levelName(a, d.levels[a]).toLowerCase()} ${AREAS[a].name.toLowerCase()}`),
    ...Object.entries(d.issues).filter(([, s]) => s.state === 'known').map(([iid]) => `the ${ISSUES[iid].name.toLowerCase()} you disclosed`),
  ];
  const why = buyerFound.length ? `: their inspector found the ${listify(buyerFound)}${knew.length ? `, and asked for ${listify(knew)} too` : ''}` : knew.length ? `, for ${listify(knew)}` : '';
  return { v: total, text: `Credits to the buyer came to ${money(total)}${why}.` };
}

// What the private loan cost: kept as it ran, or for a loan from a save made before that, worked out from what was
// borrowed (3 points, and 15% from the week it was taken out until it was paid off).
function privateCost(d) {
  const L = d.ledger;
  if (L.privCost != null) return { cost: L.privCost };
  if (!d.privateUsed) return null;
  const note = d.log.find(x => /^Borrowed \$[\d,]+ from a private lender/.test(x.text));
  const amount = d.loan?.priv || (note ? +note.text.match(/\$([\d,]+)/)[1].replace(/,/g, '') : 0);
  if (!amount) return null;
  const until = d.rental ? d.rental.start ?? d.closedWeek - 58 : d.closedWeek;
  return { cost: 0.03 * amount + (note ? amount * 0.15 / 52 * Math.max(0, until - note.w) : 0), about: true };
}

// Running out of cash: when, how far in, and what was still to pay; for the job, the plan it ran out on; and what the
// private loan cost.
function cashLesson(d) {
  const c = d.crisis, parts = [];
  if (c) {
    if (c.phase === 'reno') {
      parts.push(`You ran out of cash in week ${Math.max(1, c.into)} of the job${c.left >= 500 ? `, with ${money(c.left)} of work still to pay for` : ''}.`);
      const e = d.estimate;
      if (e?.cost) {
        const lender = Math.min(e.cost, c.holdback), own = e.cost - lender, work = money(round(e.cost, 100));
        const cash = e.cash != null ? money(round(e.cash, 100)) : null;
        parts.push(own < 500 ? `You'd planned ${work} of work, all of it from the lender${cash ? `, and started it with ${cash} in cash` : ''}.`
          : lender ? `You'd planned ${work} of work: ${money(round(lender, 100))} from the lender and ${money(round(own, 100))} in cash${cash ? `, and started it with ${cash}` : ''}.`
            : `You'd planned ${work} of work, all of it in cash${cash ? `, and started it with ${cash}` : ''}.`);
      }
    } else if (c.phase === 'listed') parts.push(`You ran out of cash while it was listed, ${c.into} week${c.into === 1 ? '' : 's'} in.`);
    else if (c.phase === 'renting') parts.push(`You ran out of cash while it was rented out, ${c.into} week${c.into === 1 ? '' : 's'} into the lease.`);
    else parts.push('You ran out of cash.');
  }
  const p = privateCost(d);
  if (p) parts.push(`The private loan cost ${p.about ? 'about ' : ''}${money(round(p.cost, 10))} in points and interest.`);
  return parts.length ? { v: 9e8, text: parts.join(' ') } : null;
}

// What an FHA lender's required repairs were for, in words: 'the failing roof', 'the knob-and-tube wiring', 'the
// peeling paint'.
const fhaName = x => {
  if (/^Required by the buyer's FHA lender: peeling paint/.test(x.label)) return 'the peeling paint';
  const what = x.label.replace(/^Required by the buyer's FHA lender: /, '').replace(/ \((disclosed|patched)\)$/, '');
  const sys = what.match(/^(.*): (\w+)$/), area = sys && SYSTEMS.find(a => AREAS[a].name.toLowerCase() === sys[1]);
  return sys ? `the ${sys[2]} ${area ? SYS_NOUN[area] : sys[1]}` : `the ${what}`;
};

function summarize(G, d) {
  const h = d.house, L = d.ledger, hood = HOODS[h.hood];
  const profit = Math.round(ownCash(G, d));
  const rented = L.rented || L.how === 'rental';
  // Your own cash it tied up: borrowed money (the account below zero) isn't yours. On a house rented out, the most cash
  // it had in it at once, its start less its lowest point (coming back from your rentals moves both together). The run's
  // cash went on without it meanwhile, so its start isn't what you had then: one back because the cash ran out starts
  // below zero, which the floor read as $1 of your cash.
  const invested = Math.max(1, rented ? d.cashStart - d.minCash : d.cashStart - Math.max(0, d.minCash));
  const weeks = d.closedWeek - d.ownedWeek;
  const reno = Object.values(L.reno).reduce((s, v) => s + v, 0);
  const surprises = Object.values(L.surprise).reduce((s, v) => s + v, 0);
  const lessons = [];
  const say = (kind, v, text) => lessons.push({ kind, v, text });
  const m = G.market;
  const whole = L.how === 'wholesale';
  const val = lv => value(h, lv, m, { hidden: false, craft: d.craft });
  // On a sale to an investor, the work is worth what the investor paid for it, and half-done work earns nothing.
  const worth = whole ? lv => investorPrice(h, lv, m, 0.72) : val;
  const final = d.levels, base = worth(final);

  // The work a problem forced on its area (knob-and-tube means a rewire), counted with that area's work: as much of it
  // as was paid (all of a fix made with no job under way; on the job, the share of the task's extras paid so far).
  const forced = {};
  for (const x of L.surprises) {
    const iid = issueOf(x), is = ISSUES[iid];
    if (!is?.needs || !(x.amount > 0) || !['known', 'found'].includes(surpriseKind(d, x))) continue;
    const f = x.forced ?? Math.max(0, x.amount - issueCost(h, iid));
    if (f < 1) continue;
    const t = d.tasks.find(y => y.area === is.area);
    const paid = t && t.extra > 0 ? Math.min(1, (t.extraSpent || 0) / t.extra) : 1;
    forced[is.area] = { cost: (forced[is.area]?.cost || 0) + f * paid, needs: is.needs, iid };
  }
  const perArea = [];
  for (const a of AREA_IDS) {
    const t = d.tasks.find(x => x.area === a && x.tier && !x.fix), fw = forced[a];
    const spent = (L.reno[a] || 0) + (fw ? fw.cost : 0);
    if (whole ? spent < 1 : !(t || spent)) continue;
    const start = d.startLevels[a];
    let added = base - worth({ ...final, [a]: start });
    const row = { area: a, tier: t ? t.tier : fw ? fw.needs : 0, spent: Math.round(spent) };
    if (fw) {
      const planned = d.plan[a] && tierUseful(d.startLevels, a, d.plan[a]) ? d.plan[a] : 0;
      row.label = `${planned ? `${tierName(a, planned)}, then ` : ''}${tierName(a, fw.needs)}`;
      row.forcedBy = fw.iid;
    }
    // A failing system put right also saved the credit a buyer's inspector would have asked for it.
    if (L.how === 'sold' && isSystem(a) && start <= 1 && final[a] >= 2) { row.saved = round(0.8 * modeOf(G).credits * tierCost(h, a, 2, start), 100); added += row.saved; }
    if (whole && d.tasks.some(x => x.area === a && !x.complete)) row.half = true;
    row.added = Math.round(added);
    perArea.push(row);
  }

  if (!whole) {
    // Over-improving a finish: the work cost more than buyers here paid for it. Past what the neighborhood expects,
    // that's why; at it, the house is near the top of what the street pays (or it started close to it already).
    const oa = perArea.filter(p => !isSystem(p.area) && p.spent - p.added > 5000 && p.spent > 1.3 * p.added).sort((a, b) => (b.spent - b.added) - (a.spent - a.added))[0];
    if (oa) {
      const target = TIER_TARGET[oa.tier] ?? final[oa.area], expect = Math.round(hood.expect), name = AREAS[oa.area].name.toLowerCase();
      const why = target > expect ? `${hood.name} buyers expect ${levelName(oa.area, expect).toLowerCase()}, not ${levelName(oa.area, target).toLowerCase()}.`
        : base >= 0.85 * hood.ceiling * m.index ? `A house this size in ${hood.name} is near the top of what the street pays.`
          : `It was already ${levelName(oa.area, d.startLevels[oa.area]).toLowerCase()}, and buyers here pay little for the step up to ${levelName(oa.area, target).toLowerCase()}.`;
      say('over', oa.spent - oa.added, `Over-improved the ${name}: it cost ${money(oa.spent)} and added about ${money(Math.max(0, oa.added))}. ${why}`);
    }
    // Replacing a system that worked: buyers barely pay for what they can't see. Not when a problem forced it.
    const waste = perArea.filter(p => isSystem(p.area) && d.startLevels[p.area] >= 2 && !forced[p.area] && p.tier && p.spent - p.added > 5000).sort((a, b) => (b.spent - b.added) - (a.spent - a.added))[0];
    if (waste) {
      const did = {
        roof: ['Patched a roof with years left in it', 'Replaced a roof with years left in it', 'Put a metal roof on a house whose roof had years left'],
        hvac: ['Overhauled a furnace that worked', 'Replaced a furnace that worked', 'Put in a heat pump where the furnace worked'],
        electric: ['Updated wiring that worked', 'Rewired a house whose wiring worked', 'Rewired a house whose wiring worked, top of the line'],
        plumbing: ['Redid plumbing that worked', 'Repiped a house whose pipes worked', 'Repiped a house whose pipes worked, top of the line'],
        foundation: ['Sealed a foundation that was dry enough', 'Waterproofed a basement that was dry enough', 'Waterproofed and finished a basement that was dry enough'],
      }[waste.area][waste.tier - 1];
      say('system', waste.spent - waste.added, `${did}: it cost ${money(waste.spent)} and added about ${money(Math.max(0, waste.added))}. ${h.ease?.back ? 'A new system gets back only part of its cost.' : 'Buyers don\'t pay for systems they can\'t see.'}`);
    }
    // Leaving money on the table: the finish left alone that would have paid best, after the 6% it costs to sell what
    // it adds, or the best two together when they'd pay more than one (near the top of the street they don't add up).
    const left = [];
    for (const a of FINISHES) {
      if (d.tasks.find(x => x.area === a && x.tier)) continue;
      let best = null;
      for (let t = 1; t <= 3; t++) {
        if (!tierUseful(d.startLevels, a, t)) continue;
        const cost = tierCost(h, a, t, d.startLevels[a]), add = val({ ...final, [a]: TIER_TARGET[t] }) - base;
        const gain = add * (1 - COMMISSION - SELL_CLOSING) - cost;
        if (!best || gain > best.gain) best = { a, t, cost, add, gain };
      }
      if (best && best.gain > 4000) left.push(best);
    }
    left.sort((x, y) => y.gain - x.gain);
    if (left.length) {
      const [x, y] = left, prose = a => (a === 'paint' ? 'paint' : AREAS[a].name.toLowerCase());
      let pick = { list: [x], cost: x.cost, add: x.add, gain: x.gain };
      if (y) {
        const add = val({ ...final, [x.a]: TIER_TARGET[x.t], [y.a]: TIER_TARGET[y.t] }) - base, cost = x.cost + y.cost;
        const gain = add * (1 - COMMISSION - SELL_CLOSING) - cost;
        if (gain > x.gain) pick = { list: [x, y], cost, add, gain };
      }
      const ing = ['', 'refreshing', 'updating', 'going high-end on'];
      const what = pick.list.length === 1 ? `${['', 'a refresh of', 'an update of', 'a high-end redo of'][x.t]} the ${prose(x.a)}`
        : x.t === y.t ? `${ing[x.t]} the ${prose(x.a)} and ${prose(y.a)}` : `${ing[x.t]} the ${prose(x.a)} and ${ing[y.t]} the ${prose(y.a)}`;
      say('left', pick.gain, `Left money on the table: ${what} would have cost about ${money(round(pick.cost, 100))} and added about ${money(round(pick.add, 1000))}.`);
    }
  }
  // Paying too much, by the 70% rule (on what was paid after the seller's credit). Only on a house that sold the usual
  // way, not rented first: an investor's price, or one a year or more of the market later, says nothing about what to
  // pay. On a flip that made money it's a note on a thin margin, not a scold, and only when the margin was thin.
  const paid = L.price - L.sellerCredit, rule = 0.7 * L.sale - reno - surprises;
  const over = L.how === 'sold' && !rented && paid > rule * 1.04;
  const paidText = `${money(paid)}${L.sellerCredit ? ` (after the seller's ${money(L.sellerCredit)} credit)` : ''}`;
  if (over && profit < 0) say('70', paid - rule, `Paid ${paidText}. With what it cost to fix and what it sold for, the 70% rule said ${money(Math.max(0, round(rule, 1000)))}.`);
  else if (over && profit < THIN * L.sale) say('70', (paid - rule) / 4, `A thin margin: ${money(profit)} on ${an(money(L.sale))} ${money(L.sale)} sale. You paid ${paidText}; with what it cost to fix and what it sold for, the 70% rule said ${money(Math.max(0, round(rule, 1000)))}, which leaves room for what goes wrong.`);

  lessons.push(...saleLessons(G, d));
  // The best offer you let go, when the house sold later for clearly less: what it was, and what holding on cost.
  const ps = d.sale?.passed;
  if (ps && L.how === 'sold') {
    const gap = (ps.amount - (ps.concession || 0)) - (L.sale - (d.contract?.concession || 0)), later = d.closedWeek - ps.week;
    if (gap > Math.max(3000, 0.015 * L.sale) && later > 0) {
      // Closing-cost help asked for on either side is said, since it's part of the gap.
      const when = ps.listed <= 1 ? 'in the first week' : `in week ${ps.listed}`, help = n => (n ? ` (${money(n)} of it toward their closing costs)` : '');
      const kc = d.contract?.concession || 0;
      say('passed', gap + later * (ps.burn || 0), `${ps.how === 'countered' ? `You countered ${money(ps.amount)}${help(ps.concession)} ${when} and the buyer walked.` : `You turned down ${money(ps.amount)}${help(ps.concession)} ${when}.`} It sold ${later} week${later === 1 ? '' : 's'} later for ${money(L.sale)}${kc ? `, with ${money(kc)} toward the buyer's closing costs` : ''}${ps.burn ? `, and holding it cost about ${money(round(ps.burn, 1))} a week` : ''}.`);
    }
  }

  // Surprises, by kind. Before an as-is sale mid-job only part of what was agreed was spent, so each kind counts at
  // that share (and to the $100).
  const agreed = L.surprises.filter(x => x.amount > 0), agreedTotal = agreed.reduce((s, x) => s + x.amount, 0);
  const share = agreedTotal > 0 ? Math.min(1, surprises / agreedTotal) : 1;
  const of = kinds => agreed.filter(x => kinds.includes(surpriseKind(d, x)));
  const amt = list => { const a = list.reduce((s, x) => s + x.amount, 0) * share; return share < 1 ? round(a, 100) : Math.round(a); };
  const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
  // What the inspection found before you bought, and what the seller took off for it; then what turned up after, in
  // the same lesson when both did, so 'after that' always follows what it refers to.
  const known = amt(of(['known'])), after = of(['found', 'prices']), afterAmt = amt(after);
  const report = known > 3000 ? `The inspection found ${money(known)} of problems before you bought; ${L.sellerCredit ? `the seller took ${money(L.sellerCredit)} off for them` : 'the seller took nothing off'}.` : '';
  const reportV = Math.max(known - L.sellerCredit, known / 4);
  if (afterAmt > 3000) {
    const found = Object.entries(d.issues).filter(([, s]) => ['found', 'fixed', 'patched', 'known'].includes(s.state) && !s.preBuy);
    const catchable = d.inspection === 'none' ? found.filter(([iid]) => ISSUES[iid].inspect >= 0.5).map(([iid]) => ISSUES[iid].name.toLowerCase()) : [];
    say('surprise', afterAmt + (report ? reportV : 0), `${report ? `${report} ` : ''}Surprises ${report ? 'after that ' : ''}cost ${money(afterAmt)} (${listify(after.map(x => lower(x.label)).slice(0, 4))}).${catchable.length ? ` You waived the inspection, which would likely have flagged the ${listify(catchable)}.` : ''}`);
  } else if (report) say('surprise', reportV, report);
  // The crew's doing.
  const crew = of(['crew']), redo = amt(crew.filter(x => /^Redoing sloppy/.test(x.label))), newCrew = amt(crew.filter(x => /^A new crew's prices/.test(x.label)));
  if (redo + newCrew > 2000) {
    const parts = [redo >= 100 && `redoing the crew's sloppy work cost ${money(redo)}`, newCrew >= 100 && `a new crew's prices for the rest of the job cost ${money(newCrew)}`].filter(Boolean);
    say('crew', redo + newCrew, `${parts.join(', and ').replace(/^./, c => c.toUpperCase())}.`);
  }
  // Repairs the buyer's FHA lender required before it would close.
  const fha = of(['fha']), fhaAmt = amt(fha);
  if (fhaAmt > 2000) say('fha', fhaAmt, `The buyer's FHA lender wouldn't close until you fixed ${listify([...new Set(fha.map(fhaName))])}: ${money(fhaAmt)}.`);
  const credits = creditsLesson(d);
  if (credits) say('credits', credits.v, credits.text);
  // Time.
  if (d.estimate && d.workDone) {
    const late = (d.workDone - d.renoStart) - d.estimate.weeks;
    // Holding costs a week, over the weeks they were paid: on a rental, the weeks it wasn't rented out (while it was,
    // the costs are the rental's).
    const holdWeeks = rented && d.rental ? weeks - rentedWeeks(d.rental, d.closedWeek) : weeks;
    const perWeek = (L.interest + L.tax + L.insurance + L.utilities) / Math.max(1, holdWeeks);
    if (late >= 3) say('overrun', late * perWeek, `The job ran ${late} weeks over the estimate. Holding the house cost about ${money(perWeek)} a week.`);
  }
  // The time it was rented out: what it cost against the rent, and what the market did from the first lease to the sale.
  let marketSaid = false;
  if (rented) {
    const r = d.rental || {}, net = L.rent - L.rentCosts, start = rentFirst(r) ?? d.closedWeek - 58;
    const span = rentSpan(d.rental ? rentedWeeks(d.rental, d.closedWeek) : 52);
    const i0 = m.history.find(x => x.w >= start)?.i, chg = i0 ? m.index / i0 - 1 : 0;
    marketSaid = Math.abs(chg) > 0.02;
    const mk = marketSaid ? ` The market ${chg > 0 ? 'rose' : 'fell'} ${pct(Math.abs(chg))}% from the lease to the sale, about ${money(round(Math.abs(L.sale - L.sale / (1 + chg)), 1000))} ${chg > 0 ? 'on' : 'off'} the price.` : '';
    say('rental', Math.max(Math.abs(net), marketSaid ? Math.abs(L.sale * chg) : 0), `${net < 0 ? `Renting it out for ${span} cost ${money(round(-net, 10))} more than the rent brought in.` : `Renting it out for ${span}, the rent covered the costs with ${money(round(net, 10))} to spare.`}${mk}`);
  }
  const mkt = m.index / (m.history.find(x => x.w >= d.ownedWeek)?.i || m.index) - 1;
  if (Math.abs(mkt) > 0.03 && !marketSaid) say('market', Math.abs(mkt) * L.sale, `The market ${mkt > 0 ? 'rose' : 'fell'} ${Math.round(Math.abs(mkt) * 100)}% while you owned it.`);
  if (L.hardwood) say('hardwood', L.hardwood, `A lucky break: oak floors under the carpet saved ${money(L.hardwood)}.`);
  // Running out of cash.
  const cash = cashLesson(d);
  if (cash) say('cash', cash.v, cash.text);
  if (whole) {
    // Work started and not finished: an investor pays nothing for half a job.
    const half = perArea.filter(p => p.half).reduce((s, p) => s + p.spent, 0);
    const halfText = half > 5000 ? ` ${money(round(half, 100))} of the work was half done when you sold, and an investor pays nothing for half a job.` : '';
    // A forced sale says what it was forced from: what the agent would have put it at, finished.
    const forcedSale = d.forcedSale ?? d.log.some(x => /^Out of cash\. Selling as-is/.test(x.text));
    if (forcedSale) {
      const plan = { ...d.plan };
      for (const t of d.tasks) plan[t.area] = Math.max(plan[t.area] || 0, t.tier);
      const finished = round(val(levelsAfter(d.levels, plan)), 1000), done = d.tasks.every(t => t.complete);
      say('asis', 1e9, `Out of cash, you sold to an investor for ${money(L.sale)}. ${done ? 'The agent put it at' : 'Finished, the agent put it at'} about ${money(finished)}.${halfText}`);
    } else {
      // Skipping the work also counts as done (workDone is set), but then there was no work to speak of.
      say('asis', 1e9, (d.workDone && d.tasks.length ? 'Sold as-is to an investor once the work was done: a fast close with no commission, at the investor\'s price.'
        : `Sold as-is to an investor, who will ${d.tasks.length ? 'finish' : 'do'} the work.`) + halfText);
    }
  }
  if (profit > 0 && paid < 0.62 * L.sale && !(paid > rule * 1.04)) say('bought', 1e8, `Bought right: you paid ${Math.round(100 * paid / L.sale)}% of what it sold for.`);
  // At most one lesson of each kind, the weightiest first.
  const kept = new Map();
  for (const l of lessons) if (!kept.has(l.kind) || kept.get(l.kind).v < l.v) kept.set(l.kind, l);
  const sorted = [...kept.values()].sort((a, b) => b.v - a.v);
  return {
    id: d.listingId, address: h.address, hood: h.hood, style: h.style, sqft: h.sqft, house: h,
    startLevels: d.startLevels, levels: d.levels, how: L.how, staged: !!d.staged,
    // How long it was rented out before it sold, in weeks (none if it never was).
    ...(rented ? { rented: d.rental ? rentedWeeks(d.rental, d.closedWeek) : 52 } : {}),
    bought: L.price - L.sellerCredit, sold: L.sale, profit, invested: Math.round(invested), roi: profit / invested, endCash: Math.round(G.cash),
    weeks, ownedWeek: d.ownedWeek, closedWeek: d.closedWeek, lines: ledgerLines(d), perArea, ...(whole ? { worthBy: 'investor' } : {}),
    lessons: sorted.slice(0, 4).map(l => l.text),
    // The flip's notes, kept with its ledger (flips closed before they were kept have none).
    log: d.log.map(({ w, text, tone }) => ({ w, text, tone })),
    verdict: verdictOf({ profit, sold: L.sale }),
  };
}

// Back to town with the money (or without it). Returns the milestones the sale reached (see newMarks).
export function finishDeal(G) {
  const d = G.deal;
  if (d?.phase !== 'closed') return [];
  keepMarks(G);
  G.flips.push(d.summary);
  G.deal = null;
  checkWon(G);
  checkBroke(G);
  return newMarks(G);
}

function checkWon(G) {
  if (!G.deal && G.cash >= GOAL && !G.won) G.won = { week: G.week, flips: G.flips.length, cash: Math.round(G.cash) };
}

// ---------- Milestones ----------
// Marks on the way to $1M, and targets after it, each kept once on the run with the week it was reached (G.marks:
// [{ id, w }]): the first flip that made money (which names its neighborhood, so the first in a neighborhood is said once),
// the first that made money in each other neighborhood, each step of the lender's ladder, $250,000 and $500,000 in cash;
// after $1M, $2.5M and then $5M, and three on the side: a flip that made money in every neighborhood, one sold after the
// win with no credits to the buyer, and $1M in under five years. Cash counts with no
// house on the go, as the win does. A run saved before they were kept gets the ones it had already reached, from its
// flips and its cash over time, without a word.
export const TARGETS = [2500000, 5000000];
const FAST = 5 * 52;
const markText = (id, G = null) => {
  const [kind, arg] = id.split(':'), first = kind === 'profit' && HOODS[G?.flips.find(atProfit)?.hood];
  return {
    profit: `Your first flip that made money${first ? `, in ${first.name}` : ''}`,
    hood: `Your first flip that made money in ${HOODS[arg]?.name}`,
    lender: arg === 'any' ? 'Your lender lends on any house now' : `Your lender lends on houses up to ${money(+arg)} now`,
    cash: `${money(+arg)} in cash`,
    every: 'A flip that made money in every neighborhood',
    clean: 'A flip sold with no credits to the buyer',
    fast: `${money(GOAL)} in under five years`,
  }[kind] || '';
};
export const markLine = (m, G = null) => markText(m.id, G);
// The marks reached by the flips (in order) and the cash so far: { id: week }.
function reached(G, cashAt = null) {
  const out = {}, hit = (id, w) => { if (!(id in out)) out[id] = w; }, hoods = new Set();
  let wins = 0;
  G.flips.forEach((f, i) => {
    const w = f.closedWeek ?? G.week;
    if (!atProfit(f)) return;
    wins++;
    // The first flip that made money is the first in its neighborhood too: one milestone, which names it.
    if (wins === 1) hit('profit', w);
    else if (HOODS[f.hood] && !hoods.has(f.hood)) hit(`hood:${f.hood}`, w);
    if (HOODS[f.hood]) hoods.add(f.hood);
    if (HOOD_IDS.every(h => hoods.has(h))) hit('every', w);
    // A sale with no credits to the buyer is a target after $1M (early on it's mostly a cash buyer who waived the
    // inspection): the flips sold after the win.
    if (G.won && i >= G.won.flips && f.how === 'sold' && !f.lines?.some(l => l.label === 'Credits to the buyer')) hit('clean', w);
    LENDER.sold.forEach((k, j) => { if (wins === k) hit(`lender:${LENDER.caps[j + 1] || 'any'}`, w); });
  });
  for (const x of [250000, 500000, ...(G.won ? TARGETS : [])]) {
    const w = cashAt ? cashAt(x) : !G.deal && G.cash >= x ? G.week : null;
    if (w != null) hit(`cash:${x}`, w);
  }
  if (G.won && G.won.week < FAST) hit('fast', G.won.week);
  return out;
}
// The run's marks (read only): for a run saved before they were kept, the ones it had already reached.
export function marksOf(G) {
  if (Array.isArray(G.marks)) return G.marks;
  const first = x => (G.history || []).find(p => p.c >= x)?.w ?? (!G.deal && G.cash >= x ? G.week : null);
  return Object.entries(reached(G, first)).sort((a, b) => a[1] - b[1]).map(([id, w]) => ({ id, w }));
}
// The same, kept on the run, so what's reached next is new.
const keepMarks = G => { if (!Array.isArray(G.marks)) G.marks = marksOf(G); return G.marks; };
// The marks reached since they were last looked at, kept on the run with this week, in words ('Your first flip that
// made money').
export function newMarks(G) {
  const have = new Set(keepMarks(G).map(m => m.id)), out = [];
  for (const id of Object.keys(reached(G))) if (!have.has(id)) { G.marks.push({ id, w: G.week }); out.push(markText(id, G)); }
  return out;
}
// What the goal bar aims at: $1M, then once that's made, the first target not yet reached.
export const goalOf = G => (!G.won ? GOAL : TARGETS.find(t => !marksOf(G).some(m => m.id === `cash:${t}`)) || TARGETS[TARGETS.length - 1]);
// With no house on the go and too little cash, the run is over, unless you keep a rental: then one comes back to be
// sold if the cash is gone.
function checkBroke(G) {
  if (G.deal || G.over) return;
  if (rentalsOf(G).length) return rentalShort(G);
  if (G.cash < BROKE_BELOW) G.over = { week: G.week, reason: G.cash < 0 ? 'debt' : 'broke' };
}

// ---------- Saved runs ----------
// A saved run, checked before it's played: the text from storage (or the run itself, handed back by the Artifact
// viewer). Returns a run to play, with any list added since it was saved filled in, or null when it can't be played:
// not a run, from another version, or missing what a screen needs to draw it. Never changes what it's given.
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const PHASE_NEEDS = { listed: 'sale', contract: 'contract', renting: 'rental', reno: 'tasks', closed: 'summary' };
export function loadSave(text) {
  let G;
  try { G = typeof text === 'string' ? JSON.parse(text) : text; } catch { return null; }
  if (!isObj(G) || G.v !== 1 || !Number.isFinite(G.cash) || !Number.isInteger(G.week) || G.week < 0) return null;
  if (!isObj(G.market) || !Number.isFinite(G.market.index) || !Array.isArray(G.listings) || !isObj(G.comps) || !Number.isFinite(G.rng)) return null;
  const d = G.deal;
  const house = x => isObj(x) && isObj(x.house) && isObj(x.levels) && isObj(x.plan) && isObj(x.issues) && isObj(x.ledger) && Array.isArray(x.log);
  if (d != null) {
    if (!house(d)) return null;
    const need = PHASE_NEEDS[d.phase];
    if (need === 'tasks' ? !Array.isArray(d.tasks) : need && !isObj(d[need])) return null;
    if (d.phase === 'wholesale' && !Number.isFinite(d.wholesalePrice)) return null;
  }
  // Rentals you keep (saves from before have none): each a house rented out, with its lease and its own money.
  if (G.rentals != null && !(Array.isArray(G.rentals) && G.rentals.every(r => house(r) && r.phase === 'renting' && isObj(r.rental) && Number.isFinite(r.own)))) return null;
  // A copy of the top level only, so the lists filled in here don't change what was handed in.
  G = { ...G, deal: d ?? null };
  for (const k of ['flips', 'passed', 'news']) if (!Array.isArray(G[k])) G[k] = [];
  if (!Array.isArray(G.history)) G.history = [{ w: G.week, c: Math.round(G.cash) }];
  // A save from after seasons came in and before the old word for the market was kept again gets one, so the save this
  // page writes next can be drawn by a tab running the version from before seasons (see moodOf).
  if (!MOODS.includes(G.market.mood)) G.market = { ...G.market, mood: moodOf(G.market) };
  // An out-of-cash card up in a save made before the private loan had to cover what you're short offers it only when it
  // does, as a new card would (the cash doesn't move while a card is up). A rental's card with its tenant still in never
  // offered one that didn't, so it's left as it is.
  const p = d?.pending;
  if (p?.kind === 'crisis' && p.canBorrow && !p.rental && Number.isFinite(p.amount) && !privateCovers(G, p.amount)) {
    G.deal = { ...d, pending: { ...p, canBorrow: false, wontCover: true } };
  }
  return G;
}

// A run as a code, to copy to another device (a run lives in one browser; an icon on an iPhone's home screen doesn't
// share Safari's): 'asis1z.' and the save gzipped, or 'asis1j.' and the save as it is where the browser can't gzip,
// in base64 that a message or a note leaves alone (A-Z, a-z, 0-9, - and _). readCode gives back the save's text, or
// null for anything that isn't a code (spaces and line breaks a message adds are ignored); a save pasted as stored
// reads as itself. Whether this version can play it is loadSave's to say.
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export async function runCode(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    try { return `asis1z.${b64(await through(bytes, new CompressionStream('gzip')))}`; } catch { /* as it is */ }
  }
  return `asis1j.${b64(bytes)}`;
}
export async function readCode(code) {
  const raw = String(code ?? '').trim();
  if (raw.startsWith('{')) return raw;
  const m = /^asis1([zj])\.([A-Za-z0-9_-]+)$/.exec(raw.replace(/\s+/g, ''));
  if (!m) return null;
  try {
    let bytes = unb64(m[2]);
    if (m[1] === 'z') bytes = await through(bytes, new DecompressionStream('gzip'));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { return null; }
}
// A run from a code is text from somewhere else, so it's checked more than a save this browser wrote: on top of
// loadSave's checks, its seed, mode and town are ones this game makes, and nothing in it, a name or a text, holds <, >,
// " or `, which the game never writes and which would let a code add to the page what the game didn't draw. Returns the
// run, or null.
const MARKUP = /[<>"`]/;
const plain = x => (typeof x === 'string' ? !MARKUP.test(x) : Array.isArray(x) ? x.every(plain)
  : isObj(x) ? Object.entries(x).every(([k, v]) => !MARKUP.test(k) && plain(v)) : true);
export function loadCopy(text) {
  const G = loadSave(text);
  try {
    return G && isTown(G.seed) && (G.mode == null || MODE_IDS.includes(G.mode)) && (G.town == null || isTown(G.town)) && plain(G) ? G : null;
  } catch { return null; } // nested past what the walk can follow
}

// What the run owes right now, and to whom, for the top bar: on the house on the go, the hard-money loan as drawn so
// far (a mortgage once it's been rented out); on the rentals, their mortgages; any private loans, on the house on the go
// or on a rental borrowed against when the cash ran out (privs, how many); and while the work runs, what's left of the
// lender's money for it (work: { left, of }, when it's paying for any).
export function owedNow(G) {
  const d = G.deal, live = d?.loan && d.phase !== 'closed' ? d.loan : null;
  const loan = live ? live.purchase + live.reno : 0;
  const rentals = rentalsOf(G).reduce((s, r) => s + (r.loan ? r.loan.purchase + r.loan.reno : 0), 0);
  const privs = [live, ...rentalsOf(G).map(r => r.loan)].filter(x => x?.priv > 0), priv = privs.reduce((s, x) => s + x.priv, 0);
  const work = d?.phase === 'reno' && live?.holdback ? { left: Math.max(0, live.holdback - live.reno), of: live.holdback } : null;
  return { loan, mortgage: !!live?.refi, priv, privs: privs.length, rentals, work, total: loan + priv + rentals };
}

// What a run is worth now: its cash, plus a house it owns at the agent's middle number (or the investor's price, once
// that sale is agreed) less what's owed on it, and each rental the same way.
export function worth(G) {
  const d = G.deal, owed = x => (x.loan ? x.loan.purchase + x.loan.reno + x.loan.priv : 0);
  const rentals = rentalsOf(G).reduce((s, r) => s + agentRange(G, r).mid - owed(r), 0);
  if (!d?.owned || d.phase === 'closed') return Math.round(G.cash + rentals);
  return Math.round(G.cash + rentals + (d.phase === 'wholesale' ? d.wholesalePrice : agentRange(G, d).mid) - owed(d));
}

// Past runs: one row per run, found by its seed. The first fields say how it went: for a run that made $1M, the win
// (when, in how many flips, with what cash), otherwise how it ended. end says where it finished, for a run that kept
// going after the win or stopped with a house: why it ended (null while a winning run plays on), its weeks, flips and
// cash, and its worth. Rows saved before end was kept read as they always did. The list keeps the 20 newest runs and
// the fastest win. Returns the new list, or null when there's nothing new (a run's end is recorded once).
export function recordRun(runs, G, result, at = 0) {
  const i = runs.findIndex(r => r.seed === G.seed);
  const old = runs[i];
  if (old && (old.end ? old.end.result : old.result !== 'won')) return null;
  const end = { result: result === 'won' ? null : result, weeks: G.week, flips: G.flips.length, cash: Math.round(G.cash), worth: worth(G) };
  // A run with a mode keeps it on its row (rows from before modes have none), and one played in another run's town keeps
  // the town (rows without one were played in their own: townOf).
  const mode = { ...(G.mode ? { mode: G.mode } : {}), ...(isTown(G.town) ? { town: G.town } : {}) };
  const row = old ? { ...old, end }
    : G.won ? { seed: G.seed, result: 'won', weeks: G.won.week, flips: G.won.flips, cash: G.won.cash ?? end.cash, at, ...mode, end }
    : { seed: G.seed, result, weeks: G.week, flips: end.flips, cash: end.cash, at, ...mode, end };
  const list = [row, ...runs.filter((_, j) => j !== i)];
  const best = bestRun(list), kept = list.slice(0, 20);
  return best && !kept.includes(best) ? kept.concat(best) : kept;
}
// A run opened from a code (runCode) whose line here has already ended (started over here, say, then opened again)
// would never be recorded again: it gets a seed of its own (seed), keeping its town, so it gets a line of its own.
export function reopened(runs, G, seed) {
  const old = runs.find(r => r.seed === G.seed);
  return old && (old.end ? old.end.result : old.result !== 'won') ? { ...G, town: townOf(G), seed } : G;
}
// The fastest run to $1M.
export const bestRun = runs => runs.filter(r => r.result === 'won' && Number.isFinite(r.weeks)).sort((a, b) => a.weeks - b.weeks || a.flips - b.flips)[0] || null;

// What the record says besides the flips, worked out from the run as it stands: each rental's line (rentRows: its
// address, neighborhood, weeks rented, what it clears a month now, its worth at the agent's number, what's owed on it,
// what it has cleared so far), the cash the rentals have moved (inRentals), the cash before the house on the go
// (before) and that house's address (house, or null). A house sold with its ledger still on screen is a flip by then
// (flipsSoFar), its sale in the cash, not a house on the go.
export const flipsSoFar = G => (G.deal?.phase === 'closed' && G.deal.summary ? G.flips.concat(G.deal.summary) : G.flips);
export function recordFacts(G) {
  const rent = rentalsOf(G), live = G.deal?.phase === 'closed' ? null : G.deal;
  return {
    rentRows: rent.map(r => ({
      address: r.house.address, hood: r.house.hood, weeks: rentedWeeks(r.rental, G.week), net: round(rentalMonth(r).net, 10),
      worth: agentRange(G, r).mid, owe: r.loan ? r.loan.purchase + r.loan.reno + r.loan.priv : 0, sofar: round(r.ledger.rent - r.ledger.rentCosts, 10),
    })),
    inRentals: rent.reduce((s, r) => s + ownCash(G, r), 0),
    before: G.cash - (live ? ownCash(G, live) : 0),
    house: live?.house?.address || null,
  };
}

// Past runs' records (stored apart from the run, under their own key): the last RECORDS runs that ended, newest first,
// each kept whole enough to read again as its record, read-only: its flips with their ledgers, its cash over time, its
// milestones, how it ended, and what recordFacts says. Found by the run's seed, as its line in Past runs is. Returns
// the new list.
export const RECORDS = 5;
export function archiveRun(records, G, result, at = 0) {
  const entry = {
    seed: G.seed, ...(G.mode ? { mode: G.mode } : {}), ...(isTown(G.town) ? { town: G.town } : {}), start: startCash(G), at, result,
    week: G.week, cash: Math.round(G.cash), worth: worth(G), won: G.won, over: G.over,
    flips: G.flips, history: G.history, marks: marksOf(G), ...recordFacts(G),
  };
  return [entry, ...records.filter(e => e.seed !== G.seed)].slice(0, RECORDS);
}
// The stored records that can be read: each with its seed, its numbers and lists, and flips whose ledgers can be drawn.
// Anything else in the list is left out.
const isLedger = f => isObj(f) && isObj(f.house) && isObj(f.levels) && isObj(f.startLevels) && Array.isArray(f.lines) && Array.isArray(f.perArea) && Array.isArray(f.lessons) && Number.isFinite(f.profit) && HOODS[f.hood];
export function readRecords(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(e => isObj(e) && Number.isFinite(e.seed) && Number.isInteger(e.week) && Number.isFinite(e.cash) && Number.isFinite(e.start)
    && Number.isFinite(e.worth) && Array.isArray(e.flips) && e.flips.every(isLedger) && Array.isArray(e.history) && e.history.every(p => isObj(p) && Number.isFinite(p.w) && Number.isFinite(p.c) && (p.n == null || Number.isFinite(p.n)))
    && Array.isArray(e.marks) && e.marks.every(m => isObj(m) && typeof m.id === 'string' && Number.isFinite(m.w)) && Array.isArray(e.rentRows)
    && Number.isFinite(e.inRentals) && Number.isFinite(e.before));
}

// ---------- Bits ----------
function note(d, w, text, tone = 'info') { d.log.push({ w, text, tone }); if (d.log.length > 200) d.log.shift(); }
export function money(n, opts = {}) {
  const neg = n < 0, a = Math.abs(Math.round(n));
  // Short: $19K, $1.18M, and $1M rather than $1.00M.
  const s = opts.short && a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M` : opts.short && a >= 1e4 ? `${Math.round(a / 1000)}K` : a.toLocaleString('en-US');
  return `${neg ? '−' : ''}$${s}`;
}
const listify = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
// 'a' or 'an' before an amount as it's said aloud: 'an $800 credit', 'an $8,500 credit', 'an $11,000 credit', 'an
// 8.25% mortgage', and 'a $1,800 credit' (one thousand...), 'a $110,000 sale'. What decides it is the first group of
// digits (before a comma or a point): one starting with 8 (eight, eighty, eight hundred), or eleven or eighteen.
export const an = amount => { const g = String(amount).replace(/^[^\d]*/, '').split(/[,.]/)[0]; return g[0] === '8' || g === '11' || g === '18' ? 'an' : 'a'; };
// Weeks rented out, in words, to the nearest month: 'a year', '8 months', '2 years', '2 years and 3 months'.
export function rentSpan(w) {
  const months = Math.max(1, Math.round(w * 12 / 52)), y = Math.floor(months / 12), mo = months % 12;
  const ys = y === 1 ? 'a year' : `${y} years`, ms = mo === 1 ? 'a month' : `${mo} months`;
  return !y ? ms : !mo ? ys : `${ys} and ${ms}`;
}
// Weeks in words, half weeks included: 'half a week', 'a week', 'a week and a half', '3 weeks', '2 and a half weeks'.
export function weeks(n) {
  const whole = Math.floor(n), half = n - whole >= 0.25;
  if (!whole) return half ? 'half a week' : '0 weeks';
  if (whole === 1) return half ? 'a week and a half' : 'a week';
  return half ? `${whole} and a half weeks` : `${whole} weeks`;
}

export function projections(G, house, levels, plan, contractor, price, financing) {
  const cost = planCost(house, levels, plan, contractor);
  const weeks = estimateWeeks(house, levels, plan, contractor, crewStart(G, contractor));
  const arv = value(house, levelsAfter(levels, plan), G.market, { hidden: false, craft: planCraft(levels, plan, contractor) });
  const loan = financing === 'hard' ? Math.min(HM.ltv * price, HM.arvCap * lenderArv(G, house, levels)) : 0;
  const reno = financing === 'hard' ? Math.min(cost, Math.max(0, HM.arvCap * arv - loan)) : 0;
  const hold = weeklyHolding(house, price, loan + reno * 0.6, hmRate(G.market));
  // The sale, from the week the work is done: for the house you own, counting the weeks you've had it, since the FHA
  // rule counts from when you bought it.
  const owned = G.deal?.owned && G.deal.house === house ? G.week - (G.deal.ownedWeek ?? G.week) : 0;
  const at = { market: G.market, from: G.week + weeks };
  const sold = sellWeeks(house, owned + weeks, at), fhaWait = sold - sellWeeks(house, Infinity, at);
  const holdWeeks = weeks + sold;
  // What it costs besides the price and the work, in the parts the plan screen shows: buying and the loan's points,
  // holding it week by week, selling, and the credits a buyer will want for failing systems left alone.
  const buyCost = price * BUY_CLOSING + (loan + reno) * HM.points, holdCost = sumObj(hold) * holdWeeks;
  const sellCost = arv * (COMMISSION + SELL_CLOSING), credits = expectedCreditsSafe(house, levelsAfter(levels, plan), modeOf(G).credits);
  const costs = buyCost + holdCost + sellCost + credits;
  // clean: what it makes if nothing goes wrong. profit, the number the screens say, takes off what usually does: a typical
  // surprise (aside), and what buyers usually haggle off at the sale (haggle). Without them the forecast ran about
  // $18,000 over what flips made on average, and five in six came in under it.
  const clean = arv - price - cost - costs;
  const aside = setAside(G, house, levels, plan, contractor), haggle = haggled(house, arv);
  const profit = clean - aside - haggle;
  return { clean, haggle, cost, weeks, arv, lo: round(arv * 0.96, 5000), hi: round(arv * 1.04, 5000), holdWeeks, fhaWait, costs, profit, aside, perWeek: sumObj(hold), max70: Math.max(0, 0.7 * arv - cost), buyCost, holdCost, sellCost, credits };
}
// What to set aside for surprises on a plan (the plan's and the offer sheet's 'Set aside about $7,000'): the game's own
// odds of hidden problems for a house of this age and shape (model.js hiddenOdds, never the house's own list), each at
// what fixing it would cost with the plan's crew, with the work it forces beyond what the plan already does (a rewire
// for knob-and-tube), plus SURPRISE_WORK of the work for theft, fines and price rises. On the house you own, a problem
// already found is counted where it shows and not here, it takes one of the three a house can hide, and one an
// inspection would likely have found is that much less likely to be there. Read-only.
// What a sale usually comes in under the agent's number by, as a share of it: offers a little under, help with closing
// costs, the buyer's inspector's small list, and the odd slow sale. Measured from the bots' flips (test/players.mjs).
export const HAGGLE = 0.035;
export const haggled = (h, arv) => (h.ease?.haggle ?? HAGGLE) * arv;
export const SURPRISE_WORK = 0.03;
export function setAside(G, house, levels, plan, contractor) {
  const d = G.deal?.house === house ? G.deal : null, hid = modeOf(G).hidden;
  const known = d ? Object.keys(d.issues).filter(iid => d.issues[iid].state !== 'hidden') : [];
  let odds = null;
  if (d) {
    odds = {};
    for (const [iid, is] of Object.entries(ISSUES)) {
      const p = Math.min(0.9, is.p * (HIDDEN.mult[house.kind] ?? 0.9) * hid);
      const q = d.inspection === 'full' ? Math.min(0.97, (is.scope || is.inspect) + (is.scope ? 0 : 0.2)) : d.inspection === 'general' ? is.inspect : 0;
      odds[iid] = known.includes(iid) ? 0 : p * (1 - q) / (1 - p * q);
    }
  }
  const at = (a, t) => (t ? tierCost(house, a, t, levels[a]) * crewRate(contractor, a, t) : 0);
  let total = 0;
  for (const [iid, p] of Object.entries(hiddenOdds(house, odds, HIDDEN.max - known.length, hid))) {
    const is = ISSUES[iid], have = plan[is.area] && tierUseful(levels, is.area, plan[is.area]) ? plan[is.area] : 0;
    let c = issueCost(house, iid);
    if (is.needs && have < is.needs && tierUseful(levels, is.area, is.needs)) c += round(at(is.area, is.needs) - at(is.area, have), 100);
    total += p * c;
  }
  return total + SURPRISE_WORK * planCost(house, levels, plan, contractor);
}

function expectedCreditsSafe(h, lv, ask = 1) {
  let c = 0;
  for (const a of SYSTEMS) if (lv[a] <= 1) c += 0.8 * ask * tierCost(h, a, 2, lv[a]);
  return c;
}

export { START_CASH, GOAL };

// What a week of owning the house costs right now.
export function weeklyBurn(G) {
  const d = G.deal;
  if (!d?.owned) return 0;
  const drawn = d.loan ? d.loan.purchase + d.loan.reno : 0;
  if (d.phase === 'renting') return Math.round(d.price * HOODS[d.house.hood].tax / 52 + d.price * 0.005 / 52 + (d.loan ? d.loan.purchase * d.loan.rate / 52 + (d.loan.priv || 0) * 0.15 / 52 : 0));
  const w = sumObj(weeklyHolding(d.house, d.price, drawn, d.loan?.rate));
  return Math.round(w + (d.loan?.priv ? d.loan.priv * 0.15 / 52 : 0) + (d.staged && d.phase === 'listed' ? stagedWeekly(d) : 0));
}
