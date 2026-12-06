// A simple player, for tests and for balancing: plays whole runs and reports how they went.
import * as S from '../js/sim.js';
import { bestPlan } from '../js/model.js';
import { AREA_IDS } from '../js/data.js';

// opts.game plays on from a saved run instead of a new one; opts.stop(G) ends the run early when it returns true.
export function playRun(seed, opts = {}) {
  const { maxWeeks = 520, style = 'sensible', inspection = 'general', contractor = 'gc', log = false } = opts;
  const G = opts.game || S.newGame(seed);
  let guard = 0;
  while (!G.over && G.week < maxWeeks && guard++ < 20000) {
    if (opts.stop?.(G)) break;
    if (G.won && !opts.keepGoing) break;
    const d = G.deal;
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
