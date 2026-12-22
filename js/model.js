// The economics: what a house is worth, what work costs and how long it takes, and how houses come onto the market.
import { Rng } from './rng.js';
import {
  HOODS, HOOD_IDS, AREAS, AREA_IDS, FINISHES, SYSTEMS, COST, LANES, CONTRACTORS, ISSUES, REMARKS, COLORS,
  TIER_TARGET, CRAFT, SEASONS, isSystem,
} from './data.js';

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const round = (x, to = 1) => Math.round(x / to) * to;

// ---- Size ----
export const footprint = h => h.sqft / h.stories;
export const roofArea = h => footprint(h) * 1.35;
export const bathRooms = h => Math.floor(h.baths) + (h.baths % 1 ? 0.45 : 0);
const size = h => Math.sqrt(h.sqft / 1500);

// ---- Work ----
export function tierCost(h, area, tier, from = h.levels[area]) {
  if (!tier) return 0;
  const c = COST[area];
  let cost;
  switch (area) {
    case 'kitchen': cost = c.flat[tier] * Math.sqrt(clamp(h.sqft / 1500, 0.7, 2.2)); break;
    case 'baths': cost = c.perBath[tier] * bathRooms(h); break;
    case 'floors': case 'paint': cost = c.perSqft[tier] * h.sqft; break;
    case 'curb': cost = c.flat[tier] * size(h); break;
    case 'roof': cost = c.flat[tier] + c.perRoof[tier] * roofArea(h); break;
    case 'foundation': cost = c.flat[tier] * Math.sqrt(footprint(h) / 1200); break;
    default: cost = c.flat[tier] + (c.perSqft?.[tier] || 0) * h.sqft;
  }
  // Worse shape means more demo, more prep, more of everything.
  if (isSystem(area)) { if (tier === 1) cost *= from <= 0 ? 1.8 : from === 1 ? 1.3 : 1; }
  else cost *= from <= 0 ? 1.35 : from === 1 ? 1.15 : 1;
  return round(cost * HOODS[h.hood].costF * workIndex(h), 100);
}

// What work costs on a house follows the market as it stood when the house came on the market (costIdx, kept on the
// house): prices up 30% means work up about 23%. work: how far, against that (the run's mode's, data.js MODES; at 0, work
// costs what it did when the run started, at prices of 1). A house from a save made before it was kept costs what it did.
export const costIndex = (market, work = 1) => Math.round(1000 * market.index ** (0.8 * work)) / 1000;
const workIndex = h => h.costIdx ?? 1;

// Crew-weeks of work: a crew that does two crew-weeks a week finishes a four-crew-week kitchen in two.
export function tierWeeks(h, area, tier) {
  if (!tier) return 0;
  let w = COST[area].weeks[tier];
  if (area === 'baths') w *= bathRooms(h);
  if (['floors', 'paint', 'electric', 'plumbing'].includes(area)) w *= size(h);
  if (area === 'kitchen' || area === 'curb') w *= Math.sqrt(size(h));
  return Math.round(w * 10) / 10;
}

export const needsPermit = (area, tier) => tier > 0 && tier >= (COST[area].permit || 9);
export const laneOf = area => Object.keys(LANES).find(l => LANES[l].includes(area));
// What a crew charges for a tier, against the standard price: a crew that subs out permitted work pays that trade's
// licensed rates for it.
export const crewRate = (contractor, area, tier) => {
  const c = CONTRACTORS[contractor];
  return c.permitCost != null && needsPermit(area, tier) ? c.permitCost : c.cost;
};

// A tier is worth offering only if it takes the area somewhere better than it is.
export const tierUseful = (levels, area, tier) => tier === 0 || TIER_TARGET[tier] > levels[area];

export function levelsAfter(levels, plan) {
  const out = { ...levels };
  for (const a of AREA_IDS) if (plan[a]) out[a] = Math.max(levels[a], TIER_TARGET[plan[a]]);
  return out;
}

