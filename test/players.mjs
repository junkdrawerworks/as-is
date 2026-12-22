// How different kinds of player do in their first three flips, in one mode: people don't follow the advice exactly, so
// this measures what one habit off it costs, several at once, and plain mistakes. (The balance was first tuned with
// bots that did exactly what the screens said. They lost one flip in eleven in Easier while a player who also made the
// kitchen one step nicer lost four in ten.)
//   node test/players.mjs [mode] [starts] [root]
// mode: easy (if left out), standard or hard. starts: how many starts each plays (100 if left out). root: another copy of
// the game to measure instead of this one. Each line: the share of flips that lost money, the middle profit, what the
// plan said it would make, the share of starts that lost two of the first three, and the runs that went broke.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function load(root = null) {
  const at = f => import(root ? pathToFileURL(resolve(root, f)).href : new URL(`../${f}`, import.meta.url).href);
  return { S: await at('js/sim.js'), M: await at('js/model.js'), D: await at('js/data.js') };
}
export const BASE = {
  pick: 'cheapest',     // cheapest | make | random | biggest | hot | rail | maple | brook
  minMake: -Infinity,   // skip houses whose "You'd make" at asking is under this
  plan: 'expected',     // expected | nicer | systems | nicer+systems | max | best | light
  offer: 'start',       // start (94%, then asking) | rule (70% rule, then up in $5K steps) | asking
  inspect: 'general',   // none | general | full
  report: 'proceed',    // proceed | credit | smart (credit, walk if it now loses)
  crew: 'gc',
  issue: 'fix',         // fix | patch | leave
  sloppy: 'redo',
  list: 1.0,            // times the agent's number
  stage: false,
  take: 'coach',        // coach (accept within 3%, else counter halfway) | any | hold (counter at list) | picky (turn down under 3%)
  stale: 'drop',        // drop to agent's number at stops | keep | never
  credit: 'credit',     // credit | half | refuse
  appraisal: 'match',
};
export function play({ S, M, D }, seed, mode, opt = {}, { flips = 5, maxWeeks = 520 } = {}) {
  const base = { ...BASE, ...opt }; let o = { ...base };
  const G = S.newGame(seed, { mode });
  const { AREA_IDS, FINISHES, SYSTEMS, TIER_TARGET, HOODS } = D;
  const recs = []; let rec = null;
  let r = (seed * 2654435761) >>> 0;
  const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const makePlan = h => {
    if (o.plan === 'best') { const p = M.bestPlan(h, h.levels, G.market); return p; }
    const p = S.advisedPlan ? S.advisedPlan(G, h, h.levels, null, o.crew) : S.expectedPlan(h), up = (a, t) => { while (t <= 3 && !(TIER_TARGET[t] > h.levels[a])) t++; if (t <= 3) p[a] = Math.max(p[a] || 0, t); };
    if (o.nice) for (const a of o.nice) up(a, Math.min(3, (p[a] || 0) + 1));
    if (o.replace) for (const a of SYSTEMS) if (h.levels[a] <= 1) up(a, 2);
    if (o.old) for (const a of o.old) if (h.levels[a] === 2) up(a, 2);
    if (o.plan === 'light') { for (const a of ['kitchen', 'baths']) p[a] = 0; }
    if (o.plan.includes('nicer')) for (const a of FINISHES) up(a, Math.min(3, (p[a] || 0) + 1));
    if (o.plan.includes('systems')) for (const a of SYSTEMS) if (h.levels[a] <= 2) up(a, 2);
    if (o.plan === 'max') for (const a of AREA_IDS) up(a, 3);
    return p;
  };
  const pay = a => S.payWith(G, a);
  const HK = { rail: 'railside', maple: 'maple', brook: 'brookfield' };
  let insp = o.inspect;
  // A messy player: at every flip, each habit shows up with chance m. Habits come from their own dice, so the same
  // seed gives the same player whatever the rules are.
  const messy = n => {
    if (!opt.messy) return;
    const z = new M.Rng((seed * 31 + n * 977) >>> 0), m = opt.messy, on = () => z.next() < m, one = l => l[Math.floor(z.next() * l.length)];
    o = { ...base, pick: 'random' };
    const v = { offer: on() ? 'asking' : 'start', nice: on() ? one([['kitchen'], ['baths'], ['kitchen', 'baths'], ['floors', 'paint'], ['curb']]) : null, replace: on(), old: on() ? one([['roof'], ['hvac'], ['electric'], ['plumbing']]) : null,
      inspect: on() ? one(['none', 'full']) : 'general', crew: on() ? one(['budget', 'premium']) : 'gc', issue: on() ? one(['patch', 'leave']) : 'fix', sloppy: on() ? 'keep' : 'redo', list: on() ? one([1.03, 1.06]) : 1, take: on() ? one(['picky', 'hold']) : 'coach', credit: on() ? one(['half', 'refuse']) : 'credit' };
    Object.assign(o, v); insp = o.inspect;
  };
  messy(0);
  let guard = 0;
  while (!G.over && G.week < maxWeeks && G.flips.length < flips && guard++ < 20000) {
    const d = G.deal;
    if (!d) {
      let ok = G.listings.filter(l => S.closeTerms(G, l).ok && S.offerTerms(G, l, S.startingOffer(l), pay(S.startingOffer(l)), insp).ok);
      if (HK[o.pick]) ok = ok.filter(l => l.house.hood === HK[o.pick]);
      const info = new Map();
      const look = l => { if (!info.has(l)) { const plan = makePlan(l.house); info.set(l, { plan, p: S.projections(G, l.house, l.house.levels, plan, o.crew, l.asking, pay(l.asking)) }); } return info.get(l); };
      if (o.minMake > -Infinity) ok = ok.filter(l => look(l).p.profit >= o.minMake);
      if (o.pick === 'hot') { const hot = ok.filter(l => l.kind === 'hot'); if (hot.length) ok = hot; }
      if (!ok.length) { S.waitMonth(G); continue; }
      let l;
      if (o.pick === 'make') l = ok.reduce((a, b) => (look(b).p.profit > look(a).p.profit ? b : a));
      else if (o.pick === 'biggest') l = ok.reduce((a, b) => (b.asking > a.asking ? b : a));
      else if (o.pick === 'worst') l = ok.reduce((a, b) => (look(b).p.profit < look(a).p.profit ? b : a));
      else if (o.pick === 'cheapest') l = ok.reduce((a, b) => (b.asking < a.asking ? b : a));
      else l = ok[Math.floor(rnd() * ok.length)];
      const { plan, p } = look(l);
      l.draft = { plan, contractor: o.crew };
      const ask = Math.round(l.asking / 500) * 500, send = a => S.makeOffer(G, l.id, a, pay(a), insp);
      let res;
      if (o.offer === 'asking' || (l.kind === 'hot' && o.offer !== 'rule')) res = send(l.kind === 'hot' ? S.startingOffer(l) : ask);
      else if (o.offer === 'start') { res = send(S.startingOffer(l)); if (res.status === 'rejected') res = send(ask); }
      else { let a = Math.min(ask, Math.floor(p.max70 / 1000) * 1000); a = Math.max(a, Math.round(l.asking * 0.8 / 500) * 500);
        for (let i = 0; i < 12; i++) { res = send(a); if (res.status !== 'rejected' || a >= ask) break; a = Math.min(ask, a + 5000); } }
      if (res.status === 'countered') res = S.takeCounter(G, l.id);
      if (!G.deal) { S.waitMonth(G); continue; }
      const dd = G.deal, q = S.projections(G, dd.house, dd.house.levels, plan, o.crew, dd.price, dd.financing);
      rec = { hood: dd.house.hood, lk: l.kind, hk: dd.house.kind, ask: l.asking, price: dd.price, seen: p.profit, fore: q.profit, aside: q.aside, arv: q.arv, cost: q.cost, fweeks: q.holdWeeks, cash0: dd.cashStart };
      continue;
    }
    const p = d.pending;
    if (p) {
      if (p.kind === 'inspection') {
        const at = () => S.projections(G, d.house, d.levels, d.plan, d.contractor, d.price, d.financing).profit - p.found.reduce((t, f) => t + S.estimateFix(d, f.iid), 0);
        if (o.report === 'proceed' || !p.found.length) S.inspectionChoice(G, 'proceed');
        else if (o.report === 'smart' && at() < 0) S.inspectionChoice(G, p.asked ? 'walk' : 'credit');
        else S.inspectionChoice(G, p.asked ? 'proceed' : 'credit');
        if (d.owned && G.deal && d.phase === 'plan') { rec.report = d.report.length; }
        continue;
      }
      const near = p.amount >= Math.ceil((d.sale?.price || 0) * 0.97 / 500) * 500;
      const c = {
        issue: () => (o.issue === 'patch' && D.ISSUES[p.iid]?.safety ? 'fix' : o.issue), sloppy: () => o.sloppy, walkoff: () => 'gc',
        crisis: () => { rec.crisis = (rec.crisis || 0) + 1; return p.canBorrow ? 'borrow' : 'sell'; }, done: () => 'ok', news: () => 'ok', wholesale: () => 'keep',
        offer: () => (o.take === 'any' ? 'accept' : near ? 'accept' : o.take === 'picky' ? 'decline' : o.take === 'hold' ? 'list' : 'mid'),
        final: () => (o.take === 'any' || o.take === 'coach' ? (p.amount >= 0.94 * d.sale.price ? 'accept' : 'decline') : near ? 'accept' : 'decline'),
        buyerInspection: () => (o.credit === 'half' ? (p.halfTried ? 'credit' : 'half') : o.credit), fha: () => 'fix', appraisal: () => o.appraisal,
      }[p.kind]();
      S.resolve(G, c); continue;
    }
    if (d.phase === 'plan') {
      // What the screen offers on your own house: the same button, which now covers what the report found.
      for (const [iid, st] of Object.entries(d.issues)) { const is = D.ISSUES[iid]; if (st.state === 'known' && !st.decided && is.needs && M.tierUseful(d.levels, is.area, is.needs)) d.plan[is.area] = Math.max(d.plan[is.area] || 0, is.needs); }
      rec.owned = S.ownedNet(G, S.projections(G, d.house, d.levels, d.plan, d.contractor, d.price, d.financing));
      S.startWork(G); continue;
    }
    if (d.phase === 'ready') { rec.ready = S.agentRange(G, d).mid; rec.readyWeek = G.week - d.ownedWeek; S.listHouse(G, Math.round(S.agentRange(G, d).mid * o.list / 1000) * 1000, o.stage); continue; }
    if (d.phase === 'listed' && o.stale !== 'keep') {
      const s = d.sale, since = s.weeks - (s.lastOfferWeek ?? 0);
      const stop = s.weeks && (!s.offers ? [6, 12].includes(s.weeks) || (s.weeks > 12 && (s.weeks - 12) % 13 === 0) : since > 0 && (since === 6 || since % 13 === 0));
      if (stop && !d.dropAt?.[s.weeks]) { (d.dropAt ||= {})[s.weeks] = true; const mid = S.agentRange(G, d).mid; if (mid < s.price) S.listHouse(G, mid, false); }
    }
    if (d.phase === 'closed') {
      const x = d.summary, L = d.ledger, sum = v => Object.values(v).reduce((a, b) => a + b, 0);
      Object.assign(rec, { profit: x.profit, sold: x.sold, verdict: x.verdict, weeks: x.weeks, how: L.how, factor: d.house.factor,
        reno: sum(L.reno), surprise: sum(L.surprise), events: L.events.reduce((a, e) => a + e.amount, 0), credits: L.credits.reduce((a, e) => a + e.amount, 0),
        hold: L.interest + L.tax + L.insurance + L.utilities, points: L.points, sellc: L.commission + L.sellClosing, buyc: L.buyClosing + L.inspection, sc: L.sellerCredit,
        hidden: d.house.issues.length, sat: d.sale?.weeks || 0, n: recs.length });
      recs.push(rec); rec = null; S.finishDeal(G); messy(recs.length); continue;
    }
    if (S.canTick(G)) S.tick(G); else throw new Error('stuck in ' + d.phase);
  }
  return { G, recs };
}
// The players: one habit on top of the advice, several at once (drawn fresh each flip), mistakes that should cost
// money, and a sharp investor.
export const PLAYERS = {
  'one habit': {
    'follows the advice, cheapest house': {}, 'any house in reach': { pick: 'random' }, 'highest You\'d make': { pick: 'make' }, 'Railside only': { pick: 'rail' }, 'Maple only': { pick: 'maple' },
    'pays asking': { offer: 'asking' }, 'nicer kitchen': { nice: ['kitchen'] }, 'nicer kitchen and baths': { nice: ['kitchen', 'baths'] },
    'replaces what\'s failing': { replace: true }, 'replaces the old roof and furnace': { old: ['roof', 'hvac'] },
    'waives the inspection': { inspect: 'none' }, 'top crew': { crew: 'premium' }, 'budget crew': { crew: 'budget' }, 'patches problems': { issue: 'patch' },
    'lists 6% high': { list: 1.06 }, 'turns down offers under 97%': { take: 'picky' }, 'counters at full price': { take: 'hold' }, 'refuses credits': { credit: 'refuse' },
  },
  'several at once': { 'messy, a third of the time': { messy: 0.33 }, 'messy, two thirds of the time': { messy: 0.66 } },
  mistakes: { 'worst house on the list': { pick: 'worst', offer: 'asking' }, 'every room one notch nicer': { plan: 'nicer' }, 'everything high-end': { plan: 'max' }, 'hot houses, nicer rooms': { pick: 'hot', nice: ['kitchen', 'baths', 'curb'] }, 'lists 15% high, never drops': { list: 1.15, stale: 'keep', take: 'picky' } },
  sharp: { 'sharp investor': { plan: 'best', pick: 'make', minMake: 15000, inspect: 'full', report: 'smart' } },
};

