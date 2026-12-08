// A simple player, for tests and for balancing: plays whole runs and reports how they went.
import * as S from '../js/sim.js';
import { bestPlan, tierUseful } from '../js/model.js';
import { AREA_IDS, FINISHES, SYSTEMS, HOODS, TIER_TARGET } from '../js/data.js';

// A first-time player's plan, the way the screens lead one: each finish taken to the tile marked Expected (the first that
// reaches what the neighborhood's buyers expect), each failing system (Failing or Failed) repaired, everything else left.
export function newcomerPlan(h) {
  const plan = Object.fromEntries(AREA_IDS.map(a => [a, 0])), expect = HOODS[h.hood].expect, lv = h.levels;
  for (const a of FINISHES) {
    const n = [0, 1, 2, 3].find(t => tierUseful(lv, a, t) && (t ? Math.max(lv[a], TIER_TARGET[t]) : lv[a]) >= expect - 1e-9);
    if (n) plan[a] = n;
  }
  for (const a of SYSTEMS) if (lv[a] <= 1 && tierUseful(lv, a, 1)) plan[a] = 1;
  return plan;
}

// opts.game plays on from a saved run instead of a new one; opts.stop(G) ends the run early when it returns true.
// opts.mode: how hard (data.js MODES), for a new run.
export function playRun(seed, opts = {}) {
  const { maxWeeks = 520, style = 'sensible', inspection = 'general', contractor = 'gc', log = false } = opts;
  const G = opts.game || S.newGame(seed, opts.mode ? { mode: opts.mode } : undefined);
  // How a house is paid for when nothing says otherwise (hard money, or cash over the lender's limit; a version of the
  // game from before the lender's ladder has only hard money).
  const pay = amount => (S.payWith ? S.payWith(G, amount) : 'hard');
  let guard = 0;
  while (!G.over && G.week < maxWeeks && guard++ < 20000) {
    if (opts.stop?.(G)) break;
    if (G.won && !opts.keepGoing) break;
    const d = G.deal;
    if (!d && style === 'newcomer') {
      // A first-time player: the cheapest house the offer sheet says they can buy, at the offer the sheet starts at with
      // its own choices (the general inspection), at asking if that's turned down, taking a counter; the plan the
      // screens lead to; the licensed contractor.
      const ok = G.listings.filter(l => S.offerTerms(G, l, S.startingOffer(l), pay(S.startingOffer(l)), 'general').ok).sort((a, b) => a.asking - b.asking);
      if (!ok.length) { S.waitMonth(G); continue; }
      const l = ok[0];
      l.draft = { plan: newcomerPlan(l.house), contractor: 'gc' };
      let res = S.makeOffer(G, l.id, S.startingOffer(l), pay(S.startingOffer(l)), 'general');
      if (res.status === 'rejected' && l.kind !== 'hot') res = S.makeOffer(G, l.id, Math.round(l.asking / 500) * 500, pay(l.asking), 'general');
      if (res.status === 'countered') res = S.takeCounter(G, l.id);
      if (log) console.log(G.week, 'offer', l.house.hood, l.kind, l.asking, res.status);
      if (!G.deal) S.waitMonth(G);
      continue;
    }
    if (d && style === 'newcomer') {
      const p = d.pending;
      if (p) {
        // Each card's main choice: go ahead and close, fix it, make them redo it, hire the licensed crew, borrow, give
        // the credit, do the repairs, drop to the appraisal. The first offer within 3% of the list price is taken; a
        // lower one gets the card's counter halfway, and the buyer's last offer is taken within 6%.
        const within = k => p.amount >= d.sale?.price * (1 - k);
        const c = {
          inspection: 'proceed', issue: 'fix', sloppy: 'redo', walkoff: 'gc', crisis: p.canBorrow ? 'borrow' : 'sell', done: 'ok',
          offer: within(0.03) ? 'accept' : 'mid', final: within(0.06) ? 'accept' : 'decline', buyerInspection: 'credit', fha: 'fix', appraisal: 'match', news: 'ok', wholesale: 'keep',
        }[p.kind];
        if (!c) throw new Error('no handler for ' + p.kind);
        if (p.kind === 'inspection') S.inspectionChoice(G, c); else S.resolve(G, c);
        continue;
      }
      if (d.phase === 'plan') { S.startWork(G); continue; }
      if (d.phase === 'ready') { S.listHouse(G, S.agentRange(G, d).mid, false); continue; }
      // Where the page's Keep going stops on a listing (six and twelve weeks with no offer, then every thirteen; or
      // thirteen weeks since the last offer), the price goes to the agent's number as it stands then.
      if (d.phase === 'listed') {
        const s = d.sale, since = s.weeks - (s.lastOfferWeek ?? 0);
        const stop = s.weeks && (!s.offers ? [6, 12].includes(s.weeks) || (s.weeks > 12 && (s.weeks - 12) % 13 === 0) : since > 0 && since % 13 === 0);
        if (stop && !d.dropAt?.[s.weeks]) {
          (d.dropAt ||= {})[s.weeks] = true;
          const mid = S.agentRange(G, d).mid;
          if (mid < s.price) S.listHouse(G, mid, false);
        }
      }
      if (d.phase === 'closed') { S.finishDeal(G); continue; }
      if (S.canTick(G)) S.tick(G); else throw new Error('stuck in ' + d.phase);
      continue;
    }
    if (!d) {
      let best = null;
      // A casual player: picks whatever affordable house catches their eye, offers a little under asking,
      // and plans by feel: near the right tiers, a notch too fancy here and there, a failing system skipped now and then.
      if (style === 'casual') {
        const pick = (G.week * 7919 + G.flips.length * 31) >>> 0;
        const ok = G.listings.filter(l => S.offerTerms(G, l, Math.round(l.asking * 0.96 / 500) * 500, 'hard', inspection).ok);
        if (!ok.length) { S.waitMonth(G); continue; }
        const l = ok[pick % ok.length];
        const plan = bestPlan(l.house, l.house.levels, G.market);
        let r = (pick % 997) / 997;
        const next = () => { r = (r * 9301 + 0.49297) % 1; return r; };
        for (const a of AREA_IDS) {
          if (['kitchen', 'baths', 'floors', 'paint', 'curb'].includes(a) && plan[a] && plan[a] < 3 && next() < 0.3) plan[a]++;
          if (['roof', 'hvac', 'electric', 'plumbing', 'foundation'].includes(a) && plan[a] && next() < 0.25) plan[a] = 0;
          if (plan[a] && !(([null, 3, 4, 5][plan[a]]) > l.house.levels[a])) plan[a] = 0;
        }
        l.draft = { plan, contractor };
        const price = Math.round(l.asking * (l.kind === 'hot' ? 1 : 0.96) / 500) * 500;
        let res = S.makeOffer(G, l.id, price, 'hard', inspection);
        if (res.status === 'countered') res = S.takeCounter(G, l.id);
        if (!G.deal) S.waitMonth(G);
        continue;
      }
      for (const l of G.listings) {
        const plan = style === 'overbuild' ? Object.fromEntries(AREA_IDS.map(a => [a, 3])) : bestPlan(l.house, l.house.levels, G.market);
        for (const a of AREA_IDS) if (plan[a] && !(([null, 3, 4, 5][plan[a]]) > l.house.levels[a])) plan[a] = 0;
        const price = l.kind === 'hot' ? l.asking * 1.03 : l.asking * 0.94;
        const p = S.projections(G, l.house, l.house.levels, plan, contractor, price, 'hard');
        const t = S.offerTerms(G, l, Math.round(price / 500) * 500, 'hard', inspection);
        if (!t.ok || t.left < p.cost * 0.25 + 15000) continue;
        const score = style === 'reckless' ? -p.profit : p.profit;
        if (!best || score > best.score) best = { l, plan, price, score, p };
      }
      if (!best || (style === 'sensible' && best.p.profit < 5000)) { S.waitMonth(G); continue; }
      best.l.draft = { plan: best.plan, contractor };
      let r = S.makeOffer(G, best.l.id, Math.round(best.price / 500) * 500, 'hard', inspection);
      if (r.status === 'countered') r = S.takeCounter(G, best.l.id);
      if (log) console.log(G.week, 'offer', best.l.house.hood, best.l.kind, Math.round(best.price), r.status);
      if (!G.deal) S.waitMonth(G);
      continue;
    }
    const p = d.pending;
    if (p) {
      const pick = {
        inspection: () => (p.asked ? S.inspectionChoice(G, 'proceed') : S.inspectionChoice(G, 'credit')),
        issue: () => S.resolve(G, 'fix'),
        sloppy: () => S.resolve(G, 'redo'),
        walkoff: () => S.resolve(G, 'gc'),
        crisis: () => S.resolve(G, p.canBorrow ? 'borrow' : 'sell'),
        done: () => S.resolve(G, 'ok'),
        offer: () => S.resolve(G, p.amount >= d.sale.price * 0.975 ? 'accept' : 'mid'),
        final: () => S.resolve(G, 'accept'),
        buyerInspection: () => S.resolve(G, p.halfTried ? 'credit' : 'half'),
        fha: () => S.resolve(G, 'fix'),
        appraisal: () => S.resolve(G, 'match'),
        news: () => S.resolve(G, 'ok'),
        wholesale: () => S.resolve(G, 'keep'),
      }[p.kind];
      if (!pick) throw new Error('no handler for ' + p.kind);
      pick();
      continue;
    }
    if (d.phase === 'plan') { S.startWork(G); continue; }
    if (d.phase === 'ready') { S.listHouse(G, S.agentRange(G, d).mid, false); continue; }
    if (d.phase === 'listed' && d.sale.weeks > 0 && d.sale.weeks % 5 === 0 && !d.dropAt?.[d.sale.weeks]) {
      (d.dropAt ||= {})[d.sale.weeks] = true;
      S.listHouse(G, Math.round(d.sale.price * 0.97 / 1000) * 1000, false);
    }
    if (d.phase === 'closed') {
      if (log) console.log(G.week, d.summary.verdict, d.summary.address, d.summary.profit, d.summary.weeks + 'wk', d.summary.lessons.join(' | '));
      S.finishDeal(G);
      continue;
    }
    if (S.canTick(G)) S.tick(G); else throw new Error('stuck in ' + d.phase);
  }
  return G;
}