// Whether a crew's work on an area at a tier is the kind buyers count better: the top crew's updates and high-end
// finishes (a refresh is paint and hardware, with little workmanship to see).
export const crafted = (contractor, area, tier) => !!CONTRACTORS[contractor]?.craft && FINISHES.includes(area) && tier >= 2;
// The finishes a plan would have the top crew do that way, with the level each would reach (for value's craft), or null.
export function planCraft(levels, plan, contractor) {
  if (!CONTRACTORS[contractor]?.craft) return null;
  const out = {};
  for (const a of FINISHES) if (crafted(contractor, a, plan[a]) && tierUseful(levels, a, plan[a])) out[a] = TIER_TARGET[plan[a]];
  return out;
}

export function planCost(h, levels, plan, contractor = 'gc') {
  let total = 0;
  for (const a of AREA_IDS) if (plan[a] && tierUseful(levels, a, plan[a])) total += round(tierCost(h, a, plan[a], levels[a]) * crewRate(contractor, a, plan[a]), 100);
  return total;
}

// ---- Value ----
// How much a finish level above or below what the neighborhood expects moves the price, as a share of that area's weight.
// Below expectations hurts a lot; above it barely helps. That asymmetry is the whole game.
const CURVE = [[-5, -0.8], [-3, -0.66], [-2, -0.5], [-1, -0.3], [-0.5, -0.15], [0, 0], [0.5, 0.035], [1, 0.06], [2, 0.09], [3, 0.1]];
export function curve(d) {
  if (d <= CURVE[0][0]) return CURVE[0][1];
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i], [x0, y0] = CURVE[i - 1];
    if (d <= x1) return y0 + (y1 - y0) * (d - x0) / (x1 - x0);
  }
  return CURVE[CURVE.length - 1][1];
}

// Near the top of the neighborhood, every dollar of improvement buys less.
export function softCap(x, cap) {
  const k = 0.85 * cap, span = 0.18 * cap;
  return x <= k ? x : k + span * (1 - Math.exp(-(x - k) / span));
}

export const featureMult = h => h.features.reduce((m, [, f]) => m * (1 + f), 1);

// In a mode with ease.back (data.js MODES), work past what the neighborhood's buyers expect gets at least that share of
// its cost back in the price: a finish taken past the tile marked Expected, or a system replaced rather than repaired.
// What the finish curve and the systems' bumps already pay for it counts toward that. v: the price without it, and lift
// the curve's and bumps' part of it.
const LEVEL_TIER = [0, 0, 0, 1, 2, 3];
function moneyBack(h, levels, v, lift) {
  const hood = HOODS[h.hood], per = v / (1 + lift);
  let more = 0;
  for (const a of AREA_IDS) {
    const lv = Math.round(levels[a]), sys = isSystem(a), meets = sys ? 1 : TIER_TARGET.findIndex(t => t != null && t >= hood.expect - 1e-9);
    const t = LEVEL_TIER[lv];
    if (meets < 1 || t <= meets) continue;
    const cost = tierCost(h, a, t, 2) - tierCost(h, a, meets, 2);
    const paid = per * (sys ? AREAS[a].bump[lv] * (h.hood === 'ridgeline' ? 1.5 : 1) : AREAS[a].w * (curve(lv - hood.expect) - curve(TIER_TARGET[meets] - hood.expect)));
    more += Math.max(0, h.ease.back * cost - paid);
  }
  return more;
}

// What the house would sell for to an ordinary buyer today. hidden: include the things only the market knows
// (light, layout, the neighbors) that no estimate catches. craft: the finishes the top crew did, each with the level it
// left them at, which buyers count CRAFT of a level better while they're still at it.
export function value(h, levels, market, { hidden = true, craft = null } = {}) {
  const hood = HOODS[h.hood];
  let F = 0, S = 0;
  for (const a of FINISHES) F += AREAS[a].w * curve(levels[a] + (craft?.[a] != null && levels[a] >= craft[a] ? CRAFT : 0) - hood.expect);
  for (const a of SYSTEMS) S += AREAS[a].bump[Math.round(levels[a])] * (h.hood === 'ridgeline' ? 1.5 : 1);
  let v = h.sqft * hood.ppsf * market.index * featureMult(h) * (1 + F + S) * (hidden ? h.factor : 1);
  v = softCap(v, hood.ceiling * market.index * (hidden ? h.factor : 1));
  if (h.ease?.back) v += moneyBack(h, levels, v, F + S);
  // A failing roof or furnace is in the listing photos and the disclosure: buyers knock some of it off up front.
  for (const a of SYSTEMS) if (levels[a] <= 1) v -= (levels[a] <= 0 ? 0.8 : 0.5) * tierCost(h, a, 2, levels[a]);
  return Math.max(v, 0.25 * h.sqft * hood.ppsf * market.index);
}