const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const middle = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
export function stats(runs) {
  const f = runs.flatMap(r => r.recs);
  return {
    flips: f.length, lossRate: 100 * f.filter(x => x.profit < 0).length / Math.max(1, f.length), middle: middle(f.map(x => x.profit)), said: mean(f.map(x => x.fore)),
    twoOfThree: 100 * runs.filter(r => r.recs.slice(0, 3).filter(x => x.profit < 0).length >= 2).length / runs.length, broke: runs.filter(r => r.G.over).length,
  };
}
export function measure(E, mode, opt, starts, first = 0) {
  const runs = [];
  for (let s = 1; s <= starts; s++) runs.push(play(E, (first + s) * 7919, mode, opt, { flips: 3 }));
  return stats(runs);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode = 'easy', starts = '100', root] = process.argv.slice(2), E = await load(root);
  const k = n => `${(n / 1000).toFixed(1)}K`.padStart(9);
  console.log(`${mode}, ${starts} starts`.padEnd(38), ' loses   middle     said  2 of 3  broke');
  for (const [group, list] of Object.entries(PLAYERS)) {
    console.log(`-- ${group}`);
    for (const [name, opt] of Object.entries(list)) {
      const r = measure(E, mode, opt, +starts);
      console.log(name.padEnd(38), `${r.lossRate.toFixed(1)}%`.padStart(6), k(r.middle), k(r.said), `${r.twoOfThree.toFixed(0)}%`.padStart(6), String(r.broke).padStart(6));
    }
  }
}