// What a buyer's inspection will want for failing systems left alone.
export function expectedCredits(h, levels) {
  let c = 0;
  for (const a of SYSTEMS) if (levels[a] <= 1) c += 0.8 * tierCost(h, a, 2, levels[a]);
  return c;
}

// The plan a sharp investor would run on what they can see: area by area, the tier that adds the most value over cost.
export function bestPlan(h, levels, market, contractor = 'gc') {
  const f = CONTRACTORS[contractor].cost;
  const plan = Object.fromEntries(AREA_IDS.map(a => [a, 0]));
  const score = p => {
    const after = levelsAfter(levels, p);
    return value(h, after, market, { hidden: false }) - planCost(h, levels, p, contractor) - expectedCredits(h, after);
  };
  for (let pass = 0; pass < 2; pass++) {
    for (const a of AREA_IDS) {
      let best = plan[a], bestS = -Infinity;
      for (let t = 0; t <= 3; t++) {
        if (!tierUseful(levels, a, t)) continue;
        const s = score({ ...plan, [a]: t });
        if (s > bestS + 1) { bestS = s; best = t; }
      }
      plan[a] = best;
    }
  }
  void f;
  return plan;
}

// What an investor would pay: k of the finished value, less the work. The classic rule of thumb is k = 0.70.
export function investorPrice(h, levels, market, k = 0.7) {
  const plan = bestPlan(h, levels, market);
  const arv = value(h, levelsAfter(levels, plan), market, { hidden: false });
  return Math.max(0.3 * arv, k * arv - planCost(h, levels, plan));
}

// ---- How long a job takes ----
// Each week, the outside crew works the roof and yard; inside, the rough-in (foundation, plumbing, electrical, HVAC)
// comes before the finishes, which can only get to demo (30%) until it's done. Kitchen and baths go first,
// then paint, then floors. A task can't start before its permit.
export const MAX_RATE = { kitchen: 1.3, baths: 1.2 };
export function workWeek(tasks, week, capIn, capOut) {
  const avail = t => !t.complete && week >= (t.permitWeek || 0) && week >= (t.pausedUntil || 0);
  const by = id => tasks.find(t => t.area === id);
  const share = (cap, list, limit = () => Infinity) => {
    let left = cap, open = list.filter(t => avail(t) && limit(t) > 1e-6);
    const got = new Map();
    for (let i = 0; i < 4 && left > 1e-6 && open.length; i++) {
      const each = left / open.length;
      for (const t of open) {
        const room = Math.min(MAX_RATE[t.area] || 1, t.total - t.done) - (got.get(t) || 0);
        const g = Math.max(0, Math.min(each, room, limit(t) - (got.get(t) || 0)));
        got.set(t, (got.get(t) || 0) + g); left -= g;
      }
      open = open.filter(t => (got.get(t) || 0) < Math.min(MAX_RATE[t.area] || 1, t.total - t.done, limit(t)) - 1e-6);
    }
    return got;
  };
  const progress = new Map();
  const add = m => m.forEach((g, t) => progress.set(t, (progress.get(t) || 0) + g));
  add(share(capOut, tasks.filter(t => LANES.outside.includes(t.area))));
  const rough = tasks.filter(t => LANES.rough.includes(t.area) && !t.complete);
  const fin = tasks.filter(t => LANES.finish.includes(t.area));
  const frac = id => { const t = by(id); return !t ? 1 : t.complete ? 1 : t.done / t.total; };
  const ready = id => {
    if (id === 'paint') return Math.min(frac('kitchen'), frac('baths')) >= 0.6;
    if (id === 'floors') return by('paint') ? frac('paint') >= 0.5 : Math.min(frac('kitchen'), frac('baths')) >= 0.8;
    return true;
  };
  if (rough.length) {
    const got = share(capIn, rough);
    add(got);
    const used = [...got.values()].reduce((s, g) => s + g, 0);
    add(share(capIn - used, fin.filter(t => t.area === 'kitchen' || t.area === 'baths'), t => Math.max(0, 0.3 * t.total - t.done)));
  } else {
    add(share(capIn, fin.filter(t => ready(t.area))));
  }
  return progress;
}

export function makeTasks(h, levels, plan, contractor, permitAt) {
  return AREA_IDS.filter(a => plan[a] && tierUseful(levels, a, plan[a])).map(a => ({
    area: a, tier: plan[a], total: tierWeeks(h, a, plan[a]), done: 0,
    cost: round(tierCost(h, a, plan[a], levels[a]) * crewRate(contractor, a, plan[a]), 100), spent: 0,
    permit: needsPermit(a, plan[a]), permitWeek: needsPermit(a, plan[a]) ? permitAt : 0, complete: false,
  }));
}

// Weeks from today until the work is done if nothing goes wrong: the crew's start, permits, then the work. start: when
// this crew can start for you, if it's sooner than usual (sim.js crewStart).
export function estimateWeeks(h, levels, plan, contractor = 'gc', start = CONTRACTORS[contractor].start) {
  const c = CONTRACTORS[contractor];
  const tasks = makeTasks(h, levels, plan, contractor, 3);
  if (!tasks.length) return 0;
  let w = start;
  while (tasks.some(t => !t.complete) && w < 200) {
    workWeek(tasks, w, c.speed, c.outside).forEach((g, t) => { t.done += g; if (t.done >= t.total - 1e-6) t.complete = true; });
    w++;
  }
  return w;
}

// ---- Money over time ----
export const BUY_CLOSING = 0.02;
export const COMMISSION = 0.05;
export const SELL_CLOSING = 0.01;
export const HM = { ltv: 0.85, arvCap: 0.7, rate: 0.11, points: 0.015, term: 52, spread: 0.045 };
// The hard-money rate floats at the mortgage rate plus about 4.5 points, to the quarter point (11% at the start). A
// loan keeps the rate it closed at.
export const hmRate = market => Math.round((market.rate + 100 * HM.spread) * 4) / 400;

export function weeklyHolding(h, price, loanDrawn = 0, rate = HM.rate) {
  const hood = HOODS[h.hood];
  return {
    interest: loanDrawn * rate / 52,
    tax: price * hood.tax / 52,
    insurance: price * 0.008 / 52 + 8,
    utilities: 55 + h.sqft * 0.012,
  };
}
export const sumObj = o => Object.values(o).reduce((s, v) => s + v, 0);

// ---- Market ----
// season: the stretch the market is in (data.js SEASONS), the week it began and the week it ends (null until the first
// month draws it).
// mood: what an older version of the game calls the market (see moodOf).
export function newMarket() {
  return { index: 1, trend: 0.003, rate: 6.4, mood: 'Steady', news: '', season: { kind: 'steady', since: 0, until: null }, history: [{ w: 0, i: 1, r: 6.4 }] };
}
// The season's kind. A save from before seasons were kept is in the one its trend says, until its next month starts it.
const seasonKind = m => (SEASONS[m.season?.kind] ? m.season.kind : m.trend > 0.006 ? 'boom' : m.trend < -0.002 ? 'cooling' : 'steady');
export const seasonOf = m => SEASONS[seasonKind(m)];
// The market in one of the words the game used before seasons (its market card and its line on the ready and listed
// screens read market.mood, and a tab still running that version can pick up a run this one saved). Kept in every save,
// though nothing here reads it: from the season, and from the month's headline the way the old mood took it (a jump in
// rates makes it at most Flat, Cooling for a jump of 0.6 points or more; a drop, at least Steady).
export const MOODS = ['Cooling', 'Flat', 'Steady', 'Hot'];
export function moodOf(m, shock = 0, jump = 0) {
  let mood = { boom: 3, steady: 2, cooling: 0, bust: 0 }[seasonKind(m)];
  if (shock > 0) mood = jump >= 0.6 ? 0 : Math.min(mood, 1);
  if (shock < 0) mood = Math.max(mood, 2);
  return MOODS[mood];
}
// Once a month: rates move, and prices drift with a trend that wanders toward where the market's season takes it. A rate
// jump cools demand and dents the trend. When a season runs out, the next one starts, with a headline (and the market
// card names it: it used to show a mood read off the trend each month, which a season makes redundant). Returns the
// month's shock: 1 for a jump in rates, -1 for a drop, 0 for neither.
// Once prices pass 1.4 times where they started, the trend is pulled lower, by the season's average climb (0.28% a
// month) at 1.9 times and more past that, so prices level off near 1.9 times and keep moving up and down. (A hard stop
// at 2.5 times froze them for months at a time in long careers while the card said Steady or Hot. The stop is at 4
// times now, out of reach, since work costs follow prices: see costIndex.)
export const ceilingPull = index => (index > 1.4 ? 0.0028 * Math.log(index / 1.4) / Math.log(1.9 / 1.4) : 0);
export function stepMarket(m, rng, week) {
  let news = '';
  const was = m.rate;
  const shock = rng.chance(0.05) ? (rng.chance(0.55) ? 1 : -1) : 0;
  let dr = rng.normal(0, 0.07) + 0.08 * (6.6 - m.rate);
  if (shock > 0) { dr += rng.float(0.45, 0.8); news = 'Mortgage rates jumped. Buyers are pulling back.'; }
  if (shock < 0) { dr -= rng.float(0.4, 0.7); news = 'Rates dropped. Buyers are back out looking.'; }
  m.rate = clamp(m.rate + dr, 4.2, 9.5);
  // A save from before seasons were kept picks up the one its trend says it's in, without a headline.
  if (!SEASONS[m.season?.kind]) m.season = { kind: seasonKind(m), since: week, until: null };
  let turn = '';
  if (m.season.until == null) m.season.until = m.season.since + 4 * rng.int(...(seasonOf(m).first || seasonOf(m).months));
  else if (week >= m.season.until) {
    const kind = rng.weighted(seasonOf(m).next);
    m.season = { kind, since: week, until: week + 4 * rng.int(...SEASONS[kind].months) };
    turn = SEASONS[kind].news;
  }
  m.trend = clamp(m.trend + rng.normal(0, 0.0016) + 0.12 * (seasonOf(m).trend - ceilingPull(m.index) - m.trend) - dr * 0.004, -0.012, 0.012);
  m.index = clamp(m.index * (1 + m.trend + rng.normal(0, 0.004)), 0.6, 4);
  m.news = [turn, news].filter(Boolean).join(' ');
  m.mood = moodOf(m, shock, m.rate - was);
  m.history.push({ w: week, i: m.index, r: m.rate });
  if (m.history.length > 160) m.history.shift();
  return shock;
}
export const demand = m => Math.exp(-0.28 * (m.rate - 6.4));

// ---- Houses and listings ----
const half = (rng, lo, hi) => lo + 0.5 * rng.int(0, Math.round((hi - lo) * 2));

// A street address in the neighborhood. extra moves the house numbers past the usual ones, for a street that has run
// out of them.
function addressFor(rng, hoodId, extra = 0) {
  const ridge = hoodId === 'ridgeline', n = rng.int(2, 98) + extra;
  return `${n * (ridge ? 7 : 1) + (ridge ? 100 : 0)} ${rng.pick(HOODS[hoodId].streets)}`;
}

// taken: says which addresses aren't free (sim.js keeps the run's); the house's is drawn again until it's free, with
// numbers past the usual ones after 60 tries, so a long career's crowded streets still end. hidden: the run's odds of
// each hidden problem against the usual, and work how far its work costs follow prices (data.js MODES).
export function makeHouse(rng, hoodId, id, market = null, taken = null, hidden = 1, work = 1, ease = null) {
  const hood = HOODS[hoodId];
  const style = rng.pick(hood.styles);
  const stories = style === 'colonial' ? 2 : style === 'cape' ? 1.5 : 1;
  const sqft = round(rng.int(hood.sqft[0], hood.sqft[1]), 10);
  const year = rng.int(hood.years[0], hood.years[1]);
  const kind = rng.weighted({ cosmetic: 3, tired: 4, distressed: 2, partial: 2.5, estate: 2 });
  const L = {};
  const r = (a, b) => rng.int(a, b);
  for (const a of FINISHES) L[a] = { cosmetic: r(1, 2), tired: r(1, 2), distressed: r(0, 1), partial: r(1, 2), estate: 2 }[kind];
  for (const a of SYSTEMS) L[a] = { cosmetic: r(2, 3), tired: r(1, 3), distressed: r(0, 2), partial: r(1, 3), estate: r(1, 2) }[kind];
  if (kind === 'estate') { L.baths = r(1, 2); L.kitchen = r(1, 2); }
  if (kind === 'partial') {
    for (const a of rng.shuffle(['kitchen', 'roof', 'hvac', 'baths', 'floors', 'curb']).slice(0, r(1, 2))) L[a] = isSystem(a) ? 4 : r(3, 4);
  }
  if (hoodId === 'ridgeline' || hoodId === 'brookfield') for (const a of FINISHES) L[a] = Math.max(L[a], kind === 'distressed' ? 1 : 2);
  if (L.foundation < 2 && !rng.chance(0.35)) L.foundation = 2;
  const feats = rng.shuffle(hood.features).slice(0, rng.weighted({ 0: 3, 1: 4, 2: 2 }) | 0);
  const h = {
    id, hood: hoodId, style, stories, sqft, year, kind,
    beds: r(hood.beds[0], hood.beds[1]), baths: half(rng, hood.baths[0], hood.baths[1]),
    address: addressFor(rng, hoodId),
    levels: L, features: feats, factor: clamp(rng.normal(1, 0.03), 0.92, 1.08),
    colors: {
      siding: rng.pick(COLORS.siding), trim: rng.pick(COLORS.trim), roof: rng.pick(COLORS.roof),
      door: rng.pick(COLORS.door), bold: rng.pick(COLORS.bold), tree: rng.int(0, 3),
    },
    issues: [],
  };
  if (taken) for (let i = 0; taken(h.address); i++) h.address = addressFor(rng, hoodId, i < 60 ? 0 : 100 * Math.ceil((i - 59) / 40));
  if (market) h.costIdx = costIndex(market, work);
  if (ease) { h.ease = ease; h.factor = 1 + (h.factor - 1) * ease.quirk; }
  // What's behind the walls. Rougher houses hide more.
  const mult = HIDDEN.mult[kind];
  for (const [iid, is] of rng.shuffle(Object.entries(ISSUES))) {
    if (year < is.years[0] || year > is.years[1]) continue;
    if (h.issues.length >= HIDDEN.max) break;
    if (!canHide(iid, L)) continue;
    if (rng.chance(Math.min(0.9, is.p * mult * hidden))) h.issues.push(iid);
  }
  if (h.issues.includes('knob') && h.issues.includes('panel')) h.issues.splice(h.issues.indexOf('panel'), 1);
  return h;
}

// How a house's hidden problems are dealt (makeHouse): each that fits its age, at its odds times the house's shape's
// (rougher houses hide more), in a shuffled order, up to three; a part of the house that's new can't hide some.
export const HIDDEN = { mult: { cosmetic: 0.6, tired: 0.85, distressed: 1.2, partial: 0.75, estate: 0.9 }, max: 3 };
const canHide = (iid, L) => {
  const a = ISSUES[iid].area;
  return !((a === 'electric' && L.electric >= 4) || (iid === 'galv' && L.plumbing >= 4) || (a === 'roof' && L.roof >= 4) || (a === 'hvac' && L.hvac >= 4));
};
// The odds a house of this age and shape has each hidden problem, from how they're dealt, never from the house's own
// list: { iid: chance }. Up to three are dealt in a random order, so a problem's chance is its own odds times the chance
// fewer than (max) of the others came before it and were dealt (worked out over where it falls in the order: at a
// point u along it, each other one came before it with chance u). odds: each problem's own odds, when something is
// already known of them (sim.js setAside); max: how many are left to deal; hidden: the run's odds against the usual.
export function hiddenOdds(h, odds = null, max = HIDDEN.max, hidden = 1) {
  const mult = HIDDEN.mult[h.kind] ?? 0.9, base = {};
  for (const [iid, is] of Object.entries(ISSUES)) {
    if (h.year < is.years[0] || h.year > is.years[1] || !canHide(iid, h.levels)) continue;
    base[iid] = odds?.[iid] ?? Math.min(0.9, is.p * mult * hidden);
  }
  const ids = Object.keys(base).filter(i => base[i] > 0), out = {}, STEPS = 40;
  for (const i of ids) {
    let under = 0;
    for (let k = 0; k < STEPS; k++) {
      const u = (k + 0.5) / STEPS;
      // The chance of 0, 1, 2 ... of the others coming before it and being dealt, one at a time.
      let n = [1];
      for (const j of ids) if (j !== i) { const q = u * base[j]; n = n.map((v, c) => v * (1 - q) + (c ? n[c - 1] * q : 0)).concat(n[n.length - 1] * q); }
      under += n.slice(0, Math.max(0, max)).reduce((a, b) => a + b, 0);
    }
    out[i] = base[i] * under / STEPS;
  }
  return out;
}

// What fixing an issue costs on this house.
export function issueCost(h, iid) {
  const is = ISSUES[iid];
  let c = is.extra + (is.perRoof || 0) * roofArea(h);
  if (iid === 'hx') c += 1200;
  return round(c * HOODS[h.hood].costF * workIndex(h), 100);
}

const nice = p => (p < 100000 ? round(p, 500) : round(p, 1000) - 100);

// What a listing says, filled in from its house: '1920s bungalow with a deep front porch.'
const STYLE_WORD = { ranch: 'ranch', colonial: 'colonial', bungalow: 'bungalow', cape: 'Cape Cod' };
export function remarkText(t, h) {
  const said = t.replace(/\{(\w+)\}/g, (_, k) => ({
    style: STYLE_WORD[h.style], year: h.year, decade: `${Math.floor(h.year / 10) * 10}s`, beds: h.beds, baths: h.baths,
    street: String(h.address).replace(/^\d+\s+/, ''), hood: HOODS[h.hood].name,
  })[k]);
  return said.charAt(0).toUpperCase() + said.slice(1);
}
// A remark for a listing of this kind (data.js REMARKS), one that fits the house and that no listing on the board
// already says (board: the others), twice as likely to be one written for houses like it as one that fits any. Each
// kind has enough that fit any house; a hot listing gone cold that finds all of its kind's taken says an ordinary one.
// It draws once from rng, as picking from a list always has.
export function pickRemark(rng, kind, h, board = []) {
  const said = r => board.some(l => l.remark === remarkText(r.t, l.house) || l.remark === remarkText(r.t, h));
  const fresh = k => REMARKS[k].filter(r => (!r.when || r.when(h)) && !said(r)).flatMap(r => (r.when ? [r, r] : [r]));
  const list = fresh(kind).length ? fresh(kind) : fresh('normal');
  return remarkText(rng.pick(list).t, h);
}

// board: the listings already for sale, which its remark doesn't repeat. taken: addresses its house can't have. mode:
// the run's numbers (data.js MODES): ask scales what sellers ask, give what they'd take at the least, hidden the odds
// of what the walls hide, work how far work costs follow prices.
export function makeListing(rng, hoodId, market, week, id, board = [], taken = null, mode = null) {
  const { ask = 1, give = 1, hidden = 1, work = 1, ease = null } = mode || {};
  const house = makeHouse(rng, hoodId, id, market, taken, hidden, work, ease);
  // Cooling and busts bring more motivated sellers and fewer hot listings; a boom, more hot ones.
  const mix = seasonOf(market).mix;
  const kind = rng.weighted({ motivated: 2.2 * mix.motivated, normal: 5, hot: 2 * mix.hot });
  const k = ask * { motivated: rng.float(0.69, 0.76), normal: rng.float(0.74, 0.82), hot: rng.float(0.83, 0.9) }[kind];
  const plan = bestPlan(house, house.levels, market);
  const arv = value(house, levelsAfter(house.levels, plan), market, { hidden: false });
  // Sellers price off what a regular buyer would pay for it as it stands, or what an investor would, whichever is more.
  const asIs = value(house, house.levels, market, { hidden: false });
  const q = ask * { motivated: rng.float(0.8, 0.88), normal: rng.float(0.88, 0.96), hot: rng.float(0.97, 1.04) }[kind];
  const asking = nice(Math.max(0.33 * arv, k * arv - planCost(house, house.levels, plan), q * asIs));
  const dom = { motivated: rng.int(35, 150), normal: rng.int(4, 55), hot: rng.int(0, 4) }[kind];
  const reserve = give * (kind === 'hot' ? asking * rng.float(1.02, 1.09) : asking * clamp(rng.float(0.91, 0.99) - dom * 0.0005, 0.84, 1));
  return { id, house, asking, kind, dom, reserve, week, remark: pickRemark(rng, kind, house, board), lowballs: 0 };
}

// What an ordinary listing's seller would ask for this house today, priced as makeListing prices one (for a hot listing
// that lasted a month without its bidding war). ask: the run's asking prices against the usual.
export function normalAsking(rng, house, market, ask = 1) {
  const k = ask * rng.float(0.74, 0.82), q = ask * rng.float(0.88, 0.96);
  const plan = bestPlan(house, house.levels, market);
  const arv = value(house, levelsAfter(house.levels, plan), market, { hidden: false });
  return nice(Math.max(0.33 * arv, k * arv - planCost(house, house.levels, plan), q * value(house, house.levels, market, { hidden: false })));
}

// Recent sales in a neighborhood, for the comps list: a spread of conditions, priced by the same model.
// taken: addresses a comp can't have (a house for sale, or one the run has dealt); no two comps share one either. work:
// how far work costs follow prices in the run (data.js MODES), for what a failing roof takes off a comp's price.
export function makeComps(rng, market, taken = null, work = 1) {
  const comps = {}, seen = new Set();
  for (const hid of HOOD_IDS) {
    const hood = HOODS[hid];
    const list = [];
    for (const lvl of rng.shuffle([1.4, 2, 3, 3.6, 4, 4.6, 5]).slice(0, 4)) {
      const h = makeHouse(rng, hid, 0, market, a => seen.has(a) || !!taken?.(a), 1, work);
      seen.add(h.address);
      const L = {};
      for (const a of FINISHES) L[a] = clamp(Math.round(lvl + rng.normal(0, 0.35)), 0, 5);
      for (const a of SYSTEMS) L[a] = lvl < 2.5 ? rng.int(1, 3) : rng.int(3, 4);
      h.levels = L;
      const avg = FINISHES.reduce((s, a) => s + L[a] * AREAS[a].w, 0);
      const price = value(h, L, market) * rng.normal(1, 0.02);
      list.push({
        address: h.address, sqft: h.sqft, beds: h.beds, baths: h.baths,
        cond: avg < 1.6 ? 'Rough' : avg < 2.5 ? 'Dated' : avg < 3.5 ? 'Clean' : avg < 4.5 ? 'Updated' : 'High-end',
        avg, price: nice(price), days: Math.max(1, Math.round(rng.normal(30 / hood.heat, 14))),
      });
    }
    comps[hid] = list.sort((a, b) => a.price - b.price);
  }
  return comps;
}

export { Rng };
