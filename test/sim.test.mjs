// The engine, without a browser:  node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as S from '../js/sim.js';
import * as M from '../js/model.js';
import { AREA_IDS, AREAS, CONTRACTORS, FINISHES, HOODS, ISSUES, MODES, SEASONS } from '../js/data.js';
import { playRun } from './bot.mjs';
import * as V from '../js/views.js';

const total = lines => lines.reduce((s, l) => s + l.amount, 0);
// A ledger adds up when its lines come to the cash that moved (each line is rounded, hence the slack).
const adds = s => Math.abs(total(s.lines) - s.profit) <= s.lines.length + 2;
// The lender's ladder climbed (four sales at a profit), for a test about something else that buys a big house with hard
// money.
const lifted = G => { G.flips.push(...Array.from({ length: 4 }, (_, i) => ({ address: `${i} Test St`, profit: 10000, sold: 200000, lines: [] }))); return G; };

test('the value curve rewards meeting expectations and barely rewards going past them', () => {
  for (let d = -5; d < 3; d += 0.25) assert.ok(M.curve(d + 0.25) >= M.curve(d), `curve not rising at ${d}`);
  assert.ok(M.curve(-1) < -0.25, 'falling a level short should hurt');
  assert.ok(M.curve(1) < 0.08, 'going a level past should barely help');
});

test('a high-end kitchen in Railside costs far more than it adds', () => {
  const G = S.newGame(11);
  const l = G.listings.find(x => x.house.hood === 'railside');
  const h = { ...l.house, levels: { ...l.house.levels, kitchen: 2 } };
  const base = M.levelsAfter(h.levels, { kitchen: 1 });
  const fancy = M.levelsAfter(h.levels, { kitchen: 3 });
  const gain = M.value(h, fancy, G.market, { hidden: false }) - M.value(h, base, G.market, { hidden: false });
  const extra = M.tierCost(h, 'kitchen', 3) - M.tierCost(h, 'kitchen', 1);
  assert.ok(gain < extra / 2, `high-end over a refresh added ${gain} for ${extra} more`);
});

test('same seed, same choices, same run', () => {
  const a = playRun(77, { maxWeeks: 160 }), b = playRun(77, { maxWeeks: 160 });
  assert.equal(a.week, b.week);
  assert.equal(Math.round(a.cash), Math.round(b.cash));
  assert.deepEqual(a.flips.map(f => f.profit), b.flips.map(f => f.profit));
});

test('every ledger adds up to the cash that actually moved', () => {
  let n = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const G = playRun(seed * 101, { maxWeeks: 300 });
    for (const f of G.flips) {
      const sum = f.lines.reduce((s, l) => s + l.amount, 0);
      assert.ok(Math.abs(sum - f.profit) <= f.lines.length + 2, `${f.address}: lines add to ${sum}, profit ${f.profit}`);
      assert.ok(Number.isFinite(f.profit) && Number.isFinite(f.roi), 'a number went bad');
      n++;
    }
  }
  assert.ok(n > 20, `only ${n} flips to check`);
});

test('a casual player comes out ahead but loses some flips; a careful one does better', () => {
  const casual = [], careful = [];
  for (let s = 1; s <= 12; s++) {
    casual.push(...playRun(s * 7919, { style: 'casual', maxWeeks: 400 }).flips);
    careful.push(...playRun(s * 7919, { maxWeeks: 400 }).flips);
  }
  const lossRate = list => list.filter(f => f.profit < -2000).length / list.length;
  const mean = list => list.reduce((s, f) => s + f.profit / f.sold, 0) / list.length;
  assert.ok(lossRate(casual) > 0.1 && lossRate(casual) < 0.45, `casual loss rate ${lossRate(casual)}`);
  assert.ok(mean(casual) > 0, `casual play should come out ahead on average (${mean(casual)})`);
  assert.ok(mean(careful) > mean(casual) + 0.03, 'careful play should clearly beat casual play');
});

test('making everything high-end goes broke', () => {
  let broke = 0;
  for (let s = 1; s <= 6; s++) if (playRun(s * 31, { style: 'overbuild', maxWeeks: 300 }).over) broke++;
  assert.ok(broke >= 5, `only ${broke} of 6 overbuilt runs went broke`);
});

test('the cash crisis, a wholesale exit and renting all close out cleanly', () => {
  const G = S.newGame(5);
  const l = G.listings.find(x => x.house.hood === 'maple') || G.listings[0];
  const r = S.makeOffer(G, l.id, Math.round(l.asking * 1.12), 'hard', 'none');
  assert.equal(r.status, 'accepted');
  const d = G.deal;
  // Plan everything high-end on a small bankroll: the money runs out partway.
  for (const a of AREA_IDS) S.setTier(G, d, a, M.tierUseful(d.levels, a, 3) ? 3 : 0);
  S.startWork(G);
  let saw = false;
  for (let i = 0; i < 200 && G.deal?.phase !== 'closed'; i++) {
    const p = G.deal.pending;
    if (p?.kind === 'crisis') { saw = true; S.resolve(G, p.canBorrow ? 'borrow' : 'sell'); continue; }
    if (p) { S.resolve(G, { issue: 'fix', sloppy: 'keep', walkoff: 'gc', done: 'ok', news: 'ok' }[p.kind] || 'ok'); continue; }
    if (G.deal.phase === 'ready') { S.offerAsIs(G); S.resolve(G, 'sell'); continue; }
    S.tick(G);
  }
  assert.ok(saw, 'never ran out of cash');
  assert.equal(G.deal.phase, 'closed');
  const sum = G.deal.summary.lines.reduce((s, x) => s + x.amount, 0);
  assert.ok(Math.abs(sum - G.deal.summary.profit) < 30);
  S.finishDeal(G);

  const R = S.newGame(9);
  const l2 = R.listings.find(x => x.house.hood === 'railside') || R.listings[0];
  S.makeOffer(R, l2.id, Math.round(l2.asking * 1.1), 'hard', 'none');
  assert.ok(R.deal, 'an offer over asking should be accepted');
  // Only what a tenant needs: the failing systems repaired.
  for (const a of ['hvac', 'plumbing', 'roof', 'electric']) if (R.deal.levels[a] < 2) S.setTier(R, R.deal, a, 1);
  S.startWork(R);
  for (let i = 0; i < 200 && R.deal.phase === 'reno'; i++) { if (R.deal.pending) S.resolve(R, 'fix'); else S.tick(R); }
  while (R.deal.pending) S.resolve(R, 'ok');
  // Rented out, it goes on the rentals; once the lease is up it can be sold, and comes back to be listed.
  const d2 = R.deal, s2 = rentThenSell(R);
  assert.ok(s2, 'the rental never sold');
  assert.deepEqual([s2.how, s2.rented], ['sold', d2.rental.end - d2.rental.start]);
  const sum2 = s2.lines.reduce((s, x) => s + x.amount, 0);
  assert.ok(Math.abs(sum2 - s2.profit) < 30, `rental ledger ${sum2} vs ${s2.profit}`);
});

test('listings are priced between what an investor and an owner would want', () => {
  const G = S.newGame(3);
  for (let i = 0; i < 12; i++) S.waitMonth(G);
  for (const l of G.listings) {
    const h = l.house;
    assert.ok(l.asking > 0.2 * h.sqft * HOODS[h.hood].ppsf, 'asking too low');
    assert.ok(l.asking < M.value(h, M.levelsAfter(h.levels, M.bestPlan(h, h.levels, G.market)), G.market) * 1.05, 'asking more than it could ever sell for');
  }
  void FINISHES;
});

// Runs saved by earlier versions of the game, at the points where a change to the engine is most likely to trip
// over them: mid-job with a problem waiting on a decision, listed, under contract with a credit agreed, rented out,
// and out of cash. Each must load and play on to a ledger that adds up.
test('saved runs from earlier versions play on to a ledger that adds up', () => {
  const dir = new URL('./fixtures/', import.meta.url);
  const names = readdirSync(dir).filter(f => f.endsWith('.json'));
  assert.ok(names.length >= 5, `only ${names.length} saved runs`);
  for (const f of names) {
    const G = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    assert.equal(G.v, 1, `${f}: not a version 1 save`);
    const n = G.flips.length;
    playRun(0, { game: G, stop: g => g.flips.length > n, maxWeeks: G.week + 300, keepGoing: true });
    const s = G.flips[n];
    assert.ok(s, `${f}: the house never sold`);
    assert.ok(adds(s), `${f}: ${s.address} lines add to ${total(s.lines)}, profit ${s.profit}`);
    assert.ok(Number.isFinite(G.cash), `${f}: cash went bad`);
  }
});

// A save is checked before it's played. Every run an earlier version saved loads as it was; one that isn't JSON, has
// nothing in it, or has a house listed with no listing is refused (the page keeps its text and starts on the title).
test('a saved run that can be played loads as it was, and one that can\'t is refused', () => {
  const dir = new URL('./fixtures/', import.meta.url);
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    assert.deepEqual(S.loadSave(text), JSON.parse(text), `${f}: refused, or changed by loading`);
  }
  assert.equal(S.loadSave('{"v":1,"cash":'), null, 'not JSON');
  assert.equal(S.loadSave('{"v":1}'), null, 'a save with nothing in it');
  assert.equal(S.loadSave('null'), null, 'null');
  const listed = JSON.parse(readFileSync(new URL('listed.json', dir), 'utf8'));
  delete listed.deal.sale;
  assert.equal(S.loadSave(JSON.stringify(listed)), null, 'a listed house with no listing');
  // Lists that came after a save was made are filled in, without changing the run it was handed.
  const old = S.newGame(3);
  for (const k of ['flips', 'passed', 'news', 'history']) delete old[k];
  const G = S.loadSave(old);
  assert.deepEqual([G.flips, G.passed, G.news, G.history], [[], [], [], [{ w: 0, c: 110000 }]]);
  assert.ok(!('passed' in old), 'loading changed the run it was handed');
});

// Buy the cheapest house over asking with hard money, plan what a sharp investor would, and finish the work.
function boughtAndBuilt(seed, plan = null) {
  const G = S.newGame(seed);
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
  if (!l) return null;
  const p = typeof plan === 'function' ? plan(M.bestPlan(l.house, l.house.levels, G.market), l.house) : plan || M.bestPlan(l.house, l.house.levels, G.market);
  for (const a of AREA_IDS) if (p[a] && !M.tierUseful(l.house.levels, a, p[a])) p[a] = 0;
  l.draft = { plan: p, contractor: 'gc' };
  S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
  if (!G.deal) return null;
  S.startWork(G);
  for (let i = 0; i < 300 && G.deal.phase === 'reno'; i++) {
    const q = G.deal.pending;
    if (q) S.resolve(G, { crisis: q.canBorrow ? 'borrow' : 'sell', issue: 'fix', sloppy: 'keep', walkoff: 'gc' }[q.kind] || 'ok'); else S.tick(G);
  }
  while (G.deal?.pending) S.resolve(G, 'ok');
  return G.deal?.phase === 'ready' ? G : null;
}

// List it a little under the agent's number and take offers until it's under contract with a credit agreed at the
// buyer's inspection.
function underContractWithCredit(seed) {
  const G = boughtAndBuilt(seed);
  if (!G) return null;
  S.listHouse(G, Math.round(S.agentRange(G, G.deal).mid * 0.9 / 1000) * 1000, false);
  for (let i = 0; i < 200; i++) {
    const d = G.deal, q = d.pending;
    if (d.phase === 'contract' && d.contract.credit && !q) return G;
    if (q?.kind === 'offer' || q?.kind === 'final') { S.resolve(G, 'accept'); continue; }
    if (q?.kind === 'buyerInspection') { S.resolve(G, 'credit'); continue; }
    if (q) { S.resolve(G, { fha: 'fix', crisis: q.canBorrow ? 'borrow' : 'sell', issue: 'fix', appraisal: 'match' }[q.kind] || 'ok'); continue; }
    if (d.phase !== 'listed' && d.phase !== 'contract') return null;
    S.tick(G);
  }
  return null;
}

test('a credit promised to a buyer who walks away is not paid at the sale', () => {
  let checked = 0;
  for (let seed = 1; seed <= 200 && checked < 6; seed++) {
    const G = underContractWithCredit(seed * 13 + 1);
    if (!G) continue;
    // The appraisal comes in low and the player holds firm until this buyer walks (the same way out as a loan that falls through).
    const k = G.deal.contract;
    for (let i = 0; i < 30 && G.deal.phase === 'contract'; i++) { G.deal.pending = { kind: 'appraisal', appraised: k.price - 30000, price: k.price }; S.resolve(G, 'hold'); }
    while (G.deal.pending) S.resolve(G, 'ok');
    if (G.deal.phase !== 'listed') continue;
    for (let i = 0; i < 300 && G.deal.phase !== 'closed'; i++) {
      const q = G.deal.pending;
      if (q) { S.resolve(G, { offer: 'accept', final: 'accept', buyerInspection: 'refuse', fha: 'fix', appraisal: 'match', crisis: q.canBorrow ? 'borrow' : 'sell', issue: 'fix' }[q.kind] || 'ok'); continue; }
      if (S.canTick(G)) S.tick(G); else break;
    }
    if (G.deal.phase !== 'closed' || G.deal.ledger.how !== 'sold') continue;
    checked++;
    const paid = G.deal.ledger.credits.filter(c => /buyer's inspection/.test(c.label)).reduce((s, c) => s + c.amount, 0);
    const owed = G.deal.contract?.credit || 0; // what the buyer who actually closed was promised
    assert.ok(paid <= owed + 1, `paid ${paid} in inspection credits; the buyer who closed was owed ${owed}`);
    assert.ok(adds(G.deal.summary), 'the ledger still adds up');
  }
  assert.ok(checked >= 3, `only ${checked} sales after a buyer walked`);
});

test('selling to an investor out of a contract pays none of that buyer\'s credits', () => {
  let checked = 0;
  for (let seed = 1; seed <= 200 && checked < 4; seed++) {
    const G = underContractWithCredit(seed * 13 + 1);
    if (!G) continue;
    // A cash crisis already waiting under contract (a save from before crises stopped under contract) is answered by selling.
    G.deal.pending = { kind: 'crisis', amount: 20000, offer: 100000, canBorrow: false };
    S.resolve(G, 'sell');
    for (let i = 0; i < 10 && G.deal.phase !== 'closed'; i++) { if (G.deal.pending) S.resolve(G, 'ok'); else S.tick(G); }
    assert.equal(G.deal.ledger.how, 'wholesale');
    checked++;
    assert.deepEqual(G.deal.ledger.credits, [], 'the investor sale paid the retail buyer\'s credit');
    assert.ok(adds(G.deal.summary), 'the ledger still adds up');
  }
  assert.ok(checked >= 3, `only ${checked} contracts checked`);
});

test('running short a few weeks before closing does not force a sale to an investor', () => {
  let checked = 0;
  for (let seed = 1; seed <= 200 && checked < 6; seed++) {
    const G = underContractWithCredit(seed * 7 + 3);
    if (!G) continue;
    G.cash = -1500; // the last weeks' carrying costs ran the account dry
    G.deal.privateUsed = true; // and the private lender was already used once on this house
    for (let i = 0; i < 40 && G.deal.phase !== 'closed'; i++) {
      const q = G.deal.pending;
      if (q?.kind === 'crisis') { S.resolve(G, q.canBorrow ? 'borrow' : 'sell'); continue; }
      if (q) { S.resolve(G, { buyerInspection: 'credit', fha: 'fix', appraisal: 'match', offer: 'accept', final: 'accept' }[q.kind] || 'ok'); continue; }
      if (S.canTick(G)) S.tick(G); else break;
    }
    if (G.deal.phase !== 'closed') continue;
    checked++;
    assert.equal(G.deal.ledger.how, 'sold', 'a buyer was closing in weeks, and the house went to an investor instead');
  }
  assert.ok(checked >= 3, `only ${checked} contracts checked`);
});

test('asking the investor again the same week gets the same offer', () => {
  const G = boughtAndBuilt(11);
  assert.ok(G);
  const offers = new Set();
  for (let i = 0; i < 8; i++) { S.offerAsIs(G); offers.add(G.deal.pending.offer); S.resolve(G, 'keep'); }
  assert.equal(offers.size, 1, `eight asks, ${offers.size} different offers: ${[...offers].join(', ')}`);
});

// An investor's offer takes off each problem you know of, and each one you haven't found at the chance a general
// inspection would have found it, so a house bought with the inspection waived doesn't fetch more from them.
test('an investor allows for the problems an inspection would likely have found', () => {
  let n = 0;
  for (let seed = 1; seed <= 200 && n < 6; seed++) {
    const G = S.newGame(seed * 17 + 5);
    const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => x.house.issues.length >= 2 && S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
    if (!l) continue;
    S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
    const d = G.deal;
    if (d?.phase !== 'plan' || Object.values(d.issues).some(s => s.state !== 'hidden')) continue;
    const ask = edit => { const C = JSON.parse(JSON.stringify(G)); edit(C.deal); S.offerAsIs(C); return { offer: C.deal.pending.offer, mult: C.deal.investor.mult }; };
    const clean = ask(x => { x.issues = {}; }), hidden = ask(() => {}), known = ask(x => { for (const s of Object.values(x.issues)) s.state = 'known'; });
    const floor = 0.25 * d.house.sqft * HOODS[d.house.hood].ppsf * G.market.index;
    if (known.offer / known.mult <= floor + 1000) continue;
    const odds = Object.keys(d.issues).reduce((s, iid) => s + M.issueCost(d.house, iid) * ISSUES[iid].inspect, 0);
    const all = Object.keys(d.issues).reduce((s, iid) => s + M.issueCost(d.house, iid), 0);
    assert.ok(Math.abs(clean.offer - odds * clean.mult - hidden.offer) <= 500, `seed ${seed}: ${clean.offer} clean, ${hidden.offer} with problems unfound (${Math.round(odds)} at the odds)`);
    assert.ok(Math.abs(clean.offer - all * clean.mult - known.offer) <= 500, `seed ${seed}: ${clean.offer} clean, ${known.offer} with all known`);
    assert.ok(hidden.offer < clean.offer, 'waiving the inspection still fetched the price of a clean house');
    // On a house that was inspected, what the inspection missed isn't taken off again: theirs would likely miss it
    // too. So, problem by problem, the investor allows the same on average whether you inspected or not (the cost
    // times the chance an inspection finds it), and waiving doesn't pay.
    const missed = ask(x => { x.inspection = 'general'; });
    assert.ok(Math.abs(missed.offer - clean.offer) <= 500, `seed ${seed}: ${missed.offer} for problems the inspection missed, ${clean.offer} clean`);
    n++;
  }
  assert.ok(n >= 4, `only ${n} houses checked`);
});

test('renting it out keeps every dollar in the ledger', () => {
  let n = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const t = S.rentTerms(G);
    assert.ok(t.refi <= t.owed, `the refinance (${t.refi}) is more than what's owed (${t.owed})`);
    if (!rentThenSell(G)) continue;
    assert.ok(adds(G.deal.summary), `seed ${seed}: rental ledger adds to ${total(G.deal.summary.lines)}, cash moved ${G.deal.summary.profit}`);
    n++;
  }
  assert.ok(n >= 30, `only ${n} rentals`);
});

// A house rented out goes on your rentals and runs on its own, a week at a time like any other (it used to jump seven
// weeks to a sale with no offers, inspection, appraisal or credits), while you buy the next house. Once the year's
// lease is up it can be sold: the tenant moves out and it comes back on the Ready to list screen, and sells the usual
// way with the rent and the year's costs in its ledger. Rented out again, it keeps its mortgage, with no new costs. A
// save made while a house was rented out under the old rule plays on to the Ready to list screen when its lease ends.
test('a rental runs on its own, and once the lease is up it comes back to be listed and sold like any other', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  const town = G => text(V.town(G, { open: {} }).map(p => p[1]).join(''));
  let n = 0;
  for (let seed = 1; seed <= 60 && n < 4; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal, id = d.listingId;
    S.rentOut(G);
    assert.ok(!G.deal && G.rentals.length === 1 && G.rentals[0] === d && d.phase === 'renting', 'renting it didn\'t free you for the next house');
    assert.ok(town(G).includes('Your rentals') && town(G).includes(`You can sell it once the lease is up`), 'the listings don\'t show the rental');
    // Waiting isn't free with a rental running.
    assert.ok(town(G).includes('your rentals run while you wait.') && !town(G).includes('costs nothing but time'), 'the wait line says waiting costs nothing');
    assert.equal(S.sellRental(G, id), false, 'sold before the lease was up');
    for (let i = 0; i < 60 && !S.leaseUp(d) && !G.deal; i++) {
      const w = G.week;
      S.tick(G);
      assert.equal(G.week, w + 1, 'a week on the clock moved more than a week');
    }
    if (G.deal) continue; // out of cash: it came back to be sold
    assert.equal(d.phase, 'renting', 'the lease ran out and the house went somewhere');
    assert.ok(d.ledger.rent > 0 && d.ledger.rentCosts > 0);
    assert.match(d.log[d.log.length - 1].text, /^The first year's lease is up: you can sell it now\. The tenant (signed another year|moved out when the lease was up)/);
    assert.ok(/Sell it/.test(town(G)), 'no Sell it once the lease is up');
    assert.equal(S.sellRental(G, id), true);
    assert.ok(G.deal === d && d.phase === 'ready' && !G.rentals.length);
    const a = S.agentRange(G, d), screen = text(V.deal(G, { tab: 'inside', open: {} }).map(p => p[1]).join(''));
    assert.ok(screen.includes('Ready to list') && screen.includes(`The agent says ${S.money(a.lo)} to ${S.money(a.hi)}`), 'no Ready to list screen with the agent\'s range');
    // Rented out again: the same mortgage at its rate, no new points, and another year before it can be sold.
    const twice = n === 0 && S.rentTerms(G).ok;
    if (twice) {
      const loan = { ...d.loan }, points = d.ledger.points, t = S.rentTerms(G);
      assert.ok(t.kept && t.costs === 0 && t.cashNeeded === 0, JSON.stringify(t));
      S.rentOut(G);
      assert.deepEqual([d.loan.purchase, d.loan.rate, d.ledger.points], [loan.purchase, loan.rate, points]);
      assert.ok(!S.leaseUp(d));
      for (let i = 0; i < 60 && !S.leaseUp(d) && !G.deal; i++) S.tick(G);
      if (!G.deal) S.sellRental(G, id);
      assert.equal(G.deal, d);
    }
    const s = sell(G, { offer: 'accept' });
    if (!s) continue;
    assert.ok(d.log.some(e => /^An offer:/.test(e.text)), 'sold with no offer');
    assert.ok(d.sale?.agentMid, 'it never went through a listing');
    assert.equal(s.how, 'sold');
    assert.equal(s.rented, S.rentedWeeks(d.rental, d.closedWeek));
    assert.ok(s.rented >= (twice ? 104 : 52));
    assert.ok(s.lines.some(l => l.label === 'Rent collected') && adds(s));
    n++;
  }
  assert.ok(n >= 4, `only ${n} leases ran out`);
  // A house rented out in a save from before: the clock says what the week nets, and when its lease is up it comes
  // back to be listed, not sold.
  const F = JSON.parse(readFileSync(new URL('./fixtures/renting.json', import.meta.url), 'utf8'));
  const net = S.rentWeek(F).net;
  assert.ok(text(V.deal(F, { tab: 'inside', open: {} }).find(p => p[0] === 'clock')[1]).includes(`${net >= 0 ? '+' : '−'}${S.money(Math.abs(net))} a week`));
  for (let i = 0; i < 60 && F.deal.phase === 'renting'; i++) { if (F.deal.pending) S.resolve(F, F.deal.pending.kind === 'crisis' ? 'borrow' : 'ok'); else S.tick(F); }
  assert.equal(F.deal.phase, 'ready');
  assert.deepEqual([F.deal.ledger.how, F.deal.ledger.rented], ['sold', true]);
  const fs = sell(F);
  assert.ok(fs && adds(fs) && fs.rented >= 52, 'the old rental didn\'t sell to a ledger that adds up');
});

// A tenant needs heat, plumbing, a roof and wiring at Old or better, and no known safety problem left; until then the
// rent button says what's missing, on the ready screen and the listed one, and renting does nothing.
test('renting needs a house a tenant can live in, and the rent button says what to fix', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  const ui = { tab: 'inside', open: {} };
  const rentButton = G => text(V.deal(G, ui).map(p => p[1]).join('').match(/<button[^>]*data-act="rent"[^>]*>[^<]*<\/button>/)[0]);
  let n = 0;
  for (let seed = 1; seed <= 60 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal, was = { ...d.levels };
    Object.assign(d.levels, { hvac: 1, roof: 0 });
    assert.deepEqual(S.rentTerms(G).needs, ['the heat', 'the roof']);
    assert.equal(S.rentTerms(G).ok, false);
    assert.equal(rentButton(G), 'Fix the heat and the roof before a tenant can move in');
    S.rentOut(G);
    assert.equal(d.phase, 'ready', 'rented out a house with no heat and a tarp on the roof');
    Object.assign(d.levels, was, { electric: 1, plumbing: 2 });
    d.issues.knob = { state: 'known', decided: true };
    // Knob-and-tube is named, not the wiring it would bring up; plumbing at Old will do.
    assert.equal(rentButton(G), 'Fix the knob-and-tube wiring before a tenant can move in');
    S.listHouse(G, S.agentRange(G, d).mid, false);
    assert.equal(rentButton(G), 'Fix the knob-and-tube wiring before a tenant can move in', 'the listed screen');
    S.rentOut(G);
    assert.equal(d.phase, 'listed');
    d.issues.knob.state = 'fixed'; d.levels.electric = 4;
    assert.ok(S.rentTerms(G).ok && /^Rent it out/.test(rentButton(G)), rentButton(G));
    n++;
  }
  assert.ok(n >= 3, `only ${n} houses`);
});

test('a private loan taken while the house is rented out costs its interest', () => {
  const G = [3, 4, 5, 6, 7, 8].map(s => boughtAndBuilt(s * 31 + 7)).find(g => g && g.deal.loan && S.rentTerms(g).ok);
  assert.ok(G);
  S.rentOut(G);
  for (let i = 0; i < 3; i++) S.tick(G);
  const A = JSON.parse(JSON.stringify(G)), B = JSON.parse(JSON.stringify(G));
  B.rentals[0].loan.priv = 20000;
  S.tick(A); S.tick(B);
  const weekly = 20000 * 0.15 / 52;
  assert.ok(Math.abs(B.rentals[0].ledger.rentCosts - A.rentals[0].ledger.rentCosts - weekly) < 0.01, 'a week of the private loan cost nothing');
  assert.ok(Math.abs(S.rentalMonth(B.rentals[0]).costs - S.rentalMonth(A.rentals[0]).costs - weekly * 52 / 12) <= 1, 'what it clears a month leaves the private loan out');
});

test('the week of the inspection runs on the clock: the market still moves that month', () => {
  let checked = 0;
  for (let seed = 1; seed <= 40 && checked < 10; seed++) {
    const G = S.newGame(seed);
    for (let i = 0; i < 3; i++) S.tick(G);
    const l = G.listings.find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'general').ok);
    if (!l) continue;
    const r = S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'general');
    if (r.status !== 'accepted') continue;
    checked++;
    assert.equal(G.week, 4);
    assert.ok(G.market.history.some(x => x.w === 4), 'the month turned during the inspection with no market step');
    assert.ok(G.history.some(x => x.w === 4), 'no point on the cash chart for the inspection week');
  }
  assert.ok(checked >= 5, `only ${checked} inspected offers`);
});

test('the oak floors under the carpet only discount the floors', () => {
  // A pre-1960 house with carpet, a floors refresh, and a surprise added to the floors before the crew gets to them.
  let checked = 0;
  for (let seed = 1; seed <= 400 && checked < 25; seed++) {
    const G = S.newGame(seed);
    const l = G.listings.find(x => x.house.year < 1960 && x.house.levels.floors <= 2 && S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
    if (!l) continue;
    l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), floors: 1 }, contractor: 'gc' };
    S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
    if (!G.deal) continue;
    S.startWork(G);
    const t = G.deal.tasks.find(x => x.area === 'floors');
    t.cost += 4600; t.extra += 4600; G.deal.ledger.surprises.push({ label: 'Asbestos floor tile', amount: 4600 });
    for (let i = 0; i < 100 && G.deal.phase === 'reno'; i++) { if (G.deal.pending) S.resolve(G, { sloppy: 'keep' }[G.deal.pending.kind] || 'ok'); else S.tick(G); }
    if (!G.deal.hardwood) continue;
    checked++;
    assert.ok(t.base >= 0, `the floors' own cost went negative (${t.base}) after the oak floors discount`);
    const surprise = Object.values(G.deal.ledger.surprise).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(surprise - 4600) < 2, `the surprise cost ${surprise}, not the 4600 it was billed at`);
    assert.ok(G.deal.ledger.reno.floors > 0, 'the floors work is missing from the renovation lines');
  }
  assert.ok(checked >= 5, `only ${checked} houses with oak floors`);
});

// The top crew's Saturday was two separate dice: one wrote the note, the other gave the extra work, so the note came in
// weeks with no extra work and the extra work came without the note. One roll now, and the note only in a week the
// crew got more than a week's inside work done.
test('the top crew\'s Saturday is in the log only in a week it worked one', () => {
  let said = 0, worked = 0;
  for (const seed of [8100, 8113, 8126, 8139, 8152, 8165, 8178, 8191, 8204, 8217, 8230, 8243]) {
    const G = S.newGame(seed);
    let guard = 0;
    while (!G.over && !G.won && G.week < 260 && guard++ < 20000) {
      const d = G.deal;
      if (!d) {
        const l = G.listings.find(x => S.offerTerms(G, x, x.asking, 'hard', 'general').ok);
        if (!l) { S.waitMonth(G); continue; }
        l.draft = { plan: M.bestPlan(l.house, l.house.levels, G.market), contractor: 'premium' };
        const r = S.makeOffer(G, l.id, Math.round(l.asking * 1.03 / 500) * 500, 'hard', 'general');
        if (r.status === 'countered') S.takeCounter(G, l.id);
        if (!G.deal) S.waitMonth(G);
        continue;
      }
      if (d.pending) {
        if (d.pending.kind === 'inspection') S.inspectionChoice(G, 'proceed');
        else S.resolve(G, { issue: 'fix', sloppy: 'redo', crisis: d.pending.canBorrow ? 'borrow' : 'sell', offer: 'accept', final: 'accept', buyerInspection: 'credit', fha: 'fix', appraisal: 'match', wholesale: 'keep' }[d.pending.kind] || 'ok');
        continue;
      }
      if (d.phase === 'plan') { S.startWork(G); continue; }
      if (d.phase === 'ready') { S.listHouse(G, S.agentRange(G, d).mid * 0.97, false); continue; }
      if (d.phase === 'closed') { S.finishDeal(G); continue; }
      const before = d.phase === 'reno' ? new Map(d.tasks.map(t => [t, t.done])) : null, n = d.log.length;
      S.tick(G);
      if (!before || G.deal !== d) continue;
      if (d.log.slice(n).some(e => /Saturday/.test(e.text))) {
        said++;
        let inside = 0;
        for (const [t, was] of before) if (!['roof', 'curb'].includes(t.area)) inside += t.done - was;
        if (inside > CONTRACTORS.premium.speed + 1e-6) worked++;
      }
    }
  }
  assert.ok(said > 0, 'no Saturdays at all');
  assert.equal(worked, said, `${said} weeks said the crew put in a Saturday; ${worked} of them did more than a week's work`);
});

// A backordered kitchen or bath sat at no progress while it waited, so when it resumed it 'started' again and could be
// backordered a second time. A task starts once.
test('a backordered kitchen or bath is backordered once, not again when it resumes', () => {
  let jobs = 0;
  for (let s = 1; s <= 25; s++) {
    // The stop hook looks at each house as it closes, before finishDeal drops its notes.
    playRun(0, {
      game: S.newGame(s * 4099), maxWeeks: 300, stop: g => {
        if (g.deal?.phase !== 'closed') return false;
        jobs++;
        for (const lead of ['The cabinets are', 'The tile and vanity are']) {
          const n = g.deal.log.filter(e => e.text.startsWith(`${lead} backordered`)).length;
          assert.ok(n <= 1, `${g.deal.house.address}: '${lead} backordered' ${n} times`);
        }
        return false;
      },
    });
  }
  assert.ok(jobs > 50, `only ${jobs} jobs`);
});

// A problem fixed during the job either reopens its area's finished task or makes a task of its own with nothing
// planned. Finishing one said '<Area>: done. Now <level>.' (the floors 'done' twice, the foundation 'done. Now old.'),
// and rolled for sloppy work again: a task with nothing planned asked 'Make them redo it: $0 in materials', and a
// reopened one was judged a second time. Now it says what was fixed, and a task is judged once, only for planned work.
test('a finished repair says what was fixed, and is never judged as sloppy work', () => {
  let cases = 0;
  for (let seed = 1; seed <= 300 && cases < 15; seed++) {
    const G = S.newGame(seed);
    G.cash = 2e6;
    const l = G.listings.find(x => x.kind !== 'hot' && M.tierUseful(x.house.levels, 'floors', 1) && M.tierUseful(x.house.levels, 'curb', 1));
    if (!l) continue;
    l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), floors: 1, curb: 1 }, contractor: 'budget' };
    if (S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none').status !== 'accepted') continue;
    const d = G.deal;
    S.startWork(G);
    const floors = d.tasks.find(t => t.area === 'floors');
    d.tasks.find(t => t.area === 'curb').total = 60; // keeps the job open after the floors are done
    const answer = () => S.resolve(G, { issue: 'fix', sloppy: 'keep', walkoff: 'gc' }[d.pending.kind] || 'ok');
    for (let i = 0; i < 200 && !floors.complete && d.phase === 'reno'; i++) { if (d.pending) answer(); else S.tick(G); }
    while (d.pending) answer();
    const again = ['termite', 'asbestos'].find(i => !d.issues[i]), alone = ['mold', 'subfloor'].find(i => !d.issues[i]);
    if (d.phase !== 'reno' || !floors.complete || !again || !alone || d.tasks.some(t => t.area === 'baths')) continue;
    // Found now and fixed: one reopens the finished floors, the other is the baths' only work.
    for (const iid of [again, alone]) { d.issues[iid] = { state: 'found', decided: true }; d.pending = { kind: 'issue', iid, cost: 2000, known: false }; S.resolve(G, 'fix'); }
    const baths = d.tasks.find(t => t.area === 'baths');
    assert.ok(!floors.complete && baths.fix && !baths.tier, 'setup');
    const n = d.log.length;
    for (let i = 0; i < 300 && !(floors.complete && baths.complete && !d.pending); i++) {
      const p = d.pending;
      if (p?.kind === 'sloppy') {
        assert.ok(p.redo > 0, `seed ${seed}: a redo of the ${p.area} for ${S.money(p.redo)}`);
        assert.ok(!['floors', 'baths'].includes(p.area), `seed ${seed}: the ${p.area} judged after a repair`);
      }
      if (p) answer(); else S.tick(G);
    }
    const notes = d.log.slice(n).map(e => e.text);
    for (const iid of [again, alone]) assert.ok(notes.includes(`Fixed: the ${ISSUES[iid].name.toLowerCase()}.`), `seed ${seed}: no note for the ${iid} fix: ${notes.join(' | ')}`);
    assert.ok(!notes.some(t => /^(Floors|Bathrooms): done\. Now/.test(t)), `seed ${seed}: ${notes.join(' | ')}`);
    cases++;
  }
  assert.ok(cases >= 15, `only ${cases} jobs checked`);
});

// Every ledger line with a breakdown under it (renovation by area, surprises, other costs, credits) adds up to it.
const itemsAdd = s => s.lines.every(l => {
  const sub = l.areas || l.items;
  return !sub?.length || Math.abs(Math.abs(sub.reduce((a, [, v]) => a + v, 0)) - Math.abs(l.amount)) <= sub.length + 1;
});

test('a house sold as-is in the middle of the job lists only the surprises that were paid for', () => {
  let checked = 0;
  for (let seed = 1; seed <= 60 && checked < 8; seed++) {
    const G = S.newGame(seed * 17 + 5);
    const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
    if (!l) continue;
    const p = M.bestPlan(l.house, l.house.levels, G.market);
    for (const a of AREA_IDS) if (p[a] && !M.tierUseful(l.house.levels, a, p[a])) p[a] = 0;
    l.draft = { plan: p, contractor: 'gc' };
    S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
    if (!G.deal) continue;
    S.startWork(G);
    if (G.deal.phase !== 'reno') continue;
    // A surprise fix agreed on the biggest task, then a few weeks of work: only part of it gets paid before the sale.
    const t = G.deal.tasks.slice().sort((a, b) => b.total - a.total)[0];
    t.cost += 6000; t.extra += 6000; G.deal.ledger.surprises.push({ label: 'Rotted subfloor under the tub', amount: 6000 });
    for (let i = 0; i < 40 && G.deal.phase === 'reno' && !(t.done > 0.2 * t.total); i++) { if (G.deal.pending) S.resolve(G, { sloppy: 'keep', issue: 'leave', walkoff: 'gc' }[G.deal.pending.kind] || 'ok'); else S.tick(G); }
    if (G.deal.phase !== 'reno' || t.complete || G.deal.pending) continue;
    S.offerAsIs(G); S.resolve(G, 'sell');
    for (let i = 0; i < 6 && G.deal.phase !== 'closed'; i++) { if (G.deal.pending) S.resolve(G, 'ok'); else S.tick(G); }
    if (G.deal.phase !== 'closed') continue;
    checked++;
    const s = G.deal.summary;
    assert.ok(adds(s), 'the ledger adds up');
    assert.ok(itemsAdd(s), `the items under a line don't add up to it: ${JSON.stringify(s.lines.filter(x => x.items || x.areas))}`);
  }
  assert.ok(checked >= 4, `only ${checked} as-is sales mid-job`);
});

test('a problem the inspection found comes up as a decision even when no planned work reaches it', () => {
  let none = 0, some = 0;
  for (let seed = 1; seed <= 300 && (none < 4 || some < 4); seed++) {
    const G = S.newGame(seed);
    const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'full').ok);
    if (!l) continue;
    S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'full');
    if (G.deal?.pending?.kind !== 'inspection' || !G.deal.pending.found.length) continue;
    S.inspectionChoice(G, 'proceed');
    const d = G.deal;
    const known = Object.keys(d.issues).filter(iid => d.issues[iid].state === 'known');
    // Either no work at all, or the plan a sharp investor would run minus anything that would reach the problems.
    const plain = none <= some;
    if (!plain) {
      const p = M.bestPlan(d.house, d.levels, G.market);
      for (const a of AREA_IDS) if (!M.tierUseful(d.levels, a, p[a] || 0)) p[a] = 0;
      for (const iid of known) for (const a of AREA_IDS) if (a === ISSUES[iid].area || (ISSUES[iid].also || []).includes(a)) p[a] = 0;
      if (!AREA_IDS.some(a => p[a])) continue;
      Object.assign(d.plan, p);
    }
    S.startWork(G);
    const asked = [d.pending, ...d.queue].filter(q => q?.kind === 'issue').map(q => q.iid);
    assert.deepEqual(asked.sort(), known.slice().sort(), `seed ${seed}: problems known before buying, never raised`);
    if (plain) {
      assert.equal(d.phase, 'ready');
      // With no job to add it to, fixing it is paid at once.
      const before = G.cash, cost = d.pending.cost;
      S.resolve(G, 'fix');
      assert.ok(Math.abs(before - G.cash - cost) < 1, 'the fix was not paid');
      none++;
    } else some++;
  }
  assert.ok(none >= 4 && some >= 4, `only ${none} houses with no work and ${some} with other work`);
});

test('a patch costs what its button says, and the estimate before work starts is what fixing it costs', () => {
  let checked = 0;
  for (let seed = 1; seed <= 300 && checked < 12; seed++) {
    const G = S.newGame(seed);
    const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'full').ok);
    if (!l) continue;
    S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'full');
    const forced = G.deal?.pending?.found?.filter(f => ISSUES[f.iid].needs) || [];
    if (!forced.length) continue;
    S.inspectionChoice(G, 'proceed');
    const d = G.deal;
    const est = Object.fromEntries(forced.map(f => [f.iid, S.estimateFix(d, f.iid)]));
    S.startWork(G);
    // The first of them to come up is priced as estimated, whether the crew reaches it or it comes up at once (fixing
    // one can take care of the work another forces, so only the first is checked).
    for (let i = 0; i < 300 && ['reno', 'ready'].includes(d.phase) && Object.keys(est).length; i++) {
      const q = d.pending;
      if (q?.kind === 'issue' && est[q.iid] != null) {
        assert.equal(q.cost, est[q.iid], `${q.iid}: estimated ${est[q.iid]}, priced ${q.cost}`);
        for (const k in est) delete est[k];
        if (!ISSUES[q.iid].safety) {
          const before = G.cash, patch = S.patchCost(d.house, q.iid);
          S.resolve(G, 'patch');
          assert.ok(Math.abs(before - G.cash - patch) < 1, `${q.iid}: patching charged ${before - G.cash}, not ${patch}`);
        } else S.resolve(G, 'fix');
        checked++;
        continue;
      }
      if (q) { S.resolve(G, { crisis: q.canBorrow ? 'borrow' : 'sell', issue: 'fix', sloppy: 'keep', walkoff: 'gc' }[q.kind] || 'ok'); continue; }
      if (!S.canTick(G)) break;
      S.tick(G);
    }
  }
  assert.ok(checked >= 8, `only ${checked} problems checked`);
});

test('an offer never comes in a week with no showings', () => {
  let offers = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let last = null;
    playRun(seed * 7919, {
      style: 'casual', maxWeeks: 260,
      stop: G => {
        const s = G.deal?.sale;
        if (s && last && last.sale === s && s.offers > last.offers) {
          offers++;
          assert.ok(s.lastShowings >= 1, `week ${G.week}: an offer with ${s.lastShowings} showings that week`);
        }
        last = s ? { sale: s, offers: s.offers } : null;
        return false;
      },
    });
  }
  assert.ok(offers > 30, `only ${offers} offers seen`);
});

// What buyers will pay for a listing falls the longer it sits. It went to zero at week 255 and negative after, which
// made a five-year-old listing look like a bargain: 30 showings and an offer over asking every week. Now it levels off
// at 80% of the house's worth, so a listing priced well over that still draws the odd low offer, and no more. (Prices
// are held where they were: in a market that rises by half, a house left at its old price does become a bargain.)
test('a listing left at its price for years never floods with offers', () => {
  const G = JSON.parse(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8'));
  const d = G.deal, s = d.sale, index = G.market.index;
  const late = [];
  for (let i = 0; i < 400 && s.weeks < 300; i++) {
    G.cash = Math.max(G.cash, 1e6); // never short, so it stays listed
    G.market.index = index;
    if (d.pending) {
      if (d.pending.kind === 'offer' && s.weeks > 250) late.push(d.pending.amount);
      S.resolve(G, { offer: 'decline', final: 'decline', issue: 'leave' }[d.pending.kind] || 'ok');
      continue;
    }
    assert.equal(d.phase, 'listed');
    S.tick(G);
    if (s.weeks > 250) assert.ok(s.lastShowings < 8, `week ${s.weeks}: ${s.lastShowings} showings`);
    assert.ok(S.listedValue(G, d) > 0, `week ${s.weeks}: what buyers will pay is ${Math.round(S.listedValue(G, d))}`);
  }
  assert.equal(s.weeks, 300);
  assert.equal(s.price, 310000, 'the price moved');
  assert.ok(late.length <= 3 && late.every(a => a < s.price), `offers of ${late.join(', ')} in its fifth year on the market`);
  assert.ok(S.listedValue(G, d) >= S.STALE_FLOOR * S.saleValue(G, d) - 1);
});

// The weekly drop levels off at 80% of what the house is worth, about 55 weeks on the market: a house that has sat a
// year still sells low, but not toward nothing.
test('what buyers pay for a stale listing levels off at 80% of the house\'s worth', () => {
  const G = JSON.parse(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8'));
  const d = G.deal, v = S.saleValue(G, d);
  const at = w => { d.sale.weeks = w; return S.listedValue(G, d) / v; };
  assert.equal(at(5), 1);
  assert.ok(Math.abs(at(30) - 0.9) < 1e-9, `week 30: ${at(30)}`);
  for (const w of [55, 56, 104, 255, 400]) assert.ok(Math.abs(at(w) - 0.8) < 1e-9, `week ${w}: ${at(w)}`);
});

// The agent's range follows buyers down on a house that sits: from the sixth week on the market, the range on the
// listed screen and its Agent's number chip come down by the same 0.4% a week, and stop where buyers stop. The ledger
// keeps the agent's number from the day it was listed.
test('the agent\'s range comes down as a listing sits, and stops where buyers stop', () => {
  const G = JSON.parse(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8'));
  const d = G.deal, v = S.saleValue(G, d, false), listedMid = d.sale.agentMid;
  const at = w => { d.sale.weeks = w; return S.agentRange(G, d); };
  const screen = () => V.deal(G, { screen: 'deal', tab: 'outside', open: {} }).map(p => p[1]).join('');
  assert.deepEqual(at(5), { lo: M.round(v * 0.96, 5000), mid: M.round(v, 1000), hi: M.round(v * 1.04, 5000) });
  for (const [w, k] of [[6, 0.996], [30, 0.9], [55, 0.8], [104, 0.8], [300, 0.8]]) {
    const a = at(w);
    assert.equal(a.mid, M.round(v * k, 1000), `week ${w}`);
    assert.equal(a.lo, M.round(v * k * 0.96, 5000), `week ${w}`);
    const html = screen();
    const to = S.dropTo(G, d);
    assert.ok(html.includes(to ? `The agent would drop it to ${S.money(to)}.` : `The agent's range today: ${S.money(a.lo)}–${S.money(a.hi)}.`), `week ${w}: what the listed screen says the agent thinks`);
    assert.ok(html.includes(`data-v="${M.round(a.mid, 1000) - 100}"`), `week ${w}: the Agent's number chip`);
  }
  assert.equal(d.sale.agentMid, listedMid, 'the ledger\'s agent number moved');
  // Before it's listed, the range is the comps' alone.
  d.phase = 'ready'; d.sale.weeks = 80;
  assert.equal(S.agentRange(G, d).mid, M.round(v, 1000));
});

test('a problem that shows itself while the house is listed says what happened, and that the fix is paid now', () => {
  // The sensible player's run on seed 15 has its sewer line back up while the first house is listed.
  const G = playRun(15 * 7919, { stop: g => g.deal?.pending?.kind === 'issue' && g.deal.pending.late });
  const d = G.deal, p = d.pending;
  assert.equal(p?.iid, 'sewer');
  assert.equal(d.phase, 'listed');
  const html = V.sheetHTML(V.decision(G, {}));
  assert.ok(html.includes('Sewage backed up into the basement floor drain. Tree roots'), 'the sheet doesn\'t say what happened');
  assert.ok(html.includes(`${S.money(p.cost)}, paid now`) && !html.includes('more time'), 'the fix reads as if it went on a job');
  const before = G.cash;
  S.resolve(G, 'fix');
  assert.ok(Math.abs(before - G.cash - p.cost) < 1, 'the fix was not paid at once');
});

// A player who picks at random among the legal choices at every turn, from a seeded generator so a failure can be
// replayed. Across many careers: every flip's ledger adds up, line by line and to the cash that moved, nothing is
// left pending or queued when a house closes, the cash is always the ledger plus what's owed, and no run gets stuck
// (a house with nothing to decide that the clock can't move and you can't act on).
// A ledger's lessons say each thing once: at most one of each kind, one naming the hidden factor, and no
// 'a update of'. Every lesson is a sentence or two in words, never a number gone bad.
const KINDS = [/^Left money/, /^Over-improved/, /Surprises (after that )?cost/, /^(Credits to the buyer|You agreed to)/, /^The inspection found/, /systems they can't see\.$/,
  /^You ran out of cash|^The private loan/, /^(Out of cash|Sold as-is)/, /^You (turned down|countered)/, /^Renting it out for/, /^The market (rose|fell)/,
  /^Redoing the crew's|^A new crew's/, /^The buyer's FHA lender/, /^The job ran/, /70% rule/];
function lessonsSayEachThingOnce(s, where = s.address) {
  for (const re of KINDS) assert.ok(s.lessons.filter(t => re.test(t)).length <= 1, `${where}: two lessons of a kind (${re}): ${s.lessons.join(' | ')}`);
  assert.ok(s.lessons.filter(t => /than the comps suggested|the comps didn't/.test(t)).length <= 1, `${where}: two lessons name the hidden factor: ${s.lessons.join(' | ')}`);
  assert.ok(!s.lessons.some(t => / a (update|high-end) of/.test(t) || /NaN|undefined|\$-|Infinity/.test(t)), `${where}: ${s.lessons.join(' | ')}`);
  assert.ok(!s.lessons.some(t => /expect (\w+), not \1\./.test(t)), `${where}: ${s.lessons.join(' | ')}`);
  assert.ok(s.lessons.length <= 4);
}

// Along the way the screens are drawn as the page would draw them, every fifth state (the top bar, the listings or the
// house, a room's sheet), every decision as it comes up, every ledger as it closes, and the end card and the record at
// the end of a run. None may show a number gone bad or an object where words should be, and a decision offers only
// the choices this player knows how to make.
const BAD = /undefined|NaN|Infinity|\[object/;
const html = parts => parts.map(p => p[1]).join('');
test('random choices at every turn never break a ledger or leave a run stuck', () => {
  const owed = d => (d.loan ? d.loan.purchase + d.loan.reno + d.loan.priv : 0);
  let flips = 0, rented = 0, asIs = 0, drawn = 0, kept = 0;
  const kinds = new Set();
  for (let run = 0; run < 60; run++) {
    let r = (run * 2654435761 + 12345) >>> 0;
    const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const pick = a => a[Math.floor(rnd() * a.length)];
    const G = S.newGame(1000 + run);
    const where = () => `run ${run} week ${G.week}`;
    const scan = (what, h) => {
      const m = BAD.exec(h);
      assert.ok(!m, `${where()}: ${what} drew '${m?.[0]}': …${m ? h.slice(Math.max(0, m.index - 100), m.index + 40) : ''}`);
      drawn++;
    };
    for (let step = 0; step < 8000 && !G.over && G.week < 300; step++) {
      if (step % 5 === 0) {
        const ui = { screen: G.deal ? 'deal' : 'town', tab: step % 10 ? 'inside' : 'outside', view: 'after', open: {} };
        scan('the top bar', V.header(G, ui));
        scan(G.deal ? `the house (${G.deal.phase})` : 'the listings', html(G.deal ? V.deal(G, ui) : V.town(G, ui)));
        const area = AREA_IDS[(step / 5) % AREA_IDS.length];
        if (G.deal) scan(`the ${area} sheet`, V.sheetHTML(V.areaSheet(G, { ...ui, area })));
        else if (G.listings[0]) scan(`a listing's ${area} sheet`, V.sheetHTML(V.areaSheet(G, { ...ui, screen: 'listing', listing: G.listings[0].id, area })));
      }
      assert.ok(Number.isFinite(G.cash), `${where()}: cash is ${G.cash}`);
      // Saved here and opened again, it would load.
      assert.ok(S.loadSave(JSON.stringify(G)), `${where()} (${G.deal?.phase || 'no house'}): this save would be refused`);
      const d = G.deal;
      // Each house's own money is its ledger, plus what's owed on it: the house on the go, and each rental.
      for (const x of [...(d?.owned && d.phase !== 'closed' ? [d] : []), ...S.rentalsOf(G)]) {
        const lines = S.ledgerLines(x), credits = x.ledger.credits.reduce((s, c) => s + c.amount, 0);
        const gap = S.ownCash(G, x) - (total(lines) + credits + owed(x));
        assert.ok(Math.abs(gap) <= lines.length + 2, `${where()} (${x.phase}): ${x.house.address}'s cash is ${Math.round(gap)} off its ledger`);
      }
      if (!d) {
        // Now and then, a rental whose lease is up is sold.
        const up = S.rentalsOf(G).filter(S.leaseUp);
        if (up.length && rnd() < 0.3) { S.sellRental(G, pick(up).listingId); continue; }
        const ok = G.listings.filter(l => S.offerTerms(G, l, Math.round(l.asking * 1.05 / 500) * 500, 'hard', 'general').ok);
        if (!ok.length || rnd() < 0.2) { S.waitMonth(G); continue; }
        const l = pick(ok);
        const plan = M.bestPlan(l.house, l.house.levels, G.market);
        for (const a of AREA_IDS) { if (rnd() < 0.25) plan[a] = Math.floor(rnd() * 4); if (plan[a] && !M.tierUseful(l.house.levels, a, plan[a])) plan[a] = 0; }
        l.draft = { plan, contractor: pick(['budget', 'gc', 'gc', 'premium']) };
        const res = S.makeOffer(G, l.id, Math.round(l.asking * (0.88 + rnd() * 0.22) / 500) * 500, pick(['hard', 'hard', 'cash']), pick(['none', 'general', 'full']));
        if (res.status === 'countered' && rnd() < 0.7) S.takeCounter(G, l.id);
        if (!G.deal) S.waitMonth(G);
        continue;
      }
      const p = d.pending;
      if (p) {
        const choices = {
          inspection: p.asked ? ['walk', 'proceed'] : ['walk', 'credit', 'proceed'],
          issue: ['fix', 'leave', ...(ISSUES[p.iid]?.safety ? [] : ['patch'])], sloppy: ['redo', 'keep'], walkoff: ['gc', 'another'], done: ['ok'],
          crisis: p.canBorrow ? ['borrow', 'sell'] : ['sell'], wholesale: ['keep', 'sell'], final: ['accept', 'decline'],
          offer: ['accept', 'decline', 'mid', ...(p.amount < d.sale?.price ? ['list'] : [])],
          buyerInspection: ['refuse', 'credit', ...(p.halfTried ? [] : ['half'])], fha: ['fix', 'walk'], appraisal: ['hold', 'split', 'match'], news: ['ok'],
        }[p.kind];
        assert.ok(choices, `${where()}: a decision the test doesn't know: ${p.kind}`);
        const sheet = V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', view: 'after', open: {} }));
        scan(`the ${p.kind} decision`, sheet);
        kinds.add(p.kind);
        const offered = [...sheet.matchAll(/data-act="(?:resolve|insp-choice)" data-c="([^"]+)"/g)].map(m => m[1]);
        assert.ok(offered.length && offered.every(c => choices.includes(c)), `${where()}: the ${p.kind} decision offers ${offered.join(', ')}; the test knows ${choices.join(', ')}`);
        if (p.kind === 'sloppy') assert.ok(p.redo > 0, `${where()}: a redo of the ${p.area} for ${S.money(p.redo)}`);
        if (p.kind === 'inspection') { S.inspectionChoice(G, pick(p.asked ? ['walk', 'proceed', 'proceed'] : ['walk', 'credit', 'proceed', 'proceed'])); continue; }
        const before = JSON.stringify(p);
        S.resolve(G, pick(choices));
        assert.ok(!(G.deal?.pending && JSON.stringify(G.deal.pending) === before), `${where()}: answering ${p.kind} left it pending`);
        continue;
      }
      if (d.phase === 'closed') {
        const s = d.summary;
        assert.ok(adds(s), `${where()}: ${s.address} (${s.how}) lines add to ${total(s.lines)}, profit ${s.profit}`);
        assert.ok(itemsAdd(s), `${where()}: ${s.address} (${s.how}) has a line whose items don't add up to it`);
        assert.ok(!d.pending && !d.queue.length, `${where()}: closed with decisions still waiting`);
        assert.ok(Number.isFinite(s.profit) && Number.isFinite(s.roi) && s.weeks >= 0, `${where()}: a number went bad`);
        lessonsSayEachThingOnce(s, where());
        scan('the ledger', html(V.ledger(G, { screen: 'deal', tab: 'inside' }, s, true)));
        flips++; if (s.rented) rented++; if (s.how === 'wholesale') asIs++;
        S.finishDeal(G);
        continue;
      }
      const x = rnd();
      if (d.phase === 'plan') { if (x < 0.05) S.offerAsIs(G); else S.startWork(G); continue; }
      if (d.phase === 'ready') {
        if (x < 0.12) { S.rentOut(G); if (!G.deal) { kept++; continue; } }
        if (x < 0.18) { S.offerAsIs(G); continue; }
        S.listHouse(G, Math.round(S.agentRange(G, d).mid * (0.92 + rnd() * 0.16) / 1000) * 1000, rnd() < 0.3);
        continue;
      }
      if (d.phase === 'listed' && x < 0.06) { S.listHouse(G, Math.round(d.sale.price * (0.94 + rnd() * 0.08) / 1000) * 1000); continue; }
      if (d.phase === 'listed' && x < 0.075) { S.rentOut(G); if (!G.deal) { kept++; continue; } }
      if (['listed', 'reno'].includes(d.phase) && x > 0.985) { S.offerAsIs(G); continue; }
      assert.ok(S.canTick(G), `${where()}: stuck ${d.phase}, nothing to decide and the clock won't move`);
      S.tick(G);
    }
    if (G.over || G.won) scan('the end card', V.sheetHTML(V.endCard(G)));
    scan('the record', html(V.record(G)));
  }
  assert.ok(flips > 150 && rented > 5 && asIs > 5 && kept > 20, `only ${flips} flips (${rented} rented, ${asIs} as-is), ${kept} houses rented out`);
  // A low appraisal comes on about one financed sale in ten, mostly over a price buyers bid up, so these runs can miss
  // it: when they do, one is drawn and answered on a contract of its own, priced over what recent sales support.
  for (let seed = 3; !kinds.has('appraisal') && seed < 40; seed++) {
    const G = fhaContract(seed), d = G.deal;
    d.contract.type = 'conventional'; d.contract.inspected = true; d.contract.price = M.round(1.15 * d.contract.price, 500);
    for (let i = 0; i < 4 && !d.pending; i++) S.tick(G);
    if (d.pending?.kind !== 'appraisal') continue;
    const sheet = V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', view: 'after', open: {} }));
    assert.ok(!BAD.exec(sheet), `the appraisal decision drew '${BAD.exec(sheet)?.[0]}'`);
    const offered = [...sheet.matchAll(/data-act="resolve" data-c="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(offered.sort(), ['hold', 'match', 'split']);
    S.resolve(G, offered[seed % 3]);
    assert.ok(d.pending?.kind !== 'appraisal', 'answering the appraisal left it pending');
    kinds.add('appraisal');
  }
  for (const k of ['inspection', 'issue', 'sloppy', 'walkoff', 'done', 'crisis', 'wholesale', 'offer', 'final', 'buyerInspection', 'fha', 'appraisal', 'news']) assert.ok(kinds.has(k), `no ${k} decision drawn`);
  assert.ok(drawn > 5000, `only ${drawn} drawings`);
});

test('the same drawing is the same HTML, and each drawing\'s ids are its own', async () => {
  const A = await import('../js/art.js');
  const G = S.newGame(31);
  const h = G.listings[0].house, lv = h.levels, up = Object.fromEntries(AREA_IDS.map(a => [a, 4]));
  const progress = { kitchen: 0.4, roof: 0.2, hvac: 0.5 };
  const draw = [
    () => A.exterior(h, lv, { phase: 'listed' }),
    () => A.cutaway(h, lv, { progress, furnish: 'empty' }),
    () => A.detail(h, lv, 'hvac', {}),
    () => A.detail(h, lv, 'roof', {}),
  ];
  for (const d of draw) {
    const one = d(), two = d();
    assert.equal(one, two, 'drawing the same thing twice gave different HTML');
    const ids = [...one.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length, 'an id is used twice in one drawing');
    for (const [, ref] of one.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(ref), `url(#${ref}) points at nothing`);
    assert.ok(!one.includes('@'), 'a placeholder id was left in the drawing');
  }
  const ids = s => [...s.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  const a = ids(A.exterior(h, lv)), b = ids(A.exterior(h, up));
  assert.ok(a.every(x => !b.includes(x)), 'two different drawings share an id');
});

// The box around a run of SVG shapes, in the drawing's units: rects, circles, ellipses, lines (half their stroke
// either side), polygons and paths made of M, L, Q and their relative forms.
function svgBox(svg) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x, y, pad = 0) => { b.x0 = Math.min(b.x0, x - pad); b.x1 = Math.max(b.x1, x + pad); b.y0 = Math.min(b.y0, y - pad); b.y1 = Math.max(b.y1, y + pad); };
  for (const [, tag, attrs] of svg.matchAll(/<(rect|circle|ellipse|line|polygon|path)\b([^>]*)\/?>/g)) {
    const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    const n = k => +a[k];
    if (tag === 'rect') { add(n('x'), n('y')); add(n('x') + n('width'), n('y') + n('height')); }
    else if (tag === 'circle') { add(n('cx'), n('cy'), n('r')); }
    else if (tag === 'ellipse') { add(n('cx') - n('rx'), n('cy') - n('ry')); add(n('cx') + n('rx'), n('cy') + n('ry')); }
    else if (tag === 'line') { const p = (+a['stroke-width'] || 1) / 2; add(n('x1'), n('y1'), p); add(n('x2'), n('y2'), p); }
    else if (tag === 'polygon') for (const pt of a.points.trim().split(/\s+/)) { const [x, y] = pt.split(',').map(Number); add(x, y); }
    else {
      const tok = a.d.match(/[MLQmlqZz]|-?[\d.]+/g);
      let i = 0, cmd = 'M', x = 0, y = 0;
      while (i < tok.length) {
        if (/[A-Za-z]/.test(tok[i])) cmd = tok[i++];
        if (/[Zz]/.test(cmd)) continue;
        const k = /[Qq]/.test(cmd) ? 4 : 2, v = tok.slice(i, i + k).map(Number); i += k;
        const rel = cmd === cmd.toLowerCase();
        if (k === 4) { add(rel ? x + v[0] : v[0], rel ? y + v[1] : v[1]); x = rel ? x + v[2] : v[2]; y = rel ? y + v[3] : v[3]; }
        else { x = rel ? x + v[0] : v[0]; y = rel ? y + v[1] : v[1]; }
        add(x, y);
      }
    }
  }
  return b;
}

// The basement's tap areas are slices of its width, and what's drawn for each system stays inside its own slice at
// every level, so tapping the burst pipe opens Plumbing, not Electrical. The cutaway's tap areas are those slices.
test('everything drawn in the basement sits in the slice you tap for it', async () => {
  const A = await import('../js/art.js');
  const S5 = A.BASEMENT_SLICES;
  assert.deepEqual(Object.keys(S5), ['hvac', 'plumbing', 'electric', 'foundation']);
  // The cutaway's basements (a colonial's, a Ridgeline one's, a ranch's beside its garage, a bungalow's beside its porch,
  // a cape's and a Ridgeline ranch's), and a system's sheet (400 by 200, drawn at two thirds and scaled up).
  for (const [w, hgt] of [[352, 72], [294, 72], [306, 72], [310, 72], [356, 72], [400 / 1.5, 200 / 1.5]]) {
    for (let n = 0; n <= 5; n++) {
      for (const mix of [n, 5 - n]) {
        const lv = Object.fromEntries(AREA_IDS.map(a => [a, a === 'foundation' || a === 'electric' ? mix : n]));
        const svg = A.basementParts(w, hgt, lv);
        const seen = new Set();
        for (const [, area, inner] of svg.matchAll(/<g data-in="(\w+)">(.*?)<\/g>/g)) {
          seen.add(area);
          const [lo, hi] = S5[area], b = svgBox(inner);
          assert.ok(b.x0 >= lo * w - 0.5 && b.x1 <= hi * w + 0.5, `${area} at level ${lv[area]} (w ${w}): drawn from ${b.x0.toFixed(1)} to ${b.x1.toFixed(1)}, outside its slice ${(lo * w).toFixed(1)}-${(hi * w).toFixed(1)}`);
        }
        if (n === 0 || n === 5) for (const a of Object.keys(S5)) assert.ok(seen.has(a), `nothing drawn for ${a} at level ${n} (w ${w})`);
      }
    }
  }
  // The cutaway's tap areas are the same slices, and a tappable cutaway is a group of buttons, not a picture.
  const G = S.newGame(31), h = G.listings[0].house;
  assert.match(A.cutaway(h, h.levels, { tappable: true }), /^<svg [^>]*role="group" aria-label="[^"]+"/);
  assert.match(A.cutaway(h, h.levels, {}), /^<svg [^>]*role="img"/);
  // Each style's basement, wherever its house stands in the frame.
  for (const [style, hood] of [['colonial', 'brookfield'], ['colonial', 'ridgeline'], ['ranch', 'maple'], ['ranch', 'ridgeline'], ['bungalow', 'railside'], ['cape', 'railside']]) {
    const hs = { ...h, style, hood, stories: style === 'colonial' ? 2 : style === 'cape' ? 1.5 : 1, features: [] };
    const cut = A.cutaway(hs, h.levels, { tappable: true }), b = cut.match(/<svg x="([\d.]+)" y="214" width="([\d.]+)" height="72"/);
    assert.ok(b, `${style} in ${hood}: no basement`);
    const base = [+b[1], +b[2]];
    for (const [area, [lo, hi]] of Object.entries(S5)) {
      const m = cut.match(new RegExp(`data-area="${area}"[^>]*>(?:<title>[^<]*</title>)<rect x="([\\d.]+)" y="[\\d.]+" width="([\\d.]+)"`));
      assert.ok(m, `no tap area for ${area}`);
      assert.ok(Math.abs(+m[1] - (base[0] + lo * base[1])) < 0.11 && Math.abs(+m[2] - (hi - lo) * base[1]) < 0.11, `${style} in ${hood}: ${area}'s tap area is ${m[1]}+${m[2]}, not its slice`);
    }
  }
});

// An area's sheet draws its subject big enough to see: a room at the scale of the cutaway's rooms (its fixtures are
// sized for them), the floor taking the lower third on the Floors sheet, the roof filling a 2.2:1 frame, and a
// system named as the game names it.
test('area sheets frame their subject: rooms to scale, a big floor, the roof filling its frame', async () => {
  const A = await import('../js/art.js');
  const lv = Object.fromEntries(AREA_IDS.map(a => [a, 2]));
  for (const [style, stories] of Object.entries({ ranch: 1, colonial: 2, bungalow: 1, cape: 1.5 })) {
    const h = { id: 3, style, stories, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
    const [, y, w, hh] = A.roofBox(h).split(' ').map(Number);
    assert.ok(Math.abs(w / hh - 2.2) < 0.01, `${style}: the roof's frame is ${w} by ${hh}`);
    const roof = A.exterior(h, lv).match(/<clipPath id="[^"]+"><polygon points="([^"]+)"\/>/)[1].split(' ').map(p => +p.split(',')[1]);
    const top = Math.min(...roof), eave = Math.max(...roof);
    assert.ok(top > y && eave < y + hh, `${style}: the roof runs out of its frame`);
    assert.ok((eave - top) / hh > 0.6, `${style}: the roof is only ${Math.round(100 * (eave - top) / hh)}% of its frame's height`);
    for (const a of ['kitchen', 'baths', 'floors', 'paint']) assert.match(A.detail(h, lv, a), /^<svg viewBox="0 0 360 220"[^>]*><svg width="360" height="220" viewBox="0 0 180 110">/, `${a} isn't drawn at the cutaway's scale`);
    const floor = A.detail(h, lv, 'floors').match(/<rect x="0" y="([\d.]+)" width="180" height="([\d.]+)" fill="#b8a58a"/);
    assert.ok(floor && Math.abs(+floor[2] / 110 - 0.34) < 0.01, 'the Floors sheet\'s floor isn\'t the lower third');
    for (const a of ['hvac', 'plumbing', 'electric', 'foundation']) assert.match(A.detail(h, lv, a), new RegExp(`^<svg [^>]*aria-label="${AREAS[a].name.replace('&', '&amp;')}"`));
  }
});

// Small drawing defects: the yard sign stood in a ranch's driveway and on the right-hand tree, too small to read; the
// cape's house number sat on the gutter; a narrow bath's mirrors overlapped and its tub spout ran through the toilet;
// stone floors and efflorescence were drawn as long diagonals that read as cracks.
test('the sign, the house number, a narrow bath, stone and efflorescence are drawn where and how they should be', async () => {
  const A = await import('../js/art.js');
  const lv = n => Object.fromEntries(AREA_IDS.map(a => [a, n]));
  const house = (style, tree) => ({ id: 3, style, stories: style === 'colonial' ? 2 : style === 'cape' ? 1.5 : 1, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree } });
  for (const style of ['ranch', 'colonial', 'bungalow', 'cape']) for (const tree of [0, 1]) for (const phase of ['listed', 'contract', 'sold']) {
    const svg = A.exterior(house(style, tree), lv(4), { phase });
    const cx = +svg.match(/<text x="([\d.]+)" y="[\d.]+" font-size="([\d.]+)"[^>]*>FOR SALE</)[1], board = [cx - 24, cx + 24];
    const tx = tree % 2 ? 30 : 372;
    assert.ok(board[1] < tx - 30 || board[0] > tx + 30, `${style}, tree at ${tx}: the sign (${board}) is on the tree`);
    if (style === 'ranch') assert.ok(board[1] < 148, `ranch: the sign (${board}) isn't left of the walk, clear of the driveway`);
    assert.ok(+svg.match(/font-size="([\d.]+)"[^>]*>FOR SALE</)[1] >= 8, 'FOR SALE is too small to read');
    if (phase !== 'listed') assert.ok(+svg.match(/font-size="([\d.]+)"[^>]*>(?:PENDING|SOLD)</)[1] >= 8, 'the rider is too small to read');
  }
  // The cape's number plate below its eave (the eave is at 139, its gutter just under).
  const cape = A.exterior(house('cape', 1), lv(4));
  assert.ok(+cape.match(/<rect x="[\d.]+" y="([\d.]+)" width="12" height="6" fill="#2b2b2b"/)[1] > 145, 'the cape\'s house number sits on the gutter');
  // A one-story bath at its best, in the narrowest there is (62 units, a ranch's beside its garage and a bungalow's beside
  // its porch): two mirrors side by side inside the room, the spout clear of the toilet.
  for (const [style, x] of [['ranch', 204], ['bungalow', 248]]) {
    const cut = A.cutaway(house(style, 1), lv(5), {}), bath = cut.match(new RegExp(`<svg x="${x}" y="100" width="62" height="104"[^>]*>(.*?)</svg>`))[1];
    const mirrors = [...bath.matchAll(/<ellipse cx="([\d.]+)" cy="[\d.]+" rx="([\d.]+)" ry="[\d.]+" fill="#cfe0e6"/g)].map(m => [+m[1] - +m[2], +m[1] + +m[2]]);
    assert.equal(mirrors.length, 2);
    assert.ok(mirrors[0][1] <= mirrors[1][0] && mirrors[1][1] <= 62, `${style}: the mirrors overlap or run out of the room: ${JSON.stringify(mirrors)}`);
    const spout = +bath.match(/<path d="M([\d.]+) [\d.]+ l0 [^"]*" fill="none" stroke="#c8a24a"/)[1];
    assert.ok(spout <= 62 * 0.47 - 6 - 2, `${style}: the spout at ${spout} runs into the toilet`);
  }
  // Stone veins short and sideways; efflorescence short drips.
  const veins = [...A.detail(house('ranch', 1), lv(5), 'kitchen').matchAll(/<line x1="([\d.]+)" y1="[\d.]+" x2="(-?[\d.]+)" y2="[\d.]+" stroke="#cbc6bc"/g)].map(m => Math.abs(+m[2] - +m[1]));
  assert.ok(veins.length > 20 && veins.every(d => d >= 5.9 && d <= 14.1), `veins: ${veins.length}, ${Math.min(...veins)}-${Math.max(...veins)} sideways`);
  const drips = [...A.basementParts(352, 72, lv(1)).matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)" stroke="#efede4"/g)];
  assert.ok(drips.length >= 5 && drips.every(m => Math.abs(m[3] - m[1]) <= 2 && m[4] - m[2] <= 16.1), 'efflorescence isn\'t short drips');
});

// While the job runs, a part being worked on is hatched with its bar; one planned but not started gets a dashed
// outline and an empty bar instead (it used to be hatched from day one). Outside, the roof's and the yard's work show a
// bar or a check on the roof's face and on the lawn, and a ladder leans on the eave while the roof is being done.
test('job progress: hatched only while worked on, and shown outside too', async () => {
  const A = await import('../js/art.js');
  const lv = Object.fromEntries(AREA_IDS.map(a => [a, 2]));
  const h = { id: 3, style: 'colonial', stories: 2, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
  const hatches = svg => (svg.match(/fill="url\(#hatch/g) || []).length, dashed = svg => (svg.match(/stroke-dasharray="4 3"/g) || []).length;
  assert.equal(hatches(A.cutaway(h, lv, { progress: { kitchen: 0, baths: 0 } })), 0, 'a part not started is hatched');
  assert.equal(dashed(A.cutaway(h, lv, { progress: { kitchen: 0, baths: 0 } })), 2);
  assert.equal(hatches(A.cutaway(h, lv, { progress: { kitchen: 0.5, baths: 0 } })), 1);
  for (const style of ['ranch', 'colonial', 'bungalow', 'cape']) {
    const hs = { ...h, style, stories: style === 'colonial' ? 2 : 1 };
    const roof = A.exterior(hs, lv).match(/<clipPath id="[^"]+"><polygon points="([^"]+)"\/>/)[1].split(' ').map(p => p.split(',').map(Number));
    const inTri = ([a, b, c], [x, y]) => { const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const d = [s(a, b, [x, y]), s(b, c, [x, y]), s(c, a, [x, y])]; return d.every(v => v >= 0) || d.every(v => v <= 0); };
    const working = A.exterior(hs, lv, { phase: 'reno', progress: { roof: 0.4, curb: 0.5 } });
    const bars = [...working.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="40" height="5" fill="#3d352d"/g)].map(m => [+m[1], +m[2]]);
    assert.equal(bars.length, 2, `${style}: no bars outside`);
    assert.ok([[0, 0], [40, 0], [0, 5], [40, 5]].every(([dx, dy]) => inTri(roof, [bars[0][0] + dx, bars[0][1] + dy])), `${style}: the roof's bar isn't on the roof`);
    assert.ok(bars[1][1] > 198 && bars[1][1] + 5 < 232, `${style}: the yard's bar isn't on the lawn`);
    assert.ok(working.includes('stroke="#9aa1a7"'), `${style}: no ladder while the roof is being done`);
    const done = A.exterior(hs, lv, { phase: 'reno', progress: { roof: 1, curb: 0 } });
    assert.ok(!done.includes('stroke="#9aa1a7"') && /<circle cx="[\d.]+" cy="[\d.]+" r="6" fill="#2e7d4f"/.test(done), `${style}: a finished roof has a ladder, or no check`);
  }
  // The job screen's Outside tab shows it.
  const G = S.newGame(7);
  const l = G.listings.find(x => S.offerTerms(G, x, x.asking, 'cash', 'none').ok) || G.listings[0];
  G.cash = 2e6;
  l.draft = { plan: Object.fromEntries(AREA_IDS.map(a => [a, ['roof', 'curb', 'kitchen'].includes(a) ? 2 : 0])), contractor: 'gc' };
  const r = S.makeOffer(G, l.id, Math.round(l.asking * 1.2 / 500) * 500, 'cash', 'none');
  if (r.status === 'countered') S.takeCounter(G, l.id);
  for (let i = 0; i < 20 && G.deal.phase !== 'plan'; i++) { if (G.deal.pending) S.resolve(G, 'ok'); else S.tick(G); }
  G.deal.plan = l.draft.plan; S.startWork(G);
  const out = V.deal(G, { screen: 'deal', tab: 'outside', open: {} }).map(p => p[1]).join('');
  assert.equal((out.match(/width="40" height="5" fill="#3d352d"/g) || []).length, 2, 'the job\'s Outside tab shows no progress');
});

// Town, listing and record copy: facts that don't break mid-phrase, '1 day', the run you're playing 'still going', the
// record's rows in one format with a broke-even count, descriptions that don't repeat their chip's word, and a
// motivated seller's remark that doesn't claim price cuts the listing never had.
test('town, listing and record copy reads cleanly', async () => {
  const D = await import('../js/data.js');
  const G = S.newGame(7);
  const hid = G.listings[0].house.hood;
  G.comps[hid][0].days = 1;
  const town = V.town(G, { screen: 'town', hood: hid, open: {} }).map(p => p[1]).join('');
  assert.ok(town.includes('1 day</small>'), 'a one-day sale says days');
  assert.ok(!/\b1 days\b|1 days/.test(town), '1 days');
  assert.ok(town.includes(' sq ft') && /tops out near \$/.test(town), 'facts can break mid-phrase');
  // Until the first sale the market card is its own tile alone; after it, rates and prices since you started, each label
  // short enough for two lines on a phone.
  assert.ok(town.includes('<div class="market one">') && !town.includes('Mortgage rates') && !town.includes('<small>Prices'), 'rates and prices on the listings before the first sale');
  const sold = V.town({ ...G, flips: [{ address: '1 Test St', hood: hid, weeks: 20, profit: 1000, sold: 100000 }] }, { screen: 'town', open: {} }).map(p => p[1]).join('');
  assert.ok(!/<small>Prices since/.test(sold) && /<small>Prices<\/small>/.test(sold) && sold.includes('<small>Mortgage rates</small>'), 'the market label still runs to three lines on a phone');
  // The run being played, after a win, is still going; a finished one ended.
  G.flips = Array(3).fill({ address: '1 Test St', hood: 'maple', weeks: 20, profit: 90000, how: 'sold' }); G.week = 250; G.cash = 1178833; G.won = { week: 250, flips: 3, cash: 1178833 };
  const runs = S.recordRun([], G, 'won', 1);
  assert.ok(V.title(G, {}, runs)[0][1].includes('<li class="opens"><button data-act="go" data-to="record"><span><b>Made $1M</b> · 3 flips · 4.8 yrs · still going</span>'), 'the live run says it ended, or doesn\'t open its record');
  assert.ok(V.title(null, {}, runs)[0][1].includes('ended with $1.18M'));
  // The record: thousands for every row, and a broke-even count beside made and lost.
  G.flips = [-4518, 25123, 1000, -152228].map(profit => ({ address: '1 Test St', hood: 'maple', weeks: 20, profit, how: 'sold' }));
  const rec = V.record(G)[0][1];
  for (const t of ['−$4.5K', '+$25K', '+$1.0K', '−$152K']) assert.ok(rec.includes(`>${t}</em>`), `the record doesn't show ${t}`);
  assert.ok(rec.includes('<small>Made money</small><b>1</b>') && rec.includes('<small>Broke even</small><b>1</b>') && rec.includes('<small>Lost money</small><b>2</b>'), 'no broke-even count');
  // A description never starts with its chip's word ('Old Old block walls').
  for (const a of AREA_IDS) for (let l = 0; l <= 5; l++) assert.ok(!D.LOOKS[a][l].toLowerCase().startsWith(D.levelName(a, l).toLowerCase() + ' '), `${a} ${l}: '${D.levelName(a, l)}' then '${D.LOOKS[a][l]}'`);
  assert.ok(Object.values(D.REMARKS).flat().every(r => !/reduc|cut/i.test(r.t)), 'a remark claims a price cut the listing may not have had');
  assert.match(D.HOODS.railside.blurb, /hide expensive problems/);
});

// The ledger stamped FLIPPED in green on any profit over $2,000: $2,163 on a $162,500 sale got the same stamp as
// $162,352. A profit over $2,000 but under 5% of the sale price (the ledger's own thin margin) gets an amber THIN stamp
// and an amber profit, on the ledger and its row in the record, and still counts as making money. A ledger saved
// before Thin was kept (verdict 'Flipped') reads the same way, from its numbers.
test('a thin win gets an amber Thin stamp, and still counts as making money', () => {
  const G = playRun(3 * 7919, { maxWeeks: 200 });
  const base = G.flips.find(f => f.how === 'sold');
  assert.ok(base, 'no flip to work with');
  const sum = (profit, sold, verdict) => ({ ...base, profit, sold, verdict, roi: profit / base.invested, endCash: 200000 });
  const head = s => V.ledger(G, { tab: 'inside' }, s, false).map(p => p[1]).join('');
  const thin = sum(2163, 162500, 'Flipped');
  assert.equal(S.verdictOf(thin), 'Thin');
  let html = head(thin);
  assert.match(html, /<div class="verdict thin"><span class="stamp">Thin<\/span><b>\$2,163<\/b>/);
  assert.match(html, /<li class="total"><div><span>Profit<\/span><b class="thin">\$2,163<\/b>/);
  html = head(sum(16000, 162500, 'Flipped'));
  assert.match(html, /<div class="verdict up"><span class="stamp">Flipped<\/span>/);
  assert.match(head(sum(1500, 162500, 'Broke even')), /<div class="verdict "><span class="stamp">Broke even<\/span>/);
  assert.match(head(sum(-9000, 162500, 'Flopped')), /<div class="verdict down"><span class="stamp">Flopped<\/span>/);
  // At the line: 5% of the sale is no longer thin; $2,000 or less is breaking even, not thin.
  assert.equal(S.verdictOf({ profit: 8125, sold: 162500 }), 'Flipped');
  assert.equal(S.verdictOf({ profit: 8124, sold: 162500 }), 'Thin');
  assert.equal(S.verdictOf({ profit: 2000, sold: 162500 }), 'Broke even');
  // The record: amber for the thin one, and it's one of the flips that made money.
  G.flips = [thin, sum(40000, 300000, 'Flipped'), sum(-5000, 100000, 'Flopped')];
  const rec = V.record(G)[0][1];
  assert.ok(rec.includes('<em class="thin">+$2.2K</em>') && rec.includes('<em class="up">+$40K</em>') && rec.includes('<em class="down">−$5.0K</em>'), 'the record\'s rows aren\'t coloured by verdict');
  assert.ok(rec.includes('<small>Made money</small><b>2</b>'), 'a thin win doesn\'t count as making money');
  // A ledger made now keeps the verdict it was given.
  for (let s = 1; s <= 12; s++) for (const f of playRun(s * 7919, { style: 'casual', maxWeeks: 300 }).flips) assert.equal(f.verdict, S.verdictOf(f), `${f.address}: ${f.verdict}`);
});

// Listings drew from 14 remarks, so three town screens in four showed two houses saying the same thing, and none of
// them described the house. Remarks are written for kinds of houses and neighborhoods now, and none is said twice on
// the board: over long careers every month's board says six different things, and every remark is one written for
// its kind of listing that fits its house. An older save's board, with lines repeated, deals new ones that repeat none.
test('listings say things written for their house, and never the same thing twice on the board', async () => {
  const D = await import('../js/data.js');
  for (const k of ['motivated', 'normal', 'hot']) assert.ok(D.REMARKS[k].filter(r => !r.when).length >= 8, `${k}: fewer than eight remarks fit any house, so a full board could repeat one`);
  const all = Object.values(D.REMARKS).flat().map(r => r.t);
  assert.equal(new Set(all).size, all.length, 'two kinds of listing share a remark');
  // (A hot listing still for sale a month later is an ordinary one that says it's still for sale.)
  const fits = l => [l.kind, 'normal', ...(l.kind === 'normal' ? ['cooled'] : [])].some(k => D.REMARKS[k].some(r => (!r.when || r.when(l.house)) && M.remarkText(r.t, l.house) === l.remark));
  let boards = 0, specific = 0, n = 0;
  for (let s = 1; s <= 6; s++) {
    playRun(s * 7919, { style: 'casual', maxWeeks: 624, keepGoing: true, stop: G => {
      if (G.week % 4 || G.lastBoard === G.week) return false;
      G.lastBoard = G.week; boards++;
      const said = G.listings.map(l => l.remark);
      assert.equal(new Set(said).size, said.length, `seed ${s}, week ${G.week}: ${said.join(' | ')}`);
      for (const l of G.listings) {
        assert.ok(fits(l), `${l.house.address} (${l.kind}, ${l.house.kind} ${l.house.style} in ${l.house.hood}): '${l.remark}' isn't written for it`);
        assert.ok(!/[{}]/.test(l.remark) && /^[A-Z0-9]/.test(l.remark), l.remark);
        // It doesn't just repeat the card's line of facts above it ('Cape Cod, 1945', '3 bd', the year).
        const h = l.house;
        assert.ok(!l.remark.includes(`, ${h.year}.`) && !new RegExp(`^(Built in ${h.year}\\.|${h.beds} bedrooms)`).test(l.remark), `'${l.remark}' repeats the facts line`);
        n++; if (D.REMARKS[l.kind].some(r => r.when && r.when(l.house) && M.remarkText(r.t, l.house) === l.remark)) specific++;
      }
      return false;
    } });
  }
  assert.ok(boards > 800, `only ${boards} boards`);
  assert.ok(specific > 0.4 * n, `only ${specific} of ${n} listings say something written for their kind of house`);
  // A save from before, with a line said twice: the new listings repeat neither.
  const G = S.newGame(5);
  for (const l of G.listings) { l.kind = 'hot'; l.remark = 'Won\'t last.'; }
  G.listings.length = 2;
  S.waitMonth(G);
  const fresh = G.listings.filter(l => l.week === G.week);
  assert.ok(fresh.length >= 3, 'no new listings');
  for (const l of fresh) assert.notEqual(l.remark, 'Won\'t last.');
  assert.equal(new Set(fresh.map(l => l.remark)).size, fresh.length);
});

// A hot listing still for sale a month later said 'Won't last.' and took only one sealed offer over asking, however
// long it sat. When the month turns it's an ordinary listing now: no Hot tag, priced as an ordinary listing's seller
// would price it (a cut, marked like any other; left at its hot price, a player who offered near asking overpaid), a
// seller who takes an offer near asking, and a remark that says it's still for sale.
test('a hot listing that lasts a month turns into an ordinary one', async () => {
  const D = await import('../js/data.js');
  let found = 0, cut = 0;
  for (let seed = 1; seed <= 200 && found < 5; seed++) {
    const G = S.newGame(seed), hot = G.listings.filter(l => l.kind === 'hot'), was = new Map(hot.map(l => [l, l.asking]));
    if (!hot.length) continue;
    S.waitMonth(G);
    for (const l of hot.filter(x => G.listings.includes(x))) {
      assert.equal(l.kind, 'normal');
      // Priced like an ordinary listing: at most what it asked, and where it came down, a cut said like any other.
      assert.ok(l.asking <= was.get(l), `it went up from ${was.get(l)} to ${l.asking}`);
      if (l.asking < was.get(l)) {
        cut++;
        assert.deepEqual(l.cut, { amount: was.get(l) - l.asking, week: G.week });
        assert.ok(l.reduced);
      }
      const plan = M.bestPlan(l.house, l.house.levels, G.market), arv = M.value(l.house, M.levelsAfter(l.house.levels, plan), G.market, { hidden: false });
      const asIs = M.value(l.house, l.house.levels, G.market, { hidden: false }), work = M.planCost(l.house, l.house.levels, plan);
      assert.ok(l.asking <= Math.max(0.33 * arv, 0.82 * arv - work, 0.96 * asIs) + 1000, `${l.asking} is over what an ordinary seller would ask`);
      assert.ok(l.reserve <= l.asking, `the seller still wants ${Math.round(l.reserve / l.asking * 100)}% of asking`);
      assert.ok(D.REMARKS.cooled.concat(D.REMARKS.normal).some(r => M.remarkText(r.t, l.house) === l.remark) && !D.REMARKS.hot.some(r => M.remarkText(r.t, l.house) === l.remark), l.remark);
      const card = V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').match(new RegExp(`data-id="${l.id}"[\\s\\S]*?</button>`))[0];
      assert.ok(!card.includes('tag hot'), 'it still has a Hot tag');
      // Asking now buys it (or draws a counter), where a sealed offer at asking would have lost it.
      G.cash = 5e6;
      const r = S.makeOffer(G, l.id, l.asking, 'cash', 'general');
      assert.ok(['accepted', 'countered'].includes(r.status), r.text);
      found++;
      break;
    }
  }
  assert.ok(found >= 5, `only ${found} hot listings lasted a month`);
  assert.ok(cut >= 3, `only ${cut} of them came down to an ordinary price`);
});

// Street addresses repeated for different houses about 15 times in a twelve-year run. The run keeps every address
// it has dealt, and no house for sale gets one already used, or a recent sale's in the comps. A save from before
// starts from the houses it knows, and a street that runs out of numbers goes on to higher ones.
test('no address is used twice in a run', () => {
  for (let s = 1; s <= 6; s++) {
    const byAddress = new Map();
    const G = playRun(s * 7919, { style: 'casual', maxWeeks: 624, keepGoing: true, stop: g => {
      for (const l of g.listings) {
        const was = byAddress.get(l.house.address);
        assert.ok(was == null || was === l.id, `seed ${s}, week ${g.week}: ${l.house.address} dealt to two houses`);
        byAddress.set(l.house.address, l.id);
        for (const c of g.comps[l.house.hood]) assert.notEqual(c.address, l.house.address, `seed ${s}, week ${g.week}: a comp has ${l.house.address}'s address`);
      }
      return false;
    } });
    assert.ok(byAddress.size > 150, `seed ${s}: only ${byAddress.size} houses dealt`);
    assert.equal(new Set(G.addresses).size, G.addresses.length, 'the run kept an address twice');
    for (const a of byAddress.keys()) assert.ok(G.addresses.includes(a), `${a} wasn't kept`);
  }
  // A save from before the addresses were kept starts from the houses it knows: for sale, yours, your rentals, your
  // flips and the ones that got away, and the month's new houses get none of them.
  const G = S.newGame(9);
  delete G.addresses;
  G.flips = [{ address: '12 Depot St', hood: 'railside', profit: 1000 }];
  G.passed = [{ w: 0, address: '40 Maple Dr', text: '' }];
  const was = G.listings.map(l => l.house.address);
  S.waitMonth(G);
  for (const a of ['12 Depot St', '40 Maple Dr', ...was]) assert.ok(G.addresses.includes(a), `${a} isn't kept`);
  for (const l of G.listings.filter(x => x.week === G.week)) assert.ok(!['12 Depot St', '40 Maple Dr', ...was].includes(l.house.address), `${l.house.address} dealt again`);
  // A street that has run out of its usual numbers goes on to higher ones.
  const busy = [];
  for (const st of HOODS.railside.streets) for (let n = 2; n <= 98; n++) busy.push(`${n} ${st}`);
  const full = new Set(busy);
  const h = M.makeHouse(new M.Rng(5), 'railside', 1, null, a => full.has(a));
  assert.ok(!full.has(h.address) && /^\d+ /.test(h.address) && +h.address.split(' ')[0] > 98, h.address);
});

test('a second lowball is turned down again, and the seller can still be asked', () => {
  const G = lifted(S.newGame(5));
  const l = G.listings.find(x => x.kind !== 'hot' && S.offerTerms(G, x, Math.round(x.asking * 0.5 / 500) * 500, 'hard', 'general').ok);
  const low = Math.round(l.asking * 0.5 / 500) * 500;
  assert.equal(S.makeOffer(G, l.id, low, 'hard', 'general').text, `The seller turned down ${S.money(low)} flat.`);
  assert.equal(S.makeOffer(G, l.id, low, 'hard', 'general').text, `The seller turned down ${S.money(low)} again. Every lowball makes them firmer.`);
  assert.equal(S.makeOffer(G, l.id, low + 1000, 'hard', 'general').text, `The seller turned down ${S.money(low + 1000)} too. Every lowball makes them firmer.`);
  const r = S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'general');
  assert.ok(['accepted', 'countered'].includes(r.status), `a fair offer after two lowballs was ${r.status}`);
});

// A lowball left no trace, though each one quietly makes the seller firmer. A listing keeps the last offer you made and
// what came of it, and its card (in the remark's place), its page and the offer sheet say it: 'You offered $74,000
// (70% of asking) in Mar 2027. Turned down.' A counter says whether it still stands. Saved and opened, it's still there.
test('a listing remembers the offer you made', () => {
  const G = S.newGame(5);
  const l = G.listings.find(x => x.kind !== 'hot' && S.offerTerms(G, x, Math.round(x.asking * 0.6 / 500) * 500, 'hard', 'general').ok);
  const low = Math.round(l.asking * 0.6 / 500) * 500, pct = Math.round(100 * low / l.asking);
  const card = () => V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').match(new RegExp(`data-id="${l.id}"[\\s\\S]*?</button>`))[0];
  const page = () => V.listing(G, { listing: l.id, tab: 'inside', open: {} }).map(p => p[1]).join('');
  const sheet = (result = null) => V.sheetHTML(V.offerSheet(G, { listing: l.id, offer: { amount: l.asking, financing: 'hard', inspection: 'general', result } }));
  assert.ok(card().includes(`<i>${l.remark}</i>`) && !page().includes('You offered') && !sheet().includes('You offered'));
  S.makeOffer(G, l.id, low, 'hard', 'general');
  const said = `You offered ${S.money(low)} (${pct}% of asking) in Mar 2027. Turned down.`;
  assert.deepEqual(l.offered, { amount: low, week: 0, pct, status: 'rejected' });
  // (The card says it short, so it stays quick to scan: the share of asking and the month are on the listing.)
  assert.ok(card().includes(`on market · <i>You offered ${S.money(low)}. Turned down.</i>`), 'the card doesn\'t say what you offered, short');
  assert.ok(page().includes(`<p class="small offered">${said}</p>`), 'the listing doesn\'t say what you offered');
  assert.ok(sheet().includes(`<p class="small offered">${said}</p>`), 'the offer sheet doesn\'t say what you offered');
  // Not over the answer it just gave, which says the number itself.
  assert.ok(!sheet({ status: 'rejected', text: 'x' }).includes('You offered'));
  S.makeOffer(G, l.id, low, 'hard', 'general');
  assert.ok(page().includes(`You offered ${S.money(low)} (${pct}% of asking) in Mar 2027. Turned down again.</p>`));
  assert.ok(card().includes(`<i>You offered ${S.money(low)}. Turned down again.</i>`));
  // Saved and opened again, it's still there.
  const L = S.loadSave(JSON.stringify(G));
  assert.deepEqual(L.listings.find(x => x.id === l.id).offered, l.offered);
  // A counter: while it stands, then walked away from, then lapsed with the month.
  for (let seed = 1; seed <= 300; seed++) {
    const H = S.newGame(seed);
    for (const x of H.listings.filter(y => y.kind !== 'hot')) for (const k of [0.9, 0.92, 0.94, 0.96]) {
      const amount = Math.round(x.asking * k / 500) * 500;
      if (!S.offerTerms(H, x, amount, 'hard', 'general').ok) continue;
      const r = S.makeOffer(JSON.parse(JSON.stringify(H)), x.id, amount, 'hard', 'general');
      if (r.status !== 'countered') continue;
      const p = () => V.listing(H, { listing: x.id, tab: 'inside', open: {} }).map(q => q[1]).join('');
      const head = `You offered ${S.money(amount)} (${Math.round(100 * amount / x.asking)}% of asking) in Mar 2027. The seller countered at ${S.money(r.amount)}`;
      const J = JSON.parse(JSON.stringify(H));
      // (The card says it short: 'You offered $80,000. Countered at $84,000.')
      const cardOf = K => V.town(K, { screen: 'town', open: {} }).map(q => q[1]).join('').match(new RegExp(`data-id="${x.id}"[\\s\\S]*?</button>`))?.[0] || '';
      const short = `<i>You offered ${S.money(amount)}. Countered at ${S.money(r.amount)}`;
      S.makeOffer(H, x.id, amount, 'hard', 'general');
      assert.ok(p().includes(`${head}.</p>`) && !p().includes('class="countered"'), 'a standing counter isn\'t said once');
      assert.ok(cardOf(H).includes(`${short}.</i>`), 'the card doesn\'t say the standing counter, short');
      S.walkCounter(H, x.id);
      assert.ok(p().includes(`${head}, and you walked away.</p>`) && cardOf(H).includes(`${short}; you walked away.</i>`));
      S.makeOffer(J, x.id, amount, 'hard', 'general');
      J.cash = 5e6; S.waitMonth(J);
      const y = J.listings.find(z => z.id === x.id);
      if (y) assert.ok(V.listing(J, { listing: x.id, tab: 'inside', open: {} }).map(q => q[1]).join('').includes(`${head}, which lapsed when the month turned.</p>`) && cardOf(J).includes(`${short}, since lapsed.</i>`));
      return;
    }
  }
  assert.fail('no listing found that counters');
});

// A seller whose reserve has crept over the asking price (lowballs firm it up; a price cut drops the reserve less than
// the asking) caps the counter at the asking price, which can be under the offer: then it takes the offer instead.
test('a seller never counters below the offer it was sent', () => {
  const G = lifted(S.newGame(5));
  G.cash = 2e6;
  const l = G.listings.find(x => x.kind !== 'hot');
  l.reserve = l.asking * 1.03;
  const amount = l.asking + 400;
  const r = S.makeOffer(JSON.parse(JSON.stringify(G)), l.id, amount, 'hard', 'general');
  assert.ok(!(r.status === 'countered' && r.amount <= amount), `offered ${amount}, countered at ${r.amount} (asking ${l.asking})`);
  assert.equal(r.status, 'accepted');
  // And across a year of ordinary listings, offered at the offer sheet's Asking chip (the asking, to the $500).
  let checked = 0;
  for (let s = 0; s < 20; s++) {
    const g = lifted(S.newGame(70000 + s));
    g.cash = 2e6;
    for (let m = 0; m < 12; m++) {
      S.waitMonth(g);
      for (const x of g.listings) {
        if (x.kind === 'hot') continue;
        const amt = Math.round(x.asking / 500) * 500, res = S.makeOffer(JSON.parse(JSON.stringify(g)), x.id, amt, 'hard', 'general');
        assert.ok(!(res.status === 'countered' && res.amount <= amt), `seed ${70000 + s}: offered ${amt}, countered at ${res.amount} (asking ${x.asking})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000, `only ${checked} offers`);
});

// After a hard-money offer under the lender's limit, the seller's counter is the limit when the seller would take it;
// otherwise the counter says it's over what the lender will lend, and taking it pays cash.
test('a seller doesn\'t counter a hard-money offer over the lender\'s limit without saying it\'s cash only', () => {
  const setup = reserve => {
    const G = S.newGame(5, { mode: 'standard' });
    G.cash = 400000;
    const l = G.listings.find(x => x.kind !== 'hot');
    Object.assign(l, { asking: 240000, reserve, lowballs: 0 });
    return { G, l };
  };
  // The seller would take $225,000: the counter is the limit, and it's taken with hard money.
  let { G, l } = setup(224500);
  assert.equal(S.lenderLimit(G).cap, 225000);
  let r = S.makeOffer(G, l.id, 224000, 'hard', 'general');
  assert.deepEqual([r.status, r.amount, r.text], ['countered', 225000, 'The seller countered at $225,000.']);
  assert.equal(S.takeCounter(G, l.id).status, 'accepted');
  assert.deepEqual([G.deal.price, G.deal.financing], [225000, 'hard']);
  // The seller wants more than the limit: the counter says so, and taking it pays cash.
  ({ G, l } = setup(228000));
  r = S.makeOffer(G, l.id, 224000, 'hard', 'general');
  assert.deepEqual([r.status, r.amount, r.text], ['countered', 232000, 'Countered at $232,000: over your lender\'s $225,000 limit, so cash only.']);
  const ui = { listing: l.id, offer: { amount: 232000, financing: 'hard', inspection: 'general', result: r } };
  let sheet = V.sheetHTML(V.offerSheet(G, ui));
  assert.ok(sheet.includes('Take it at $232,000 in cash') && !/data-act="take-counter" disabled/.test(sheet), 'the counter\'s button doesn\'t say cash');
  assert.ok(V.listing(G, { listing: l.id, tab: 'outside' }).map(p => p[1]).join('').includes('The seller countered at $232,000: over your lender\'s $225,000 limit, so cash only.'), 'the listing doesn\'t say the counter is cash only');
  // Short of the cash, the button is off and says what cash takes.
  const short = JSON.parse(JSON.stringify(G));
  short.cash = 150000;
  sheet = V.sheetHTML(V.offerSheet(short, { ...ui, listing: l.id }));
  assert.ok(/data-act="take-counter" disabled/.test(sheet) && /Paying cash takes \$[\d,]+ at closing, and you have \$150,000\./.test(sheet), 'short of cash, the counter can still be taken');
  assert.equal(S.takeCounter(G, l.id).status, 'accepted');
  assert.deepEqual([G.deal.price, G.deal.financing], [232000, 'cash']);
  // Across many first offers on As-Is and Hard, at the offer sheet's chips with hard money: no counter over the limit
  // that doesn't say cash only.
  let counters = 0;
  for (const mode of ['standard', 'hard']) {
    for (let s = 0; s < 150; s++) {
      const g = S.newGame(90000 + s, { mode });
      g.cash = 400000;
      for (const x of g.listings.filter(y => y.kind !== 'hot')) {
        for (const k of [0.85, 0.9, 0.95]) {
          const amt = Math.round(x.asking * k / 500) * 500;
          if (!S.offerTerms(g, x, amt, 'hard', 'general').ok) continue;
          const t = JSON.parse(JSON.stringify(g)), res = S.makeOffer(t, x.id, amt, 'hard', 'general');
          if (res.status !== 'countered') continue;
          counters++;
          const c = t.listings.find(y => y.id === x.id).counter;
          assert.ok(S.lends(t, res.amount) ? c.financing === 'hard' : c.financing === 'cash' && /so cash only\.$/.test(res.text), `seed ${90000 + s}: countered ${res.amount} over the limit with ${c.financing}`);
        }
      }
    }
  }
  assert.ok(counters > 50, `only ${counters} counters`);
});

// A seller's counter is an answer to give now, not an option to hold: it stands while the month lasts (the listing
// says so), and lapses when the month turns, whether you waited it out or were busy with another house.
test('a seller\'s counter lapses when the month turns', () => {
  let lapsed = 0;
  for (let seed = 1; seed < 400 && lapsed < 4; seed++) {
    const G = S.newGame(seed);
    const counters = (x, amount) => S.offerTerms(G, x, amount, 'hard', 'general').ok && S.makeOffer(JSON.parse(JSON.stringify(G)), x.id, amount, 'hard', 'general').status === 'countered';
    const tries = G.listings.filter(x => x.kind !== 'hot').flatMap(x => [0.9, 0.92, 0.94, 0.96].map(k => [x, Math.round(x.asking * k / 500) * 500]));
    const [l, amount] = tries.find(([x, a]) => counters(x, a)) || [];
    if (!l) continue;
    assert.equal(S.makeOffer(G, l.id, amount, 'hard', 'general').status, 'countered');
    // (Standing, it says the seller countered; lapsed, the listing remembers the counter and says it lapsed.)
    const page = () => V.listing(G, { listing: l.id, tab: 'outside' }).map(p => p[1]).join('');
    const shown = () => /The seller countered at \$[\d,]+\.</.test(page());
    for (let w = 1; w < 4; w++) { S.tick(G); assert.ok(l.counter && shown(), `week ${w}: the counter went before the month turned`); }
    S.tick(G);
    assert.equal(G.week % 4, 0);
    if (!G.listings.includes(l)) continue; // sold to another buyer as the month turned
    assert.equal(l.counter, undefined, `seed ${seed}: the counter outlived the month`);
    assert.ok(!shown() && page().includes(`The seller countered at ${S.money(l.offered.counter)}, which lapsed when the month turned.`), 'the listing still says the seller countered');
    assert.equal(S.takeCounter(G, l.id).status, 'error');
    lapsed++;
  }
  assert.equal(lapsed, 4);
});

// A listing with a plan, for the screens that show what a plan makes.
function planned(seed) {
  const G = S.newGame(seed);
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking)[0];
  const plan = M.bestPlan(l.house, l.house.levels, G.market);
  for (const a of AREA_IDS) if (plan[a] && !M.tierUseful(l.house.levels, a, plan[a])) plan[a] = 0;
  l.draft = { plan, contractor: 'gc' };
  const at = price => S.projections(G, l.house, l.house.levels, plan, 'gc', price, 'hard');
  // Where the plan breaks even: profit falls as the price rises.
  let lo = 1000, hi = l.asking * 3;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (at(mid).profit >= 0) lo = mid; else hi = mid; }
  return { G, l, at, even: lo, max70: at(l.asking).max70 };
}

test('the offer sheet is green only within the 70% rule, thin past it, and says lose for a loss', () => {
  let checked = 0;
  for (let seed = 1; seed <= 20 && checked < 5; seed++) {
    const { G, l, even, max70 } = planned(seed);
    if (!(even - max70 > 6000) || max70 < 20000) continue;
    const sheetAt = amount => V.sheetHTML(V.offerSheet(G, { listing: l.id, offer: { amount, financing: 'hard', inspection: 'general', result: null } }));
    const at70 = Math.floor(max70 / 1000) * 1000, thin = Math.round((max70 + even) / 2 / 500) * 500, loss = Math.round((even + 10000) / 500) * 500;
    assert.match(sheetAt(at70), /data-verdict="good"/, `seed ${seed}: an offer at the 70% line isn't green`);
    // The line is the number the sheet says, down to the $1,000: past it, by as little as $500, it isn't green.
    assert.match(sheetAt(at70 + 500), /data-verdict="thin"/, `seed ${seed}: an offer past the 70% line said on screen is still green`);
    assert.match(sheetAt(thin), /data-verdict="thin"[^>]*><b>Over the 70% rule\.<\/b>/, `seed ${seed}: an offer between the 70% line and break-even isn't over the rule`);
    // It says by how much, the same in the verdict and in the line under the amount, and never 'thin' (the ledger's word
    // for a profit under 5% of the sale).
    const by = S.money(thin - at70);
    assert.ok(sheetAt(thin).includes(`${by} over the rule's ${S.money(at70)}.`) && sheetAt(thin).includes(`at this price, over the 70% rule by ${by}`), `seed ${seed}: the sheet doesn't say how far over the rule it is`);
    assert.ok(!/thin margin|Thin\./.test(sheetAt(thin)), 'the offer sheet calls a price over the rule thin');
    const lose = sheetAt(loss);
    assert.match(lose, /data-verdict="loss"[^>]*>At \$[\d,]+ your plan would lose about <b>\$[\d,]+<\/b>/, `seed ${seed}: a losing offer doesn't say lose`);
    for (const html of [sheetAt(at70), sheetAt(thin), lose]) {
      assert.ok(!/make about <b>−/.test(html), 'a loss written as making a negative amount');
      assert.ok(html.includes('The 70% rule: pay no more than 70% of what it will sell for, less the work.'), 'the rule is not defined');
    }
    checked++;
  }
  assert.ok(checked >= 3, `only ${checked} listings checked`);
});

test('the numbers box says what you\'d lose, not that you\'d make a negative amount', () => {
  const { G, l, even } = planned(3);
  l.asking = Math.round((even + 30000) / 1000) * 1000;
  const html = V.listing(G, { listing: l.id, tab: 'inside' }).map(p => p[1]).join('');
  assert.match(html, /<small>You'd lose<\/small><b>\$[\d,]+<\/b>/);
  assert.ok(!/You'd make<\/small><b>−/.test(html));
});

test('How it works defines the words the game uses', () => {
  const html = V.help()[0][1];
  for (const w of ['Hard money', 'Points', 'The 70% rule', 'Comps', 'FHA buyers', 'Appraisal', 'Staging', 'Selling as-is']) assert.ok(html.includes(`<dt>${w}</dt>`), `no ${w}`);
  assert.ok(html.includes('One point is 1% of the loan.'));
  assert.ok(html.includes('85% of the price at 11% and 1.5 points'));
});

// The hard-money loan's term is on the offer sheet and in How it works, and so is what winter does to the job and the
// buyers (renoWeek stops outside work half the weeks from December to February; listedWeek has fewer showings in
// December and January).
test('the offer sheet and How it works say the loan runs a year, and what winter does', () => {
  const help = V.help()[0][1];
  assert.ok(help.includes('85% of the price at 11% today and 1.5 points for a year'), 'How it works leaves out the loan\'s term');
  assert.ok(help.includes('Winter (December to February) stops outside work about half the weeks, and December and January bring fewer buyers.'), 'How it works leaves out winter');
  const { G, l } = planned(3);
  const html = V.sheetHTML(V.offerSheet(G, { listing: l.id, offer: { amount: l.asking, financing: 'hard', inspection: 'general', result: null } }));
  assert.match(html, /Lender covers \$[\d,]+ at 11% \+ 1\.5 points for a year \(each extra quarter costs a point\), and most of the work\./);
  // The rate moves with mortgage rates, and both say today's.
  G.market.rate = 7.13;
  assert.match(V.sheetHTML(V.offerSheet(G, { listing: l.id, offer: { amount: l.asking, financing: 'hard', inspection: 'general', result: null } })), / at 11\.75% \+ 1\.5 points for a year/);
  assert.ok(V.help(G)[0][1].includes('85% of the price at 11.75% today'));
});

// Paying cash for a big house can leave less in the bank than the plan's work, with nothing from a lender toward it:
// the job then runs out of cash partway. The offer sheet says so above the verdict, and with hard money only when the
// lender's share of the work (what startWork holds back) leaves more for your cash than you'd have.
test('paying cash that leaves less than the plan\'s work says so on the offer sheet', () => {
  const G = lifted(S.newGame(37));
  G.cash = 500000;
  const l = G.listings.slice().sort((a, b) => b.asking - a.asking)[0];
  const plan = Object.fromEntries(AREA_IDS.map(a => [a, M.tierUseful(l.house.levels, a, 3) ? 3 : 0]));
  l.draft = { plan, contractor: 'gc' };
  const work = M.planCost(l.house, l.house.levels, plan, 'gc');
  const amount = Math.round((G.cash - 40000) / 1.02 / 500) * 500;
  const sheetAt = financing => V.sheetHTML(V.offerSheet(G, { screen: 'listing', listing: l.id, offer: { amount, financing, inspection: 'general', result: null } }));
  const t = S.offerTerms(G, l, amount, 'cash', 'general');
  assert.ok(t.ok && t.left < work, `setup: left ${t.left}, work ${work}`);
  const cash = sheetAt('cash');
  const warn = `<p class="warn">That leaves ${S.money(t.left)} for ${S.money(work)} of work out of your cash (paying cash, the lender pays for none of it). You'd run out partway and borrow from a private lender at 15%, or sell to an investor.</p>`;
  assert.ok(cash.includes(warn), 'no warning that the cash left won\'t cover the work');
  assert.ok(cash.indexOf(warn) < cash.indexOf('data-verdict='), 'the warning is under the verdict');
  // With hard money the lender holds back its share of the work; only what's left of the plan comes from cash.
  const h = S.offerTerms(G, l, amount, 'hard', 'general'), p = S.projections(G, l.house, l.house.levels, plan, 'gc', amount, 'hard');
  const own = work - M.round(Math.min(work, Math.max(0, M.HM.arvCap * p.arv - h.loan)), 100);
  const hard = sheetAt('hard');
  assert.equal(hard.includes('of work out of your cash'), h.ok && h.left < own, `hard money: left ${h.left}, work from cash ${own}`);
  // Hard money with just enough cash to close leaves less than the lender's share doesn't cover.
  G.cash = h.need + h.reserve + 1000;
  const thin = S.offerTerms(G, l, amount, 'hard', 'general');
  assert.ok(thin.ok && thin.left < own, `setup: left ${thin.left}, work from cash ${own}`);
  assert.ok(sheetAt('hard').includes(`<p class="warn">That leaves ${S.money(thin.left)} for ${S.money(own)} of work out of your cash. You'd run out partway`), 'no warning with hard money');
  // Plenty of cash: no warning.
  G.cash = 5e6;
  assert.ok(!sheetAt('cash').includes('of work out of your cash'), 'a warning with cash to spare');
});

test('the plan\'s numbers box splits its costs into lines that add up, and waits for a plan', () => {
  const { G, l } = planned(5);
  const ui = { listing: l.id, screen: 'plan', tab: 'inside', view: 'after' };
  const html = V.plan(G, ui).map(p => p[1]).join('');
  const p = S.projections(G, l.house, l.house.levels, l.draft.plan, 'gc', l.asking, 'hard');
  const week = Math.round(p.perWeek);
  assert.ok(html.includes(`about ${S.money(week)} a week × ${p.holdWeeks} weeks${p.fhaWait ? ', with the 90 days before FHA buyers can sign' : ''}</small></span><b>${S.money(week * p.holdWeeks)}</b>`), 'the holding line doesn\'t multiply out');
  for (const [name, v] of [['Buying and the loan', p.buyCost], ['Selling it', p.sellCost]]) assert.ok(html.includes(`${name}<small>`) && html.includes(`<b>${S.money(v)}</b>`), `no ${name} line`);
  assert.ok(Math.abs(p.buyCost + p.holdCost + p.sellCost + p.credits - p.costs) < 1, 'the parts don\'t make up the costs');
  assert.ok(!html.includes('Carrying and selling'));
  // An empty plan shows no numbers at all, rather than a big loss.
  for (const a of AREA_IDS) l.draft.plan[a] = 0;
  const empty = V.plan(G, ui).map(p => p[1]).join('');
  assert.ok(!/You'd (make|lose)/.test(empty) && empty.includes('Choose what to do with at least one part of the house'), 'an empty plan shows numbers');
});

test('each tier tile shows the level it reaches, and the one that meets the neighborhood is marked', () => {
  const G = S.newGame(11);
  const l = G.listings.find(x => x.house.hood === 'railside' && x.house.levels.kitchen < 3) || G.listings.find(x => x.house.levels.kitchen < 3);
  l.house.levels.kitchen = 2;
  const html = V.sheetHTML(V.areaSheet(G, { area: 'kitchen', screen: 'listing', listing: l.id }));
  const tile = n => html.match(new RegExp(`<button class="tier[^"]*" data-act="tier" data-area="kitchen" data-t="${n}"[\\s\\S]*?</button>`))[0];
  assert.match(tile(0), /class="lv l2">Dated</);
  assert.match(tile(1), /class="lv l3">Clean</);
  assert.match(tile(2), /class="lv l4">Updated</);
  assert.match(tile(3), /class="lv l5">High-end</);
  const expect = HOODS[l.house.hood].expect, first = [1, 2, 3].find(n => [null, 3, 4, 5][n] >= expect);
  assert.match(tile(first), /class="tier[^"]* meets"/, `the ${first} tile isn't marked for buyers expecting ${expect}`);
  assert.equal((html.match(/ meets"/g) || []).length, 1);
  assert.ok(!html.includes('crew-wk') && /\+\d+ wk|no extra time/.test(tile(1)));
  // Systems have no neighborhood expectation to mark: a failing one marks what passes a buyer's inspection instead.
  const hvac = V.sheetHTML(V.areaSheet(G, { area: 'hvac', screen: 'listing', listing: l.id }));
  assert.ok(!hvac.includes('>Expected</i>'));
  assert.equal(hvac.includes(' meets"'), l.house.levels.hvac <= 1);
});

// Dale's crew did permitted rewires, furnaces and kitchens at 15% off and out-earned the licensed contractor. He subs
// that work out to licensed trades now, at their prices: only work that needs no permit is 15% off. The plan, the job's
// tasks, the tiles and the work a problem forces all charge it, his card says so, and Northgate's prices don't move.
test('the budget crew pays licensed rates for work that needs a permit', () => {
  const G = S.newGame(5);
  const l = G.listings[0], h = l.house;
  Object.assign(h.levels, { kitchen: 1, electric: 1, floors: 1, paint: 1 });
  const lv = h.levels;
  const plan = { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 2, electric: 2, floors: 1, paint: 1 };
  assert.ok(M.needsPermit('kitchen', 2) && M.needsPermit('electric', 2) && !M.needsPermit('floors', 1) && !M.needsPermit('paint', 1));
  const std = a => M.tierCost(h, a, plan[a], lv[a]);
  const dale = { kitchen: M.round(std('kitchen'), 100), electric: M.round(std('electric'), 100), floors: M.round(std('floors') * 0.85, 100), paint: M.round(std('paint') * 0.85, 100) };
  assert.equal(M.planCost(h, lv, plan, 'budget'), Object.values(dale).reduce((s, v) => s + v, 0));
  assert.deepEqual(Object.fromEntries(M.makeTasks(h, lv, plan, 'budget', 0).map(t => [t.area, t.cost])), dale);
  assert.equal(M.planCost(h, lv, plan, 'gc'), ['kitchen', 'electric', 'floors', 'paint'].reduce((s, a) => s + M.round(std(a), 100), 0), 'Northgate\'s prices moved');
  // The tiles say the same: the kitchen's Update at the licensed price, its Refresh 15% off.
  l.draft = { plan, contractor: 'budget' };
  const sheet = V.sheetHTML(V.areaSheet(G, { area: 'kitchen', screen: 'listing', listing: l.id }));
  const tile = n => sheet.match(new RegExp(`data-t="${n}"[\\s\\S]*?</button>`))[0];
  assert.ok(tile(2).includes(`<span>${S.money(dale.kitchen)}</span>`), 'the Update tile isn\'t at the licensed price');
  assert.ok(tile(1).includes(`<span>${S.money(M.round(M.tierCost(h, 'kitchen', 1, 1) * 0.85, 100))}</span>`), 'the Refresh tile isn\'t 15% off');
  const html = V.plan(G, { listing: l.id, screen: 'plan', tab: 'inside', view: 'after' }).map(p => p[1]).join('');
  assert.match(html, /<b>Dale & Son Handyman<\/b><span>Budget crew<\/span><p>[^<]*Subs out permitted work at licensed rates\.<\/p>/);
  // His card's price line says what he saves on this plan, not 15%: a plan heavy with permitted work is only a few
  // percent cheaper with him. With nothing planned it says which work is 15% off, and with only permitted work, none.
  const k = Math.round((1 - M.planCost(h, lv, plan, 'budget') / M.planCost(h, lv, plan, 'gc')) * 100);
  assert.ok(k > 0 && k < 10, `the plan is ${k}% cheaper with Dale`);
  const dalePrice = ui => V.plan(G, ui).map(p => p[1]).join('').match(/data-c="budget"[\s\S]*?<em>([^<]*)<\/em>/)[1];
  const ui = { listing: l.id, screen: 'plan', tab: 'inside', view: 'after' };
  assert.match(dalePrice(ui), new RegExp(`^About ${k}% cheaper on this plan · starts in 1 week`));
  l.draft.plan = { ...plan, kitchen: 0, floors: 0, paint: 0 };
  assert.match(dalePrice(ui), /^Standard prices on this plan: all of it needs a permit · /);
  l.draft.plan = Object.fromEntries(AREA_IDS.map(a => [a, 0]));
  assert.match(dalePrice(ui), /^15% cheaper on work without a permit · starts in 1 week$/);
  l.draft.plan = plan;
  // Knob-and-tube on a job planned as a wiring repair (no permit) forces the rewire (permitted): licensed for that.
  const d = { house: h, levels: lv, startLevels: lv, plan: { ...plan, electric: 1 }, contractor: 'budget' };
  const at = (t, f) => M.tierCost(h, 'electric', t, 1) * f;
  assert.equal(S.estimateFix(d, 'knob'), M.issueCost(h, 'knob') + M.round(at(2, 1) - at(1, 0.85), 100));
});

// The top crew charged 25% more, usually finished later, and never out-earned Northgate. Its updated and high-end
// finishes now count half a level better with buyers while they're there, and it charges 15% more; a refresh gets no
// such credit. That's tuned so it out-earns Northgate on most big Ridgeline jobs and on no small house.
test('the top crew\'s updated and high-end finishes count half a level better, so it pays on big Ridgeline jobs only', () => {
  const G0 = S.newGame(5), h = G0.listings[0].house, m = G0.market, lv = { ...h.levels, kitchen: 4, baths: 3 };
  assert.equal(M.value(h, lv, m, { craft: { kitchen: 4 } }), M.value(h, { ...lv, kitchen: 4.5 }, m), 'the kitchen should count half a level better');
  assert.equal(M.value(h, { ...lv, kitchen: 3 }, m, { craft: { kitchen: 4 } }), M.value(h, { ...lv, kitchen: 3 }, m), 'work no longer there still counted');
  assert.equal(CONTRACTORS.premium.cost, 1.15);
  // Played: the kitchen update is kept as the crew's work, the baths' refresh isn't, and the agent's number counts it.
  let n = 0;
  for (const seed of [3, 7, 11, 19]) {
    const G = S.newGame(seed);
    G.cash = 900000;
    const l = G.listings.find(x => x.house.levels.kitchen <= 2 && x.house.levels.baths <= 2);
    if (!l) continue;
    l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 2, baths: 1 }, contractor: 'premium' };
    S.makeOffer(G, l.id, Math.ceil(l.reserve * 1.01 / 500) * 500, 'cash', 'none');
    const d = G.deal;
    S.startWork(G);
    for (let i = 0; i < 200 && d.phase === 'reno'; i++) { const q = d.pending; if (q) S.resolve(G, { sloppy: 'redo', issue: 'fix', crisis: 'borrow' }[q.kind] || 'ok'); else S.tick(G); }
    assert.equal(d.phase, 'ready', `seed ${seed}: the job didn't finish`);
    assert.deepEqual(d.craft, { kitchen: 4 }, `seed ${seed}: the crew's update should be kept, and only that`);
    const plain = M.value(d.house, d.levels, G.market, { hidden: false });
    assert.ok(S.saleValue(G, d, false) > plain + 100, `seed ${seed}: the agent's number doesn't count the crew's kitchen`);
    n++;
  }
  assert.ok(n >= 3, `only ${n} jobs played`);
  // The same plans, Northgate against Halvorsen: ahead on most big Ridgeline jobs, on no small house.
  const big = [], small = [];
  for (let s = 0; s < 80; s++) {
    const G = S.newGame(50000 + s);
    for (const l of G.listings) {
      const plan = M.bestPlan(l.house, l.house.levels, G.market);
      for (const a of AREA_IDS) if (plan[a] && !M.tierUseful(l.house.levels, a, plan[a])) plan[a] = 0;
      if (!AREA_IDS.some(a => plan[a])) continue;
      const [gc, top] = ['gc', 'premium'].map(c => S.projections(G, l.house, l.house.levels, plan, c, l.asking, 'hard'));
      if (l.house.hood === 'ridgeline' && gc.cost > 100000) big.push(top.clean > gc.clean);
      if (l.house.sqft < 1300) small.push(top.clean > gc.clean);
    }
  }
  assert.ok(big.length > 40 && big.filter(Boolean).length > 0.6 * big.length, `Halvorsen ahead on ${big.filter(Boolean).length} of ${big.length} big Ridgeline jobs`);
  assert.ok(small.length > 100 && !small.some(Boolean), `Halvorsen ahead on ${small.filter(Boolean).length} of ${small.length} small houses`);
});

// Staging cost $2,200 and $70 a week whatever the house: on a big Ridgeline house it added about $7,400 a flip, and on
// a small Railside one it lost about $2,100. It's priced by size now, $1.10 a square foot up front and 3 cents a week,
// and the Stage it box and How it works say what it costs the house in front of you. A house staged in an older save
// goes on paying the $70 a week it was staged at.
test('staging is priced by the size of the house', () => {
  assert.deepEqual(S.stagingCost({ sqft: 820 }), { upfront: 900, weekly: 25 });
  assert.deepEqual(S.stagingCost({ sqft: 3300 }), { upfront: 3600, weekly: 99 });
  let n = 0;
  for (let seed = 1; seed <= 20 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 7 + 3);
    if (G?.deal?.phase !== 'ready') continue;
    const d = G.deal, h = d.house, c = S.stagingCost(h);
    const ready = V.deal(G, { screen: 'deal', tab: 'outside', open: {}, stage: true }).map(p => p[1]).join('');
    assert.ok(ready.includes(`<b>Stage it</b> · ${S.money(c.upfront)} up front and ${S.money(c.weekly)} a week for this house.`), `seed ${seed}: the Stage it box doesn't give this house's price`);
    assert.ok(V.help(G)[0][1].includes(`For ${h.address}, ${h.sqft.toLocaleString('en-US')} sq ft: ${S.money(c.upfront)} and ${S.money(c.weekly)} a week.`), `seed ${seed}: How it works doesn't give this house's price`);
    const cash = G.cash;
    S.listHouse(G, S.agentRange(G, d).mid, true);
    assert.equal(cash - G.cash, c.upfront);
    assert.equal(d.ledger.staging, c.upfront);
    const burn = S.weeklyBurn(G);
    d.staged = false; const bare = S.weeklyBurn(G); d.staged = true;
    assert.ok(Math.abs(burn - bare - c.weekly) <= 1, `seed ${seed}: a week costs ${burn - bare} more staged, not ${c.weekly}`);
    S.tick(G);
    assert.equal(d.ledger.staging, c.upfront + c.weekly, `seed ${seed}: a week listed should cost ${c.weekly} for staging`);
    // Staged in a save from before staging was priced by size: the old $70 a week.
    delete d.stageWeekly;
    const was = d.ledger.staging;
    if (!d.pending && S.canTick(G) && d.phase === 'listed') { S.tick(G); assert.equal(d.ledger.staging - was, 70); }
    n++;
  }
  assert.equal(n, 3);
  assert.ok(V.help()[0][1].includes('That\'s $900 and $25 a week for an 820 sq ft cottage, $3,600 and $99 a week for a 3,300 sq ft house up the ridge.'));
});

// The same three crews behaved the same way for a whole career. Crews remember you now: Northgate starts a week sooner
// after three jobs together, Dale is sloppy less often once you've made him redo work, and Halvorsen fits you in two
// weeks sooner after a $100,000 job. It's kept on the run; a run saved before it was kept starts with no history.
test('crews remember you: Northgate after three jobs, Dale after a redo, Halvorsen after a big job', () => {
  const G0 = S.newGame(5);
  assert.deepEqual(['budget', 'gc', 'premium'].map(id => S.crewStart(G0, id)), [1, 3, 5]);
  assert.deepEqual(['budget', 'gc', 'premium'].map(id => S.sloppyChance(G0, id)), [0.3, 0.07, 0.02]);
  // Jobs finished with Northgate are counted, and the third makes it start a week sooner, on the plan and on the job.
  let G = null;
  for (let seed = 1; seed <= 40 && !G; seed++) { const g = boughtAndBuilt(seed * 11 + 2); if (g?.deal?.phase === 'ready' && g.deal.workers === 'gc') G = g; }
  assert.deepEqual(S.crewHistory(G, 'gc'), { jobs: 1, big: S.crewHistory(G, 'gc').big, redos: 0 });
  G.crews.gc.jobs = 3;
  assert.equal(S.crewStart(G, 'gc'), 2);
  const l = G.listings.find(x => x.house.levels.kitchen < 3);
  l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 1 }, contractor: 'gc' };
  const card = V.plan(G, { listing: l.id, screen: 'plan', tab: 'inside', view: 'after' }).map(p => p[1]).join('');
  assert.match(card, /Standard prices · starts in 2 weeks[^<]*<\/em>\s*<em class="memo">Three jobs together, so they start a week sooner\.<\/em>/);
  assert.equal(S.projections(G, l.house, l.house.levels, l.draft.plan, 'gc', l.asking, 'hard').weeks, M.estimateWeeks(l.house, l.house.levels, l.draft.plan, 'gc', 2));
  // Before the third, the card says how far along you are, in words.
  G.crews.gc.jobs = 2;
  assert.match(V.plan(G, { listing: l.id, screen: 'plan', tab: 'inside', view: 'after' }).map(p => p[1]).join(''), /<em class="memo">Two jobs together\. After three they start a week sooner\.<\/em>/);
  G.crews.gc.jobs = 3;
  // Making Dale redo sloppy work is remembered; from then on his work comes out sloppy a third less often.
  const d = G.deal;
  d.workers = 'budget';
  d.tasks.push({ area: 'paint', tier: 1, total: 1, done: 1, cost: 2000, spent: 2000, base: 2000, extra: 0, complete: true });
  d.pending = { kind: 'sloppy', area: 'paint', redo: 400, weeks: 0.5 };
  S.resolve(G, 'redo');
  assert.equal(S.crewHistory(G, 'budget').redos, 1);
  assert.equal(S.sloppyChance(G, 'budget'), 0.2);
  // And it's what the job rolls: Dale's finishes come out sloppy less often once he remembers.
  const rate = redos => {
    let checks = 0, sloppy = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = S.newGame(seed * 3 + 1);
      g.cash = 900000; g.crews = { budget: { redos } };
      const x = g.listings[0];
      x.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 1, baths: 1, floors: 1, paint: 1, curb: 1 }, contractor: 'budget' };
      S.makeOffer(g, x.id, Math.ceil(x.reserve * 1.01 / 500) * 500, 'cash', 'none');
      S.startWork(g);
      for (let i = 0; i < 200 && g.deal.phase === 'reno'; i++) {
        const q = g.deal.pending;
        if (q?.kind === 'sloppy') sloppy++;
        if (q) S.resolve(g, { sloppy: 'keep', issue: 'fix', walkoff: 'another', crisis: 'borrow' }[q.kind] || 'ok'); else S.tick(g);
      }
      checks += g.deal.tasks.filter(t => t.judged).length;
    }
    return sloppy / checks;
  };
  const before = rate(0), after = rate(1);
  assert.ok(before > 0.22 && after < 0.25 && after < before - 0.05, `sloppy on ${Math.round(100 * before)}% of finishes, then ${Math.round(100 * after)}%`);
  // A job of $100,000 or more with Halvorsen: they fit you in two weeks sooner.
  let H = null;
  for (let s = 0; s < 40 && !H; s++) {
    const g = S.newGame(60000 + s);
    const x = g.listings.find(y => y.house.hood === 'ridgeline' && M.planCost(y.house, y.house.levels, M.bestPlan(y.house, y.house.levels, g.market), 'premium') > 120000);
    if (!x) continue;
    g.cash = 3e6;
    x.draft = { plan: M.bestPlan(x.house, x.house.levels, g.market), contractor: 'premium' };
    S.makeOffer(g, x.id, Math.ceil(x.reserve * 1.01 / 500) * 500, 'cash', 'none');
    S.startWork(g);
    for (let i = 0; i < 300 && g.deal.phase === 'reno'; i++) { const q = g.deal.pending; if (q) S.resolve(g, { sloppy: 'redo', issue: 'fix', crisis: 'borrow' }[q.kind] || 'ok'); else S.tick(g); }
    H = g;
  }
  assert.equal(H.deal.phase, 'ready');
  assert.deepEqual([S.crewHistory(H, 'premium').jobs, S.crewHistory(H, 'premium').big, S.crewStart(H, 'premium')], [1, 1, 3]);
  // How it works says it in one line (each crew's card says what it remembers, once there's something to remember).
  assert.match(V.help()[0][1], /Crews remember the work you've done together\./);
  // A run saved before crews remembered anything loads and plays as before.
  const old = JSON.parse(JSON.stringify(H)); delete old.crews;
  const loaded = S.loadSave(JSON.stringify(old));
  assert.ok(loaded && S.crewStart(loaded, 'premium') === 5 && S.crewStart(loaded, 'gc') === 3);
});

// A house just bought (inspection waived), with the plan a sharp investor would run, before the work starts.
function justBought(seed) {
  const G = S.newGame(seed);
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
  const p = M.bestPlan(l.house, l.house.levels, G.market);
  for (const a of AREA_IDS) if (p[a] && !M.tierUseful(l.house.levels, a, p[a])) p[a] = 0;
  l.draft = { plan: p, contractor: 'gc' };
  S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
  return G;
}

test('the plan for a house you own gives the weekly cost the job site will show', () => {
  const G = justBought(7);
  assert.equal(G.deal.phase, 'plan');
  const html = V.plan(G, { screen: 'deal', tab: 'inside', view: 'after' }).map(p => p[1]).join('');
  assert.ok(html.includes(`The clock is running: ${S.money(S.weeklyBurn(G))} a week to hold it`), 'the plan\'s weekly figure isn\'t the one the job site uses');
});

test('what a sale would leave you with, worked out the week before it closes, is what the ledger says it made', () => {
  let checked = 0;
  for (const style of ['sensible', 'casual']) {
    for (let seed = 1; seed <= 10; seed++) {
      let want = null;
      playRun(seed * 104729, {
        style, maxWeeks: 260,
        stop: G => {
          const d = G.deal, k = d?.contract;
          // The week before closing, with the inspection, appraisal and loan check behind it: the next week closes.
          if (d?.phase === 'contract' && !d.pending && k.inspected && k.appraised && (k.type === 'cash' || k.financingChecked) && G.week === k.close - 1) {
            want = { d, net: S.flipNetAt(G, k.price, 0, 1), ext: d.loan?.ext };
          }
          if (d?.phase === 'closed' && want?.d === d) {
            if (d.loan?.ext === want.ext) {
              assert.ok(Math.abs(want.net - d.summary.profit) <= 5, `${d.house.address}: worked out ${Math.round(want.net)}, the ledger says ${d.summary.profit}`);
              checked++;
            }
            want = null;
          }
          return false;
        },
      });
    }
  }
  assert.ok(checked >= 40, `only ${checked} sales checked`);
});

test('what selling to the investor would leave you with is what it made', () => {
  let checked = 0;
  for (let seed = 1; seed <= 30 && checked < 8; seed++) {
    const G = boughtAndBuilt(seed * 37 + 1);
    if (!G) continue;
    S.offerAsIs(G);
    const offer = G.deal.pending.offer, net = S.flipNetAt(G, offer, 0, 2, true);
    assert.ok(V.sheetHTML(V.decision(G, {})).includes(`${S.money(Math.round(net / 100) * 100).replace('−', '')}`), 'the investor\'s offer doesn\'t show what you\'d make');
    S.resolve(G, 'sell');
    for (let i = 0; i < 5 && G.deal.phase !== 'closed'; i++) S.tick(G);
    assert.equal(G.deal.phase, 'closed');
    assert.ok(Math.abs(net - G.deal.summary.profit) <= 5, `worked out ${Math.round(net)}, made ${G.deal.summary.profit}`);
    checked++;
  }
  assert.ok(checked >= 5, `only ${checked} checked`);
});

test('a buyer\'s offer says what each answer would leave you with', () => {
  let checked = 0;
  for (let seed = 1; seed <= 40 && checked < 5; seed++) {
    const G = boughtAndBuilt(seed * 41 + 3);
    if (!G) continue;
    S.listHouse(G, S.agentRange(G, G.deal).mid + 20000, false);
    for (let i = 0; i < 60 && !(G.deal.pending?.kind === 'offer'); i++) { if (G.deal.pending) S.resolve(G, 'ok'); else S.tick(G); }
    const p = G.deal.pending;
    if (p?.kind !== 'offer' || p.amount >= G.deal.sale.price) continue;
    const html = V.sheetHTML(V.decision(G, {}));
    const credits = S.expectedCredits(G.deal), at = price => S.flipNetAt(G, price, credits + p.concession, p.weeks);
    const said = n => (n >= 0 ? `about +${S.money(Math.round(n / 100) * 100)}` : `a loss of about ${S.money(Math.round(-n / 100) * 100)}`);
    assert.ok(html.includes(`${said(at(p.amount))} on this flip`), 'Accept doesn\'t say what it would leave you with');
    assert.ok(html.includes(`${said(at(G.deal.sale.price))} if they take it`), 'the counter doesn\'t say what it would leave you with');
    if (credits) assert.ok(html.includes(`about ${S.money(credits)} in credits`), 'the expected credits aren\'t named');
    checked++;
  }
  assert.ok(checked >= 3, `only ${checked} offers checked`);
});

test('the plan for a house you own says what you\'d make, counting what\'s already in', () => {
  const G = justBought(7);
  const html = V.plan(G, { screen: 'deal', tab: 'inside', view: 'after' }).map(p => p[1]).join('');
  const d = G.deal, p = S.projections(G, d.house, d.levels, d.plan, d.contractor, d.price, d.financing);
  const n = S.ownedNet(G, p);
  assert.ok(html.includes(`<small>${n < 0 ? 'You\'d lose' : 'You\'d make'}</small><b>${S.money(Math.round(Math.abs(n) / 1000) * 1000)}</b>`), 'no You\'d make on your own house\'s plan');
  // Counting what's already in: the same plan, priced before buying at the price paid, comes out within a few
  // thousand (the buying costs are the same money, counted once either way).
  const before = S.projections(G, d.house, d.levels, d.plan, d.contractor, d.price, 'hard').profit;
  assert.ok(Math.abs(n - before) < 0.03 * p.arv, `own plan ${Math.round(n)} against ${Math.round(before)} before buying`);
});

test('the list price and the new price say what the flip would come to', () => {
  const G = boughtAndBuilt(11);
  const d = G.deal, mid = S.agentRange(G, d).mid;
  const html = V.deal(G, { screen: 'deal', tab: 'inside', open: {} }).map(p => p[1]).join('');
  const net = S.flipNetAt(G, mid, S.expectedCredits(d), S.saleWeeksNow(G, d).weeks);
  assert.ok(html.includes(`At this price you'd ${net < 0 ? 'lose' : 'make'} about <b class="${net < 0 ? 'down' : 'up'}">${S.money(Math.round(Math.abs(net) / 500) * 500)}</b> on this flip`), 'the ready screen doesn\'t say what the list price makes');
  S.listHouse(G, mid, false);
  assert.ok(V.deal(G, { screen: 'deal', tab: 'inside', open: { price: true }, listPrice: mid - 5000 }).map(p => p[1]).join('').includes('data-live="rp-net">At this price you\'d'), 'the new price doesn\'t say what it makes');
});

test('the listings come before the neighborhoods, with a first line until the first offer and a key to the tags', () => {
  const G = S.newGame(11);
  const parts = V.town(G, {});
  assert.ok(parts.findIndex(p => p[0] === 'listings') < parts.findIndex(p => p[0] === 'hoods'), 'the neighborhoods come before the houses for sale');
  const html = parts.map(p => p[1]).join('');
  assert.ok(html.includes('Tap a house you can afford, plan the work, and see what you\'d make before you offer.'));
  assert.ok(html.includes('/sq ft fixed up') && !html.includes('/sq ft updated'));
  assert.equal((html.match(/class="chev"/g) || []).length, 4, 'every neighborhood card should have a chevron');
  G.listings[0].kind = 'hot';
  assert.ok(V.town(G, {}).map(p => p[1]).join('').includes('Hot: several buyers, one sealed round, usually over asking.'), 'no key to the tags');
  // After the first offer (here one the seller turned down), the first line goes.
  G.listings[1].lowballs = 1;
  assert.ok(!V.town(G, {}).map(p => p[1]).join('').includes('class="first-run"'));
});

// The plan's 'You'd make' already takes off what usually goes wrong. Under it, on the plan, the listing, your own house's
// plan and the offer sheet: how much of that is for surprises, from the game's own odds of hidden problems for a house of
// that age and shape (never the house's own list) and 3% of the work, how much for haggling at the sale, and what it makes if nothing goes wrong. The
// odds match how problems are dealt; it reads nothing it shouldn't and draws no random numbers.
test('the plan says what to set aside for surprises, from the odds, not the house\'s own problems', () => {
  const G = S.newGame(14), rng = G.rng;
  const l = G.listings.find(x => x.house.hood === 'railside');
  const plan = { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 2, baths: 2, paint: 2 };
  const p = S.projections(G, l.house, l.house.levels, plan, 'gc', l.asking, 'hard');
  assert.ok(p.aside > 0.03 * p.cost, `set aside ${p.aside} on ${p.cost} of work`);
  // The same house with other problems behind its walls, or none, gets the same number.
  for (const issues of [[], ['knob', 'sewer', 'mold'], ['termite']]) {
    const h = { ...l.house, issues };
    assert.equal(S.setAside(G, h, h.levels, plan, 'gc'), p.aside, `it read the house's own problems (${issues})`);
  }
  // A plan that already rewires leaves knob-and-tube only its own cost; it's more with Dale only where he charges more.
  const rewired = S.setAside(G, l.house, l.house.levels, { ...plan, electric: 2 }, 'gc') - 0.03 * M.planCost(l.house, l.house.levels, { ...plan, electric: 2 }, 'gc');
  assert.ok(rewired < p.aside - 0.03 * p.cost, 'planning the rewire didn\'t take it out of the surprises');
  // The odds: over thousands of houses dealt, each problem turns up about as often as the odds said it would.
  const r = new M.Rng(7), said = {}, got = {};
  const N = 4000;
  for (let t = 0; t < N; t++) {
    const h = M.makeHouse(r, ['railside', 'maple', 'brookfield', 'ridgeline'][t % 4], 1);
    for (const [iid, q] of Object.entries(M.hiddenOdds(h))) said[iid] = (said[iid] || 0) + q;
    for (const iid of h.issues) got[iid] = (got[iid] || 0) + 1;
  }
  for (const iid of Object.keys(ISSUES)) {
    const e = (said[iid] || 0) / N, a = (got[iid] || 0) / N;
    assert.ok(Math.abs(a - e) < 4 * Math.sqrt(Math.max(e, 0.01) / N) + 0.005, `${iid}: the odds say ${e.toFixed(3)} a house, dealing gave ${a.toFixed(3)}`);
  }
  // On the plan and the listing, and the offer sheet, under You'd make; nothing drew a random number.
  l.draft = { plan, contractor: 'gc' };
  const k = n => S.money(Math.round(n / 1000) * 1000).replace('−', ''), set = S.money(Math.max(500, Math.round(p.aside / 500) * 500));
  const off = S.money(Math.round(p.haggle / 500) * 500), best = Math.round(p.clean / 1000) * 1000;
  assert.ok(Math.abs(p.clean - p.aside - p.haggle - p.profit) < 1e-6, 'You\'d make doesn\'t take off the surprises and the haggling');
  const want2 = `That counts about <b>${set}</b> for surprises and <b>${off}</b> for haggling at the sale. If nothing goes wrong: ${best > 0 ? `about ${k(best)}` : `a loss of about ${k(best)}`}.`;
  for (const html of [V.plan(G, { listing: l.id, screen: 'plan', tab: 'inside', view: 'after' }).map(x => x[1]).join(''), V.listing(G, { listing: l.id, tab: 'inside', open: {} }).map(x => x[1]).join('')]) {
    assert.ok(html.includes(want2), html.match(/That counts[^]*?<\/p>/)?.[0] || 'no set-aside line');
    assert.ok(html.indexOf('set-aside') > html.indexOf('You\'d '), 'not under You\'d make');
  }
  const o = { amount: l.asking, financing: 'hard', inspection: 'general', result: null };
  const q = S.projections(G, l.house, l.house.levels, plan, 'gc', o.amount, 'hard');
  assert.ok(V.sheetHTML(V.offerSheet(G, { listing: l.id, offer: o })).includes(`That counts about <b>${S.money(Math.max(500, Math.round(q.aside / 500) * 500))}</b> for surprises and `));
  assert.equal(G.rng, rng, 'working it out drew a random number');
  // Your own house: problems already found aren't in it, so with every one found it's only the 3%.
  const J = S.newGame(14), jl = J.listings.find(x => x.house.hood === 'railside');
  jl.draft = { plan, contractor: 'gc' };
  S.makeOffer(J, jl.id, Math.round(jl.asking * 1.2 / 500) * 500, 'hard', 'none');
  const d = J.deal;
  const own = S.projections(J, d.house, d.levels, d.plan, d.contractor, d.price, d.financing);
  for (const iid of Object.keys(M.hiddenOdds(d.house))) d.issues[iid] = { state: 'known' };
  const allKnown = S.projections(J, d.house, d.levels, d.plan, d.contractor, d.price, d.financing);
  assert.ok(Math.abs(allKnown.aside - 0.03 * allKnown.cost) < 1 && own.aside > allKnown.aside, `own house ${own.aside}, all found ${allKnown.aside}`);
  assert.ok(V.plan(J, { screen: 'deal', tab: 'inside', view: 'after' }).map(x => x[1]).join('').includes('</b> for surprises and '), 'no set-aside on your own house\'s plan');
});

// You found out what you could afford only by opening each house and stepping into the offer sheet. Each card says
// what it takes to close, from the offer sheet's own numbers at its starting offer with hard money and the inspection
// waived, the lender's reserve included so it reads against your cash; one you can't close on is out of reach for now,
// dims a little and still opens. When nothing is within reach (the run-ending rule's check), every card says so and the
// line under Wait a month does too. With a house on the go nothing is marked.
test('each listing says what it takes to close, and which are out of reach', () => {
  const cards = G => V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').split('<button class="card').slice(1);
  const of = (G, c) => G.listings.find(l => l.id === +c.match(/data-id="(\d+)"/)[1]);
  let mixed = 0;
  for (let seed = 1; seed <= 60 && mixed < 3; seed++) {
    const G = S.newGame(seed);
    const needs = G.listings.map(l => { const t = S.closeTerms(G, l); return t.need + t.reserve; }).sort((a, b) => a - b);
    G.cash = Math.round((needs[1] + needs[2]) / 2);
    if (!G.listings.some(l => S.withinReach(G, l))) continue;
    const t0 = S.offerTerms(G, G.listings[0], Math.round(G.listings[0].asking * (G.listings[0].kind === 'hot' ? 1.03 : 0.94) / 500) * 500, 'hard', 'none');
    assert.deepEqual(S.closeTerms(G, G.listings[0]), t0, 'not the offer sheet\'s own terms at its starting offer');
    let near = 0, far = 0;
    for (const c of cards(G)) {
      const l = of(G, c), t = S.closeTerms(G, l), raw = t.need + t.reserve, line = c.match(/<div class="meta close">(.*?)<\/div>/)[1];
      if (t.ok) {
        near++;
        // Over the lender's limit (a house priced over $225,000 on a new run), it's cash.
        const need = S.money(Math.min(Math.round(raw / 500) * 500, Math.floor(G.cash / 500) * 500));
        assert.ok(c.startsWith('" data-act') && line === (t.financing === 'cash' ? `<b>Cash only:</b> about ${need} to close` : `About ${need} to close`), line);
        assert.ok(raw <= G.cash);
      } else {
        far++;
        assert.ok(c.startsWith(' far"') && line === `<b>Out of reach:</b> ${S.money(Math.ceil(raw / 500) * 500)} to close${t.financing === 'cash' ? ', cash only' : ''}`, line);
        assert.ok(Math.ceil(raw / 500) * 500 > G.cash);
      }
    }
    assert.ok(near && far, `seed ${seed}: ${near} in reach, ${far} out`);
    const town = V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('');
    assert.ok(town.includes('To close: the cash it takes with hard money, the lender\'s reserve included.'), 'nothing says what to close counts');
    assert.ok(!town.includes('Nothing here you can close on'));
    // Nothing within reach: every card, and the line under Wait a month.
    G.cash = needs[0] - 2000;
    if (G.listings.some(l => S.withinReach(G, l))) continue;
    assert.ok(cards(G).every(c => c.startsWith(' far"')), 'a card isn\'t out of reach with nothing in reach');
    const wait = V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').match(/<div class="wait">[\s\S]*?<p>(.*?)<\/p>/)[1];
    assert.equal(wait, `Nothing here you can close on with ${S.money(G.cash)}. Listings turn over every month.`);
    // With a house on the go the cash is in it: nothing is marked out of reach.
    G.deal = { house: G.listings[0].house, listingId: -1, phase: 'reno', log: [], tasks: [], levels: {}, plan: {}, issues: {}, ledger: {} };
    assert.ok(cards(G).every(c => c.startsWith('" data-act')) && !V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').includes('Nothing here you can close on'));
    mixed++;
  }
  assert.equal(mixed, 3);
});

// After a month turns, what changed is marked: a house new to the list gets a New tag, and a price cut that month says
// how much ('Cut $6,000'); an older cut keeps the plain Reduced tag, and the key under the first tagged card explains
// them. A run's first month has nothing new. A listing cut in a save from before the cut was kept says Reduced.
test('after a month turns, new listings and this month\'s price cuts are marked', () => {
  const tags = G => Object.fromEntries(V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').split('<button class="card').slice(1).map(c => [+c.match(/data-id="(\d+)"/)[1], (c.match(/<span class="tag (\w+)">([^<]*)<\/span>/) || []).slice(1).join(':')]));
  let checked = 0;
  for (let seed = 1; seed <= 60 && checked < 3; seed++) {
    const G = S.newGame(seed);
    assert.ok(!Object.values(tags(G)).some(t => t.startsWith('new')), 'a new run\'s houses are marked new');
    const was = new Map(G.listings.map(l => [l.id, l.asking]));
    S.waitMonth(G);
    const cut = G.listings.find(l => was.has(l.id) && l.asking < was.get(l.id) && l.kind !== 'hot');
    const added = G.listings.filter(l => !was.has(l.id) && l.kind !== 'hot');
    if (!cut || !added.length) continue;
    const t = tags(G);
    assert.deepEqual(cut.cut, { amount: was.get(cut.id) - cut.asking, week: G.week });
    assert.equal(t[cut.id], `cut:Cut ${S.money(was.get(cut.id) - cut.asking)}`);
    for (const l of added) assert.equal(t[l.id], 'new:New', `${l.house.address} isn't marked new`);
    for (const l of G.listings.filter(x => was.has(x.id) && x !== cut && x.kind !== 'hot')) assert.ok(!t[l.id].startsWith('new') && !/^cut:Cut/.test(t[l.id]), `${l.house.address}: ${t[l.id]}`);
    const town = V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('');
    assert.ok(town.includes('New: on the list since the month turned.') && town.includes('Cut: the seller lowered the price this month.'), 'the key doesn\'t explain New and Cut');
    // The listing's own page carries the same tag.
    assert.ok(V.listing(G, { listing: cut.id, tab: 'inside', open: {} }).map(p => p[1]).join('').includes(`<span class="tag cut">Cut ${S.money(cut.cut.amount)}</span>`));
    // A month later, unless it's cut again, it's plain Reduced, and the new ones aren't new.
    const H = JSON.parse(JSON.stringify(G));
    for (let w = 0; w < 4; w++) S.tick(H);
    const t2 = tags(H), c2 = H.listings.find(l => l.id === cut.id);
    if (c2 && c2.cut.week !== H.week) assert.equal(t2[cut.id], 'cut:Reduced');
    for (const l of added) if (t2[l.id] != null) assert.ok(!t2[l.id].startsWith('new'), `${l.house.address} still new a month later`);
    // Mid-month it's still this month's.
    S.tick(G);
    assert.equal(tags(G)[cut.id], `cut:Cut ${S.money(cut.cut.amount)}`);
    // A listing cut in an older save (no cut kept) is Reduced.
    delete cut.cut;
    assert.equal(tags(G)[cut.id], 'cut:Reduced');
    checked++;
  }
  assert.equal(checked, 3);
});

// Every closing in a few careers of each style, with the deal as it closed (worked out once, for every test that reads it).
let closed = null;
function closings() {
  if (closed) return closed;
  closed = [];
  for (const style of ['sensible', 'casual', 'overbuild']) for (let s = 1; s <= 24; s++) {
    playRun(s * 7919, { style, maxWeeks: 520, stop: G => { const d = G.deal; if (d?.phase === 'closed' && !closed.some(x => x.d === d)) closed.push({ d, under: S.soldUnder(G, d), G: { market: JSON.parse(JSON.stringify(G.market)) } }); return false; } });
  }
  return closed;
}
// A lesson that names the house's hidden factor, the thing the comps don't show.
const namesFactor = t => /than the comps suggested|the comps didn't/.test(t);

test('a sale well under the agent\'s number says why, and blames the comps only when that explains at least half the gap', () => {
  const all = closings();
  let comps = 0, appraisal = 0, notHalf = 0;
  for (const { d, under } of all) {
    const L = d.ledger, mid = d.sale?.agentMid, f = d.house.factor, lessons = d.summary.lessons;
    assert.ok(lessons.filter(namesFactor).length <= 1, `${d.house.address}: two lessons name the hidden factor: ${lessons.join(' | ')}`);
    if (L.how !== 'sold') { assert.equal(under, null); continue; }
    assert.ok(mid, 'the agent\'s number wasn\'t kept when it was listed');
    const gap = 1 - L.sale / mid;
    if (L.sale < 0.97 * mid && f < 0.98 && 1 - f >= gap / 2) {
      assert.equal(under?.cause, 'factor', `${d.house.address}: sold ${L.sale} against ${mid} (factor ${f.toFixed(3)}), not blamed on the comps`);
      assert.ok(under.text.startsWith(`It sold for ${S.money(L.sale)}, `) && under.text.includes(`% under the agent's ${S.money(mid)}. Buyers here paid about `) && under.text.includes('less for this house than the comps suggested'), under.text);
      // Said once: on its own, or inside the lesson on how long it sat (or crowded out by four weightier ones).
      assert.ok(lessons.includes(under.text) || lessons.some(t => /^Listed .* it sat .* less for this house than the comps suggested/.test(t)) || lessons.length === 4, `${d.house.address}: ${lessons.join(' | ')}`);
      comps++;
    }
    if (L.sale < 0.97 * mid && f < 0.98 && 1 - f < gap / 2) {
      notHalf++;
      assert.ok(!lessons.some(t => /than the comps suggested/.test(t)), `${d.house.address}: factor ${f.toFixed(3)} is ${Math.round(100 * (1 - f))}% of a ${Math.round(100 * gap)}% gap, yet the comps take the blame`);
    }
    if (f >= 1) assert.ok(!lessons.some(namesFactor), `${d.house.address}: factor ${f.toFixed(3)}, yet the ledger blames the comps`);
    if (under && /^The appraiser/.test(under.text)) {
      const a = d.contract.appraisal;
      assert.ok(a && a.price > a.appraised && L.sale < a.price, 'an appraisal lesson with no appraisal cut');
      appraisal++;
    }
    if (L.sale >= 0.97 * mid) assert.equal(under, null, 'a lesson for an ordinary sale');
  }
  // An appraisal cut is rarer since the appraiser confirms a price recent sales support (one financed sale in ten comes
  // in low): a couple in these runs; the wording of each is checked on its own below.
  assert.ok(comps > 30 && appraisal >= 2 && notHalf > 5, `only ${comps} sales blamed on the comps, ${appraisal} on an appraisal and ${notHalf} with the factor too small to blame`);
});

// The round-1 review's case: a house buyers liked 3% less than its comps, listed 12% under the agent's number, that sold
// 15% under it. The listing price is the cause, not the comps.
test('a small hidden factor isn\'t blamed for a sale far under the agent\'s number', () => {
  const G = S.newGame(1);
  const d = { house: { factor: 0.97 }, contract: { price: 255000 }, sale: { agentMid: 300000, price: 264000, start: 264000, week: 0, weeks: 4, drops: 0 }, ledger: { how: 'sold', sale: 255000 } };
  const u = S.soldUnder(G, d);
  assert.equal(u.cause, 'listed');
  assert.equal(u.text, 'It sold for $255,000, 15% under the agent\'s $300,000. You listed it at $264,000.');
  assert.ok(!S.saleLessons(G, d).some(l => namesFactor(l.text)));
  // The same house sold 5% under: 3% of 5% is more than half, so the comps are the cause.
  d.ledger.sale = d.contract.price = 285000; d.sale.price = d.sale.start = 300000;
  assert.equal(S.soldUnder(G, d).cause, 'factor');
});

// How long it sat says why. Listed at the agent's number on a house buyers liked less than its comps, the advice to
// price it at the comps is wrong: it was. The lesson says what the showings said, and takes in the sale under the
// number so the cause is named once. Over the number, the old advice stands; with no hidden cause, the season or rates.
test('a house listed at the agent\'s number that sat is never told to price it at the comps', () => {
  const G = S.newGame(1);
  const mk = (extra = {}) => ({
    house: { factor: 0.966, ...extra.house }, contract: { price: 196000 },
    sale: { agentMid: 215000, price: 196000, start: 215000, week: 0, weeks: 16, drops: 3, early: { showings: 12, offers: 0 }, ...extra.sale },
    ledger: { how: 'sold', sale: 196000 },
  });
  const texts = d => S.saleLessons(G, d).map(l => l.text);
  assert.deepEqual(texts(mk()), ['Listed at the agent\'s $215,000, it sat 16 weeks through 3 price drops, and sold for $196,000, 9% under it. Buyers saw something the comps didn\'t, and the showings said so early: 12 in the first four weeks, no offers.']);
  // An offer in those weeks: the showings still count, 'no offers' goes.
  assert.match(texts(mk({ sale: { early: { showings: 15, offers: 1 } } }))[0], /said so early: 15 in the first four weeks\.$/);
  // The factor explains most of a smaller gap: said as the comps lesson says it, in one lesson.
  const near = mk({ house: { factor: 0.96 } }); near.ledger.sale = near.contract.price = 205000; near.sale.drops = 1;
  assert.deepEqual(texts(near), ['Listed at the agent\'s $215,000, it sat 16 weeks through 1 price drop, and sold for $205,000, 5% under it. Buyers here paid about 4% less for this house than the comps suggested, and the showings said so early: 12 in the first four weeks, no offers.']);
  // Listed well over the agent's number: the old advice.
  assert.match(texts(mk({ sale: { start: 240000 } })).at(-1), /^It sat 16 weeks on the market through 3 price drops\. Pricing it at the comps from day one/);
  // No hidden cause, at the agent's number: listed in December, it says so; otherwise nothing about time.
  const dec = mk({ house: { factor: 1.01 } }); dec.ledger.sale = dec.contract.price = 211000;
  assert.deepEqual(texts(dec), []);
  dec.sale.week = 40; // December 2027
  assert.deepEqual(texts(dec), ['It sat 16 weeks through 3 price drops: it went on the market in December, when fewer buyers are out looking.']);
  // A save from before the agent's number was kept: the old text.
  const old = mk(); delete old.sale.agentMid; delete old.sale.early;
  assert.match(texts(old)[0], /Pricing it at the comps from day one/);
});

test('a sale under the agent\'s number with no hidden cause says what got it there, and only when well under', () => {
  const G = S.newGame(1);
  const mk = (sale, extra = {}) => ({
    house: { factor: 1.01 }, contract: { price: sale, ...extra.contract },
    sale: { agentMid: 300000, price: 300000, start: 300000, week: 0, weeks: 3, drops: 0, ...extra.sale },
    ledger: { how: 'sold', sale },
  });
  assert.equal(S.soldUnder(G, mk(288000)), null, 'an offer 4% under is ordinary spread');
  assert.match(S.soldUnder(G, mk(280000)).text, /^It sold for \$280,000, 7% under the agent's \$300,000\. You took an offer \$20,000 under your list price\.$/);
  assert.match(S.soldUnder(G, mk(280000, { sale: { price: 282000, start: 282000 } })).text, /You listed it at \$282,000\.$/);
  assert.equal(S.soldUnder(G, mk(280000, { sale: { drops: 2, price: 284000 } })), null, 'your own price drops are the time-on-market lesson\'s to tell');
  assert.match(S.soldUnder(G, mk(285000, { contract: { appraisal: { appraised: 285000, price: 300000 } } })).text, /^The appraiser came in at \$285,000, \$15,000 under the contract, and you dropped to it\.$/);
  assert.match(S.soldUnder(G, mk(285000, { contract: { appraisal: { appraised: 270000, price: 300000 } } })).text, /you met the buyer halfway at \$285,000\.$/);
  // A save from before the agent's number was kept goes without.
  const old = mk(250000); delete old.sale.agentMid;
  assert.equal(S.soldUnder(G, old), null);
});

test('the 70% rule never lectures an as-is sale, and on a flip that made money is only a note on a thin margin', () => {
  let asIs = 0, thin = 0;
  for (const { d } of closings()) {
    const s = d.summary;
    if (s.how === 'wholesale') {
      asIs++;
      assert.ok(!s.lessons.some(t => /70% rule/.test(t)), `${s.address}: the 70% rule on an as-is sale`);
      const done = !!d.workDone && d.tasks.length > 0, half = '( \\$[\\d,]+ of the work was half done when you sold, and an investor pays nothing for half a job\\.)?$';
      const want = d.forcedSale ? new RegExp(`^Out of cash, you sold to an investor for \\$${S.money(s.sold).slice(1)}\\. (The agent|Finished, the agent) put it at about \\$[\\d,]+\\.${half}`)
        : done ? /^Sold as-is to an investor once the work was done/ : new RegExp(`^Sold as-is to an investor, who will (finish|do) the work\\.${half}`);
      assert.ok(s.lessons.some(t => want.test(t)), `${s.address}: the as-is lesson doesn't match how it went (done: ${done}, forced: ${!!d.forcedSale}): ${s.lessons.join(' | ')}`);
    }
    if (s.profit >= 0) assert.ok(!s.lessons.some(t => /^Paid .*70% rule/.test(t)), `${s.address}: made ${s.profit} and still got the 70% scold`);
    if (s.lessons.some(t => /^A thin margin/.test(t))) { thin++; assert.ok(s.profit >= 0 && s.profit < 0.05 * s.sold); }
    // Renovation by area, in the order used everywhere else.
    const reno = s.lines.find(l => l.label === 'Renovation');
    if (reno) {
      const ix = reno.areas.map(([n]) => AREA_IDS.findIndex(a => AREAS[a].name === n));
      assert.deepEqual(ix, ix.slice().sort((a, b) => a - b), `${s.address}: renovation out of order`);
    }
  }
  assert.ok(asIs > 10 && thin > 10, `only ${asIs} as-is sales and ${thin} thin margins`);
});

test('a house bought, left as it was and sold to an investor doesn\'t say the work was done', () => {
  const G = S.newGame(5);
  const l = G.listings.find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
  S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
  for (const a of AREA_IDS) G.deal.plan[a] = 0;
  S.startWork(G);
  assert.equal(G.deal.phase, 'ready');
  S.offerAsIs(G); S.resolve(G, 'sell');
  for (let i = 0; i < 6 && G.deal.phase !== 'closed'; i++) { if (G.deal.pending) S.resolve(G, 'ok'); else S.tick(G); }
  assert.equal(G.deal.summary.how, 'wholesale');
  assert.ok(G.deal.summary.lessons.includes('Sold as-is to an investor, who will do the work.'), G.deal.summary.lessons.join(' | '));
});

test('the 70% rule is worked on the price after the seller\'s credit, and credits name what you disclosed', () => {
  let named = 0, net = 0;
  for (let seed = 1; seed <= 200 && (named < 3 || net < 2); seed++) {
    const G = boughtAndBuilt(seed * 19 + 2);
    if (!G) continue;
    const d = G.deal, h = d.house;
    // Leave the costliest of its hidden problems in place, disclosed, and say the seller gave a credit when it was bought.
    const iid = h.issues.slice().sort((a, b) => M.issueCost(h, b) - M.issueCost(h, a))[0];
    if (iid) d.issues[iid].state = 'known';
    d.ledger.sellerCredit = 5000; d.price -= 5000;
    S.listHouse(G, S.agentRange(G, d).mid, false);
    for (let i = 0; i < 200 && d.phase !== 'closed'; i++) {
      const q = d.pending;
      if (q) { S.resolve(G, { offer: 'accept', final: 'accept', buyerInspection: 'credit', fha: 'walk', appraisal: 'match', crisis: q.canBorrow ? 'borrow' : 'sell', issue: 'leave' }[q.kind] || 'ok'); continue; }
      if (!S.canTick(G)) break;
      S.tick(G);
    }
    if (d.phase !== 'closed') continue;
    const s = d.summary;
    const rule = s.lessons.find(t => /70% rule/.test(t));
    if (rule) { assert.ok(rule.includes(`${S.money(d.ledger.price - 5000)} (after the seller's $5,000 credit)`), rule); net++; }
    const cr = s.lessons.find(t => /^Credits to the buyer/.test(t));
    if (iid && cr && d.issues[iid].state === 'known' && d.ledger.credits.some(c => /inspection/.test(c.label))) {
      assert.ok(cr.includes(`the ${ISSUES[iid].name.toLowerCase()} you disclosed`), cr);
      named++;
    }
  }
  assert.ok(named >= 3 && net >= 2, `only ${named} credit lessons and ${net} 70% lessons checked`);
});

test('the record\'s chart ends at today\'s cash, the sale just made included', () => {
  // A run whose first sale closed in a week the chart hadn't stored yet.
  const runs = [1, 2, 3, 4, 5, 6].map(k => playRun(k * 7919, { stop: g => g.flips.length >= 1 && !g.deal }));
  const G = runs.find(g => { const l = g.history[g.history.length - 1]; return l.w < g.week || l.c !== Math.round(g.cash); });
  assert.ok(G, 'every run happens to have today stored already');
  const last = G.history[G.history.length - 1];
  const svg = V.record(G)[0][1];
  const pathOf = cls => svg.match(new RegExp(`<path d="([^"]+)" class="${cls}"`))[1].trim().split(/[ML]/).filter(Boolean).map(p => p.trim().split(' ').map(Number));
  const worth = pathOf('worth-line'), cash = pathOf('cash-line faint');
  const dot = svg.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="3" class="worth-dot"/).slice(1).map(Number);
  assert.deepEqual(worth[worth.length - 1], dot, 'the line doesn\'t end at the dot');
  assert.ok(Math.abs(dot[0] - (4 + 332 * G.week / Math.max(52, G.week))) < 0.1, 'the line doesn\'t end at today');
  assert.equal(cash[cash.length - 1][0], dot[0], 'the cash behind it doesn\'t end at today');
  // (No house on the go: net worth is the cash.)
  assert.equal(S.worth(G), Math.round(G.cash));
  assert.ok(svg.includes(`aria-label="Net worth over time, $110,000 to ${S.money(G.cash)}, with cash behind it (${S.money(G.cash)} now) and a dot at each sale"`));
  assert.equal(G.history[G.history.length - 1], last, 'drawing the chart changed the save');
});

test('inspection fees on houses you walked away from get their own line, so the record adds up to the cash', () => {
  const G = S.newGame(9);
  for (let i = 0; i < 40 && !G.passed.length; i++) {
    const l = G.listings.find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'general').ok);
    S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'general');
    if (G.deal?.pending?.kind === 'inspection') S.inspectionChoice(G, 'walk');
  }
  playRun(0, { game: G, stop: g => g.flips.length >= 1 && !g.deal });
  const html = V.record(G)[0][1];
  const total = G.flips.reduce((s, f) => s + f.profit, 0);
  assert.ok(html.includes('<li><span>Inspection fees on houses you walked away from</span><b>−$450</b></li>'), 'no line for the walk-away fee');
  assert.ok(Math.abs(110000 + total - 450 - G.cash) < 5, `start ${110000} + net ${total} − 450 is not the cash ${G.cash}`);
  assert.ok(html.includes(`<li class="total"><span>Cash now</span><b>${S.money(G.cash)}</b></li>`));
});

// A house rented out runs on its own while you flip the next one: each house's ledger says what that house made (the
// flip's leaves out the rent that came in meanwhile, the rental's the flips), the record has one line per rental and
// still adds up to the cash, and a run worth counting has its rentals in it. Saved and opened again, it plays on the
// same; a rentals list that isn't one is refused.
test('a rental runs on its own while you flip the next house, and each ledger says what its house made', () => {
  let n = 0;
  for (let seed = 1; seed <= 80 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal;
    S.rentOut(G);
    const ownAt = S.ownCash(G, d), rentAt = d.ledger.rent, costsAt = d.ledger.rentCosts;
    // Flip the next house with the bot while the rental runs.
    playRun(0, { game: G, stop: g => g.flips.length >= 1 && !g.deal, maxWeeks: G.week + 200 });
    if (!G.flips.length || G.deal || !G.rentals.length) continue;
    const f = G.flips[0], rentMoved = d.own - ownAt;
    assert.ok(adds(f), `the flip's ledger adds to ${total(f.lines)}, its profit says ${f.profit}`);
    // Rent came in meanwhile, and what the rental moved is its rent less its costs (which can come to about nothing).
    assert.ok(d.ledger.rent > rentAt && Math.abs(rentMoved - (d.ledger.rent - rentAt - (d.ledger.rentCosts - costsAt))) < 2 && !f.lines.some(l => /^Rent/.test(l.label)), 'the rental moved no money, or the flip counted it');
    const { lines } = { lines: S.ledgerLines(d) }, owedOn = d.loan ? d.loan.purchase + d.loan.reno + d.loan.priv : 0;
    assert.ok(Math.abs(d.own - (total(lines) + owedOn)) <= lines.length + 2, 'the rental\'s money isn\'t its ledger');
    // The record: one line for the rental, and a sum-up that comes to the cash.
    const html = V.record(G)[0][1], plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.ok(plain.includes(`${d.house.address} ${HOODS[d.house.hood].name} · rented `), plain);
    const flips = G.flips.reduce((s, x) => s + x.profit, 0);
    assert.ok(Math.abs(110000 + flips + d.own - G.cash) < 5, `start + flips ${flips} + rental ${d.own} isn't the cash ${G.cash}`);
    assert.ok(html.includes('Your rentals so far: what they cost you, less the rent') && html.includes(`<li class="total"><span>Cash now</span><b>${S.money(G.cash)}</b></li>`));
    assert.equal(S.worth(G), Math.round(G.cash + S.agentRange(G, d).mid - owedOn));
    // Saved and opened again it plays on the same.
    const text = JSON.stringify(G), L = S.loadSave(text);
    assert.deepEqual(L, JSON.parse(text));
    S.waitMonth(G); S.waitMonth(L);
    assert.equal(JSON.stringify(L), JSON.stringify(G));
    const bad = JSON.parse(text); bad.rentals[0] = { phase: 'renting' };
    assert.equal(S.loadSave(JSON.stringify(bad)), null, 'a rental with no house loaded');
    // Sold later, the rental's ledger has its whole story, the rent included, and adds up.
    for (let i = 0; i < 30 && !S.leaseUp(d) && !G.deal; i++) S.waitMonth(G);
    if (!G.deal) S.sellRental(G, d.listingId);
    const s = G.deal === d ? sell(G) : null;
    if (!s) continue;
    assert.ok(adds(s) && s.rented >= 52 && s.lines.some(l => l.label === 'Rent collected'));
    n++;
  }
  assert.ok(n >= 3, `only ${n} runs`);
});

// Many rentals don't push the houses for sale down the screen: past three, the rest fold under them.
test('past three rentals, the rest fold under them on the listings', () => {
  const G = [3, 4, 5, 6, 7, 8].map(s => boughtAndBuilt(s * 31 + 7)).find(g => g && S.rentTerms(g).ok);
  S.rentOut(G);
  const r = G.rentals[0];
  G.rentals = [0, 1, 2, 3, 4].map(i => ({ ...JSON.parse(JSON.stringify(r)), listingId: 900 + i, house: { ...r.house, address: `${i + 1} Test St` } }));
  const html = V.town(G, { open: {} }).find(p => p[0] === 'rentals')[1];
  // (and with a rental, the line on what to do first is gone)
  assert.ok(!V.town(G, { open: {} }).map(p => p[1]).join('').includes('first-run'));
  const [shown, folded = ''] = html.split('<details');
  assert.equal((shown.match(/<li>/g) || []).length, 3);
  assert.ok(folded.includes('2 more rentals') && (folded.match(/<li>/g) || []).length === 2 && !folded.includes(' open>'), folded.slice(0, 200));
  // A rental asked about in the fold keeps the fold open.
  assert.ok(V.town(G, { open: {}, confirmSell: 904 }).find(p => p[0] === 'rentals')[1].includes('data-details="rentals" open'));
});

// Out of cash with no house on the go, a run that keeps a rental isn't over: the rental worth the most to you comes up
// with its tenant still in. Borrow, and it goes on renting, the loan's points and interest on its own ledger. Sell, and
// the tenant moves out and it comes back to be sold, with the usual choice (borrow to list it, or sell it as-is). Once
// the private lender has lent on it, it has to be sold, as the house on the go does. With some cash but under what a
// lender wants, the run goes on too, since a rental can be sold.
test('out of cash with only rentals, the one worth the most can borrow and keep its tenant, or be sold', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  const sheet = G => text(V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', view: 'after', open: {} })));
  const rented = seed => {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) return null;
    const d = G.deal;
    S.rentOut(G);
    G.cash = 5000;
    S.waitMonth(G);
    assert.ok(!G.over && !G.deal, 'a run with a rental ended with $5,000');
    G.cash = -3000;
    S.waitMonth(G);
    assert.ok(!G.over, 'a run with a rental went broke');
    assert.equal(G.deal, d, 'the rental didn\'t come up');
    return { G, d };
  };
  let n = 0;
  for (let seed = 1; seed <= 80 && n < 3; seed++) {
    const r = rented(seed);
    if (!r) continue;
    let { G, d } = r;
    // The tenant is still in, and the choice is borrow or sell.
    assert.equal(d.phase, 'renting');
    assert.ok(d.pending?.kind === 'crisis' && d.pending.rental && d.pending.canBorrow);
    assert.ok(!S.rentalsOf(G).includes(d));
    const said = sheet(G);
    assert.ok(said.includes(`You're ${S.money(-G.cash)} short with no house on the go, and this is the rental worth the most to you. Borrow, and the tenant stays`) && said.includes('the tenant stays') && said.includes('Sell it'), said);
    // A reload with the choice up keeps it.
    const back = S.loadSave(JSON.stringify(G));
    assert.ok(back && back.deal.phase === 'renting' && back.deal.pending.rental);
    // Borrow: it's back on your rentals, still rented, with the loan and its points on its own ledger.
    const amount = d.pending.amount, cash = G.cash, empty = d.rental.vacantUntil, points = d.ledger.points;
    S.resolve(G, 'borrow');
    assert.equal(G.deal, null, 'the rental is still the house on the go');
    assert.ok(S.rentalsOf(G).includes(d) && d.phase === 'renting' && d.rental.vacantUntil === empty && d.rental.end == null, 'the tenant didn\'t stay');
    assert.equal(d.loan.priv, amount);
    assert.equal(Math.round(d.ledger.points - points), M.round(amount * 0.03, 10));
    assert.ok(Math.abs(G.cash - (cash + amount - M.round(amount * 0.03, 10))) < 1);
    assert.ok(/The tenant stays\.$/.test(d.log[d.log.length - 1].text));
    // The top bar says it's a private loan, not a mortgage.
    const bar = V.header(G, { screen: 'town' });
    assert.ok(bar.includes(`Private loan <b>${S.money(amount, { short: true })}</b>`) && bar.includes(`Rental mortgages <b>${S.money(d.loan.purchase, { short: true })}</b>`), bar);
    // It keeps renting, the private loan's interest in its costs.
    const costs = d.ledger.rentCosts, priv = d.ledger.privCost;
    S.waitMonth(G);
    assert.ok(d.ledger.rentCosts - costs >= 4 * amount * 0.15 / 52 - 1 && d.ledger.privCost > priv, 'the private loan\'s interest isn\'t on the rental');
    assert.ok(Math.abs(S.rentalMonth(d).costs - S.rentalMonth({ ...d, loan: { ...d.loan, priv: 0 } }).costs - amount * 0.15 / 12) < 1);
    // Short again, the private lender has lent on it: it has to be sold, as-is.
    G.cash = -2000;
    S.waitMonth(G);
    assert.equal(G.deal, d);
    assert.equal(d.phase, 'ready');
    assert.ok(d.pending?.kind === 'crisis' && !d.pending.rental && !d.pending.canBorrow);
    assert.ok(sheet(G).includes('so the rental worth the most to you comes back to be sold, and its tenant has moved out. The private lender has already lent on it, so it sells as-is.'), sheet(G));
    S.resolve(G, 'sell');
    const s = sell(G);
    assert.ok(s && s.how === 'wholesale' && adds(s), 'the forced sale\'s ledger');
    assert.ok(s.lessons.some(l => /^You ran out of cash while it was rented out/.test(l)), s.lessons.join(' | '));
    // Sell from the start: the tenant moves out and it comes back to be sold, with the usual choice.
    ({ G, d } = rented(seed));
    S.resolve(G, 'sell');
    assert.equal(G.deal, d);
    assert.equal(d.phase, 'ready');
    assert.ok(d.pending?.kind === 'crisis' && !d.pending.rental && d.pending.canBorrow);
    assert.ok(/Out of cash, so this one has to be sold/.test(d.log.map(e => e.text).join(' ')));
    // The sheet says why this house is back, not that its own bills ran the cash out.
    const why = sheet(G);
    assert.ok(why.includes(`You're ${S.money(-G.cash)} short with no house on the go, so the rental worth the most to you comes back to be sold, and its tenant has moved out. Borrow to carry it while you list it, or sell it as-is.`) && !why.includes('The bills don\'t stop'), why);
    S.resolve(G, 'sell');
    const s2 = sell(G);
    assert.ok(s2 && s2.how === 'wholesale' && adds(s2), 'the forced sale\'s ledger');
    n++;
  }
  assert.ok(n >= 3, `only ${n} runs`);
});

// A rental borrowed on keeps renting and sells the usual way later: its ledger adds up, the private loan paid off at
// the sale.
test('a rental borrowed on and kept sells later with a ledger that adds up', () => {
  let n = 0;
  for (let seed = 1; seed <= 80 && n < 2; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal;
    S.rentOut(G);
    G.cash = -3000;
    S.waitMonth(G);
    if (G.deal !== d || !d.pending?.rental) continue;
    S.resolve(G, 'borrow');
    G.cash += 400000;
    for (let i = 0; i < 20 && !S.leaseUp(d); i++) S.waitMonth(G);
    assert.ok(S.sellRental(G, d.listingId), 'the rental can\'t be sold once its lease is up');
    const cash = G.cash, s = sell(G);
    assert.ok(s && s.how === 'sold' && adds(s), 'the ledger doesn\'t add up');
    assert.ok(s.lines.some(l => l.label === 'Loan points and fees'));
    assert.ok(G.cash - cash < s.lines.find(l => l.strong).amount - d.loan.priv - d.loan.purchase + 1, 'the private loan wasn\'t paid off at the sale');
    n++;
  }
  assert.equal(n, 2, 'setup');
});

// Short by more than the private lender's loan would cover (as after a forced sale that closed for less than was owed),
// borrowing couldn't keep the tenant in, so the card doesn't offer it: the rental worth the most comes back to be sold,
// its tenant moved out, and with the loan not covering it either, it sells as-is. (It offered 'the tenant stays', took
// the points, and moved the tenant out anyway; then it offered Borrow to list it, which took the points and still left
// it to be sold as-is.)
test('out of cash with only rentals by more than the loan would cover, the rental comes back to be sold as-is', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  let n = 0;
  for (let seed = 1; seed <= 80 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal;
    S.rentOut(G);
    G.cash = -150000;
    S.waitMonth(G);
    assert.equal(G.deal, d, 'the rental didn\'t come up');
    const p = d.pending;
    assert.ok(p?.kind === 'crisis' && p.amount - M.round(p.amount * 0.03, 10) < -G.cash, 'setup: the loan covers it');
    assert.equal(d.phase, 'ready', 'the tenant stayed in for a loan that can\'t keep it rented');
    assert.ok(!p.rental && !p.canBorrow && p.wontCover && d.rental.end === G.week, 'a loan that can\'t cover it is offered');
    const html = V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', view: 'after', open: {} })), said = text(html);
    assert.ok(!said.includes('tenant stays') && !html.includes('data-c="borrow"'), said);
    assert.ok(said.includes(`comes back to be sold, and its tenant has moved out. The private lender would lend only ${S.money(p.amount)}, ${S.money(p.amount - M.round(p.amount * 0.03, 10))} after its points, so it sells as-is.`), said);
    S.resolve(G, 'sell');
    const s = sell(G);
    assert.ok(s && s.how === 'wholesale' && adds(s), 'the forced sale\'s ledger');
    n++;
  }
  assert.equal(n, 3, 'setup');
});

// A rental that comes back because the cash ran out by more than it has in it comes back with its start below zero, as
// the house on the go counts it, and the floor on what it tied up made that $1: its ledger said 'A 3157200% return on
// the $1 of your cash it tied up', or 'You lost the $1 you started with'. A house rented out counts the most cash it had
// in it at once, and below zero at the end it says how far on its own (that isn't all you started with). A ledger kept
// with the $1 leaves the figure out.
test('a rental sold because the cash ran out says what cash it tied up, not $1', () => {
  const head = (G, sum) => V.ledger(G, { tab: 'inside' }, sum, false)[0][1].match(/<small>([^<]*)<\/small>/)[1];
  const k = n => S.money(n, { short: true });
  let n = 0;
  for (let seed = 1; seed <= 80 && n < 4; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal;
    S.rentOut(G);
    const putIn = -S.ownCash(G, d);
    for (let i = 0; i < 3; i++) S.tick(G);
    // Short by a little more than the rental has in it, or by far more.
    G.cash = n % 2 ? -150000 : S.ownCash(G, d) - 2000;
    S.waitMonth(G);
    assert.equal(G.deal, d, 'the rental didn\'t come up');
    assert.ok(d.cashStart < 0, `setup: its start is ${d.cashStart}`);
    S.resolve(G, 'sell');
    const s = sell(G, { crisis: 'sell' });
    assert.ok(s && s.how === 'wholesale' && adds(s), 'the forced sale\'s ledger');
    assert.equal(s.invested, Math.round(d.cashStart - d.minCash));
    assert.ok(s.invested >= putIn - 1 && Math.abs(s.roi - s.profit / s.invested) < 1e-3, `it tied up ${s.invested}, with ${putIn} in it when it was rented`);
    const said = head(G, s), how = `Rented out ${S.rentSpan(s.rented)}, then sold as-is.`;
    assert.ok(said.startsWith(`${how} `) && said.includes(`${k(s.invested)} of your cash`) && !said.includes('you started with'), said);
    if (s.profit >= 0) assert.ok(Math.round(s.roi * 100) < 1000, said);
    const short = s.endCash < 0 ? ` You came out ${k(-s.endCash)} short.` : '';
    assert.ok(said.endsWith(short || '.'), said);
    // Closed before this, with the $1 kept: no figure, and below zero, how far.
    assert.equal(head(G, { ...s, invested: 1, roi: s.profit }), how + short);
    n++;
  }
  assert.equal(n, 4, 'setup');
});

// Out of cash on the house on the go by more than the private lender's loan, less its 3 points, would cover: the card
// has no Borrow, says what the loan would have been, and the house sells as-is with no points paid. (Borrowing took the
// points and the card came straight back with only the sale.) Short by less, Borrow is there as before.
test('an out-of-cash card offers the private loan only when it covers what you\'re short', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  const shortBy = (seed, cash) => {
    const G = justBought(seed);
    if (!G.deal) return null;
    S.startWork(G);
    // The house's own cash moves the same (its start with it), so its ledger still adds up.
    G.deal.cashStart += cash - G.cash;
    G.cash = cash;
    for (let i = 0; i < 20 && G.deal.pending?.kind !== 'crisis'; i++) {
      const q = G.deal.pending;
      if (q) S.resolve(G, { issue: 'leave', sloppy: 'keep', walkoff: 'gc' }[q.kind] || 'ok'); else S.tick(G);
    }
    return G;
  };
  let n = 0;
  for (let seed = 1; seed <= 40 && n < 3; seed++) {
    const G = shortBy(seed, -100000), d = G?.deal, p = d?.pending;
    if (p?.kind !== 'crisis' || d.phase !== 'reno') continue;
    const points = M.round(p.amount * 0.03, 10);
    assert.ok(p.amount - points < -G.cash, 'setup: the loan covers it');
    assert.ok(!p.canBorrow && p.wontCover && !p.rental, 'a loan that can\'t cover it is offered');
    const html = V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', view: 'after', open: {} })), said = text(html);
    assert.ok(!html.includes('data-c="borrow"') && /class="btn primary" data-act="resolve" data-c="sell"/.test(html), html);
    assert.ok(said.includes(`You're ${S.money(-G.cash)} short.`) && said.includes(`The private lender would lend only ${S.money(p.amount)}, ${S.money(p.amount - points)} after its points, so it sells as-is.`), said);
    const paid = d.ledger.points || 0;
    S.resolve(G, 'sell');
    assert.ok(d.phase === 'wholesale' && !d.privateUsed && !d.loan?.priv && (d.ledger.points || 0) === paid, 'the points were paid');
    const s = sell(G);
    assert.ok(s && s.how === 'wholesale' && adds(s), 'the forced sale\'s ledger');
    assert.ok(!s.lessons.some(l => /private loan/.test(l)), s.lessons.join(' | '));
    // Short by less than the loan covers, from the same start: Borrow, and it keeps the job going.
    const H = shortBy(seed, -1000), q = H.deal.pending;
    assert.ok(q?.kind === 'crisis' && q.canBorrow && !q.wontCover, 'a loan that covers it isn\'t offered');
    assert.ok(V.sheetHTML(V.decision(H, { screen: 'deal', tab: 'inside', view: 'after', open: {} })).includes('data-c="borrow"'));
    S.resolve(H, 'borrow');
    assert.ok(H.cash >= 0 && H.deal.phase === 'reno' && H.deal.loan.priv === q.amount);
    n++;
  }
  assert.equal(n, 3, 'setup');
});

// A save made with an out-of-cash card up, from before the loan had to cover the shortfall: loaded, its card offers the
// loan only when it covers it, as a new card would, without changing the save it was handed. One the loan covers loads
// as it was, to the dollar.
test('an out-of-cash card in an old save offers the loan only when it covers the shortfall', () => {
  const text = readFileSync(new URL('./fixtures/crisis.json', import.meta.url), 'utf8');
  const C = JSON.parse(text), p = C.deal.pending, net = p.amount - M.round(p.amount * 0.03, 10);
  assert.ok(p.canBorrow && !p.wontCover && C.cash > -net, 'setup');
  // Short by exactly what the loan leaves after its points: offered. (The house's own cash moves the same, its start
  // with it, so its ledger still adds up.)
  const at = cash => { const x = JSON.parse(text); x.deal.cashStart += cash - x.cash; x.cash = cash; return x; };
  const even = at(-net);
  assert.deepEqual(S.loadSave(JSON.stringify(even)), even);
  // A dollar more: not.
  const old = at(-net - 1);
  const before = JSON.stringify(old), G = S.loadSave(old);
  assert.equal(JSON.stringify(old), before, 'loading changed the save it was handed');
  assert.ok(!G.deal.pending.canBorrow && G.deal.pending.wontCover && G.deal.pending.amount === p.amount);
  const html = V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', view: 'after', open: {} }));
  assert.ok(!html.includes('data-c="borrow"') && html.includes(`The private lender would lend only ${S.money(p.amount)}`), html);
  // It plays: the house sells as-is and the ledger adds up.
  S.resolve(G, 'sell');
  assert.equal(G.deal.phase, 'wholesale');
  const s = sell(G);
  assert.ok(s && s.how === 'wholesale' && adds(s), 'the forced sale\'s ledger');
});

test('past runs read as one line each, and money says $1M', () => {
  const runs = [{ result: 'won', flips: 9, weeks: 260, cash: 1184606 }, { result: 'broke', flips: 1, weeks: 16, cash: 12345 }];
  const html = V.title(null, {}, runs)[0][1];
  assert.ok(html.includes('<span><b>Made $1M</b> · 9 flips · 5.0 yrs · ended with $1.18M</span>'), 'the won run');
  assert.ok(html.includes('<span><b>Went broke</b> · 1 flip · 0.3 yrs · ended with $12K</span>'), 'the broke run');
  assert.equal(S.money(1000000, { short: true }), '$1M');
  assert.equal(S.money(1250000, { short: true }), '$1.25M');
  assert.equal(S.money(1200000, { short: true }), '$1.2M');
});

// A planned listing's card says what the plan would make at the asking price, coloured the way the offer sheet colours
// it (green within the 70% rule, amber when thin, red for a loss), so planned houses can be compared at a glance.
test('a planned listing\'s card says what the plan makes or loses at the asking price', () => {
  const { G, l, at } = planned(3);
  const cards = () => V.town(G, {}).map(p => p[1]).join('');
  const line = p => {
    const o = V.outlook(p, l.asking);
    return `Your plan: ${S.money(p.cost)} of work · <b class="${{ good: 'up', thin: 'thin', loss: 'down' }[o]}">${p.profit < 0 ? 'loses' : 'makes'} about ${S.money(M.round(Math.abs(p.profit), 1000))}</b> at asking${o === 'thin' ? `, over the 70% rule by ${S.money(l.asking - V.ruleLine(p))}` : ''}</div>`;
  };
  assert.ok(at(l.asking).profit > 0);
  assert.ok(cards().includes(line(at(l.asking))), 'the card doesn\'t say what the plan makes');
  // Asking $5,000 over the 70% rule and still making money: amber, saying by how much (not 'a thin margin', the
  // ledger's words for a profit under 5% of the sale).
  const asked = l.asking;
  l.asking = V.ruleLine(at(l.asking)) + 5000;
  assert.ok(at(l.asking).profit > 1000, 'setup: not making money over the rule');
  assert.ok(cards().includes(line(at(l.asking))) && cards().includes('at asking, over the 70% rule by $5,000</div>'), 'the card doesn\'t say how far over the rule the asking is');
  l.asking = asked;
  // Everything high-end: a loss, in red.
  for (const a of AREA_IDS) l.draft.plan[a] = M.tierUseful(l.house.levels, a, 3) ? 3 : 0;
  assert.ok(at(l.asking).profit < 0);
  assert.ok(cards().includes(line(at(l.asking))) && cards().includes('<b class="down">loses about'), 'the card doesn\'t say what the plan loses');
  assert.equal(cards().match(/Your plan:/g).length, 1, 'a card with no plan shows one');
});

// A house you planned that sells to another buyer while you wait goes on the list of houses that got away, with what
// it was asking; one you only looked at, or never opened, doesn't. (Hot listings sell four months in five.)
test('a house you planned that sells to someone else says so; one you didn\'t plan doesn\'t', () => {
  const G = S.newGame(21);
  const none = Object.fromEntries(AREA_IDS.map(a => [a, 0]));
  const [planned, looked, never] = G.listings;
  for (const l of [planned, looked, never]) l.kind = 'hot';
  planned.draft = { plan: { ...none, kitchen: 1 }, contractor: 'gc' };
  looked.draft = { plan: { ...none }, contractor: 'gc' };
  for (let i = 0; i < 24 && [planned, looked, never].some(l => G.listings.includes(l)); i++) S.waitMonth(G);
  assert.ok(![planned, looked, never].some(l => G.listings.includes(l)), 'the listings never sold');
  const said = l => G.passed.filter(p => p.address === l.house.address);
  assert.deepEqual(said(planned).map(p => Object.keys(p).join()), ['w,address,text']);
  assert.equal(said(planned)[0].text, `Sold to another buyer before you made an offer. It was asking ${S.money(planned.asking)}.`);
  assert.deepEqual([said(looked).length, said(never).length], [0, 0], 'a house nobody planned is on the list');
  // It changes nothing else: the same seed and the same waits leave the same random numbers.
  const H = S.newGame(21);
  H.listings.slice(0, 3).forEach(l => { l.kind = 'hot'; });
  for (let i = 0; i < G.week / 4; i++) S.waitMonth(H);
  assert.equal(H.rng, G.rng, 'noting a planned house used the random numbers');
});

// A run is one row in past runs, found by its seed, however many times it's recorded: the win stays as it was, and
// where the run ended (after Keep flipping, Start over, or going broke) is added to it. A run that stops with a house
// is worth its cash plus the house at the agent's number, less what's owed. The fastest win is kept, and shown first.
test('past runs keep one row per run: the whole career after a win, a house in hand, and the fastest win', () => {
  const title = runs => V.title(null, {}, runs)[0][1];
  const G = S.newGame(7);
  const flip = { address: '1 Test St', hood: 'maple', weeks: 20, profit: 90000, how: 'sold' };
  G.flips = Array(9).fill(flip); G.week = 250; G.cash = 1178833; G.won = { week: 250, flips: 9, cash: 1178833 };
  let runs = S.recordRun([], G, 'won', 1);
  assert.deepEqual(runs, [{ seed: 7, result: 'won', weeks: 250, flips: 9, cash: 1178833, at: 1, end: { result: null, weeks: 250, flips: 9, cash: 1178833, worth: 1178833 } }]);
  assert.ok(title(runs).includes('<span><b>Made $1M</b> · 9 flips · 4.8 yrs · ended with $1.18M</span>'), 'a win just kept going reads as the win');
  // Ten more years of Keep flipping, then Start over.
  G.flips = Array(28).fill(flip); G.week = 770; G.cash = 4863303;
  runs = S.recordRun(runs, G, 'quit', 2);
  assert.equal(runs.length, 1, 'a second row for the same run');
  assert.deepEqual([runs[0].result, runs[0].weeks, runs[0].flips, runs[0].cash, runs[0].at], ['won', 250, 9, 1178833, 1], 'the win changed');
  assert.deepEqual(runs[0].end, { result: 'quit', weeks: 770, flips: 28, cash: 4863303, worth: 4863303 });
  assert.equal(S.recordRun(runs, G, 'broke', 3), null, 'a run that ended was recorded again');
  const html = title(runs);
  assert.ok(html.includes('<span><b>Made $1M</b> in 4.8 yrs, kept going: 28 flips, ended with $4.86M</span>'), 'the career after the win');
  assert.ok(html.includes('<p class="best"><b>Best:</b> $1M in 4.8 years, 9 flips</p>'), 'no Best line');
  // Started over with a house listed: its worth counts the house at the agent's number, less what's owed.
  const H = boughtAndBuilt(11), d = H.deal;
  H.flips = Array(4).fill(flip);
  const owed = d.loan.purchase + d.loan.reno + d.loan.priv, worth = Math.round(H.cash + S.agentRange(H, d).mid - owed);
  const quit = S.recordRun([], H, 'quit', 4);
  assert.equal(quit[0].end.worth, worth);
  assert.ok(title(quit).includes(`<span><b>Started over</b> · 4 flips · ${(H.week / 52).toFixed(1)} yrs · worth ${S.money(worth, { short: true })}</span>`), 'a run started over with a house doesn\'t say what it was worth');
  // Going broke is recorded once, however many times it's asked.
  const B = S.newGame(9);
  B.over = { week: 40, reason: 'broke' }; B.cash = 12000;
  const broke = S.recordRun([], B, 'broke', 5);
  assert.equal(broke[0].result, 'broke');
  assert.equal(S.recordRun(broke, B, 'broke', 6), null);
  // Twenty newer runs don't push the fastest win off the list.
  let many = runs;
  for (let i = 0; i < 25; i++) many = S.recordRun(many, { ...S.newGame(100 + i), flips: [flip] }, 'quit', 10 + i);
  assert.equal(many.length, 21);
  assert.equal(many[20].seed, 7, 'the fastest win fell off');
});

// A bankroll prices have left behind can only wait, so the run also ends after twelve months in a row, with no house, in
// which nothing for sale was within reach: no listing could be bought with hard money at a price its seller would take
// (the cheapest way in: the inspection waived). The town says so from the third month; owning a house, or a month with
// something in reach, starts the count again. The end card and past runs say what happened.
test('a year with nothing for sale within reach ends the run', () => {
  const G = S.newGame(7);
  // The cheapest buy really is the least the seller takes, and the check is the offer sheet's.
  const l = G.listings.find(x => x.kind !== 'hot');
  const t = S.cheapestBuy(G, l);
  assert.equal(S.makeOffer(JSON.parse(JSON.stringify(G)), l.id, t.amount, 'hard', 'none').status, 'accepted');
  assert.notEqual(S.makeOffer(JSON.parse(JSON.stringify(G)), l.id, t.amount - 500, 'hard', 'none').status, 'accepted');
  assert.ok(S.withinReach(G, l));
  // Prices three times where they started, and $15,000: nothing a seller would take can be financed.
  G.cash = 15000; G.market.index = 3;
  for (const x of G.listings) x.reserve = 1e7;
  const town = () => V.town(G, { open: {} }).map(p => p[1]).join('');
  let again = false;
  for (let mo = 1; mo <= 12; mo++) {
    S.waitMonth(G);
    assert.ok(!G.listings.some(x => S.withinReach(G, x)), `month ${mo}: a house in reach`);
    if (mo === 5 && !again) {
      // A month in reach (here, cash for a month) starts the count again.
      assert.equal(G.dry, 5);
      G.cash = 2e6; S.waitMonth(G); assert.equal(G.dry, 0); G.cash = 15000;
      for (const x of G.listings) x.reserve = 1e7;
      mo = 0; again = true;
      continue;
    }
    assert.equal(G.dry, mo);
    assert.equal(!!G.over, mo === 12, `month ${mo}`);
    assert.equal(town().includes('Nothing for sale has been within your reach'), mo >= 3 && mo < 12, `month ${mo}: the warning`);
    if (mo === 4) assert.ok(town().includes('within your reach for 4 months: no seller would take a price you could finance. After 12 months of that, the run is over.'));
  }
  assert.deepEqual(G.over, { week: G.week, reason: 'priced-out' });
  const card = V.sheetHTML(V.endCard(G));
  assert.ok(card.includes('<h3>Nothing in Ashby Falls you can finance</h3>'), card);
  assert.ok(card.includes('For a year, nothing for sale was within your reach: with $15,000 you couldn\'t close on any house, with hard money, at a price its seller would take.'));
  const runs = S.recordRun([], G, 'priced-out');
  assert.ok(V.title(null, {}, runs)[0][1].includes('<b>Priced out</b> · 0 flips'));
  assert.ok(V.title(null, {}, [])[0][1].includes('or go a year with nothing for sale you can finance, and you\'re out.'));
  // With a house, the months don't count.
  const H = playRun(11 * 7919, { stop: g => g.deal?.phase === 'reno' });
  H.dry = 7;
  const turn = Math.floor(H.week / 4) * 4 + 4;
  for (let i = 0; i < 40 && H.week < turn; i++) {
    if (H.deal.pending) S.resolve(H, { issue: 'fix', sloppy: 'keep', walkoff: 'gc', crisis: 'borrow' }[H.deal.pending.kind] || 'ok');
    else S.tick(H);
  }
  assert.ok(H.week >= turn && H.deal);
  assert.equal(H.dry, 0);
});

// Start over keeps the run in past runs with its record and ledgers, for the last five, and says so; so does the end card.
test('Start over and the end card say what happens to the ledgers', () => {
  const G = S.newGame(5), flip = { address: '1 Test St', hood: 'maple', weeks: 20, profit: 9000, how: 'sold' };
  const confirm = () => V.title(G, { confirmNew: true }, [])[0][1].match(/<div class="confirm"><p>([^<]*)<\/p>/)[1];
  G.deal = { house: {} };
  assert.equal(confirm(), 'Start over? This run ends here. Past runs keeps it, with its record, until 5 newer runs have ended.');
  G.flips = [flip];
  assert.equal(confirm(), 'Start over? This run ends here. Past runs keeps it, with its record and its 1 ledger, until 5 newer runs have ended.');
  G.flips = Array(37).fill(flip);
  assert.equal(confirm(), 'Start over? This run ends here. Past runs keeps it, with its record and its 37 ledgers, until 5 newer runs have ended.');
  G.deal = null; G.over = { week: 300, reason: 'broke' }; G.cash = 9000;
  assert.ok(V.sheetHTML(V.endCard(G)).includes('The ledgers stay in your record, and under Past runs once you start a new one.'));
});

// The record reads as a career: net worth (cash plus the house at the agent's number, less what's owed) as the line with
// cash faint behind it, a dot at each sale, the point where $1M came; the flips by neighborhood; the best flip, opening
// its ledger; and each ledger says where it ranks. Net worth is saved with the cash every other week where it differs.
test('the record charts net worth, sums up each neighborhood, and ranks each flip', () => {
  const G = playRun(41, { style: 'sensible', maxWeeks: 400, mode: 'standard', keepGoing: true });
  assert.ok(G.won && G.flips.length >= 6, `${G.flips.length} flips, won ${!!G.won}`);
  // History: net worth where a house made it differ, never otherwise.
  const withHouse = G.history.filter(p => p.n != null);
  assert.ok(withHouse.length > G.history.length / 3, 'net worth wasn\'t kept');
  assert.ok(G.history.every(p => p.n == null || p.n !== p.c), 'net worth kept where it\'s the cash');
  const rec = V.record(G)[0][1];
  assert.ok(/<path d="M[^"]+" class="cash-line faint"\/>\s*<path d="M[^"]+" class="worth-line"\/>/.test(rec), 'no net worth line over a faint cash line');
  assert.equal((rec.match(/class="sale (up|thin|down|even)"/g) || []).length, G.flips.length, 'not a dot for each sale');
  assert.ok(rec.includes('class="won"') && rec.includes(`$1M, ${V.when(G.won.week)}</text>`), 'the win isn\'t marked');
  assert.ok(rec.includes('Net worth is the cash plus what the houses would sell for'), 'net worth isn\'t explained');
  // By neighborhood.
  for (const h of new Set(G.flips.map(f => f.hood))) {
    const l = G.flips.filter(f => f.hood === h), net = l.reduce((t, f) => t + f.profit, 0);
    const row = new RegExp(`<tr><th>${HOODS[h].name}</th><td>${l.length}</td><td class="[a-z]*">[+−]\\$[\\d.]+[KM]</td><td>${Math.round(l.reduce((t, f) => t + f.weeks, 0) / l.length)}</td></tr>`);
    assert.ok(row.test(rec), `no row for ${h} (${l.length} flips, ${net})`);
  }
  // The best flip opens its ledger.
  const best = G.flips.reduce((b, f, i) => (f.profit > G.flips[b].profit ? i : b), 0);
  assert.ok(rec.includes(`<h3 class="h">Best flip</h3><ul class="flips"><li><button data-act="flip" data-i="${best}">`), 'the best flip doesn\'t open its ledger');
  // Each ledger ranks its flip; one just closed counts itself.
  const order = G.flips.map(f => f.profit).sort((a, b) => b - a);
  const said = i => V.ledger(G, {}, G.flips[i], false).map(p => p[1]).join('').match(/<p class="rank">([^<]*)<\/p>/)?.[1];
  assert.equal(said(best), 'Your best flip so far');
  const third = G.flips.findIndex(f => f.profit === order[2]);
  assert.equal(said(third), `3rd of ${G.flips.length} by profit`);
  const one = { ...G, flips: G.flips.slice(0, 1) };
  assert.equal(V.ledger(one, {}, G.flips[0], false).map(p => p[1]).join('').includes('class="rank"'), false, 'a first flip is ranked');
  assert.match(V.ledger(one, {}, G.flips[1], true).map(p => p[1]).join(''), /<p class="rank">(Your best flip so far|2nd of 2 by profit)<\/p>/);
  assert.equal(V.ledger(G, {}, G.flips[best], false, true).map(p => p[1]).join('').match(/<p class="rank">([^<]*)<\/p>/)[1], 'The run\'s best flip');
  // A save from before net worth was kept draws its points as cash.
  const old = JSON.parse(JSON.stringify(G));
  for (const p of old.history) delete p.n;
  assert.ok(/class="worth-line"/.test(V.record(S.loadSave(JSON.stringify(old)))[0][1]));
});

// A ledger offers to save its before and after as a picture, except in the one-file copy (whose host may block
// downloads); once made, the picture shows with Download it, and Share it where the share sheet takes files.
test('a ledger offers to save its before and after, and shows the picture once made', () => {
  const G = playRun(41, { style: 'sensible', maxWeeks: 150, mode: 'standard' }), sum = G.flips[0];
  const html = ui => V.ledger(G, ui, sum, false).map(p => p[1]).join('');
  assert.ok(html({}).includes(`<button class="btn wide" data-act="save-pic" data-key="${sum.id}:${sum.closedWeek}">Save the before and after</button>`));
  assert.ok(!html({ single: true }).includes('save-pic'), 'the one-file copy offers a picture');
  const pic = { key: `${sum.id}:${sum.closedWeek}`, url: 'blob:x', w: 1200, h: 786, name: 'as-is-x.png', share: true };
  assert.ok(html({ pic }).includes('<img src="blob:x"') && html({ pic }).includes('data-act="share-pic"') && html({ pic }).includes('download="as-is-x.png"'));
  assert.ok(!html({ pic: { ...pic, share: false } }).includes('share-pic'), 'Share it where the share sheet can\'t take it');
  assert.ok(V.ledger(G, { pic }, G.flips[1], false).map(p => p[1]).join('').includes('data-act="save-pic"'), 'another ledger shows this one\'s picture');
  // The picture's drawings are the ledger's: outside when the outside changed, else inside.
  const art = V.beforeAfter(sum, V.ledgerTab({}, sum));
  assert.ok(art.before.startsWith('<svg') && art.after.startsWith('<svg') && [250 / 400, 300 / 400].includes(art.aspect));
});

// A run copies to another device as a code: gzipped where the browser can, plain where it can't, either read back as the
// save it was, whatever spaces and line breaks a message app adds; a save pasted as stored reads too, and anything else
// (a cut-off code, other text) reads as nothing.
test('a run copies as a code and reads back as the same save', async () => {
  const G = playRun(41, { style: 'sensible', maxWeeks: 200, mode: 'standard' }), text = JSON.stringify(G);
  const code = await S.runCode(text);
  assert.match(code, /^asis1z\.[A-Za-z0-9_-]+$/);
  assert.ok(code.length < text.length / 3, `the code is ${code.length} for a ${text.length} save`);
  assert.equal(await S.readCode(code), text);
  assert.equal(await S.readCode(`  ${code.replace(/(.{70})/g, '$1\n')} \n`), text, 'line breaks broke the code');
  assert.deepEqual(S.loadSave(await S.readCode(code)), S.loadSave(text));
  const CS = globalThis.CompressionStream;
  try {
    delete globalThis.CompressionStream;
    const plain = await S.runCode(text);
    assert.match(plain, /^asis1j\./);
    assert.equal(await S.readCode(plain), text);
  } finally { globalThis.CompressionStream = CS; }
  assert.equal(await S.readCode(text), text, 'a save pasted as stored');
  for (const bad of [code.slice(0, -40), 'asis1z.', 'hello', '', null, 'asis2z.abc', `asis1j.${'!'.repeat(8)}`]) assert.equal(await S.readCode(bad), null, `read ${String(bad).slice(0, 20)}`);
  // Opened again where its line has already ended, it gets a line of its own (and its town stays its own).
  const quit = S.recordRun([], G, 'quit', 1);
  assert.equal(S.recordRun(quit, G, 'quit', 2), null);
  const again = S.reopened(quit, S.loadSave(text), 77);
  assert.deepEqual([again.seed, S.townOf(again), again.rng, again.week], [77, G.seed, G.rng, G.week]);
  assert.equal(S.recordRun(quit, again, 'broke', 3).length, 2, 'the run opened again isn\'t recorded');
  // Where its line is still going (a win played on) or there's none, it's the same run.
  assert.equal(S.reopened([], G, 77), G);
  assert.equal(S.reopened([{ seed: G.seed, result: 'won', end: { result: null } }], G, 77), G);
});

// A code is text from somewhere else: a run in one that would add to the page what the game didn't draw (markup in a
// name or a text), or whose seed, mode or town the game wouldn't make, reads as no run. Every save the game writes reads
// as itself, the saved runs from earlier versions too, and a save in this browser is checked as it always was. A new
// run's mode is one of the game's own by name: 'constructor', which every object answers to, is no mode.
test('a code that would add to the page, or names a mode the game hasn\'t got, reads as no run', () => {
  const G = playRun(41, { style: 'sensible', maxWeeks: 200, mode: 'standard' }), text = JSON.stringify(G);
  assert.ok(G.flips.length && G.listings.length);
  assert.deepEqual(S.loadCopy(text), S.loadSave(text));
  const dir = new URL('./fixtures/', import.meta.url);
  for (const f of readdirSync(dir)) assert.ok(S.loadCopy(readFileSync(new URL(f, dir), 'utf8')), `the saved run ${f} doesn't read from a code`);
  for (const [what, change] of [
    ['markup in an address', x => { x.listings[0].house.address += '"><img src=x onerror="alert(1)">'; }],
    ['a quote in a colour', x => { x.flips[0].house.colors.siding = '#fff" onload="alert(1)'; }],
    ['markup in a name', x => { x.comps['<b>'] = []; }],
    ['a seed that isn\'t a number', x => { x.seed = '1" autofocus onfocus="alert(1)'; }],
    ['a mode the game hasn\'t got', x => { x.mode = 'constructor'; }],
    ['a town that isn\'t one', x => { x.town = -1; }],
  ]) {
    const x = JSON.parse(text);
    change(x);
    assert.equal(S.loadCopy(JSON.stringify(x)), null, `a code with ${what} reads as a run`);
    assert.ok(S.loadSave(JSON.stringify(x)), `a save in this browser with ${what} is checked differently now`);
  }
  for (const mode of ['constructor', '__proto__', 'toString']) {
    const N = S.newGame(1, { mode });
    assert.deepEqual([N.mode, N.cash, N.start], [undefined, S.newGame(1).cash, undefined], `a new run in mode ${mode}`);
  }
});

// Play the same town again: a run started in another run's town has the same first houses for sale and the same recent
// sales, in the same mode, and its towns drift apart only as the choices differ. It keeps a seed of its own, so Past runs
// and the records keep the two apart, and its line and record keep the town, to play it again from there too.
test('a past run\'s town can be played again, and the replay is its own run in Past runs', () => {
  const first = S.newGame(123456, { mode: 'standard' });
  const again = S.newGame(999, { mode: 'standard', town: S.townOf(first) });
  const board = G => JSON.stringify([G.listings, G.comps, G.market]);
  assert.equal(board(again), board(first), 'the same town started differently');
  assert.deepEqual([again.seed, again.town, again.rng === first.rng], [999, 123456, true]);
  assert.notEqual(board(S.newGame(999, { mode: 'standard' })), board(first), 'a new run without a town had the same board');
  // Same choices, same run; a different choice and the two drift apart.
  const a = playRun(123456, { style: 'casual', maxWeeks: 120, mode: 'standard' });
  const G = S.newGame(5, { mode: 'standard', town: 123456 });
  const b = playRun(5, { style: 'casual', maxWeeks: 120, mode: 'standard', game: G });
  assert.deepEqual(b.flips.map(f => f.profit), a.flips.map(f => f.profit), 'the same choices in the same town played out differently');
  // Two rows, two records; the replay's row and record say its town, and so its town is the first run's.
  let runs = S.recordRun([], a, 'quit', 1);
  runs = S.recordRun(runs, b, 'quit', 2);
  assert.deepEqual(runs.map(r => [r.seed, r.town, S.townOf(r)]), [[5, 123456, 123456], [123456, undefined, 123456]]);
  const recs = S.archiveRun(S.archiveRun([], a, 'quit', 1), b, 'quit', 2);
  assert.deepEqual(recs.map(e => [e.seed, S.townOf(e)]), [[5, 123456], [123456, 123456]]);
  // Its page offers the town in the run's mode (Hard for a run from before modes), with a way to share it.
  const html = V.townAgain(null, {}, runs[0])[0][1];
  assert.ok(html.includes('data-act="replay" data-town="123456" data-mode="standard"') && html.includes('data-act="share-town" data-town="123456" data-mode="standard"'), 'no way to play the town again or share it');
  assert.ok(V.townAgain(null, {}, { seed: 77, result: 'broke', flips: 1, weeks: 16, cash: 12345 })[0][1].includes('data-town="77" data-mode="hard"'), 'a run from before modes isn\'t offered as Hard');
  // With a run in progress, it asks first; a shared town on the title says the run ends.
  const live = S.newGame(8, { mode: 'easy' });
  live.flips = [{ address: '1 Test St', hood: 'maple', weeks: 20, profit: 9000, how: 'sold' }];
  assert.ok(V.townAgain(live, { confirmTown: true }, runs[0])[0][1].includes('Play this town again? Your run in progress ends here. Past runs keeps it, with its record and its 1 ledger, until 5 newer runs have ended.'));
  const t = V.title(live, { shared: { town: 42, mode: 'hard' } }, [])[0][1];
  assert.ok(t.includes('A town someone shared, in Hard: you start with the same houses for sale and the same recent sales they did.') && t.includes('Your run in progress ends here.') && t.includes('data-act="replay" data-town="42" data-mode="hard" data-sure="1"'), 'the shared town isn\'t offered on the title');
  // A save with a town loads as it was.
  assert.deepEqual(S.loadSave(JSON.stringify(again)), JSON.parse(JSON.stringify(again)));
});

// A run that ends keeps its record (its flips and their ledgers, its cash over time, its milestones, how it ended)
// under its own key, for the last five runs; the run's own save and its line in Past runs are as they were.
test('the last five runs that ended keep their records, and each opens read-only from Past runs', () => {
  const played = playRun(41, { style: 'sensible', maxWeeks: 150, mode: 'standard' });
  assert.ok(played.flips.length >= 3, `only ${played.flips.length} flips`);
  const at = 1765000000000;
  let records = S.archiveRun([], played, 'quit', at);
  const runs = S.recordRun([], played, 'quit', at);
  assert.equal(records.length, 1);
  const [rec] = records;
  // What it keeps reads as the run did: the same flips and history, and the record's numbers as the run's record said them.
  assert.deepEqual([rec.seed, rec.mode, rec.result, rec.week, rec.cash, rec.flips.length], [played.seed, 'standard', 'quit', played.week, Math.round(played.cash), played.flips.length]);
  const stored = S.readRecords(JSON.parse(JSON.stringify(records)));
  assert.equal(stored.length, 1, 'a stored record was refused');
  const strip = h => h.replace(/data-act="[^"]*"( data-[a-z]+="[^"]*")*/g, '').replace(/<button class="back".*?<\/button>/s, '').replace(/<div class="headline">.*?<\/div>/s, '').replace(/<div class="actions">.*?<\/div>/s, '').replace(/\s+/g, ' ');
  const live = V.record(played)[0][1], past = V.record(stored[0], runs[0])[0][1];
  assert.ok(past.includes('<h2>A past run</h2>') && past.includes('Started over'), 'the past record doesn\'t say which run it is');
  assert.equal(strip(past).replace(/Its |its |it walked/g, m => m.replace(/Its/, 'Your').replace(/its/, 'your').replace('it walked', 'you walked')), strip(live), 'the past record doesn\'t say what the run\'s record said');
  // (Each flip, and the best one again above them.)
  assert.equal((past.match(/data-act="past-flip"/g) || []).length, played.flips.length + 1, 'a past flip doesn\'t open its ledger');
  assert.ok(!past.includes('new-now'), 'a past record offers to start a new run');
  const led = V.ledger(stored[0], {}, stored[0].flips[0], false, true).map(p => p[1]).join('');
  assert.ok(led.includes(`data-act="past" data-seed="${played.seed}"`) && !led.includes('data-to="record"'), 'a past ledger doesn\'t lead back to its run');
  // Past runs: each line is a button that opens its run (with its record where there is one).
  const other = { seed: 99, result: 'broke', flips: 1, weeks: 16, cash: 12345 };
  const title = V.title(null, {}, [runs[0], other], stored)[0][1];
  assert.ok(title.includes(`<li class="opens"><button data-act="past" data-seed="${played.seed}">`), 'the line with a record doesn\'t open it');
  assert.ok(title.includes('<li class="opens"><button data-act="past" data-seed="99"><span><b>Went broke</b> · 1 flip · 0.3 yrs · ended with $12K</span>'), 'the line without one doesn\'t open its run');
  // Five at most, newest first; a run ended twice is kept once.
  for (let s = 1; s <= 6; s++) records = S.archiveRun(records, { ...played, seed: s }, 'broke', at + s);
  assert.deepEqual(records.map(e => e.seed), [6, 5, 4, 3, 2]);
  records = S.archiveRun(records, { ...played, seed: 4 }, 'broke', at + 9);
  assert.deepEqual(records.map(e => e.seed), [4, 6, 5, 3, 2]);
  // What can't be read is left out, not drawn.
  const bad = JSON.parse(JSON.stringify(rec));
  bad.flips[0].lines = null;
  assert.deepEqual(S.readRecords([bad, null, 'x', { seed: 1 }, rec]).map(e => e.seed), [played.seed]);
  assert.deepEqual(S.readRecords('nope'), []);
  // A run with rentals and a house on the go keeps their lines and the cash before the house.
  const G = S.loadSave(readFileSync(new URL('./fixtures/renting.json', import.meta.url), 'utf8'));
  const r2 = S.archiveRun([], G, 'quit', at)[0], facts = S.recordFacts(G);
  assert.deepEqual([r2.rentRows, r2.inRentals, r2.before, r2.house], [facts.rentRows, facts.inRentals, facts.before, facts.house]);
});

test('what the work was worth rounds the same way on every row, and the market reads 0.0% until it moves', () => {
  const G = playRun(7919, { stop: g => g.deal?.phase === 'closed' });
  const sum = { ...G.deal.summary, perArea: [{ area: 'kitchen', tier: 1, spent: 10000, added: 32000 }, { area: 'baths', tier: 1, spent: 5000, added: 14840 }, { area: 'hvac', tier: 1, spent: 2500, added: 2100 }] };
  const html = V.ledger(G, {}, sum, false).map(p => p[1]).join('');
  for (const t of ['+$22K', '+$9.8K', '−$0.4K']) assert.ok(html.includes(`>${t}</em>`), `no ${t}`);
  assert.ok(html.includes('against what it added in the agent\'s estimate'));
  const fresh = S.newGame(3);
  fresh.flips.push(sum);
  assert.match(V.town(fresh, {})[0][1], /<b class="muted">0\.0%<\/b>/);
  fresh.market.index = 1.012;
  assert.match(V.town(fresh, {})[0][1], /<b class="up">\+1\.2%<\/b>/);
});

test('text on coloured badges reads in dark mode too, and notes don\'t borrow the offer sheet\'s green box', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const six = h => (h.length === 4 ? `#${[...h.slice(1)].map(c => c + c).join('')}` : h);
  const tokens = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/gi)].map(m => [m[1], six(m[2])]));
  const light = tokens(css.match(/:root \{([^}]*)\}/)[1]), dark = tokens(css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/)[1]);
  const lum = h => { const c = h.slice(1).match(/../g).map(x => parseInt(x, 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // WCAG 2.1, success criterion 1.4.3: 4.5 to 1 for text this size.
  for (const [mode, t] of [['light', light], ['dark', dark]]) for (const bg of ['info', 'down', 'up']) {
    assert.ok(ratio(t['on-color'], t[bg]) >= 4.5, `${mode}: text on --${bg} is ${ratio(t['on-color'], t[bg]).toFixed(2)}:1`);
  }
  for (const sel of ['.owned', '.tag.hot', '.tag.cut', '.flag-dot']) {
    const rule = css.match(new RegExp(`^${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`, 'm'))[1];
    assert.match(rule, /color: var\(--on-color\)/, `${sel} doesn't use --on-color`);
  }
  assert.ok(!/\.log li\.good/.test(css) && /\.log li\.t-good/.test(css));
  const G = boughtAndBuilt(11);
  const html = V.deal(G, { screen: 'deal', tab: 'inside', open: {} }).map(p => p[1]).join('');
  assert.ok(/<li class="t-(good|bad|money|info)">/.test(html) && !/<li class="(good|bad|money|info)">/.test(html), 'notes still carry a bare tone class');
});

test('an offer with the inspection waived says it closed, because it did', () => {
  const G = S.newGame(5);
  const l = G.listings.find(x => S.offerTerms(G, x, Math.round(x.asking * 1.1 / 500) * 500, 'hard', 'none').ok);
  const amount = Math.round(l.asking * 1.1 / 500) * 500;
  const r = S.makeOffer(G, l.id, amount, 'hard', 'none');
  assert.equal(r.status, 'accepted');
  assert.ok(G.deal.owned && G.deal.phase === 'plan', 'the house should be yours');
  assert.equal(r.text, `Accepted at ${S.money(amount)} and closed. You own it.`);
});

// Play a house from where it stands to the closing: list it at the agent's number when it's ready, and answer each
// decision as pick says, or the usual way.
// Rent the house out and let it run with no house on the go, a month at a time, until its lease is up and at least
// so many weeks have gone by; then sell it (it comes back as your house, ready to list) the usual way.
function rentThenSell(G, weeks = 52, pick = {}) {
  const d = G.deal;
  S.rentOut(G);
  if (G.deal) return null;
  const from = G.week;
  for (let i = 0; i < 300 && !G.deal && (!S.leaseUp(d) || G.week - from < weeks); i++) S.waitMonth(G);
  if (!G.deal) S.sellRental(G, d.listingId);
  return G.deal === d ? sell(G, pick) : null;
}

function sell(G, pick = {}) {
  const d = G.deal;
  const usual = q => ({ crisis: q.canBorrow ? 'borrow' : 'sell', issue: 'fix', sloppy: 'keep', walkoff: 'gc', offer: 'accept', final: 'accept', buyerInspection: 'credit', fha: 'fix', appraisal: 'match' }[q.kind] || 'ok');
  for (let i = 0; i < 400 && d.phase !== 'closed'; i++) {
    const q = d.pending;
    if (q) { S.resolve(G, pick[q.kind] || usual(q)); continue; }
    if (d.phase === 'ready') { S.listHouse(G, S.agentRange(G, d).mid, false); continue; }
    if (!S.canTick(G)) break;
    S.tick(G);
  }
  return d.phase === 'closed' ? d.summary : null;
}

// A problem the inspection found before you bought was in the report, not a surprise. The ledger marks it, and a lesson
// says what the report found and what the seller took off for it; what turned up later is the surprise. Items kept
// before they were tagged are told apart by name and by the report.
test('problems in your inspection report aren\'t called surprises', () => {
  let said = 0, credit = 0;
  for (const { d } of closings()) {
    const s = d.summary, L = d.ledger;
    lessonsSayEachThingOnce(s);
    const pre = Object.entries(d.issues).filter(([, x]) => x.preBuy).map(([iid]) => ISSUES[iid].name.toLowerCase());
    const sl = s.lessons.map(t => t.match(/Surprises (after that )?cost .*$/)?.[0]).find(Boolean);
    if (sl) assert.ok(!pre.some(n => sl.includes(n)), `${s.address}: "${sl}" names a problem from the report (${pre.join(', ')})`);
    // 'After that' follows what it refers to.
    for (const t of s.lessons) if (/Surprises after that/.test(t)) assert.match(t, /^The inspection found .*\. Surprises after that cost/);
    const items = s.lines.find(l => l.label === 'Surprises')?.items || [];
    for (const x of L.surprises.filter(y => y.kind === 'known' && y.amount)) assert.ok(items.some(([n]) => n === `${x.label} (in your inspection report)`), `${s.address}: ${x.label} isn't marked as in the report`);
    const known = L.surprises.filter(y => y.kind === 'known').reduce((a, y) => a + y.amount, 0);
    if (s.how !== 'sold' || known <= 3000) continue;
    const want = `The inspection found ${S.money(known)} of problems before you bought; ${L.sellerCredit ? `the seller took ${S.money(L.sellerCredit)} off for them` : 'the seller took nothing off'}.`;
    const has = s.lessons.some(t => t === want || t.startsWith(`${want} Surprises after that cost `));
    assert.ok(has || s.lessons.length === 4, `${s.address}: ${s.lessons.join(' | ')}`);
    if (has) { said++; if (L.sellerCredit) credit++; }
  }
  assert.ok(said > 30 && credit > 5, `only ${said} report lessons, ${credit} of them with a seller credit`);
  // Items from before the tags.
  const d = { issues: { water: { state: 'fixed', preBuy: true }, mold: { state: 'fixed' } } };
  assert.deepEqual([
    { label: 'Basement water intrusion', amount: 6200 }, { label: 'Mold behind the shower wall', amount: 3800 },
    { label: 'Redoing sloppy kitchen work', amount: 2000 }, { label: 'A new crew\'s prices for the rest of the job', amount: 5000 },
    { label: 'Lumber and drywall prices went up 7%', amount: 900 }, { label: 'Required by the buyer\'s FHA lender: roof: failing', amount: 14500 },
    { label: 'Not finished before the sale', amount: -1500 },
  ].map(x => S.surpriseKind(d, x)), ['known', 'found', 'crew', 'crew', 'prices', 'fha', 'unfinished']);
});

// What the buyer's credits were for comes from the credits: closing-cost help alone isn't blamed on an inspector, the
// parts add up to the total, largest first, and a buyer who walked away takes their inspector's finds with them.
test('the credits lesson says what each credit was for, and only for the buyer who closed', () => {
  let help = 0, parts = 0, failing = 0;
  for (const { d } of closings()) {
    const s = d.summary, L = d.ledger, total = L.credits.reduce((a, c) => a + c.amount, 0);
    const cr = s.lessons.find(t => /^Credits to the buyer|^You agreed to/.test(t));
    if (!cr) continue;
    if (L.credits.every(c => /^Closing-cost help/.test(c.label))) {
      assert.equal(cr, `You agreed to ${S.money(total)} toward the buyer's closing costs.`);
      help++;
      continue;
    }
    const amounts = [...cr.matchAll(/(?:: |, )\$([\d,]+) (?:for|toward)/g)].map(m => +m[1].replace(/,/g, ''));
    assert.equal(amounts.reduce((a, b) => a + b, 0), total, cr);
    assert.deepEqual(amounts, amounts.slice().sort((a, b) => b - a), `${cr}: not largest first`);
    const left = L.credits.flatMap(c => c.items || []).filter(i => i.why === 'failing');
    if (left.length) { assert.match(cr, /you left failing/); failing++; }
    parts++;
  }
  assert.ok(help > 10 && parts > 20 && failing > 5, `only ${help} closing-cost lessons, ${parts} with parts, ${failing} naming failing systems`);
  let walked = 0;
  for (let seed = 1; seed <= 200 && walked < 3; seed++) {
    const G = underContractWithCredit(seed * 13 + 1);
    if (!G) continue;
    const first = G.deal.ledger.credits.flatMap(c => c.items || []).filter(i => i.why === 'found').map(i => ISSUES[i.iid].name.toLowerCase());
    if (!first.length) continue;
    const k = G.deal.contract;
    for (let i = 0; i < 30 && G.deal.phase === 'contract'; i++) { G.deal.pending = { kind: 'appraisal', appraised: k.price - 30000, price: k.price }; S.resolve(G, 'hold'); }
    while (G.deal.pending) S.resolve(G, 'ok');
    if (G.deal.phase !== 'listed') continue;
    const s = sell(G, { buyerInspection: 'refuse' });
    if (s?.how !== 'sold') continue;
    const now = G.deal.ledger.credits.flatMap(c => c.items || []).filter(i => i.why === 'found').map(i => ISSUES[i.iid].name.toLowerCase());
    const cr = s.lessons.find(t => /^Credits to the buyer|^You agreed to/.test(t)) || '';
    for (const n of first) if (!now.includes(n)) assert.ok(!cr.includes(n), `${s.address}: "${cr}" names the ${n}, which a buyer who walked away found`);
    walked++;
  }
  assert.ok(walked >= 2, `only ${walked} sales after a buyer walked`);
});

// The overbuilt Maple Heights house from the cash-crisis test: it runs out of cash mid-job, borrows, runs out again
// and goes to an investor, ending below zero. The ledger says when the money ran out, what was left to pay, what the
// private loan cost (its points and every week's interest), what the investor paid against the agent's number finished,
// and that you lost all you started with and more; the rows say what the investor paid for each part of the work.
test('running out of cash says when, what was left and what the private loan cost; ending below zero says how short', () => {
  const G = S.newGame(5);
  const l = G.listings.find(x => x.house.hood === 'maple') || G.listings[0];
  S.makeOffer(G, l.id, Math.round(l.asking * 1.12), 'hard', 'none');
  const d = G.deal;
  for (const a of AREA_IDS) S.setTier(G, d, a, M.tierUseful(d.levels, a, 3) ? 3 : 0);
  S.startWork(G);
  let borrowed = null, ticks = 0;
  for (let i = 0; i < 200 && d.phase !== 'closed'; i++) {
    const p = d.pending;
    if (p?.kind === 'crisis') { if (p.canBorrow) borrowed = { amount: p.amount, at: ticks }; S.resolve(G, p.canBorrow ? 'borrow' : 'sell'); continue; }
    if (p) { S.resolve(G, { issue: 'fix', sloppy: 'keep', walkoff: 'gc' }[p.kind] || 'ok'); continue; }
    S.tick(G); ticks++;
  }
  assert.ok(borrowed && d.phase === 'closed' && d.forcedSale && d.crisis?.phase === 'reno');
  const s = d.summary, L = d.ledger;
  // 3 points, and 15% a year for every week after it was taken out.
  const cost = 0.03 * borrowed.amount + borrowed.amount * 0.15 / 52 * (ticks - borrowed.at);
  assert.ok(Math.abs(L.privCost - cost) < 0.01, `the private loan cost ${L.privCost}, not ${cost}`);
  assert.ok(adds(s) && !s.lines.some(l => /private/i.test(l.label)), 'the private loan\'s cost is only for the lesson; its points and interest are in their lines');
  assert.match(s.lessons[0], new RegExp(`^Out of cash, you sold to an investor for \\$${S.money(s.sold).slice(1)}\\. Finished, the agent put it at about \\$[\\d,]+\\. \\$[\\d,]+ of the work was half done when you sold, and an investor pays nothing for half a job\\.$`));
  const e = d.estimate, c = d.crisis;
  assert.equal(s.lessons[1], `You ran out of cash in week ${c.into} of the job, with ${S.money(c.left)} of work still to pay for. You'd planned ${S.money(M.round(e.cost, 100))} of work: ${S.money(M.round(c.holdback, 100))} from the lender and ${S.money(M.round(e.cost - c.holdback, 100))} in cash, and started it with ${S.money(M.round(e.cash, 100))}. The private loan cost ${S.money(M.round(cost, 10))} in points and interest.`);
  // What it tied up is your cash, not the debt; and below zero at the end, the verdict says how far.
  assert.equal(s.invested, Math.round(d.cashStart - Math.max(0, d.minCash)));
  assert.ok(s.endCash < 0 && s.endCash === Math.round(G.cash));
  const head = sum => V.ledger(G, {}, sum, false)[0][1];
  assert.ok(head(s).includes(`Sold as-is. You lost the ${S.money(s.invested, { short: true })} you started with and came out ${S.money(-s.endCash, { short: true })} short.`), head(s));
  assert.ok(head({ ...s, endCash: 4000 }).includes(`You put ${S.money(s.invested, { short: true })} of your cash into it and`) && !head({ ...s, endCash: undefined }).includes('came out'));
  // The rows: what the investor paid for each part, none for work that cost nothing, and half-done work marked.
  assert.equal(s.worthBy, 'investor');
  const inv = lv => M.investorPrice(d.house, lv, G.market, 0.72);
  for (const p of s.perArea) {
    assert.ok(p.spent >= 1, `${p.area}: a row for work that cost nothing`);
    assert.equal(p.added, Math.round(inv(d.levels) - inv({ ...d.levels, [p.area]: d.startLevels[p.area] })), p.area);
    assert.equal(!!p.half, d.tasks.some(t => t.area === p.area && !t.complete), p.area);
  }
  assert.ok(s.perArea.some(p => p.half) && s.perArea.some(p => !p.half));
  const html = V.ledger(G, {}, s, false).map(p => p[1]).join('');
  assert.ok(html.includes('against what the investor paid for it. Investors pay for finished work, not started work.') && html.includes('<p class="w-note">Half done</p>'));
});

// The best offer you let go is named when the house sold for clearly less, later; an offer you accepted whose buyer
// walked away later isn't one you let go.
test('an offer you turned down that beat the sale is named; one you accepted that fell through isn\'t', () => {
  let declined = 0, countered = 0, fell = 0;
  const offer = (G, kind, amount) => { G.deal.pending = { kind, type: 'cash', amount, concession: 0, multiple: false, max: amount, weeks: 3 }; };
  const clearly = (s, amount) => amount - (s.sold - (s.lines.find(l => l.label === 'Credits to the buyer')?.items.find(([n]) => /Closing-cost/.test(n))?.[1] || 0)) > Math.max(3000, 0.015 * s.sold);
  for (let seed = 1; seed <= 80 && (declined < 3 || countered < 2 || fell < 3); seed++) {
    const base = boughtAndBuilt(seed * 17 + 5);
    if (!base) continue;
    const mid = S.agentRange(base, base.deal).mid, amount = M.round(mid * 1.08, 500);
    // Turned down in the first week.
    let G = JSON.parse(JSON.stringify(base));
    S.listHouse(G, mid, false); offer(G, 'offer', amount); S.resolve(G, 'decline');
    let s = sell(G);
    if (s?.how === 'sold' && clearly(s, amount)) {
      const ps = G.deal.sale.passed, later = G.deal.closedWeek - ps.week;
      assert.deepEqual([ps.amount, ps.how, ps.listed], [amount, 'declined', 0]);
      const t = s.lessons.find(x => /^You turned down/.test(x));
      assert.ok(s.lessons.length === 4 || t?.startsWith(`You turned down ${S.money(amount)} in the first week. It sold ${later} week${later === 1 ? '' : 's'} later for ${S.money(s.sold)}`), `${s.address}: ${s.lessons.join(' | ')}`);
      if (t) { assert.ok(t.endsWith(`holding it cost about ${S.money(Math.round(ps.burn))} a week.`), t); declined++; }
    }
    // Countered at a high list price; the buyer walked. Then the price comes down to the agent's number.
    G = JSON.parse(JSON.stringify(base));
    S.listHouse(G, M.round(mid * 1.15, 1000), false); offer(G, 'final', amount); S.resolve(G, 'list'); S.listHouse(G, mid);
    s = sell(G);
    if (s?.how === 'sold' && clearly(s, amount)) {
      assert.equal(G.deal.sale.passed.how, 'countered');
      const t = s.lessons.find(x => /^You countered/.test(x));
      assert.ok(s.lessons.length === 4 || t?.startsWith(`You countered ${S.money(amount)} in the first week and the buyer walked. It sold `), `${s.address}: ${s.lessons.join(' | ')}`);
      if (t) countered++;
    }
    // Accepted, and the buyer walked at the appraisal.
    G = JSON.parse(JSON.stringify(base));
    S.listHouse(G, mid, false); offer(G, 'offer', amount); S.resolve(G, 'accept');
    const k = G.deal.contract;
    for (let i = 0; i < 30 && G.deal.phase === 'contract'; i++) { G.deal.pending = { kind: 'appraisal', appraised: k.price - 30000, price: k.price }; S.resolve(G, 'hold'); }
    while (G.deal.pending) S.resolve(G, 'ok');
    if (G.deal.phase !== 'listed') continue;
    s = sell(G);
    if (s?.how !== 'sold') continue;
    assert.equal(G.deal.sale.passed, undefined, 'an accepted offer counted as one you let go');
    assert.ok(!s.lessons.some(x => /^You (turned down|countered)/.test(x)), s.lessons.join(' | '));
    fell++;
  }
  assert.ok(declined >= 3 && countered >= 2 && fell >= 3, `only ${declined} declined, ${countered} countered, ${fell} fell through`);
});

// A furnace repair that a cracked heat exchanger turned into a replacement: the row for heating counts the replacement,
// says how it came about, and isn't called waste. A failing system put right counts the credit a buyer would have asked.
test('work a problem forced on its area counts in that area\'s row, and a failing system put right counts the credit it saved', () => {
  const G = S.newGame(1);
  const l = G.listings.find(x => x.house.levels.hvac === 2 && S.offerTerms(G, x, M.round(x.asking * 1.1, 500), 'hard', 'none').ok);
  const plan = M.bestPlan(l.house, l.house.levels, G.market);
  plan.hvac = 1;
  for (const a of AREA_IDS) if (plan[a] && !M.tierUseful(l.house.levels, a, plan[a])) plan[a] = 0;
  l.draft = { plan, contractor: 'gc' };
  S.makeOffer(G, l.id, M.round(l.asking * 1.1, 500), 'hard', 'none');
  G.deal.issues = { hx: { state: 'known', preBuy: true } };
  S.startWork(G);
  const s = sell(G), d = G.deal;
  const row = s.perArea.find(p => p.area === 'hvac'), fix = d.ledger.surprises.find(x => x.iid === 'hx');
  assert.equal(fix.forced, fix.amount - M.issueCost(d.house, 'hx'));
  assert.ok(fix.forced > 5000, 'the replacement should be most of the fix');
  assert.equal(row.spent, Math.round(d.ledger.reno.hvac + fix.forced));
  assert.deepEqual([row.label, row.forcedBy], ['Repair, then Replace', 'hx']);
  assert.ok(row.added < row.spent && !s.lessons.some(t => /furnace that worked/.test(t)));
  const rowHtml = V.ledger(G, {}, s, false).map(p => p[1]).join('');
  assert.ok(rowHtml.includes('<small>Repair, then Replace</small>') && rowHtml.includes('<p class="w-note">because of the cracked heat exchanger</p>'), rowHtml);
  assert.ok(adds(s));
  // Failing systems put right, across the careers: the credit saved is in what the row added, and said under it.
  let saved = 0;
  for (const { d: x } of closings()) {
    for (const p of x.summary.perArea.filter(q => q.saved)) {
      const a = p.area, start = x.startLevels[a];
      assert.ok(x.ledger.how === 'sold' && start <= 1 && x.levels[a] >= 2, `${x.house.address} ${a}`);
      assert.equal(p.saved, M.round(0.8 * M.tierCost(x.house, a, 2, start), 100));
      saved++;
    }
  }
  assert.ok(saved > 10, `only ${saved} rows with a credit saved`);
  const one = closings().find(x => x.d.summary.perArea.some(p => p.saved)).d.summary;
  const html = V.ledger(G, {}, one, false).map(p => p[1]).join('');
  const p = one.perArea.find(q => q.saved);
  assert.ok(html.includes(', or saved at the buyer\'s inspection.') && html.includes(`<p class="w-note">incl. ${S.money(p.saved)} a buyer would have asked off</p>`));
});

// On a rental the holding cost a week is what it cost before the lease (after it, the costs are the rental's), and the
// year of renting is judged against the rent.
test('on a rental, holding a week is what it cost before the lease, and the year of renting is judged', () => {
  let n = 0;
  for (let seed = 1; seed <= 120 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const d = G.deal;
    d.estimate.weeks = (d.workDone - d.renoStart) - 5; // the job ran five weeks over
    const s = rentThenSell(G);
    if (s?.how !== 'sold' || !s.rented) continue;
    // Held before the lease, and again from when it came back until it sold.
    const L = d.ledger, net = L.rent - L.rentCosts;
    const per = (L.interest + L.tax + L.insurance + L.utilities) / (s.weeks - s.rented);
    const rent = s.lessons.find(t => /^Renting it out for/.test(t));
    assert.ok(rent || s.lessons.length === 4, s.lessons.join(' | '));
    const span = S.rentSpan(s.rented);
    if (rent) assert.ok(rent.startsWith(net < 0 ? `Renting it out for ${span} cost ${S.money(M.round(-net, 10))} more than the rent brought in.` : `Renting it out for ${span}, the rent covered the costs with ${S.money(M.round(net, 10))} to spare.`), rent);
    const over = s.lessons.find(t => t.startsWith('The job ran'));
    if (!over) continue;
    assert.equal(over, `The job ran 5 weeks over the estimate. Holding the house cost about ${S.money(per)} a week.`);
    n++;
  }
  assert.ok(n >= 3, `only ${n} rentals with the job running over`);
});

// Money left on the table is one lesson, in words that read ('an update of the kitchen', 'updating the curb appeal and
// paint'), valued together when two would pay more than one. Over-improving at the level the neighborhood expects says
// why: the house was already close, or near the top of what the street pays.
test('money left on the table is one lesson in plain words, and over-improving says why', () => {
  let left = 0, two = 0;
  for (let seed = 1; seed <= 80 && (left < 6 || two < 2); seed++) {
    const G = boughtAndBuilt(seed * 23 + 1, p => ({ ...p, kitchen: 0, curb: 0, paint: 0 }));
    if (!G) continue;
    const s = sell(G);
    if (!s) continue;
    lessonsSayEachThingOnce(s);
    const t = s.lessons.find(x => x.startsWith('Left money'));
    if (!t) continue;
    const m = t.match(/^Left money on the table: (?:(?:a refresh of|an update of|a high-end redo of) the (kitchen|curb appeal|paint)|(?:refreshing|updating|going high-end on) the (?:kitchen|curb appeal|paint) and (?:(?:refreshing|updating|going high-end on) the )?(kitchen|curb appeal|paint)) would have cost about \$([\d,]+) and added about \$([\d,]+)\.$/);
    assert.ok(m, t);
    assert.ok(+m[4].replace(/,/g, '') > +m[3].replace(/,/g, ''), `${t}: adds less than it costs`);
    left++; if (m[2]) two++;
  }
  assert.ok(left >= 6 && two >= 2, `only ${left} lessons, ${two} naming two areas`);
  // A Maple Heights kitchen already clean, updated anyway: buyers there expect updated, so the lesson can't say they
  // expect updated, not updated.
  const why = [];
  for (let seed = 1; seed <= 40 && why.length < 4; seed++) {
    const G = boughtAndBuilt(seed, (p, h) => { if (h.hood !== 'maple') return p; h.levels.kitchen = 3; return { ...p, kitchen: 2 }; });
    if (!G || G.deal.house.hood !== 'maple') continue;
    const s = sell(G), o = s?.lessons.find(t => t.startsWith('Over-improved the kitchen'));
    if (o) why.push(o.replace(/^.*added about \$[\d,]+\. /, ''));
  }
  assert.ok(why.length >= 2 && why.every(w => w === 'It was already clean, and buyers here pay little for the step up to updated.' || w === 'A house this size in Maple Heights is near the top of what the street pays.'), why.join(' | '));
});

// A flip from a save made before the ledger kept its new facts (each problem's kind, each credit's causes, the first
// weeks of the listing, the offer let go, the shortfall) closes with a ledger that adds up, in the older words.
test('a flip saved before the ledger kept its reasons still closes to a ledger that adds up', () => {
  let n = 0, old = 0;
  for (let seed = 1; seed <= 200 && n < 6; seed++) {
    const G = underContractWithCredit(seed * 13 + 1);
    if (!G) continue;
    const d = G.deal, L = d.ledger;
    for (const x of L.surprises) { delete x.kind; delete x.iid; delete x.forced; }
    for (const c of L.credits) delete c.items;
    delete d.sale.early; delete d.sale.passed; delete d.crisis; delete L.privCost; delete d.estimate.cash;
    const s = sell(G);
    if (!s) continue;
    assert.ok(adds(s) && itemsAdd(s), s.address);
    lessonsSayEachThingOnce(s);
    const cr = s.lessons.find(t => /^Credits to the buyer/.test(t));
    if (cr && L.credits.some(c => !c.items && !/^Closing-cost/.test(c.label))) { assert.ok(!/ for the .* (their inspector found|you left failing)|, \$[\d,]+ toward/.test(cr), cr); old++; }
    n++;
  }
  assert.ok(n >= 3 && old >= 2, `only ${n} old flips closed, ${old} with the older credits wording`);
});

// A house of your own, finished with nothing to do, under contract to an FHA-loan buyer: its systems serviced and its
// paint and curb appeal no worse than dated except as set, no problems hidden in it, and the contract as listedWeek
// would make it.
function fhaContract(seed, set = {}) {
  const G = S.newGame(seed);
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking).find(x => x.kind !== 'hot');
  l.draft = { plan: Object.fromEntries(AREA_IDS.map(a => [a, 0])), contractor: 'gc' };
  G.cash = 500000;
  S.makeOffer(G, l.id, Math.round(l.asking * 1.15 / 500) * 500, 'cash', 'none');
  const d = G.deal;
  S.startWork(G);
  d.issues = {};
  Object.assign(d.levels, { roof: 3, hvac: 3, electric: 3, plumbing: 3, foundation: 3, paint: Math.max(2, d.levels.paint), curb: Math.max(2, d.levels.curb) }, set);
  S.listHouse(G, S.agentRange(G, d).mid, false);
  d.phase = 'contract';
  d.contract = { type: 'fha', price: d.sale.price, concession: 0, start: G.week, close: G.week + 6, inspected: false, appraised: false };
  return G;
}
// Runs a contract to its FHA repair card, answering the others the usual way; returns the card or null.
function toFhaCard(G) {
  for (let i = 0; i < 20; i++) {
    const q = G.deal.pending;
    if (q?.kind === 'fha') return q;
    if (q) { S.resolve(G, { buyerInspection: 'credit', appraisal: 'match' }[q.kind] || 'ok'); continue; }
    if (!S.canTick(G)) return null;
    S.tick(G);
  }
  return null;
}

// HUD's minimum property requirements ask for a roof that keeps the water out, not a new one: the FHA lender's
// required repair costs the Repair tier, which is what it leaves the roof at (serviced).
test('an FHA lender\'s required repair of a failing roof costs a repair and leaves it serviced', () => {
  let n = 0;
  for (const seed of [3, 5, 8, 13, 21]) {
    const G = fhaContract(seed, { roof: 1 }), d = G.deal, h = d.house;
    const p = toFhaCard(G);
    assert.ok(p, `seed ${seed}: no FHA repair card`);
    const repair = M.round(M.tierCost(h, 'roof', 1, 1), 100);
    assert.deepEqual(p.items.map(i => [i.area, i.fix]), [['roof', repair]], `seed ${seed}: the roof repair should cost ${repair}`);
    assert.equal(p.cost, repair);
    S.resolve(G, 'fix');
    assert.equal(d.levels.roof, 3, 'the repair should leave the roof serviced');
    assert.equal(d.ledger.surprises.find(x => x.kind === 'fha').amount, repair);
    const s = sell(G);
    assert.ok(s && adds(s) && itemsAdd(s), `seed ${seed}: the ledger doesn't add up`);
    n++;
  }
  assert.equal(n, 5);
});

// Leaving a problem and disclosing it used to cost a buyer's credit of 1.1 times the problem's own cost, so knob-and-tube
// left in the walls cost a fraction of the rewire fixing it needs. A buyer's credit and an FHA lender's required repair
// now cost the real fix: the problem's own cost, plus the work it forces while that part of the house is below what the
// fix needs. The lender's repair brings that part up to it, and a failing system the fix replaces isn't asked twice.
test('a disclosed problem\'s credit and an FHA-required repair cost the real fix, the work it forces included', () => {
  const card = G => { for (let i = 0; i < 4 && !G.deal.pending; i++) S.tick(G); return G.deal.pending; };
  for (const seed of [3, 5, 8]) {
    // Serviced wiring, knob-and-tube in the walls, disclosed: the credit counts the rewire.
    let G = fhaContract(seed, { electric: 3 }), d = G.deal, h = d.house;
    d.contract.type = 'conventional';
    d.issues = { knob: { state: 'known', decided: true } };
    const real = M.issueCost(h, 'knob') + M.tierCost(h, 'electric', 2, 3);
    assert.ok(real > 2 * M.issueCost(h, 'knob'), `seed ${seed}: the rewire should be most of the fix`);
    assert.equal(S.expectedCredits(d), M.round(1.1 * real, 100));
    assert.equal(S.realFix(d, 'knob'), real);
    let p = card(G);
    assert.equal(p?.kind, 'buyerInspection', `seed ${seed}: no buyer's inspection card`);
    assert.equal(p.items.find(i => i.iid === 'knob').amount, M.round(1.1 * real, 100), `seed ${seed}: the credit should be 1.1 times the real fix`);
    assert.match(V.sheetHTML(V.decision(G, {})), /Knob-and-tube wiring \(disclosed\)<br><span class="small muted">includes a rewire with a new panel<\/span>/, 'the card doesn\'t say the credit includes the rewire');
    // Already rewired: only the problem's own cost is left to bill.
    G = fhaContract(seed, { electric: 4 }); G.deal.issues = { knob: { state: 'known', decided: true } };
    assert.equal(S.realFix(G.deal, 'knob'), M.issueCost(G.deal.house, 'knob'));
    // A failing fuse box as well: the rewire replaces it, so the buyer asks for the rewire once.
    G = fhaContract(seed, { electric: 1 }); d = G.deal; h = d.house;
    d.contract.type = 'conventional';
    d.issues = { knob: { state: 'known', decided: true } };
    const real1 = M.issueCost(h, 'knob') + M.tierCost(h, 'electric', 2, 1);
    assert.equal(S.expectedCredits(d), M.round(1.1 * real1, 100));
    p = card(G);
    assert.ok(!p.items.some(i => i.area === 'electric'), `seed ${seed}: the failing wiring was billed beside its rewire`);
    assert.equal(p.items.find(i => i.iid === 'knob').amount, M.round(1.1 * real1, 100));
    // An FHA buyer's lender requires the real fix, and it leaves the house rewired.
    G = fhaContract(seed, { electric: 3 }); d = G.deal;
    d.issues = { knob: { state: 'known', decided: true } };
    p = toFhaCard(G);
    assert.deepEqual(p?.items.map(i => [i.iid, i.fix]), [['knob', real]], `seed ${seed}: the FHA repair should be the real fix`);
    assert.match(V.sheetHTML(V.decision(G, {})), /includes a rewire with a new panel/, 'the FHA card doesn\'t say the repair includes the rewire');
    S.resolve(G, 'fix');
    assert.equal(d.levels.electric, 4, 'the repair should leave the house rewired');
    assert.equal(d.issues.knob.state, 'fixed');
    assert.equal(d.ledger.surprises.find(x => x.kind === 'fha').amount, real);
    const s = sell(G);
    assert.ok(s && adds(s) && itemsAdd(s), `seed ${seed}: the ledger doesn't add up`);
    // A failing furnace with a cracked heat exchanger, sold to an FHA buyer: the lender requires the new furnace, so
    // the buyer's inspector doesn't also ask a credit for the furnace.
    G = fhaContract(seed, { hvac: 1 }); d = G.deal; h = d.house;
    d.issues = { hx: { state: 'known', decided: true } };
    p = card(G);
    assert.ok(!p?.items?.some(i => i.area === 'hvac'), `seed ${seed}: a credit asked for the furnace the FHA lender will have replaced`);
    p = toFhaCard(G);
    assert.deepEqual(p?.items.map(i => [i.iid, i.fix]), [['hx', M.issueCost(h, 'hx') + M.tierCost(h, 'hvac', 2, 1)]], `seed ${seed}: the FHA repair should be the new furnace`);
    S.resolve(G, 'fix');
    assert.equal(d.levels.hvac, 4);
  }
});

// The FHA appraiser is the one who flags required repairs (HUD 4000.1 II.D.3), so the card comes with the appraisal,
// after any low-appraisal card, and the Appraisal step is done when it shows. The list is still drawn up at the buyer's
// inspection, with the same draws as before, so the same seed plays the same run. A save made with the card waiting at
// the inspection still resolves it, and gets no second one.
test('the FHA repair card comes with the appraisal, and one waiting in an older save still resolves', () => {
  let cards = 0;
  for (let s = 1; s <= 30; s++) {
    playRun(s * 7919, {
      style: 'casual', maxWeeks: 300,
      stop: G => { const d = G.deal; if (d?.pending?.kind === 'fha') { cards++; assert.ok(d.contract.appraised, `seed ${s * 7919} week ${G.week}: an FHA repair card before the appraisal`); } return false; },
    });
  }
  assert.ok(cards >= 10, `only ${cards} FHA repair cards`);
  // A card behind a low appraisal waits for it; walking away over the appraisal takes it along.
  for (const seed of [3, 5, 8]) {
    const G = fhaContract(seed, { foundation: 1 }), d = G.deal;
    S.tick(G);
    if (d.pending?.kind === 'buyerInspection') S.resolve(G, 'credit');
    S.tick(G);
    assert.ok(!d.pending && d.contract.inspected && !d.contract.appraised && d.contract.fhaItems?.length, `seed ${seed}: the list wasn't kept for the appraisal`);
    const A = JSON.parse(JSON.stringify(G));
    d.contract.price = 10 * d.contract.price; // the appraisal comes in under it
    S.tick(G);
    assert.deepEqual([d.pending?.kind, d.queue.map(q => q.kind)], ['appraisal', ['fha']], `seed ${seed}: the appraisal and then the repairs`);
    let walked = false;
    for (let i = 0; i < 40 && !walked; i++) {
      const B = JSON.parse(JSON.stringify(G));
      S.resolve(B, 'hold');
      if (B.deal.phase === 'listed') { walked = true; assert.deepEqual([B.deal.pending?.kind, B.deal.queue.map(q => q.kind), B.deal.contract], ['news', [], null], 'the FHA card outlived its contract'); }
      else G.rng = B.rng;
    }
    assert.ok(walked, `seed ${seed}: the buyer never walked`);
    // And the same contract with a fair appraisal: the card, with the Appraisal step done.
    A.deal.contract.price = 1000;
    S.tick(A);
    assert.equal(A.deal.pending?.kind, 'fha');
    assert.ok(A.deal.contract.appraised);
    assert.match(V.sheetHTML(V.decision(A, {})), /The FHA appraiser flagged items that have to be fixed before the loan can close:/);
  }
  const G = JSON.parse(readFileSync(new URL('./fixtures/fha-pending.json', import.meta.url), 'utf8'));
  assert.ok(G.deal.pending.kind === 'fha' && !G.deal.contract.appraised, 'the saved run should have the card waiting at the inspection');
  const s = sell(G, { fha: 'fix' });
  assert.ok(s && adds(s) && itemsAdd(s), 'the older save did not close to a ledger that adds up');
  assert.equal(G.deal.log.filter(x => /^Made the repairs the FHA appraiser required/.test(x.text)).length, 1, 'the older save got the card twice');
});

// HUD has the FHA appraiser look for defective paint on any house built before 1978 and requires it treated, scraped
// and repainted or covered, before the loan closes (24 CFR 200.810). Peeling paint inside or out (paint or curb appeal
// rough or worse) is on the lender's list, at part of the Refresh, and leaves that part of the house clean.
test('an FHA buyer\'s lender requires peeling paint scraped and repainted on a house built before 1978', () => {
  for (const seed of [3, 5, 8]) {
    let G = fhaContract(seed, { paint: 1, curb: 0 }), d = G.deal, h = d.house;
    h.year = 1952;
    const fix = a => M.round(S.PEELING * M.tierCost(h, a, 1, d.levels[a]), 100);
    const want = [['paint', fix('paint')], ['curb', fix('curb')]];
    const p = toFhaCard(G);
    assert.deepEqual(p?.items.map(i => [i.area, i.fix]), want, `seed ${seed}: the lender should require the peeling paint fixed`);
    assert.deepEqual(p.items.map(i => i.label), ['Peeling paint inside (built before 1978): scrape and repaint', 'Peeling paint outside (built before 1978): scrape and repaint']);
    assert.ok(want.every(([a, f]) => f < M.tierCost(h, a, 1, d.levels[a])), 'a scrape and repaint should cost less than the Refresh');
    S.resolve(G, 'fix');
    assert.deepEqual([d.levels.paint, d.levels.curb], [3, 3], 'the repairs should leave the paint and curb appeal clean');
    const s = sell(G);
    assert.ok(s && adds(s) && itemsAdd(s), `seed ${seed}: the ledger doesn't add up`);
    const fha = s.lessons.find(t => /^The buyer's FHA lender/.test(t));
    assert.match(fha || s.lessons.join(' | '), /^The buyer's FHA lender wouldn't close until you fixed the peeling paint: \$[\d,]+\.$/);
    // Built in 1985, or sold to a conventional buyer: no paint on the list.
    G = fhaContract(seed, { paint: 1, curb: 1 }); G.deal.house.year = 1985;
    assert.ok(!toFhaCard(G)?.items.some(i => /Peeling paint/.test(i.label)), `seed ${seed}: peeling paint required on a 1985 house`);
    G = fhaContract(seed, { paint: 1, curb: 1 }); G.deal.house.year = 1952; G.deal.contract.type = 'conventional';
    for (let i = 0; i < 6 && G.deal.phase === 'contract'; i++) { const q = G.deal.pending; assert.ok(q?.kind !== 'fha', 'a conventional buyer\'s lender required repairs'); if (q) S.resolve(G, { buyerInspection: 'credit', appraisal: 'match' }[q.kind] || 'ok'); else S.tick(G); }
  }
});

// Appraisals came in low on one financed sale in four or five, against 9.2% of purchase appraisals in FHFA's data
// (2013 to 2023). An appraiser confirms the contract when recent sales can support it, about 1% over the agent's number
// give or take 2.5%, and only past that reads the comps alone.
test('the appraisal confirms a price recent sales support, and comes in low on about one financed sale in ten', () => {
  let financed = 0, low = 0;
  for (let s = 1; s <= 30; s++) {
    const seen = new WeakSet();
    playRun(s * 7919, {
      style: 'casual', maxWeeks: 300,
      stop: G => {
        const d = G.deal, k = d?.contract, p = d?.pending;
        if (k && !seen.has(k)) { seen.add(k); if (k.type !== 'cash') financed++; }
        if (p?.kind === 'appraisal' && !seen.has(p)) { seen.add(p); low++; }
        return false;
      },
    });
  }
  assert.ok(financed > 250, `only ${financed} financed sales`);
  assert.ok(low / financed > 0.05 && low / financed < 0.15, `${low} of ${financed} financed sales appraised low`);
  // Well under the agent's number it's always confirmed; well over, never.
  for (const seed of [3, 5, 8, 13]) {
    for (const [k, lowCard] of [[0.93, false], [1.12, true]]) {
      const G = fhaContract(seed), d = G.deal;
      d.contract.type = 'conventional'; d.contract.inspected = true;
      d.contract.price = M.round(S.agentRange(G, d).mid * k, 500);
      for (let i = 0; i < 4 && !d.contract.appraised; i++) S.tick(G);
      assert.equal(d.pending?.kind === 'appraisal', lowCard, `seed ${seed}: a contract at ${k} of the agent's number ${lowCard ? 'should' : 'shouldn\'t'} appraise low`);
    }
  }
});

// FHA won't insure a loan on a house resold 90 days or less after the seller bought it, from the seller's closing to the
// day the new contract is signed (24 CFR 203.37a(b)(2)). In the first 13 weeks after your closing a week that would
// bring an FHA buyer brings no offer, and the listed screen says from when they can sign, where FHA buyers shop.
test('no FHA buyer signs in the first 90 days after you bought the house, and the listed screen says when they can', () => {
  let early = 0, later = 0;
  for (let s = 1; s <= 30; s++) {
    playRun(s * 7919, {
      style: 'casual', maxWeeks: 300,
      stop: G => { const d = G.deal, p = d?.pending; if (p?.kind === 'offer' && p.type === 'fha') { if ((G.week - d.ownedWeek) * 7 <= 90) early++; else later++; } return false; },
    });
  }
  assert.equal(early, 0, `${early} FHA offers came in the first 90 days`);
  assert.ok(later > 30, `only ${later} FHA offers after the 90 days`);
  const text = G => V.deal(G, { screen: 'deal', tab: 'outside', open: {} }).map(p => p[1]).join('').replace(/<[^>]+>/g, '');
  let n = 0;
  for (let seed = 1; seed <= 20 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 13 + 1);
    if (G?.deal?.phase !== 'ready' || !HOODS[G.deal.house.hood].buyers.fha) continue;
    const d = G.deal;
    S.listHouse(G, S.agentRange(G, d).mid, false);
    d.ownedWeek = G.week - 2;
    assert.equal(S.fhaFrom(d), G.week + 11);
    const when = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(S.dateOf(G.week + 11));
    assert.ok(text(G).includes(`FHA buyers can sign from ${when}, once you've owned it more than 90 days.`), `seed ${seed}: no line saying when FHA buyers can sign`);
    d.ownedWeek = G.week - 13;
    assert.ok(!text(G).includes('FHA buyers can sign'), 'the line stays after the 90 days');
    d.ownedWeek = G.week - 2; d.house.hood = 'ridgeline';
    assert.ok(!text(G).includes('FHA buyers can sign'), 'the line shows where no FHA buyers shop');
    n++;
  }
  assert.equal(n, 3);
  assert.match(V.help()[0][1], /keeps them from signing in the first 90 days after you buy a house/);
});

// The time a sale takes, in the ready screen's line and in what a plan would make, counts that wait: where FHA buyers
// shop and the house would list before they can sign, the weeks (and so the holding costs) are longer, and the ready
// screen says why. Up the ridge, where no FHA buyers shop, or once the 90 days are past, nothing changes.
test('the sale-time estimates count the FHA buyers\' 90-day wait', () => {
  const rail = { hood: 'railside' };
  assert.ok(S.sellWeeks(rail, 0) >= S.sellWeeks(rail) + 3, `listed the week it was bought, a Railside sale takes ${S.sellWeeks(rail, 0)} weeks`);
  for (const w of [0, 4, 8]) assert.ok(S.sellWeeks(rail, w) >= S.sellWeeks(rail, w + 4), 'listing later waits longer');
  assert.equal(S.sellWeeks(rail, 12), S.sellWeeks(rail), 'the wait counts past week 12');
  assert.ok(S.sellWeeks({ hood: 'maple' }, 0) > S.sellWeeks({ hood: 'maple' }));
  assert.equal(S.sellWeeks({ hood: 'ridgeline' }, 0), S.sellWeeks({ hood: 'ridgeline' }));
  // A plan's holding weeks: the work, then the sale counted from when the work is done.
  let checked = 0;
  for (let seed = 1; seed <= 30 && checked < 3; seed++) {
    const G = S.newGame(seed), l = G.listings.find(x => x.house.hood === 'railside');
    if (!l) continue;
    const plan = { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), paint: M.tierUseful(l.house.levels, 'paint', 1) ? 1 : 2 };
    const p = S.projections(G, l.house, l.house.levels, plan, 'gc', l.asking, 'hard');
    const at = { market: G.market, from: G.week + p.weeks };
    assert.equal(p.holdWeeks, p.weeks + S.sellWeeks(l.house, p.weeks, at));
    assert.ok(p.holdWeeks > p.weeks + S.sellWeeks(l.house, Infinity, at) && p.fhaWait > 0, `seed ${seed}: a ${p.weeks}-week job's sale doesn't count the wait`);
    l.draft = { plan, contractor: 'gc' };
    const box = V.listing(G, { listing: l.id, tab: 'inside', open: {} }).map(x => x[1]).join('');
    assert.ok(box.includes(`× ${p.holdWeeks} weeks, with the 90 days before FHA buyers can sign</small>`), `seed ${seed}: the holding line doesn't say it counts the wait`);
    checked++;
  }
  assert.equal(checked, 3);
  // The ready screen, the week the work is done: the weeks it says count the wait, and it says until when.
  let G = null;
  for (let seed = 1; seed <= 60 && !G; seed++) { const g = boughtAndBuilt(seed * 13 + 1); if (g && g.deal.house.hood === 'railside' && g.week - g.deal.ownedWeek < 6) G = g; }
  const d = G.deal, line = () => V.deal(G, { screen: 'deal', tab: 'inside', open: {} }).map(x => x[1]).join('').match(/data-live="lp-net">([^<]*<b[^>]*>[^<]*<\/b>)?([^<]*)</)[2];
  const { weeks, usual } = S.saleWeeksNow(G, d);
  const when = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(S.dateOf(S.fhaFrom(d)));
  assert.ok(weeks > usual && line().includes(`if it sells and closes in about ${weeks} weeks (FHA buyers can't sign until ${when})`), line());
  d.ownedWeek = G.week - 13;
  assert.equal(S.saleWeeksNow(G, d).weeks, usual);
  assert.ok(line().includes(`if it sells and closes in about ${usual} weeks`) && !line().includes('FHA'), line());
});

// How long a sale takes, on the ready screen and in every plan, comes from the game's own chances: the chance of an offer
// each week at the agent's number (lower for a house buyers like less than its comps, and as it goes stale) and each
// kind of buyer's weeks to close. Houses fixed up to what buyers expect and listed at the agent's number, after the FHA
// buyers' wait, every offer taken as it comes: on average they sell and close in about the weeks the estimate says.
// (It said 6 in Railside and 7 in Maple Heights, and they took about 11.)
test('a sale takes about as long as the estimate says', () => {
  const take = { offer: 'accept', final: 'accept', buyerInspection: 'credit', fha: 'fix', appraisal: 'match', issue: 'fix', news: 'ok' };
  for (const hood of ['railside', 'maple']) {
    let n = 0, took = 0, said = 0;
    for (let seed = 1; n < 80 && seed < 2000; seed++) {
      const G = S.newGame(seed * 7919 + 1, { mode: 'standard' });
      G.cash = 5e6;
      const l = G.listings.find(x => x.house.hood === hood);
      if (!l) continue;
      lifted(G);
      S.makeOffer(G, l.id, Math.round(l.asking * 1.2 / 1000) * 1000, 'cash', 'none');
      const d = G.deal;
      if (!d) continue;
      d.levels = M.levelsAfter(d.levels, S.advisedPlan(G, d.house));
      d.phase = 'ready'; d.workDone = G.week; d.ownedWeek = G.week - 13;
      said += S.saleWeeksNow(G, d).weeks;
      S.listHouse(G, S.agentRange(G, d).mid, false);
      const from = G.week;
      for (let i = 0; i < 600 && d.phase !== 'closed'; i++) { if (d.pending) S.resolve(G, take[d.pending.kind] || 'ok'); else S.tick(G); }
      assert.equal(d.phase, 'closed', `${hood} seed ${seed}: never sold`);
      took += d.closedWeek - from; n++;
    }
    assert.ok(Math.abs(took / n - said / n) < 1.5, `${hood}: ${(took / n).toFixed(1)} weeks, the estimate said ${(said / n).toFixed(1)}`);
    assert.ok(said / n > 9, `${hood}: the estimate says ${(said / n).toFixed(1)} weeks`);
  }
});

// On the ready screen the agent's number is before staging, and staging has buyers pay 1.5% more: staged at that
// price, a house is listed under what buyers would pay, and draws offers sooner than one at its own number. The ready
// screen's estimate counts that (it counted staging's extra showings only, and said a week or two too long in a cooling
// market). Listed staged, the agent's number counts the staging, and the listed screen's estimate is at it.
test('staged at the ready screen\'s price, the sale estimate counts buyers paying more', () => {
  let n = 0, sooner = 0;
  for (let seed = 1; seed <= 60 && n < 6; seed++) {
    const G = boughtAndBuilt(seed * 13 + 1);
    if (!G) continue;
    const d = G.deal, listAt = G.week - d.ownedWeek;
    for (const trend of [0.003, -0.003, -0.008]) {
      G.market.trend = trend;
      const at = { market: G.market, from: G.week, staged: true }, now = S.saleWeeksNow(G, d, true).weeks;
      assert.equal(now, S.sellWeeks(d.house, listAt, { ...at, under: 1 / S.STAGED_LIFT }));
      assert.ok(now <= S.sellWeeks(d.house, listAt, at));
      if (now < S.sellWeeks(d.house, listAt, at)) sooner++;
      assert.equal(S.saleWeeksNow(G, d, false).weeks, S.sellWeeks(d.house, listAt, { market: G.market, from: G.week }), 'unstaged changed');
    }
    S.listHouse(G, S.agentRange(G, d).mid, true);
    assert.equal(S.saleWeeksNow(G, d).weeks, S.sellWeeks(d.house, listAt, { market: G.market, from: G.week, staged: true }), 'the listed screen');
    n++;
  }
  assert.equal(n, 6, 'setup');
  assert.ok(sooner >= 6, `staged sold no sooner in ${18 - sooner} of 18`);
});

test('an offer says what kind of buyer made it, with the right article', () => {
  assert.deepEqual(['fha', 'conventional', 'cash'].map(S.buyerLabel), ['an FHA-loan buyer', 'a conventional-loan buyer', 'a cash buyer']);
  let seen = 0;
  for (let s = 1; s <= 30 && seen < 3; s++) {
    playRun(s * 7919, {
      style: 'casual', maxWeeks: 200,
      stop: G => {
        const d = G.deal, p = d?.pending;
        const said = d?.log.findLast(x => x.w === G.week && /^An offer/.test(x.text));
        if (p?.kind !== 'offer' || p.type !== 'fha' || !said) return false;
        assert.match(said.text, /^An offer: \$[\d,]+ from an FHA-loan buyer/);
        assert.match(V.sheetHTML(V.decision(G, {})), /from an FHA-loan buyer, closing in 6 weeks/);
        seen++;
        return true;
      },
    });
  }
  assert.equal(seen, 3);
});

// Renting keeps the down payment and the work in the house. When the cash it leaves wouldn't buy any house for sale now,
// even the cheapest way in (hard money where the lender lends, at the least its seller would take, the inspection
// waived), the rent options say so in red, under the cash line, on the ready screen and the listed one. Renting is
// still allowed.
test('the rent options warn when the cash renting leaves would buy no house for sale', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  const WARN = '<p class="small down rent-short">That won\'t buy any house for sale now.</p>';
  let n = 0;
  for (let seed = 1; seed <= 80 && n < 3; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    n++;
    const ui = { tab: 'inside', open: {} }, page = () => V.deal(G, ui).map(p => p[1]).join('');
    // The least cash any house for sale takes, the cheapest way in.
    const least = Math.min(...G.listings.map(l => { const t = S.cheapestBuy(G, l); return t.need + t.reserve; }));
    const need = S.rentTerms(G).cashNeeded;
    G.cash = need + least + 500;
    assert.equal(S.rentTerms(G).short, false, `seed ${seed}: warned with enough left for the cheapest house`);
    assert.ok(!page().includes(WARN), `seed ${seed}: the warning shows with enough left`);
    G.cash = need + least - 500;
    const t = S.rentTerms(G);
    assert.equal(t.short, true, `seed ${seed}: no warning with ${t.left} left against ${least}`);
    assert.ok(t.ok, 'renting is still allowed');
    // Right under the line that says what it leaves you.
    assert.ok(page().includes(`in cash for the next house.</p>${WARN}`), `seed ${seed}: the ready screen doesn't warn under the cash line`);
    assert.ok(!page().includes('rent" disabled'), 'the rent button is off');
    S.listHouse(G, S.agentRange(G, G.deal).mid, false);
    assert.ok(page().includes(`in cash for the next house.</p>${WARN}`), `seed ${seed}: the listed screen doesn't warn`);
    // Short of the cash to refinance, the button says so, and there's no cash line to warn under.
    G.cash = need - 100;
    assert.ok(!page().includes(WARN) && text(page()).includes('Not enough cash to refinance'));
  }
  assert.equal(n, 3, 'setup: not enough houses to rent');
});

// Renting says what it makes or loses a month, in the costs a rented week charges: both rent options before, and the
// rental's line on the listings after, which says what it rents for and clears a month after the mortgage, tax,
// insurance and upkeep, and what it has cleared so far.
test('the rent options say what renting makes or loses a month, and the rental\'s line says it while rented', () => {
  const text = html => html.replace(/<[^>]+>/g, '');
  let n = 0;
  for (let seed = 1; seed <= 60 && n < 6; seed++) {
    const G = boughtAndBuilt(seed * 31 + 7);
    if (!G || !S.rentTerms(G).ok) continue;
    const t = S.rentTerms(G), m = t.monthly;
    assert.ok(Math.abs(m.interest + m.tax + m.insurance + m.upkeep + m.repairs - m.total) < 0.01 && Math.abs(t.rent - m.total - t.net) < 0.01);
    // Repairs at what the odd one averages: a 3.5% chance a week of $300 to $2,000.
    assert.ok(Math.abs(m.repairs - 0.035 * 1150 * 52 / 12) < 0.01);
    const said = `Rent ${S.money(t.rent)}. ${G.deal.loan ? 'Mortgage, tax' : 'Tax'}, insurance, upkeep and repairs about ${S.money(M.round(m.total, 100))}. `
      + (t.net < -50 ? `You'd lose about ${S.money(M.round(-t.net, 100))} a month.` : t.net >= 50 ? `You'd clear about ${S.money(M.round(t.net, 100))} a month.` : 'It about breaks even.');
    const ui = { tab: 'inside', open: {} };
    assert.ok(text(V.deal(G, ui).map(p => p[1]).join('')).includes(said), `seed ${seed}: the ready screen doesn't say ${said}`);
    // And what it leaves you to buy the next house with.
    assert.ok(text(V.deal(G, ui).map(p => p[1]).join('')).includes(`It leaves you ${S.money(M.round(G.cash - t.cashNeeded, 100))} in cash for the next house.`));
    S.listHouse(G, S.agentRange(G, G.deal).mid, false);
    assert.ok(text(V.deal(G, ui).map(p => p[1]).join('')).includes(said), `seed ${seed}: the listed screen doesn't say ${said}`);
    const d = G.deal;
    S.rentOut(G);
    // Its line on the listings says the same month, to the $10.
    const r = S.rentalMonth(d), net = M.round(r.net, 10);
    assert.ok(Math.abs(r.net - t.net) < 0.01, `the rental clears ${r.net} a month; renting it said ${t.net}`);
    const line = () => text(V.town(G, { open: {} }).find(p => p[0] === 'rentals')[1]);
    assert.ok(line().includes(!net ? `Rents for ${S.money(t.rent)} a month and about breaks even.` : `Rents for ${S.money(t.rent)} and ${net > 0 ? `clears about ${S.money(net)}` : `loses about ${S.money(-net)}`} a month.`), line());
    // What it clears is after the mortgage, tax, insurance, upkeep and repairs: said once, above the rentals.
    assert.equal(line().split('after the mortgage, tax, insurance, upkeep and repairs').length, 2, line());
    assert.ok(line().includes('Empty until'), 'the line doesn\'t say it\'s empty for its first month');
    let checked = false;
    for (let i = 0; i < 30 && !checked && !G.deal; i++) {
      const before = d.ledger.rentCosts, rentIn = d.ledger.rent, logged = d.log.length, empty = G.week + 1 < d.rental.vacantUntil;
      S.tick(G);
      if (d.log.length > logged) continue; // a repair, a tenant leaving
      const charged = d.ledger.rentCosts - before;
      assert.ok(Math.abs(charged * 52 / 12 - (r.costs - r.repairs)) <= 5, `seed ${seed}: a week with no repair charged ${charged * 52 / 12} a month; the line said ${r.costs - r.repairs} before repairs`);
      if (!empty) {
        assert.ok(Math.abs((d.ledger.rent - rentIn) * 52 / 12 - r.rent) < 0.01, 'a rented week didn\'t bring in the rent');
        const sofar = M.round(d.ledger.rent - d.ledger.rentCosts, 10);
        assert.ok(line().includes(`So far ${sofar < 0 ? '−' : '+'}${S.money(Math.abs(sofar))}.`), line());
        checked = true;
      }
    }
    assert.ok(checked, `seed ${seed}: never saw a rented week`);
    n++;
  }
  assert.ok(n >= 5, `only ${n} rentals`);
});

// The market moves in seasons of one to three years (13 to 39 four-week months; a bust 13 to 26), each with its headline
// the month it turns, and a run starts Steady. A rate jump or drop still has its own headline, after a turn's in the
// same month. Over ten years most markets see a boom and a cooling stretch, and about one in four a bust.
test('the market moves in seasons, each announced when it turns', () => {
  const seen = { boom: 0, steady: 0, cooling: 0, bust: 0 };
  let jumps = 0, drops = 0, turns = 0, busted = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const m = M.newMarket(), rng = new M.Rng(seed);
    assert.equal(m.season.kind, 'steady');
    let bust = false;
    for (let mo = 1; mo <= 130; mo++) {
      const was = m.season, shock = M.stepMarket(m, rng, mo * 4);
      const turned = m.season !== was && was.until != null;
      const head = turned ? SEASONS[m.season.kind].news : '';
      if (turned) {
        turns++; seen[m.season.kind]++;
        assert.equal(m.season.since, mo * 4);
        assert.ok(was.kind !== m.season.kind && SEASONS[was.kind].next[m.season.kind], `${was.kind} became ${m.season.kind}`);
        const [lo, hi] = SEASONS[m.season.kind].months, len = (m.season.until - m.season.since) / 4;
        assert.ok(len >= lo && len <= hi, `a ${m.season.kind} of ${len} months`);
        if (m.season.kind === 'bust') bust = true;
      } else assert.ok(mo * 4 < m.season.until, `seed ${seed} month ${mo}: the season outlived its end`);
      if (shock > 0) { jumps++; assert.equal(m.news, [head, 'Mortgage rates jumped. Buyers are pulling back.'].filter(Boolean).join(' ')); }
      else if (shock < 0) { drops++; assert.equal(m.news, [head, 'Rates dropped. Buyers are back out looking.'].filter(Boolean).join(' ')); }
      else assert.equal(m.news, head);
    }
    if (bust) busted++;
  }
  assert.ok(jumps > 300 && drops > 300 && turns > 1000, `${jumps} jumps, ${drops} drops, ${turns} turns`);
  assert.ok(seen.boom > 300 && seen.cooling > 300 && seen.steady > 200, JSON.stringify(seen));
  assert.ok(busted > 40 && busted < 110, `${busted} of 300 markets had a bust in ten years`);
});

// What's for sale follows the season: a boom brings more hot listings, cooling and a bust more motivated sellers.
test('listings follow the market\'s season', () => {
  const mix = kind => {
    const m = M.newMarket(), rng = new M.Rng(77), n = { motivated: 0, normal: 0, hot: 0 };
    m.season.kind = kind;
    for (let i = 0; i < 1500; i++) n[M.makeListing(rng, Object.keys(HOODS)[i % 4], m, 0, i).kind]++;
    return n;
  };
  const boom = mix('boom'), steady = mix('steady'), cooling = mix('cooling'), bust = mix('bust');
  assert.ok(boom.hot > 1.5 * steady.hot && steady.hot > 1.5 * cooling.hot && cooling.hot > bust.hot, JSON.stringify({ boom, steady, cooling, bust }));
  assert.ok(boom.motivated < steady.motivated && steady.motivated < cooling.motivated && cooling.motivated < bust.motivated, JSON.stringify({ boom, steady, cooling, bust }));
});

// The hard-money rate floats at the mortgage rate plus about 4.5 points, to the quarter point (11% at the start), and
// a loan keeps the rate it closed at. The lender's reserve is figured at today's rate.
test('the hard-money rate follows mortgage rates, and a loan keeps its rate', () => {
  const m = M.newMarket();
  assert.equal(M.hmRate(m), 0.11);
  m.rate = 7.13; assert.equal(M.hmRate(m), 0.1175);
  m.rate = 4.2; assert.equal(M.hmRate(m), 0.0875);
  const G = S.newGame(5);
  G.cash = 1e6;
  const l = G.listings[0], price = Math.round(l.asking * 1.15 / 500) * 500;
  const at = rate => { G.market.rate = rate; return S.offerTerms(G, l, price, 'hard', 'none').reserve; };
  assert.ok(at(8.6) > at(5.0), 'the reserve doesn\'t follow the rate');
  G.market.rate = 8.6;
  if (S.makeOffer(G, l.id, price, 'hard', 'none').status === 'countered') S.takeCounter(G, l.id);
  assert.equal(G.deal.loan.rate, 0.13);
  G.market.rate = 5;
  S.startWork(G);
  for (let i = 0; i < 8 && S.canTick(G); i++) S.tick(G);
  assert.equal(G.deal.loan.rate, 0.13);
});

// Under the market card, once a month has gone by, a fold says where the market has been: what the season means,
// prices and mortgage rates over the last two years (two small charts, each ending at today's figure), and the last
// twelve headlines with their months. It only reads the run: drawing it changes nothing.
test('the market card folds out where the market has been', () => {
  const town = (G, ui = { open: {} }) => V.town(G, ui).map(p => p[1]).join('');
  assert.ok(!town(S.newGame(3)).includes('Where the market has been'), 'a fold with nothing in it on a new run');
  const G = playRun(5 * 7919, { style: 'sensible', stop: g => g.week >= 200 && !g.deal && g.news.length >= 2 });
  const before = JSON.stringify(G), html = town(G, { open: { market: true } });
  assert.equal(JSON.stringify(G), before, 'drawing the fold changed the run');
  assert.ok(html.includes('<details class="market-more" data-details="market" open><summary>Where the market has been</summary>'));
  const sn = M.seasonOf(G.market);
  assert.ok(html.includes(`<b>${sn.name}</b> since ${V.when(G.market.season.since)}: ${sn.line}.`), 'no line on what the season means');
  const svg = html.match(/<svg class="chart mkt"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(svg, 'no chart');
  const pts = G.market.history.filter(p => p.w >= G.week - 104), last = pts[pts.length - 1];
  assert.equal(svg.match(/class="mkt-line"/g).length, 2);
  assert.equal(svg.match(/<path d="M[^"]*"/)[0].split(/[ML]/).length - 1, pts.length, 'the price line isn\'t a point a month');
  assert.ok(svg.includes(`>${last.r.toFixed(2)}%</text>`) && svg.includes(`>${V.when(pts[0].w)}</text>`) && svg.includes(`>${V.when(last.w)}</text>`));
  for (const n of G.news) assert.ok(html.includes(`<li><span>${V.when(n.w)}</span>${n.text}</li>`), `no '${n.text}' in the news`);
  assert.ok(G.news.length <= 12);
  // Closed, it's a line.
  assert.ok(town(G).includes('<details class="market-more" data-details="market"><summary>'));
});

// Each market chart has its own scale, but its height stands for at least 10 points of prices or a point of rates: a
// wobble of a few hundredths of a point drew as tall as a jump. A real move still fills its chart.
test('the market charts draw a small move small and a big one big', () => {
  const G = S.newGame(3);
  const draw = (rs, is) => {
    G.week = 4 * (rs.length - 1);
    G.market.history = rs.map((r, k) => ({ w: 4 * k, r, i: is[k] }));
    const svg = V.town(G, { open: { market: true } }).map(p => p[1]).join('').match(/<svg class="chart mkt"[\s\S]*?<\/svg>/)[0];
    const [prices, rates] = [...svg.matchAll(/<path d="([^"]+)" class="mkt-line"/g)].map(m => {
      const ys = m[1].trim().split(/[ML]/).filter(Boolean).map(p => +p.trim().split(' ')[1]);
      return Math.max(...ys) - Math.min(...ys);
    });
    return { prices, rates, svg };
  };
  // Rates 6.40% to 6.47% and prices up 0.4%, as in a run's first months: a few pixels, not the chart's height.
  const small = draw([6.4, 6.41, 6.38, 6.47], [1, 1.002, 1.006, 1.004]);
  assert.ok(small.rates < 3, `a 0.09-point wobble in rates drew ${small.rates.toFixed(1)} tall`);
  assert.ok(small.prices < 2, `a 0.6-point wobble in prices drew ${small.prices.toFixed(1)} tall`);
  assert.ok(small.svg.includes(`aria-label="From ${V.when(0)} to ${V.when(12)}, prices went from 0.0% to +0.4% since you started`), 'the summary says two years for three months');
  // A jump of a point and a half, and prices up 20%: each fills its chart.
  const big = draw([6.2, 6.3, 7.7, 7.6], [1, 1.05, 1.12, 1.2]);
  assert.ok(big.rates > 29 && big.prices > 29, JSON.stringify({ rates: big.rates, prices: big.prices }));
  // Flat, it's a level line halfway up.
  assert.equal(draw([6.4, 6.4, 6.4], [1, 1, 1]).rates, 0);
});

// A save from before seasons were kept is in the one its trend says, and picks it up at its next month without a
// headline for a turn that didn't happen.
test('a save from before market seasons picks one up quietly', () => {
  const G = JSON.parse(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8'));
  assert.equal(G.market.season, undefined);
  const expect = G.market.trend > 0.006 ? 'Boom' : G.market.trend < -0.002 ? 'Cooling' : 'Steady';
  assert.equal(M.seasonOf(G.market).name, expect);
  const card = () => V.town(G, { open: {} }).map(p => p[1]).join('');
  assert.ok(card().includes(`<small>Market</small><b>${expect}</b>`), 'the card doesn\'t name the season');
  const rng = new M.Rng(3);
  M.stepMarket(G.market, rng, 400);
  assert.equal(G.market.season.kind, expect.toLowerCase());
  assert.equal(G.market.season.since, 400);
  assert.ok(G.market.season.until > 400);
  assert.ok(!G.market.news.includes(SEASONS[G.market.season.kind].news), 'a headline for a turn that didn\'t happen');
  assert.ok(card().includes(`${expect}</b><span>since `), card());
});

// A tab still running the version from before seasons (its market card shows market.mood, and its line on the ready
// and listed screens calls market.mood.toLowerCase()) picks up a run this version saved, through the 'moved on in
// another tab' sync: every save carries a mood in that version's words, from the season and the month's headline.
test('a save from this version has a market mood the version before seasons can draw', () => {
  const OLD = ['Cooling', 'Flat', 'Steady', 'Hot'];
  const oldViews = m => `<div><small>Market</small><b>${m.mood}</b></div><p class="small market-line">Market ${m.mood.toLowerCase()} · rates ${m.rate.toFixed(2)}%</p>`;
  const seen = new Set();
  let jumps = 0;
  for (const seed of [3, 41, 977]) {
    const G = S.newGame(seed);
    for (let i = 0; i < 130; i++) {
      const saved = JSON.parse(JSON.stringify(G));
      assert.ok(OLD.includes(saved.market.mood), `month ${i}: mood ${saved.market.mood}`);
      assert.doesNotThrow(() => oldViews(saved.market));
      assert.ok(!oldViews(saved.market).includes('undefined'));
      seen.add(saved.market.mood);
      const kind = M.seasonOf(G.market).name.toLowerCase(), headline = G.week && G.news[0]?.w === G.week ? G.news[0].text : '';
      if (/Mortgage rates jumped/.test(headline)) { jumps++; assert.ok(['Cooling', 'Flat'].includes(G.market.mood), `a jump in rates read ${G.market.mood}`); }
      else if (!/Rates dropped/.test(headline)) assert.equal(G.market.mood, { boom: 'Hot', steady: 'Steady', cooling: 'Cooling', bust: 'Cooling' }[kind], `a ${kind} month read ${G.market.mood}`);
      S.waitMonth(G);
    }
  }
  assert.ok(seen.size >= 3 && jumps > 0, `only ${[...seen]} and ${jumps} jumps in rates`);
  // A save made after seasons came in and before the mood was kept again gets one when it's opened, without changing
  // what it was handed.
  const G = S.newGame(5);
  for (let i = 0; i < 20; i++) S.waitMonth(G);
  delete G.market.mood;
  const L = S.loadSave(JSON.stringify(G));
  assert.ok(OLD.includes(L.market.mood) && OLD.includes(JSON.parse(JSON.stringify(L)).market.mood));
  assert.ok(!('mood' in G.market), 'loading changed the run it was handed');
});

// Prices used to stop dead at 2.5 times where they started, which most 30-year careers reached around year 26: from
// then on they sat frozen about a quarter of the months. They now level off near 1.9 times and keep moving, and the
// first ten years play as they did (median 1.39 at year 10).
test('in a long career prices level off and keep moving instead of freezing at a cap', () => {
  let frozen = 0, months = 0;
  const y10 = [], y30 = [];
  for (let s = 0; s < 400; s++) {
    const m = M.newMarket(), rng = new M.Rng(9000 + s * 7);
    for (let mo = 1; mo <= 30 * 13; mo++) {
      const was = m.index;
      M.stepMarket(m, rng, mo * 4);
      if (mo > 25 * 13) { months++; if (m.index === was) frozen++; }
      if (mo === 130) y10.push(m.index);
    }
    y30.push(m.index);
  }
  const med = a => a.sort((x, y) => x - y)[a.length >> 1];
  assert.ok(frozen / months < 0.01, `${(100 * frozen / months).toFixed(1)}% of months in years 25-30 didn't move`);
  assert.ok(med(y10) > 1.3 && med(y10) < 1.45, `median at year 10: ${med(y10).toFixed(2)}`);
  assert.ok(med(y30) > 1.6 && med(y30) < 2.1, `median at year 30: ${med(y30).toFixed(2)}`);
});

// Work and problem costs follow the market as it stood when the house came on the market: prices up 30% means work up
// about 23%, so a long career doesn't get easier every year. A house already listed or bought keeps its prices, and a
// house from a save made before this was kept costs what it did. Prices can climb past 2.5 times now (the stop is at 4).
test('work costs follow the market a house came on the market in', () => {
  const at = index => { const m = M.newMarket(); m.index = index; return M.makeListing(new M.Rng(4242), 'railside', m, 0, 1).house; };
  const a = at(1), b = at(1.3);
  assert.equal(a.costIdx, 1);
  assert.equal(b.costIdx, M.round(1.3 ** 0.8, 0.001));
  // Both are rounded to the $100, as prices are.
  const up = (x, y, what) => assert.ok(Math.abs(y - x * b.costIdx) <= 50 * b.costIdx + 50, `${what}: ${x} became ${y} with prices up 30%`);
  for (const [area, tier] of [['kitchen', 2], ['baths', 2], ['roof', 2], ['electric', 2], ['curb', 1]]) up(M.tierCost(a, area, tier), M.tierCost(b, area, tier), area);
  for (const iid of ['sewer', 'knob', 'decking']) up(M.issueCost(a, iid), M.issueCost(b, iid), iid);
  assert.ok(Math.abs(b.costIdx - 1.23) < 0.01);
  // The town's new listings are priced at today's market; the house you're on keeps the market it was listed in.
  const G = playRun(5 * 7919, { stop: g => g.deal?.phase === 'reno' });
  const was = M.tierCost(G.deal.house, 'kitchen', 2);
  G.market.index *= 1.3;
  assert.equal(M.tierCost(G.deal.house, 'kitchen', 2), was);
  // A save from before costs followed the market.
  const old = JSON.parse(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8')).deal.house;
  assert.equal(old.costIdx, undefined);
  assert.equal(M.tierCost(old, 'kitchen', 2), M.tierCost({ ...old, costIdx: 1 }, 'kitchen', 2));
  // The cap on prices is 4 times where they started.
  const m = M.newMarket();
  Object.assign(m, { index: 3.9, trend: 0.012 });
  for (let mo = 1; mo <= 24; mo++) { M.stepMarket(m, new M.Rng(mo), mo * 4); m.trend = 0.012; }
  assert.ok(m.index > 2.5 && m.index <= 4, `index ${m.index}`);
});

// In Easier, work costs stay what they were when the run started (data.js MODES work), so a long career there gets
// gentler as prices climb. In As-Is and Hard they follow prices, and a run from before modes plays as Hard.
test('in Easier, work costs stay at the prices the run started with', () => {
  const at = mode => { const m = M.newMarket(); m.index = 1.3; return M.makeListing(new M.Rng(4242), 'railside', m, 0, 1, [], null, mode ? MODES[mode] : null).house; };
  assert.equal(at('easy').costIdx, 1);
  for (const mode of ['standard', 'hard', null]) assert.equal(at(mode).costIdx, M.round(1.3 ** 0.8, 0.001), `${mode}`);
  // Same draws either way: only what the work costs differs.
  assert.equal(at('easy').address, at('standard').address);
  // In a run, prices up about 30%: the new listings' work costs follow them, except in Easier.
  for (const mode of ['easy', 'standard', null]) {
    const G = S.newGame(31, mode ? { mode } : undefined);
    G.market.index = 1.3;
    for (let i = 0; i < 3; i++) S.waitMonth(G);
    const fresh = G.listings.filter(l => l.week > 0);
    assert.ok(fresh.length, `${mode}: new listings`);
    for (const l of fresh) assert.ok(mode === 'easy' ? l.house.costIdx === 1 : l.house.costIdx > 1.15, `${mode}: ${l.house.address} at ${l.house.costIdx}`);
  }
});

// A headline reaches the house you're on: it's in the notes the week it comes out, bad news for a jump, good for a drop,
// and a turn in the market as good or bad as where it's going.
test('a market headline goes in the notes of the house you own', () => {
  let seen = 0;
  for (let s = 1; s <= 30; s++) {
    playRun(s * 7919, {
      style: 'casual', maxWeeks: 300,
      stop: G => {
        const n = G.news[0], d = G.deal;
        if (!d || n?.w !== G.week) return false;
        const e = d.log.findLast(x => x.w === G.week && x.text === n.text);
        assert.ok(e, `seed ${s * 7919} week ${G.week}: '${n.text}' isn't in the house's notes`);
        assert.equal(e.tone, /Mortgage rates jumped/.test(n.text) ? 'bad' : /Rates dropped/.test(n.text) ? 'good' : SEASONS[G.market.season.kind].tone, n.text);
        seen++;
        return false;
      },
    });
  }
  assert.ok(seen >= 10, `only ${seen} headlines while a house was owned`);
});

// The ledger's before and after shows the work: inside when nothing outside changed (curb appeal, the roof), outside
// otherwise, each ledger with its own choice; the sold side has a SOLD sign except on a sale to an investor.
test('the ledger\'s picture opens where the work is, and an investor\'s sale has no sign', () => {
  const G = playRun(303, { maxWeeks: 300, style: 'casual' });
  const art = (f, ui = {}) => V.ledger(G, ui, f, false).find(p => p[0] === 'art')[1];
  const box = html => html.match(/<div class="ba-after"><svg viewBox="([^"]+)"/)[1];
  let inside = 0, outside = 0;
  // Each flip as it went, and as if the outside had been left alone.
  for (const f of G.flips.flatMap(x => [x, { ...x, levels: { ...x.levels, curb: x.startLevels.curb, roof: x.startLevels.roof } }])) {
    const out = ['curb', 'roof'].some(a => f.levels[a] !== f.startLevels[a]);
    assert.equal(box(art(f)), out ? '0 0 400 250' : '0 0 400 300', `${f.address}: opened ${out ? 'inside' : 'outside'}`);
    if (out) outside++; else inside++;
    const key = `${f.id}:${f.closedWeek}`;
    assert.equal(box(art(f, { ledgerTab: { key, tab: out ? 'inside' : 'outside' } })), out ? '0 0 400 300' : '0 0 400 250', 'the toggle did nothing');
    assert.equal(box(art(f, { ledgerTab: { key: 'another', tab: out ? 'inside' : 'outside' } })), out ? '0 0 400 250' : '0 0 400 300', 'another ledger\'s choice carried over');
    const ext = art(f, { ledgerTab: { key, tab: 'outside' } });
    if (f.how === 'wholesale') assert.ok(!/FOR SALE|>SOLD</.test(ext), `${f.address}: a sign on a sale to an investor`);
    else assert.ok(/FOR SALE/.test(ext) && />SOLD</.test(ext), `${f.address}: no SOLD sign`);
    assert.ok(!/FOR SALE/.test(art({ ...f, how: 'wholesale' }, { ledgerTab: { key, tab: 'outside' } })), 'a sign on a sale to an investor');
  }
  assert.ok(inside >= 2 && outside >= 2, `${inside} inside, ${outside} outside`);
});

// Issue flags land on the problem: outside, only the roof's and the front's, the roof's on the roof's face; in the
// cutaway, the roof's flag and check mark inside the attic; and the names, not '[object Object]'.
test('issue flags sit on the problem, with their names', async () => {
  const A = await import('../js/art.js');
  const inTri = ([a, b, c], [x, y]) => {
    const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = s(a, b, [x, y]), d2 = s(b, c, [x, y]), d3 = s(c, a, [x, y]);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const corners = ([x, y]) => [[x, y], [x + 14, y], [x, y + 14], [x + 14, y + 14]];
  const flagsIn = svg => [...svg.matchAll(/<g class="flag"><rect x="([\d.]+)" y="([\d.]+)"[^>]*\/>.*?<title>([^<]*)<\/title><\/g>/g)].map(m => ({ at: [+m[1], +m[2]], name: m[3] }));
  const pts = s => s.split(' ').map(p => p.split(',').map(Number));
  const issues = [{ iid: 'decking', area: 'roof', name: 'Rotted roof decking' }, { iid: 'knob', area: 'electric', name: 'Knob-and-tube wiring' }];
  const lv = Object.fromEntries(AREA_IDS.map(a => [a, 2]));
  for (const [style, stories] of Object.entries({ ranch: 1, colonial: 2, bungalow: 1, cape: 1.5 })) {
    const h = { id: 3, style, stories, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
    const ext = A.exterior(h, lv, { issues });
    assert.ok(!ext.includes('[object Object]'), `${style}: a flag named [object Object]`);
    const f = flagsIn(ext);
    assert.deepEqual(f.map(x => x.name), ['Rotted roof decking'], `${style}: outside, only the roof's problem has a flag`);
    const roof = pts(ext.match(/<clipPath id="[^"]+"><polygon points="([^"]+)"\/>/)[1]);
    assert.ok(corners(f[0].at).every(c => inTri(roof, c)), `${style}: the roof flag at ${f[0].at} is off the roof`);
    // The roof's sheet: the same flag, inside its crop.
    const det = A.detail(h, lv, 'roof', { issues: issues.slice(0, 1) }), [vx, vy, vw, vh] = det.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    const g = flagsIn(det)[0];
    assert.ok(g && corners(g.at).every(([x, y]) => x >= vx && x <= vx + vw / 2 && y >= vy && y <= vy + vh), `${style}: the roof flag is out of the roof's view, or past the middle where its slider starts`);
    // The cutaway: the roof's flag and check mark inside the attic.
    const cut = A.cutaway(h, lv, { issues: issues.slice(0, 1), progress: { roof: 1 } });
    const attic = pts(cut.match(/<polygon points="([^"]+)" fill="#e3d4b8"/)[1]);
    const cf = flagsIn(cut)[0];
    assert.ok(corners(cf.at).every(c => inTri(attic, c)), `${style}: the cutaway's roof flag at ${cf.at} isn't in the attic`);
    const [, cx, cy] = cut.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="6" fill="#2e7d4f"/).map(Number);
    assert.ok([[cx - 6, cy - 6], [cx + 6, cy - 6], [cx, cy + 6]].every(c => inTri(attic, c)), `${style}: the roof's check mark at ${cx},${cy} isn't in the attic`);
  }
  const h = { id: 3, style: 'ranch', stories: 1, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
  assert.deepEqual(flagsIn(A.exterior(h, lv, { issues: ['A note from an older screen'] })).map(x => x.name), ['A note from an older screen']);
  // Up close, a system's flag is on its spotlight (its tap slice, read from the drawing's mask), on the 'Now' side of
  // where the slider starts, and none sits in a top corner where the slider's tags are.
  for (const a of ['hvac', 'plumbing', 'electric', 'foundation', 'baths', 'floors']) {
    const d = A.detail(h, lv, a, { issues: [{ area: a, name: 'One' }, { area: a, name: 'Two' }] }), w = +d.match(/viewBox="0 0 (\d+)/)[1];
    const sp = d.match(/<rect x="(-?[\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="8" fill="#000"\/>/);
    const spot = { [a]: sp && sp.slice(1).map(Number) };
    if (['hvac', 'plumbing', 'electric'].includes(a)) {
      const [lo, hi] = A.BASEMENT_SLICES[a];
      assert.ok(sp && spot[a][0] <= lo * w + 2 && spot[a][0] + spot[a][2] >= hi * w - 2, `${a}: the spotlight isn't its tap slice`);
    }
    const fl = flagsIn(d);
    assert.deepEqual(fl.map(x => x.name), ['One', 'Two'], a);
    for (const { at: [x, y] } of fl) {
      assert.ok(x + 14 <= w * A.splitFor(a) / 100, `${a}: the flag at ${x},${y} is past where the slider starts, under the 'after' side`);
      if (spot[a]) { const [sx, sy, sw, sh] = spot[a]; assert.ok(x >= sx && x + 14 <= sx + sw && y >= sy && y + 14 <= sy + sh, `${a}: the flag at ${x},${y} is off the spotlight`); }
      assert.ok(!((x < 80 || x + 14 > w - 190) && y < 41), `${a}: the flag at ${x},${y} is under the slider's tags`);
    }
  }
  assert.ok(flagsIn(A.detail(h, lv, 'floors', { issues: [{ area: 'floors', name: 'One' }] }))[0].at[1] > 190, 'the floor\'s flag isn\'t on the floor');
});

// The decision sheets put a number or a plain word on each choice: what a new crew adds to the rest of the job (as it's
// charged), what the private loan costs, half weeks in words, 'about break even' rather than a red $0, which bills ran
// the cash out, what rushed work looks like in each area, and a heading the fell-through card doesn't repeat. The
// ledger's line on a loss says what came back of the cash put in.
test('decision sheets say what each choice costs, in words', () => {
  assert.deepEqual([0.5, 1, 1.5, 2, 2.5].map(S.weeks), ['half a week', 'a week', 'a week and a half', '2 weeks', '2 and a half weeks']);
  const sheet = G => V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside' }));
  const sub = (h, c) => h.match(new RegExp(`data-c="${c}"><span>[^<]*</span><small>([^<]*)</small>`))?.[1];

  // A budget crew walks off partway: each answer says what the new crew adds, and that's what it charges.
  const G = lifted(S.newGame(21));
  G.cash = 1e6;
  const l = G.listings.slice().sort((a, b) => b.asking - a.asking).find(x => x.kind !== 'hot');
  l.draft = { plan: M.bestPlan(l.house, l.house.levels, G.market), contractor: 'budget' };
  S.makeOffer(G, l.id, Math.round(l.asking * 1.15 / 500) * 500, 'hard', 'none');
  const d = G.deal;
  S.startWork(G);
  for (let i = 0; i < 60 && !d.tasks.some(t => t.done > 0 && !t.complete); i++) { if (d.pending) S.resolve(G, { sloppy: 'keep', walkoff: 'gc' }[d.pending.kind] || 'fix'); else S.tick(G); }
  while (d.pending) S.resolve(G, { sloppy: 'keep', walkoff: 'gc' }[d.pending.kind] || 'fix');
  d.workers = 'budget';
  d.pending = { kind: 'walkoff', lost: 1500, left: d.tasks.reduce((s, t) => s + (t.complete ? 0 : t.cost - t.spent), 0) };
  const walk = sheet(G);
  for (const [c, rest] of [['gc', ' more for the rest · licensed, starts in 3 weeks'], ['another', ' more for the rest · starts in 2 weeks, same risks']]) {
    const g = JSON.parse(JSON.stringify(G));
    S.resolve(g, c);
    const charged = g.deal.ledger.surprises.find(x => x.label === 'A new crew\'s prices for the rest of the job').amount;
    assert.equal(sub(walk, c), `about ${S.money(M.round(charged, 100))}${rest}`, `${c}: the button doesn't say what the new crew charges`);
    assert.ok(charged > 0);
  }

  // Out of cash during the job (a saved run): the bills are the job's, and borrowing says what it costs.
  const C = JSON.parse(readFileSync(new URL('./fixtures/crisis.json', import.meta.url), 'utf8'));
  const crisis = sheet(C), p = C.deal.pending;
  assert.ok(crisis.includes(`The bills don't stop: ${C.deal.loan ? 'interest, ' : ''}taxes, the crew.`), 'the job\'s bills');
  assert.equal(sub(crisis, 'borrow'), `15% and 3 points: ${S.money(M.round(p.amount * 0.03, 10))} now, then about ${S.money(p.amount * 0.15 / 52)} a week`);
  // While it's listed, the listing's bills.
  C.deal.phase = 'listed';
  assert.ok(sheet(C).includes(`The bills don't stop: ${C.deal.loan ? 'interest, ' : ''}taxes, insurance, utilities.`), 'the listing\'s bills');

  // Sloppy work: what it looks like there, and half weeks in words, on the sheet and in the note.
  for (const [area, looks] of [['floors', 'Seams that don\'t meet'], ['curb', 'A patchy lawn, a crooked walk'], ['roof', 'Lifted shingles, missing flashing']]) {
    if (!d.tasks.some(t => t.area === area)) d.tasks.push({ area, tier: 1, total: 1, done: 1, cost: 5000, spent: 5000, base: 5000, extra: 0, complete: true });
    d.pending = { kind: 'sloppy', area, redo: 1100, weeks: 1.5 };
    const h = sheet(G);
    assert.ok(h.includes(looks), `${area}: ${h}`);
    assert.equal(sub(h, 'redo'), '$1,100 in materials, plus a week and a half of work');
  }
  S.resolve(G, 'redo');
  assert.equal(d.log[d.log.length - 1].text, 'Redoing the roof: $1,100, plus a week and a half of work.');

  // The fell-through card doesn't say 'Back on the market' twice, and says it when the reason doesn't.
  d.sale = { price: 250000 };
  d.pending = { kind: 'news', text: 'The buyer\'s financing fell through a week before closing. Back on the market.' };
  const news = sheet(G);
  assert.ok(news.includes('<h3>The deal fell through</h3>') && (news.match(/back on the market/gi) || []).length === 1, news);
  d.pending = { kind: 'news', text: 'You wouldn\'t budge, so the buyer walked.' };
  assert.ok(sheet(G).includes('It\'s back on the market at $250,000.'));

  // A choice that comes to nothing either way says 'about break even', not a red $0.
  const R = boughtAndBuilt(3);
  S.listHouse(R, S.agentRange(R, R.deal).mid, false);
  const credits = S.expectedCredits(R.deal), net = price => S.flipNetAt(R, price, credits, 3);
  let lo = 1000, hi = 5e6;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (net(mid) < 0) lo = mid; else hi = mid; }
  const even = Math.round(hi);
  R.deal.pending = { kind: 'offer', type: 'cash', amount: even, concession: 0, multiple: false, max: even, weeks: 3 };
  assert.equal(sub(sheet(R), 'accept'), 'about break even on this flip');
  const ready = boughtAndBuilt(3), w = S.saleWeeksNow(ready, ready.deal).weeks, c2 = S.expectedCredits(ready.deal);
  lo = 1000; hi = 5e6;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (S.flipNetAt(ready, mid, c2, w) < 0) lo = mid; else hi = mid; }
  const line = html(V.deal(ready, { screen: 'deal', tab: 'inside', listPrice: Math.round(hi), open: {} }));
  assert.ok(line.includes('At this price the flip about breaks even, if it sells and closes in about'), 'the list price line at break-even');
  assert.ok(!/about <b class="(up|down)">\$0<\/b>/.test(line));

  // The ledger on a loss: what came back of the cash put in, not 'a loss of 100%'.
  const s = { ...playRun(3 * 7919, { style: 'casual', maxWeeks: 200 }).flips[0] };
  const head = sum => html(V.ledger(G, { tab: 'inside' }, sum, false)).match(/<small>([^<]*)<\/small><\/div>/)[1];
  assert.equal(head({ ...s, profit: -152228, invested: 152228, endCash: 20000 }), 'You put $152K of your cash into it and none of it came back.');
  assert.equal(head({ ...s, profit: -15400, invested: 51000, endCash: 90000 }), 'You put $51K of your cash into it and got $36K back.');
  assert.equal(head({ ...s, profit: 30000, invested: 100000, roi: 0.3, endCash: 140000 }), 'A 30% return on the $100K of your cash it tied up.');
  // Below zero at the end because your rentals took the cash there while it was on the go, a flip that didn't lose all it
  // tied up doesn't say you lost all you started with (seed 4490's run had one losing $14K of $24K, $20K short after).
  assert.equal(head({ ...s, profit: -152228, invested: 152228, endCash: -9000 }), 'You lost the $152K you started with and came out $9,000 short.');
  assert.equal(head({ ...s, profit: -13966, invested: 24026, endCash: -19621 }), 'You put $24K of your cash into it and got $10K back. You came out $20K short.');
  assert.equal(head({ ...s, profit: 8000, invested: 80000, roi: 0.1, endCash: -3000 }), 'A 10% return on the $80K of your cash it tied up. You came out $3,000 short.');
});

// A flip's notes were thrown away when it sold, and the house screen showed only the newest 14. The ledger keeps them
// all, folded under 'Week by week'; the house screen folds the older ones under 'All N notes'. Older flips go without.
test('a flip\'s notes are kept with its ledger, and the house screen can show all of them', () => {
  const G = playRun(4 * 7919, { style: 'casual', maxWeeks: 200, stop: g => g.deal?.phase === 'closed' });
  const d = G.deal, s = d.summary;
  assert.deepEqual(s.log, d.log.map(({ w, text, tone }) => ({ w, text, tone })), 'the summary\'s notes aren\'t the flip\'s');
  assert.equal(s.log[s.log.length - 1].text, `Sold for ${S.money(s.sold)}.`);
  const ledger = html(V.ledger(G, { tab: 'inside', open: {} }, s, false));
  assert.ok(ledger.includes('<summary>Week by week</summary>'), 'no Week by week on the ledger');
  for (const e of s.log) assert.ok(ledger.includes(`<span>${V.day(e.w)}</span>${e.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</li>`), `the ledger leaves out '${e.text}'`);
  const old = { ...s };
  delete old.log;
  assert.ok(!html(V.ledger(G, { tab: 'inside' }, old, false)).includes('Week by week'), 'an older flip shows an empty Week by week');
  // On the house screen: the newest 14, then the rest folded.
  const R = JSON.parse(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8'));
  const notes = R.deal.log;
  const screen = () => html(V.deal(R, { screen: 'deal', tab: 'inside', open: {} }));
  while (notes.length <= 14) notes.unshift({ w: 0, text: `Note ${notes.length}`, tone: 'info' });
  notes.unshift({ w: 0, text: 'The oldest note.', tone: 'info' });
  const h = screen();
  assert.ok(h.includes(`<summary>All ${notes.length} notes</summary>`) && h.includes('The oldest note.'), 'the older notes can\'t be seen');
  assert.equal((h.match(/<li class="t-/g) || []).length, notes.length, 'a note is shown twice or not at all');
  R.deal.log = notes.slice(-14);
  assert.ok(!screen().includes('notes</summary>'), 'All notes with nothing more to show');
});

test('tier tiles say what each adds to the job with the crew chosen, and crew cards how long the plan takes', () => {
  const G = S.newGame(2024);
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking)[0], h = l.house;
  l.draft = { plan: Object.fromEntries(AREA_IDS.map(a => [a, 0])), contractor: 'gc' };
  l.draft.plan.paint = 2;
  const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const crew of Object.keys(CONTRACTORS)) {
    l.draft.contractor = crew;
    const ui = { screen: 'plan', listing: l.id, area: 'kitchen', tab: 'inside', view: 'after', open: {} };
    const sheet = V.sheetHTML(V.areaSheet(G, ui));
    const without = M.estimateWeeks(h, h.levels, { ...l.draft.plan, kitchen: 0 }, crew);
    let tiles = 0;
    for (const n of [1, 2, 3]) {
      if (!M.tierUseful(h.levels, 'kitchen', n)) continue;
      const more = M.estimateWeeks(h, h.levels, { ...l.draft.plan, kitchen: n }, crew) - without;
      const tile = text(sheet.match(new RegExp(`data-t="${n}"[^]*?</button>`))[0]);
      assert.ok(tile.includes(more > 0 ? `+${more} wk` : 'no extra time'), `${crew}, kitchen tier ${n}: '${tile}' should say ${more} more weeks`);
      tiles++;
    }
    assert.ok(tiles >= 2 && !/crew-wk|wk of work/.test(sheet), 'the kitchen\'s tiles still give crew-weeks');
    assert.ok(text(sheet).includes('Permits take 2–5 weeks.'), 'the kitchen sheet doesn\'t say how long a permit takes');
    const page = text(V.plan(G, ui).map(p => p[1]).join(''));
    for (const id of Object.keys(CONTRACTORS)) {
      const wk = M.estimateWeeks(h, h.levels, l.draft.plan, id);
      assert.ok(page.includes(`about ${wk} week${wk === 1 ? '' : 's'} with this plan`), `the ${id} crew's card doesn't say about ${wk} weeks`);
    }
    assert.ok(!/· (fast|steady|slow)\b/.test(page), 'a crew card still calls itself fast, steady or slow');
  }
});

// A plan or an offer whose figure rounds to nothing says 'about breaks even', as the decision sheets do, not 'makes
// about $0'.
test('a plan or an offer that comes to nothing says about break even', () => {
  const { G, l, at, even } = planned(5);
  const amount = Math.round(even / 500) * 500;
  assert.ok(!M.round(at(amount).profit, 1000), `setup: ${at(amount).profit} at ${amount}`);
  const sheet = V.sheetHTML(V.offerSheet(G, { listing: l.id, offer: { amount, financing: 'hard', inspection: 'general', result: null } }));
  assert.match(sheet, /data-live="offer-net">About breaks even at this price · /, 'the offer line doesn\'t say it breaks even');
  assert.ok(!/about <b class="[a-z]*">\$0<\/b>/.test(sheet), 'the offer line says about $0');
  l.asking = amount;
  const bar = V.listing(G, { screen: 'listing', listing: l.id, tab: 'inside' }).find(p => p[0] === 'act')[1];
  assert.ok(bar.includes('<b class="thin">about breaks even</b> at asking') && !bar.includes('about $0'), bar);
});

// The list price chip for the agent's number sets it $100 under, so at the price a house is listed at by default (the
// agent's number) no chip was marked.
test('the agent\'s number chip is marked when the price is the agent\'s number', () => {
  const F = S.loadSave(readFileSync(new URL('./fixtures/listed.json', import.meta.url), 'utf8')), d = F.deal;
  S.listHouse(F, S.agentRange(F, d).mid);
  const chips = [...V.deal(F, { screen: 'deal', tab: 'inside', open: { price: true } }).map(p => p[1]).join('').matchAll(/data-act="lp-set" data-v="\d+" aria-pressed="(\w+)">([^<]+)</g)];
  assert.deepEqual(chips.map(m => m[1] === 'true' && m[2]).filter(Boolean), ['Agent\'s number'], 'the agent\'s number chip isn\'t the one marked');
});

// The hard-money lender starts small: houses priced up to $225,000 until you've sold two at a profit, up to $425,000
// until four, then anything; cash buys anything. A bigger house's card says it's cash only, the offer sheet starts on
// cash for it and says why hard money won't do, and what's within reach counts cash for it.
test('the lender lends on bigger houses as you sell at a profit', () => {
  const G = S.newGame(11);
  const flip = profit => ({ profit, sold: 200000, lines: [] });
  assert.deepEqual(S.lenderLimit(G), { cap: 225000, sold: 2, have: 0 });
  assert.equal(S.lenderLine(G), 'Your lender: houses up to $225,000 until you\'ve sold two at a profit.');
  const big = G.listings.find(l => l.asking > 240000 && l.kind !== 'hot');
  assert.ok(big, 'setup: no house over the limit');
  G.cash = 2e6;
  const t = S.offerTerms(G, big, 230000, 'hard', 'none');
  assert.ok(!t.ok && t.capped === 225000 && t.loan > 0, 'hard money lent over the limit');
  assert.equal(S.makeOffer(JSON.parse(JSON.stringify(G)), big.id, 230000, 'hard', 'none').text, 'Your lender: houses up to $225,000 until you\'ve sold two at a profit. Pay cash, or offer $225,000 or less.');
  assert.ok(S.offerTerms(G, big, 230000, 'cash', 'none').ok, 'cash can\'t buy over the limit');
  assert.ok(S.offerTerms(G, big, 225000, 'hard', 'none').ok, 'hard money refused at the limit');
  // What it takes to close, and the cheapest way in, are cash for it.
  assert.equal(S.closeTerms(G, big).financing, 'cash');
  assert.equal(S.cheapestBuy(G, big).financing, 'cash');
  const card = V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').split('<button class="card').find(c => c.includes(`data-id="${big.id}"`));
  assert.match(card, /<b>Cash only:<\/b> about \$[\d,]+ to close/);
  const sheet = V.sheetHTML(V.offerSheet(G, { listing: big.id, offer: { amount: 230000, financing: 'hard', inspection: 'none', result: null } }));
  assert.ok(sheet.includes('over your lender\'s $225,000 limit') && sheet.includes('Pay cash, or offer $225,000 or less.') && /send-offer" disabled/.test(sheet), 'the offer sheet doesn\'t say why');
  assert.ok(!sheet.includes('The lender wants to see'), 'a lender who won\'t lend asks for a reserve');
  assert.ok(V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').includes('Your lender: houses up to $225,000 until you\'ve sold two at a profit.'));
  // A flip that broke even doesn't count; two that made money lift the limit, and four lift it altogether.
  G.flips.push(flip(5000), flip(1500), flip(-8000));
  assert.equal(S.lenderLimit(G).cap, 225000);
  G.flips.push(flip(40000));
  assert.deepEqual(S.lenderLimit(G), { cap: 425000, sold: 4, have: 2 });
  assert.equal(S.lenderLine(G), 'Your lender: houses up to $425,000 until you\'ve sold four at a profit.');
  G.flips.push(flip(3000), flip(90000));
  assert.equal(S.lenderLimit(G), null);
  assert.ok(S.offerTerms(G, big, 230000, 'hard', 'none').ok && S.lenderLine(G) === '');
  assert.ok(!V.town(G, { screen: 'town', open: {} }).map(p => p[1]).join('').includes('Your lender:'), 'the line stays once it lends on anything');
});

// How hard a run is, chosen when it starts and kept on it: what it starts with, what sellers ask and take, how often
// the walls hide something, what a buyer's inspector asks for, what the lender lends on at first, and how many of the
// cheap houses are in Maple Heights. A run from before modes (none kept) plays by Hard's numbers from $110,000, as it
// always did.
test('each mode keeps its own numbers, and a run from before modes plays as it did', () => {
  const E = S.newGame(5, { mode: 'easy' }), A = S.newGame(5, { mode: 'standard' }), H = S.newGame(5, { mode: 'hard' }), O = S.newGame(5);
  assert.deepEqual([E.mode, E.start, E.cash, E.history[0].c], ['easy', 150000, 150000, 150000]);
  assert.deepEqual([A.mode, A.start, A.cash], ['standard', 110000, 110000]);
  assert.deepEqual([H.mode, H.cash], ['hard', 110000]);
  assert.ok(!('mode' in O) && !('start' in O) && O.cash === 110000, 'a run with no mode changed shape');
  assert.equal(S.modeOf(O).name, 'Hard');
  assert.equal(S.startCash(O), 110000);
  for (const f of readdirSync(new URL('./fixtures/', import.meta.url)).filter(n => n.endsWith('.json'))) {
    const F = S.loadSave(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
    assert.ok(!F.mode && S.modeOf(F).ask === 1 && S.startCash(F) === 110000, `${f} doesn't read as it was`);
  }
  // The same house from the same draw: Easier's sellers ask less for it (6% less of what it's worth fixed up, so more
  // off the price of one that needs a lot) and take 3% less again; As-Is's ask a little less.
  let n = 0;
  for (let k = 1; k <= 120; k++) {
    const m = M.newMarket(), hood = ['railside', 'maple', 'brookfield', 'ridgeline'][k % 4];
    const at = mode => M.makeListing(new M.Rng(k), hood, m, 0, 1, [], null, mode);
    const h = at(null), e = at({ ask: 0.94, give: 0.97 }), a = at({ ask: 0.97, give: 0.985 }), e2 = at({ give: 0.97 });
    assert.equal(e.house.address, h.house.address);
    assert.ok(e.asking < h.asking && e.asking > h.asking * 0.8 && a.asking < h.asking && a.asking > e.asking, `asks ${e.asking}, ${a.asking}, ${h.asking}`);
    assert.ok(Math.abs(e2.reserve / h.reserve - 0.97) < 1e-9 && e2.asking === h.asking, 'easy sellers don\'t come down further');
    n++;
  }
  assert.equal(n, 120);
  // A new run in each mode uses its numbers.
  const easyBoard = S.newGame(5, { mode: 'easy' }).listings, hardBoard = S.newGame(5, { mode: 'hard' }).listings;
  assert.equal(easyBoard[0].house.address, hardBoard[0].house.address);
  assert.ok(easyBoard[0].asking < hardBoard[0].asking, 'a new Easier run\'s first house asks no less');
  // Fewer hidden problems: over many houses, Easier's walls hide about 60% as many.
  const count = hidden => { const rng = new M.Rng(99); let c = 0; for (let i = 0; i < 600; i++) c += M.makeHouse(rng, ['railside', 'maple', 'brookfield', 'ridgeline'][i % 4], i, null, null, hidden).issues.length; return c; };
  const ratio = count(0.6) / count(1);
  assert.ok(ratio > 0.5 && ratio < 0.75, `hidden problems ${ratio}`);
  // What a buyer's inspector asks for, and so what the plans count for it, is 60% of Hard's in Easier.
  const G = S.newGame(7, { mode: 'easy' }), O2 = S.newGame(7);
  const l = G.listings[0];
  const d = { house: l.house, levels: { ...l.house.levels, roof: 1, hvac: 0 }, issues: {} };
  const hardAsk = S.expectedCredits(d, d.levels, O2), easyAsk = S.expectedCredits(d, d.levels, G);
  assert.ok(hardAsk > 3000 && Math.abs(easyAsk / hardAsk - 0.6) < 0.03, `credits ${easyAsk} against ${hardAsk}`);
  assert.equal(S.expectedCredits(d), hardAsk, 'no run given should read as Hard');
  // The lender lends on houses up to $250,000 at first in Easier.
  assert.equal(S.lenderLimit(G).cap, 250000);
  assert.equal(S.lenderLimit(A).cap, 225000);
});

// A player's report: they kept losing money in Easier while following the game's own advice. The advice took each finish to the
// first tier buyers expect, which in Maple Heights cost about $33,000 more than the best plan and made $12,000 less.
test('the one-tap plan is the plan that pays best, not the first that meets expectations', () => {
  let n = 0;
  for (const mode of ['easy', 'standard']) for (let s = 1; s <= 25; s++) {
    const G = S.newGame(s * 7919, { mode });
    for (const l of G.listings) {
      const h = l.house, plan = S.advisedPlan(G, h), at = p => S.projections(G, h, h.levels, p, 'gc', l.asking, 'hard').clean, best = at(plan);
      for (const a of ['kitchen', 'baths', 'floors', 'paint', 'curb']) for (const t of [0, 1, 2, 3]) {
        if (t === plan[a] || !M.tierUseful(h.levels, a, t)) continue;
        assert.ok(at({ ...plan, [a]: t }) < best + 2500, `${mode}, ${h.address}: ${a} at ${t} makes more than the plan's ${plan[a]}`);
        n++;
      }
      for (const a of ['roof', 'hvac', 'electric', 'plumbing', 'foundation']) assert.ok(h.levels[a] > 1 || plan[a] > 0, `${h.address}: the failing ${a} is left alone`);
    }
  }
  assert.ok(n > 1500, `only ${n} choices checked`);
});

// The agent's estimate under a part's tiles gave only what a choice adds ('+$41,000'), so a kitchen that cost $62,000
// read as money made. It says what's left after the cost now, and what the tile that pays best would leave instead.
test('a part\'s sheet says what a choice is worth after its cost, and when another pays better', () => {
  let lost = 0, better = 0;
  for (let s = 1; s <= 20; s++) {
    const G = S.newGame(s * 7919, { mode: 'easy' });
    for (const l of G.listings.filter(x => x.house.hood === 'maple')) {
      l.draft = { plan: S.advisedPlan(G, l.house), contractor: 'gc' };
      const advised = l.draft.plan.kitchen;
      if (!M.tierUseful(l.house.levels, 'kitchen', 3)) continue;
      l.draft.plan.kitchen = 3;
      const ui = { screen: 'plan', listing: l.id, area: 'kitchen', tab: 'inside', open: {} }, html = V.sheetHTML(V.areaSheet(G, ui));
      const t = V.planTarget(G, ui), m = V.tileWorth(G, t, 'kitchen', 3), b = V.tileWorth(G, t, 'kitchen', advised);
      assert.equal(m.net, m.worth - m.cost);
      assert.ok(html.includes(`for ${S.money(m.cost)} of work`), 'no cost beside what it adds');
      assert.ok(!html.includes('against leaving it'), 'still says what it adds without its cost');
      if (m.net < -1000) { lost++; assert.match(html, /you'd lose about <b class="down">/); }
      if (b.net - m.net >= 2000) { better++; assert.match(html, /You'd do about <b>\$[\d,]+<\/b> better/); }
    }
  }
  assert.ok(lost > 5 && better > 20, `${lost} at a loss, ${better} with a better tile`);
});

// Easier's buyers: work past what they expect gets at least 60 cents on the dollar back and never pays for itself on a
// kitchen or bath, a listing goes stale half as fast, and offers come in nearer the price. The other modes play as they
// did: nothing on their houses says otherwise.
test('Easier\'s buyers forgive more, and the other modes are as they were', () => {
  const E = S.newGame(5, { mode: 'easy' }), A = S.newGame(5, { mode: 'standard' }), H = S.newGame(5, { mode: 'hard' }), O = S.newGame(5);
  assert.ok(E.listings.every(l => l.house.ease), 'an Easier house without its buyers');
  for (const G of [A, H, O]) assert.ok(G.listings.every(l => !('ease' in l.house)), 'another mode\'s house has Easier\'s buyers');
  const r = new M.Rng(3), m = M.newMarket();
  for (let i = 0; i < 400; i++) {
    const hood = ['railside', 'maple', 'brookfield'][i % 3], h = M.makeHouse(r, hood, i, m, null, 0.6, 0, MODES.easy.ease);
    const meets = { railside: 1, maple: 2, brookfield: 2 }[hood], lv = { ...h.levels, kitchen: M.clamp(meets + 2, 3, 5), baths: meets + 2 };
    for (const a of ['kitchen', 'baths']) {
      const up = meets + 1, more = M.value(h, { ...lv, [a]: up + 2 }, m, { hidden: false }) - M.value(h, lv, m, { hidden: false });
      const cost = M.tierCost(h, a, up, 2) - M.tierCost(h, a, meets, 2);
      assert.ok(more > 0.45 * cost && more < 0.95 * cost, `${hood} ${a}: ${Math.round(more)} back on ${cost}`);
    }
  }
  const e = E.listings[0].house;
  assert.equal(S.staleShare(8, e), 1);
  assert.ok(Math.abs(S.staleShare(18, e) - 0.98) < 1e-9 && Math.abs(S.staleShare(18) - 0.948) < 1e-9);
});

// A player's report: a house fixed up by the plan sometimes never sold. The agent's number didn't learn from a listing,
// so a house buyers liked less than its comps sat at a price they wouldn't pay, with the agent still quoting it.
test('the agent\'s number comes down to what buyers will pay when a house sits, and says when to drop it', () => {
  let n = 0;
  for (const mode of ['standard', 'hard']) for (let seed = 1; n < 24 && seed < 200; seed++) {
    const G = S.newGame(seed * 7919, { mode });
    G.cash = 5e6;
    const l = G.listings.find(x => ['railside', 'maple'].includes(x.house.hood) && x.house.factor < 0.96);
    if (!l || S.makeOffer(G, l.id, Math.round(l.asking * 1.2 / 1000) * 1000, 'cash', 'none').status !== 'accepted') continue;
    const d = G.deal;
    d.levels = M.levelsAfter(d.levels, S.advisedPlan(G, d.house)); d.issues = {}; d.phase = 'ready'; d.workDone = G.week;
    const first = S.agentRange(G, d).mid;
    S.listHouse(G, first, false);
    assert.equal(S.dropTo(G, d), null, 'told to drop it the week it was listed');
    // Six weeks with nobody biting (as the player sees it: only the weeks matter to the agent).
    d.sale.weeks = 6;
    const now = S.agentRange(G, d).mid;
    assert.ok(Math.abs(now - S.listedValue(G, d)) < 1000 && now < 0.97 * first, `after six weeks ${now}, buyers pay ${S.listedValue(G, d)}`);
    assert.equal(S.dropTo(G, d), now);
    const html = V.deal(G, { screen: 'deal', tab: 'outside', open: {} }).map(x => x[1]).join('');
    assert.ok(html.includes(`The agent would drop it to ${S.money(now)}.`) && html.includes('data-act="drop-to"'), 'the listing doesn\'t say to drop it');
    S.listHouse(G, S.dropTo(G, d), false);
    assert.equal(S.dropTo(G, d), null, 'still says to drop it after the drop');
    assert.equal(d.sale.agentMid, first, 'the ledger lost the number it was listed at');
    n++;
  }
  assert.ok(n >= 12, `only ${n} houses checked`);
  // Players who list at the agent's number and drop when told don't end up with a house nobody buys.
  for (const mode of ['easy', 'standard']) {
    let sold = 0, long = 0;
    for (let s = 1; s <= 25; s++) {
      const G = playRun(s * 6101, { style: 'newcomer', mode, maxWeeks: 200, stop: g => g.flips.length >= 4 });
      for (const f of G.flips) { sold++; if (f.weeks > 75) long++; }
    }
    assert.ok(sold > 60 && long === 0, `${mode}: ${long} of ${sold} flips took over a year and a half`);
  }
});

// One mistake shouldn't sink a flip in Easier, and a pile of them should cost money. These are starts the settings
// weren't tuned on (test/players.mjs plays the rest).
test('in Easier, one habit off the advice rarely loses money, and going all out still does', async () => {
  const { load, measure } = await import('./players.mjs');
  const Eng = await load(), at = (opt, n = 40) => measure(Eng, 'easy', opt, n, 20000);
  const advice = at({}), kitchen = at({ nice: ['kitchen'] }), high = at({ list: 1.06 }), messy = at({ messy: 0.33 }), all = at({ plan: 'max' }, 10);
  assert.ok(advice.lossRate < 10, `following the advice loses ${advice.lossRate}%`);
  assert.ok(kitchen.lossRate < 20, `a nicer kitchen loses ${kitchen.lossRate}%`);
  assert.ok(high.lossRate < 15, `listing 6% high loses ${high.lossRate}%`);
  assert.ok(messy.lossRate < 20, `a messy player loses ${messy.lossRate}%`);
  assert.ok(all.lossRate > 90, `everything high-end loses only ${all.lossRate}%`);
  // And the plan's number is about what flips make.
  assert.ok(Math.abs(advice.said - advice.middle) < 12000, `said ${advice.said}, made ${advice.middle}`);
});

// In Easier most starter houses are in Maple Heights, whose newer ranches hide less than Railside's old houses; in the
// other modes it's half and half, as it was.
test('Easier deals most of the cheap houses in Maple Heights', () => {
  const share = mode => {
    let maple = 0, all = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const G = S.newGame(seed, mode ? { mode } : undefined);
      const seen = new Set(G.listings.map(l => l.id));
      for (let m = 0; m < 12; m++) {
        G.cash = 120000;
        S.waitMonth(G);
        for (const l of G.listings) if (!seen.has(l.id)) { seen.add(l.id); if (['maple', 'railside'].includes(l.house.hood)) { all++; if (l.house.hood === 'maple') maple++; } }
      }
    }
    return maple / all;
  };
  const easy = share('easy'), old = share(null);
  assert.ok(easy > 0.7, `Easier's cheap houses are ${Math.round(easy * 100)}% Maple Heights`);
  assert.ok(old > 0.35 && old < 0.65, `a run from before modes deals ${Math.round(old * 100)}% Maple Heights`);
});

// Start a run asks how hard, on one screen with three plain choices; Easier is where to start with no past runs. Past
// runs keep their mode and say it.
test('starting a run asks how hard, and past runs say which', () => {
  const html = runs => V.modes(null, {}, runs).map(p => p[1]).join('');
  const fresh = html([]);
  assert.equal((fresh.match(/data-act="start-run"/g) || []).length, 3);
  for (const [id, name, cash] of [['easy', 'Easier', '$150,000'], ['standard', 'As-Is', '$110,000'], ['hard', 'Hard', '$110,000']]) {
    assert.ok(new RegExp(`data-mode="${id}"><b>${name}[^]*?<span>\\${cash} to start\\.`).test(fresh), `${name} isn't offered with ${cash}`);
  }
  assert.ok(/data-mode="easy"><b>Easier <i class="tag new">Start here<\/i>/.test(fresh), 'Easier isn\'t marked as the place to start');
  assert.ok(!html([{ seed: 1, result: 'quit', weeks: 10, flips: 0, cash: 1 }]).includes('Start here'), 'Start here with past runs');
  const G = S.newGame(3, { mode: 'easy' });
  const runs = S.recordRun([], G, 'quit');
  assert.equal(runs[0].mode, 'easy');
  assert.match(V.title(null, {}, runs).map(p => p[1]).join(''), /<span>Easier · <b>Started over<\/b>/);
  assert.ok(!('mode' in S.recordRun([], S.newGame(4), 'quit')[0]), 'a run with no mode got one');
  // The record says the mode and what it started with.
  assert.match(V.record(G).map(p => p[1]).join(''), /Easier · started with \$150,000/);
});

// Until the first sale, a line at the top of each screen says what to do next, step by step: read a neighborhood's
// sales, open a house, plan the work, offer at or under the 70% rule's number (under asking where that's more),
// choose an inspection (and read what it found), start the work, list near the agent's number. On in Easier, offered in the others, gone once dismissed or once a house sells; a run from before
// it has none, and keeps the line on what to do first.
test('the guided first flip says what to do next until the first sale', () => {
  const html = (G, ui) => [V.coach(G, ui)].join('');
  const E = S.newGame(20261206, { mode: 'easy' }), A = S.newGame(20261206, { mode: 'standard' }), O = S.newGame(20261206);
  assert.deepEqual([E.coach, A.coach, 'coach' in O], ['on', 'offer', false]);
  const town = { screen: 'town', open: {} };
  assert.match(html(E, town), /<b>1 of 7<\/b> Read a neighborhood's sales, under the houses\./);
  assert.match(html(A, town), /First flip\? Get it step by step\.[^]*data-act="coach-on"/);
  assert.equal(html(O, town), '');
  const townPage = G => V.town(G, town).map(p => p[1]).join('');
  assert.ok(!townPage(E).includes('first-run') && !townPage(A).includes('first-run') && townPage(O).includes('first-run'), 'the line on what to do first should give way to the steps');
  E.coach = 'sales';
  assert.match(html(E, town), /<b>2 of 7<\/b> Open a house you can afford\./);
  const l = E.listings.slice().sort((a, b) => a.asking - b.asking)[0];
  const at = { screen: 'listing', listing: l.id, tab: 'inside', open: {} };
  assert.match(html(E, at), /<b>3 of 7<\/b> Tap Plan the work, then Plan it the way that pays best\./);
  assert.match(html(E, { ...at, screen: 'plan' }), /<b>3 of 7<\/b> Tap Plan it the way that pays best, then look it over\./);
  l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 1, paint: 1 }, contractor: 'gc' };
  const line = V.ruleLine(S.projections(E, l.house, l.house.levels, l.draft.plan, 'gc', l.asking, S.payWith(E, l.asking)));
  assert.ok(line < l.asking, 'setup: the 70% rule over asking');
  assert.ok(html(E, at).includes(`<b>4 of 7</b> Offer ${S.money(line)} or less: the 70% rule.`));
  assert.ok(html(E, { ...at, screen: 'plan' }).includes('4 of 7'));
  // On the offer sheet, under its heading: the 70% rule until the amount is at or under it, then the inspection.
  const sheet = amount => V.sheetHTML(V.offerSheet(E, { ...at, offer: { amount, financing: 'hard', inspection: 'general', result: null } }));
  assert.ok(sheet(line + 5000).includes('<b>4 of 7</b>') && sheet(line).includes('<b>5 of 7</b> Pick an inspection, then send it.'));
  assert.ok(!/<div class="coach">[^]*?data-act="coach-off"/.test(sheet(line)), 'the sheet\'s line has its own dismiss');
  // Where the rule comes out over the asking price, it says to offer under asking, and an offer over asking isn't the
  // next step (the rule doesn't depend on the price; the asking is moved under it here).
  const asked = l.asking;
  l.asking = line - 4100;
  assert.ok(html(E, at).includes(`<b>4 of 7</b> Offer under asking: the 70% rule allows ${S.money(line)}.`), html(E, at));
  assert.ok(sheet(line).includes('<b>4 of 7</b>') && sheet(l.asking).includes('<b>5 of 7</b>'), 'an offer over asking was the next step');
  l.asking = asked;
  // Bought: start the work, run the weeks, list at the agent's number.
  E.cash = 1e6;
  const deal = { screen: 'deal', tab: 'inside', open: {} };
  // With an inspection, its report comes first: still step 5, not the work.
  const I = JSON.parse(JSON.stringify(E));
  S.makeOffer(I, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'general');
  assert.equal(I.deal?.pending?.kind, 'inspection', 'setup: no inspection report');
  assert.match(html(I, deal), /<b>5 of 7<\/b> Read what the inspector found, then choose\./);
  S.makeOffer(E, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'none');
  assert.match(html(E, deal), /<b>6 of 7<\/b> Tap Start the work, below\./);
  assert.equal(html(E, town), '', 'with a house on the go, the listings say nothing');
  S.startWork(E);
  assert.match(html(E, deal), /<b>6 of 7<\/b> Keep going runs the weeks\./);
  for (let i = 0; i < 300 && E.deal.phase !== 'ready'; i++) { if (E.deal.pending) S.resolve(E, { sloppy: 'keep', walkoff: 'gc', crisis: 'borrow' }[E.deal.pending.kind] || (E.deal.pending.kind === 'issue' ? 'fix' : 'ok')); else S.tick(E); }
  assert.ok(html(E, deal).includes(`<b>7 of 7</b> List it at the agent's ${S.money(S.agentRange(E, E.deal).mid)}.`));
  S.listHouse(E, S.agentRange(E, E.deal).mid, false);
  assert.match(html(E, deal), /<b>7 of 7<\/b> Take an offer near your price\./);
  // Once a house has sold, it's done; dismissed, it's gone.
  E.flips.push({ profit: 1 });
  assert.equal(html(E, deal), '');
  A.coach = 'off';
  assert.equal(html(A, town), '');
});

// The top bar says, on every screen, the cash in hand and everything owed, side by side, and then who it's owed to: the
// hard-money loan as drawn on the house on the go, a private loan, the rentals' mortgages, and while the work runs, what's
// left of the lender's money for it.
test('the top bar says what you have, what you owe and to whom', () => {
  const bar = G => V.header(G, { screen: 'town' });
  const G = S.newGame(20261206, { mode: 'standard' });
  assert.ok(bar(G).includes('<small>Cash</small><b>$110,000</b>') && !bar(G).includes('Owe') && !bar(G).includes('class="owing"'), 'owing nothing, the bar should say only the cash');
  const l = G.listings.slice().sort((a, b) => a.asking - b.asking)[1];
  l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 2, baths: 2, paint: 1 }, contractor: 'gc' };
  S.makeOffer(G, l.id, Math.round(l.asking * 0.98 / 500) * 500 + 20000, 'hard', 'none');
  const d = G.deal;
  assert.ok(d?.loan, 'setup: no hard money');
  let o = S.owedNow(G);
  assert.deepEqual([o.loan, o.priv, o.rentals, o.work, o.total], [d.loan.purchase, 0, 0, null, d.loan.purchase]);
  assert.ok(bar(G).includes(`<small>Owe</small><b>${S.money(d.loan.purchase, { short: true })}</b>`) && bar(G).includes(`Hard money <b>${S.money(d.loan.purchase, { short: true })}</b> on ${d.house.address}`));
  // While the work runs, what's drawn grows, and the lender's money left for the work shrinks.
  S.startWork(G);
  assert.ok(d.loan.holdback > 0, 'setup: the lender pays for none of the work');
  for (let i = 0; i < 40 && !(d.loan.reno > 0); i++) { if (d.pending) S.resolve(G, d.pending.kind === 'issue' ? 'fix' : 'ok'); else S.tick(G); }
  o = S.owedNow(G);
  assert.deepEqual(o.work, { left: d.loan.holdback - d.loan.reno, of: d.loan.holdback });
  assert.equal(o.loan, d.loan.purchase + d.loan.reno);
  if (o.work.left > 0) assert.ok(bar(G).includes(`Lender's work money left <b>${S.money(o.work.left, { short: true })}</b> of ${S.money(o.work.of, { short: true })}`), bar(G));
  d.loan.reno = d.loan.holdback;
  assert.ok(bar(G).includes('The lender\'s work money is spent: the rest comes from your cash'));
  // A private loan and the rentals' mortgages are said too, and counted in what's owed. A private loan on a rental
  // (borrowed against when the cash ran out) is said with the private loans, not as a mortgage.
  d.loan.priv = 20000;
  G.rentals = [{ loan: { purchase: 150000, reno: 0, priv: 0 } }, { loan: { purchase: 90000, reno: 0, priv: 10000 } }, { loan: null }];
  o = S.owedNow(G);
  assert.deepEqual([o.rentals, o.priv, o.privs], [240000, 30000, 2]);
  assert.equal(o.total, d.loan.purchase + d.loan.reno + 20000 + 250000);
  assert.ok(bar(G).includes('Private loans <b>$30K</b>') && bar(G).includes('Rental mortgages <b>$240K</b>') && bar(G).includes(`<small>Owe</small><b>${S.money(o.total, { short: true })}</b>`), bar(G));
  d.loan.priv = 0;
  assert.ok(bar(G).includes('Private loan <b>$10K</b>'), bar(G));
});

// Milestones on the way to $1M, each said once in a toast and kept in the record with when: the first flip that made
// money (naming its neighborhood, so the first sale says one thing), the first in each other neighborhood, each step of
// the lender's ladder, $250,000 and $500,000. After $1M the goal bar aims at $2.5M, then $5M, and the record lists what's
// left to aim for, among them a sale with no credits to the buyer, which counts only after the win. A run saved before
// they were kept gets the ones it had reached, without a word.
test('milestones on the way to $1M, and targets after it', () => {
  const G = S.newGame(5, { mode: 'easy' });
  const sold = (hood, profit, extra = {}) => {
    G.deal = { phase: 'closed', summary: { hood, profit, sold: 200000, how: 'sold', closedWeek: G.week, lines: [{ label: 'Credits to the buyer', amount: -3000 }], ...extra } };
    return S.finishDeal(G);
  };
  assert.deepEqual(sold('railside', -9000), []);
  assert.deepEqual(sold('railside', 30000, { lines: [] }), ['Your first flip that made money, in Railside'], 'the first sale should say one milestone');
  G.week = 40;
  assert.deepEqual(sold('maple', 40000, { lines: [] }), ['Your first flip that made money in Maple Heights', 'Your lender lends on houses up to $425,000 now']);
  assert.deepEqual(sold('maple', 30000), []);
  G.cash = 260000;
  assert.deepEqual(sold('brookfield', 1500), ['$250,000 in cash'], 'a flip that broke even made a milestone');
  assert.deepEqual(G.marks.map(m => m.w), [0, 40, 40, 40]);
  // Said once each, in the record, with when.
  const rec = V.record(G).map(p => p[1]).join('');
  assert.ok(rec.includes('<h3 class="h">Milestones</h3>') && rec.includes(`<li><span>${V.when(40)}</span>Your lender lends on houses up to $425,000 now</li>`), 'the record doesn\'t list the milestones');
  assert.ok(rec.includes(`<li><span>${V.when(0)}</span>Your first flip that made money, in Railside</li>`) && !rec.includes('money in Railside'), 'the first flip is said twice in the record');
  assert.ok(!rec.includes('Next to aim for'), 'targets before the win');
  assert.equal(S.goalOf(G), 1000000);
  // The win: $1M in under five years, and the goal bar aims at $2.5M; then $5M.
  G.cash = 1.1e6; G.week = 200;
  assert.deepEqual(sold('ridgeline', 90000), ['Your first flip that made money in Ridgeline', 'Your lender lends on any house now', '$500,000 in cash', '$1,000,000 in under five years']);
  assert.equal(S.goalOf(G), 2500000);
  assert.match(V.header(G, { screen: 'town' }), /% of the way to \$2,500,000/);
  const after = V.record(G).map(p => p[1]).join('');
  assert.ok(after.includes('Next to aim for') && after.includes('<li>$2,500,000 in cash</li>') && after.includes('<li>A flip that made money in every neighborhood</li>') && after.includes('<li>A flip sold with no credits to the buyer</li>'), 'the record doesn\'t list what\'s left to aim for');
  assert.ok(after.includes('$1,000,000 in cash, in 3.8 years'), 'the win isn\'t among the milestones');
  // After the win, a sale with no credits to the buyer is one of them.
  assert.deepEqual(sold('maple', 20000), []);
  assert.deepEqual(sold('maple', 20000, { lines: [] }), ['A flip sold with no credits to the buyer']);
  G.cash = 2.6e6;
  assert.deepEqual(S.waitMonth(G), ['$2,500,000 in cash']);
  assert.equal(S.goalOf(G), 5000000);
  // A run from before milestones gets the ones it reached, silently, and only new ones are said.
  const F = S.loadSave(readFileSync(new URL('./fixtures/crisis.json', import.meta.url), 'utf8'));
  assert.ok(!('marks' in F));
  const past = S.marksOf(F);
  assert.ok(past.some(m => m.id === 'profit') && !('marks' in F), 'reading the marks changed the run');
  F.deal = { phase: 'closed', summary: { hood: 'maple', profit: -1, sold: 1, how: 'sold', closedWeek: F.week, lines: [] } };
  assert.deepEqual(S.finishDeal(F), []);
  assert.deepEqual(F.marks.map(m => m.id), past.map(m => m.id));
});

// The key under the first card (what 'to close' counts and what the tags mean) is there in full until a house has
// sold; after that it's folded under one line, and still says it all when opened.
test('the key under the cards folds away once a house has sold', () => {
  const G = S.newGame(20261206, { mode: 'standard' });
  const town = (ui = {}) => V.town(G, { screen: 'town', open: {}, ...ui }).map(p => p[1]).join('');
  assert.match(town(), /<p class="small muted tag-legend">To close: the cash it takes/);
  G.flips.push({ profit: 1000, sold: 1, lines: [] });
  assert.match(town(), /<details class="small muted tag-legend" data-details="key"><summary>What the tags and 'to close' mean<\/summary><p>To close: the cash it takes/);
  assert.ok(town({ open: { key: true } }).includes('data-details="key" open>'));
});

// A drawing doesn't trust its input: a label, an address, a problem's name or a colour holding markup goes into the
// SVG as text. (A pasted run code once put a house's address into the listing's drawing as aria-label="...".)
// wellFormed: every tag closed in order, every attribute quoted with no < or " inside it, and no bare < or & in text.
function wellFormed(svg) {
  const stack = [];
  let i = 0;
  while (i < svg.length) {
    const lt = svg.indexOf('<', i);
    const text = svg.slice(i, lt < 0 ? svg.length : lt);
    if (/&(?!(amp|lt|gt|quot|#39);)/.test(text) || text.includes('>')) return `bad text: ${text.slice(0, 60)}`;
    if (lt < 0) break;
    const m = svg.slice(lt).match(/^<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/);
    if (!m) return `bad tag at ${svg.slice(lt, lt + 80)}`;
    for (const [, v] of m[3].matchAll(/="([^"]*)"/g)) if (/&(?!(amp|lt|gt|quot|#39);)/.test(v)) return `bad attribute: ${v}`;
    if (m[1]) { if (stack.pop() !== m[2]) return `</${m[2]}> closes nothing open`; }
    else if (!m[4]) stack.push(m[2]);
    i = lt + m[0].length;
  }
  return stack.length ? `left open: ${stack.join(' ')}` : '';
}
test('a drawing escapes every text it\'s given', async () => {
  const A = await import('../js/art.js');
  const bad = `<img src=x onerror="alert(1)"> & 'it'`, escaped = '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;it&#39;';
  const lv = Object.fromEntries(AREA_IDS.map(a => [a, 3]));
  for (const [style, stories] of Object.entries({ ranch: 1, colonial: 2, bungalow: 1, cape: 1.5 })) {
    const h = { id: 3, style, stories, address: `12 ${bad}`, colors: { siding: `#c9b48f${bad}`, trim: '#f4efe4', roof: `#5b5550"${bad}`, door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
    const issues = [{ area: 'roof', name: bad }, { area: 'curb', name: bad }, { area: 'electric', name: bad }];
    const drawings = {
      exterior: A.exterior(h, lv, { label: bad, issues, phase: 'listed', tappable: true }),
      cutaway: A.cutaway(h, lv, { label: bad, issues, tappable: true, progress: { kitchen: 0.5 } }),
      kitchen: A.detail(h, lv, 'kitchen', { label: bad, issues: [{ area: 'kitchen', name: bad }] }),
      electric: A.detail(h, lv, 'electric', { label: bad, issues }),
      roof: A.detail(h, lv, 'roof', { label: bad, issues }),
    };
    for (const [what, svg] of Object.entries(drawings)) {
      assert.equal(wellFormed(svg), '', `${style} ${what}: not well-formed`);
      assert.ok(svg.includes(`aria-label="${escaped}"`), `${style} ${what}: the label isn't escaped`);
      assert.ok(!svg.includes('<img') && !svg.includes('onerror="'), `${style} ${what}: markup from the input got in`);
    }
    assert.ok(drawings.exterior.includes(`<title>${escaped}</title>`) && drawings.cutaway.includes(`<title>${escaped}</title>`), `${style}: a problem's name isn't escaped`);
  }
  // Ordinary text comes through as it was.
  const h = { id: 3, style: 'ranch', stories: 1, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
  assert.match(A.exterior(h, lv, { label: '42 Depot St' }), /aria-label="42 Depot St"/);
  assert.equal(wellFormed(A.exterior(h, lv, {})), '');
});

// Each hidden problem has a drawing of its own (art.js problem): every one well-formed at every house style and level,
// named for a screen reader, the same HTML each time it's drawn, and different from every other problem's. The sheet
// that says it was found shows it, not the room with a flag on it, and the inspection report shows each one beside its
// name.
test('every hidden problem has its own drawing, on the sheet that finds it and on the inspection report', async () => {
  const A = await import('../js/art.js');
  assert.deepEqual([...A.PROBLEMS].sort(), Object.keys(ISSUES).sort(), 'a hidden problem without a drawing, or a drawing for none');
  const styles = { colonial: 2, bungalow: 1, cape: 1.5, ranch: 1 };
  for (const [i, [style, stories]] of Object.entries(styles).entries()) {
    const h = { id: 3 + i, style, stories, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: i } };
    for (let n = 0; n <= 5; n++) {
      const lv = Object.fromEntries(AREA_IDS.map(a => [a, n]));
      const seen = new Set();
      for (const iid of A.PROBLEMS) {
        const svg = A.problem(h, lv, iid);
        assert.equal(wellFormed(svg), '', `${iid}, ${style} at ${n}: not well-formed`);
        assert.match(svg, new RegExp(`^<svg viewBox="0 0 360 200" [^>]*role="img" aria-label="${ISSUES[iid].name}"`), `${iid}: not a named picture`);
        assert.ok(!svg.includes('NaN') && !svg.includes('undefined') && !svg.includes('@'), `${iid}, ${style} at ${n}: a number or an id went bad`);
        assert.equal(svg, A.problem(h, lv, iid), `${iid}: drawn twice, two different drawings`);
        const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
        assert.equal(new Set(ids).size, ids.length, `${iid}: an id used twice`);
        for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(ref), `${iid}: url(#${ref}) points at nothing`);
        assert.ok(!seen.has(svg), `${iid} is drawn the same as another problem`);
        seen.add(svg);
        if (n === 2) assert.ok(svg.length > 4000, `${iid}: hardly drawn`);
      }
    }
  }
  const h = { id: 3, style: 'cape', stories: 1.5, address: '42 Depot St', colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
  const lv = Object.fromEntries(AREA_IDS.map(a => [a, 2]));
  assert.match(A.problem(h, lv, 'knob', { decorative: true }), /^<svg [^>]*aria-hidden="true">/);
  assert.equal(A.problem(h, lv, 'nothing'), '');
  // The roof's decking is pitched as the house's roof is: the cape's steeper than the ranch's.
  const pitch = style => { const m = A.problem({ ...h, style }, lv, 'decking').match(/<clipPath id="[^"]+"><polygon points="([^"]+)"/)[1].split(' ').map(p => p.split(',').map(Number)); return (m[0][1] - m[1][1]) / (m[1][0] - m[0][0]); };
  assert.ok(pitch('cape') > pitch('bungalow') && pitch('bungalow') > pitch('ranch'), 'the decking\'s roof isn\'t pitched as the house\'s');

  // The sheet that says it was found: the problem's own drawing, with no room or flag around it.
  const G = lifted(S.newGame(31));
  for (const l of [...G.listings]) if (!G.deal) S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'hard', 'general');
  const d = G.deal;
  assert.ok(d, 'no deal to test on');
  for (const iid of Object.keys(ISSUES)) {
    d.pending = { kind: 'issue', iid, cost: 2000, known: false };
    const html = V.sheetHTML(V.decision(G, {}));
    assert.ok(html.includes(A.problem(d.house, d.levels, iid)), `${iid}: the Found sheet doesn't show the problem's drawing`);
    assert.ok(!html.includes('class="flag"'), `${iid}: the Found sheet still shows the room with a flag`);
  }
  // The inspection report: each problem's drawing beside its name, as a picture a screen reader passes over (the name
  // is beside it).
  d.pending = { kind: 'inspection', asked: false, found: ['knob', 'sewer', 'hx'].map(iid => ({ iid, name: ISSUES[iid].name, cost: 3000 })) };
  const report = V.sheetHTML(V.decision(G, {}));
  for (const iid of ['knob', 'sewer', 'hx']) assert.ok(report.includes(`<li><span class="pic">${A.problem(d.house, d.levels, iid, { decorative: true })}</span><span>${ISSUES[iid].name}`), `${iid}: not drawn on the inspection report`);
});

// Each house style looks like itself, and what a listing names shows: in the cutaway, the cape's bedroom is up in a
// half story under the roof with dormers (its tap area on top of the roof's, and its marks in from its slopes), a
// bungalow has the end of its porch at its left, a ranch its garage at its right (a carport when the listing says so),
// a Ridgeline ranch is wider and fills the frame, and a Ridgeline colonial has a family room in a wing. Outside, the
// carport, a Brookfield colonial's three-car garage, a Ridgeline colonial's wing and a Ridgeline ranch's front gable,
// and a detached garage set back on the side away from the tree, with the sign clear of the tree and of every garage.
test('each house style looks like itself, and the garages a listing names are drawn', async () => {
  const A = await import('../js/art.js');
  const lv = n => Object.fromEntries(AREA_IDS.map(a => [a, n]));
  const house = (style, hood, fs = [], tree = 1) => ({ id: 3, style, hood, stories: style === 'colonial' ? 2 : style === 'cape' ? 1.5 : 1, address: '42 Depot St', features: fs.map(x => [x, 0]), colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree } });
  const kinds = [['ranch', 'maple'], ['ranch', 'maple', ['Carport, no garage']], ['ranch', 'ridgeline'], ['colonial', 'brookfield'], ['colonial', 'brookfield', ['Three-car garage']], ['colonial', 'ridgeline'], ['bungalow', 'railside'], ['bungalow', 'railside', ['Detached garage']], ['cape', 'railside'], ['cape', 'railside', ['Detached garage']]];
  const hot = (svg, area) => [...svg.matchAll(new RegExp(`<g class="hot[^"]*" data-act="area" data-area="${area}"[^>]*aria-label="([^"]+)"><title>[^<]*</title>(<(?:rect|polygon)[^>]*>)`, 'g'))].map(m => ({ label: m[1], shape: m[2], at: m.index }));
  // Everything drawn well, with every id its own, at every level, with the tree either side.
  for (const [style, hood, fs] of kinds) for (const tree of [0, 1]) for (let n = 0; n <= 5; n++) {
    const h = house(style, hood, fs, tree);
    for (const svg of [A.exterior(h, lv(n), { phase: 'listed', tappable: true }), A.cutaway(h, lv(n), { tappable: true, furnish: 'staged', progress: { paint: 0.5, roof: 0.3, floors: 1 } }), A.detail(h, lv(n), 'roof')]) {
      assert.equal(wellFormed(svg), '', `${style} in ${hood} ${fs || ''}: not well-formed`);
      assert.ok(!svg.includes('NaN') && !svg.includes('undefined'), `${style} in ${hood}: a number went bad`);
      const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
      assert.equal(new Set(ids).size, ids.length, `${style} in ${hood}: an id used twice`);
    }
  }
  // The cape's half story: the bedroom above the eave, cut to its sloping ceiling, its tap area after the roof's (so on
  // top of it) and tall enough for a thumb (52 units, 44 px on a phone); two dormer windows; its flag and the roof's bar
  // where they belong.
  const cape = A.cutaway(house('cape', 'railside'), lv(2), { tappable: true, issues: [{ area: 'paint', name: 'One' }], progress: { roof: 0.5 } });
  const [bed] = hot(cape, 'paint'), [roofHot] = hot(cape, 'roof');
  assert.equal(bed.shape, '<polygon points="100,98 100,66 150,46 250,46 300,66 300,98" fill="transparent" />', 'the cape\'s bedroom isn\'t in the half story');
  assert.ok(bed.at > roofHot.at, 'the roof\'s tap area is over the cape\'s bedroom');
  assert.equal((cape.match(/<rect x="(109|273)" y="37" width="18" height="16"/g) || []).length, 2, 'no dormer windows');
  const flagAt = cape.match(/<g class="flag"><rect x="([\d.]+)" y="([\d.]+)"/).slice(1).map(Number);
  assert.ok(flagAt[0] >= 150 && flagAt[0] + 14 <= 250 && flagAt[1] >= 46, `the bedroom's flag at ${flagAt} is under the slope`);
  const bar = cape.match(/<rect x="([\d.]+)" y="([\d.]+)" width="60" height="5" fill="#3d352d"/).slice(1).map(Number);
  assert.ok(bar[1] + 5 <= 46 && bar[0] >= 166 && bar[0] + 60 <= 234, `the roof's bar at ${bar} isn't above the half story, inside the roof`);
  // The other one-story bedrooms are on the main floor, rectangles.
  for (const [style, hood] of [['ranch', 'maple'], ['bungalow', 'railside']]) assert.match(hot(A.cutaway(house(style, hood), lv(2), { tappable: true }), 'paint')[0].shape, /^<rect x="[\d.]+" y="100"/);
  // What stands beside each cutaway, and how wide the house is.
  const cut = (style, hood, fs) => A.cutaway(house(style, hood, fs), lv(3), { tappable: true });
  const shell = svg => +svg.match(/<rect x="[\d.]+" y="(?:64|98)" width="([\d.]+)" height="[\d.]+" fill="#f1ece2"/)[1];
  const car = svg => /<path d="M400 178 L382 178/.test(svg), posts = svg => (svg.match(/<rect x="(343\.5|387\.5)" y="[\d.]+" width="5"/g) || []).length;
  assert.ok(car(cut('ranch', 'maple')) && !posts(cut('ranch', 'maple')), 'a ranch has no garage beside it');
  // The garage's wall runs back to the house's (the house's own wall, drawn over it, ends at 334), with no sky between.
  assert.match(cut('ranch', 'maple'), /<polygon points="334,120 400,130 400,208 334,208" fill="#d6d0c2"/, 'sky shows between the house and its garage');
  assert.ok(!car(cut('ranch', 'maple', ['Carport, no garage'])) && posts(cut('ranch', 'maple', ['Carport, no garage'])) === 2, 'a ranch with a carport has a garage beside it');
  assert.ok(!car(cut('ranch', 'ridgeline')) && shell(cut('ranch', 'ridgeline')) > shell(cut('ranch', 'maple')) + 40, 'a Ridgeline ranch isn\'t wider');
  assert.match(cut('bungalow', 'railside'), /<polygon points="8,174 18,174 16,128 10,128" fill="#f4efe4"/, 'a bungalow has no porch');
  const fam = hot(cut('colonial', 'ridgeline'), 'floors');
  assert.deepEqual(fam.map(x => x.label), ['Living room', 'Family room'], 'a Ridgeline colonial has no family room, or it doesn\'t open Floors');
  assert.deepEqual(hot(cut('colonial', 'brookfield'), 'floors').map(x => x.label), ['Living room']);
  // Outside.
  const ext = (style, hood, fs, tree = 1) => A.exterior(house(style, hood, fs, tree), lv(4), { phase: 'listed' });
  const doors = svg => (svg.match(/<rect x="[\d.]+" y="164" width="33" height="34" fill="#f1ede4"/g) || []).length;
  assert.match(ext('ranch', 'maple'), /width="62" height="54" fill="#f1ede4"/, 'a ranch without a carport has no garage');
  assert.ok(!/width="62" height="54" fill="#f1ede4"/.test(ext('ranch', 'maple', ['Carport, no garage'])) && /width="62" height="48" fill="#8b857a"/.test(ext('ranch', 'maple', ['Carport, no garage'])), 'the carport is drawn as a garage');
  assert.equal(doors(ext('colonial', 'brookfield', ['Three-car garage'])), 3, 'no three-car garage');
  assert.equal(doors(ext('colonial', 'brookfield')), 0);
  const body = svg => +svg.match(/<rect x="([\d.]+)" y="92" width="170" height="106"/)[1];
  assert.ok(body(ext('colonial', 'ridgeline')) > body(ext('colonial', 'brookfield')) && /width="80" height="58"/.test(ext('colonial', 'ridgeline')), 'a Ridgeline colonial has no wing');
  assert.ok(ext('ranch', 'ridgeline').length > ext('ranch', 'maple').length && /<polygon points="58,132 106,96 154,132"/.test(ext('ranch', 'ridgeline')), 'a Ridgeline ranch has no front gable');
  for (const style of ['bungalow', 'cape']) for (const tree of [0, 1]) {
    const svg = ext(style, 'railside', ['Detached garage'], tree), gx = tree % 2 ? 318 : 20;
    assert.match(svg, new RegExp(`<rect x="${gx}" y="156" width="62" height="34"`), `${style}: no detached garage on the side away from the tree`);
  }
  // The sign clear of the tree, of any garage and of the wing, wherever they are.
  for (const [style, hood, fs] of kinds) for (const tree of [0, 1]) {
    const svg = ext(style, hood, fs, tree), cx = +svg.match(/<text x="([\d.]+)" y="184"[^>]*>FOR SALE</)[1], board = [cx - 24, cx + 24], tx = tree % 2 ? 30 : 372;
    assert.ok(board[1] < tx - 30 || board[0] > tx + 30, `${style} in ${hood} ${fs || ''}, tree at ${tx}: the sign is on the tree`);
    const clear = [...svg.matchAll(/<rect x="([\d.]+)" y="(?:156|164)" width="(62|33)" height="(?:34|26|34)"/g)].map(m => [+m[1], +m[1] + +m[2]]);
    for (const [a, b] of clear) assert.ok(board[1] <= a || board[0] >= b, `${style} in ${hood} ${fs || ''}: the sign covers a garage door`);
  }
  // The roof's work bar on the roof and the yard's on the lawn, for a house moved over for its wing or garage too.
  const inTri = ([a, b, c], [x, y]) => { const d = [[a, b], [b, c], [c, a]].map(([p, q]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])); return d.every(v => v >= 0) || d.every(v => v <= 0); };
  for (const [style, hood, fs] of kinds) {
    const h = house(style, hood, fs), svg = A.exterior(h, lv(2), { phase: 'reno', progress: { roof: 0.4, curb: 0.5 } });
    // (The house's own roof: the widest triangle, not a garage's or a wing's.)
    const roof = [...svg.matchAll(/<clipPath id="[^"]+"><polygon points="([^"]+)"\/>/g)].map(m => m[1].split(' ').map(p => p.split(',').map(Number))).filter(t => t.length === 3).sort((a, b) => (b[2][0] - b[0][0]) - (a[2][0] - a[0][0]))[0];
    const bars = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="40" height="5" fill="#3d352d"/g)].map(m => [+m[1], +m[2]]);
    assert.ok([[0, 0], [40, 0], [0, 5], [40, 5]].every(([dx, dy]) => inTri(roof, [bars[0][0] + dx, bars[0][1] + dy])), `${style} in ${hood}: the roof's bar isn't on the roof`);
    assert.ok(bars[1][1] > 198 && bars[1][1] + 5 < 232, `${style} in ${hood}: the yard's bar isn't on the lawn`);
  }
});

// Every tap area in the cutaway holds a square a thumb can hit, 44 px on a 390 px phone (the cutaway is 338 px wide
// there, so 52 of its 400 units), counting only what's on top: the cape's half story takes the middle of its attic, so
// its roof's tap area is grown into the sky beside it. And each room's tap area is over the room drawn there.
test('every cutaway tap area holds a 44 px square on a phone, over what it opens', async () => {
  const A = await import('../js/art.js');
  const lv = Object.fromEntries(AREA_IDS.map(a => [a, 2]));
  const house = (style, hood, fs = []) => ({ id: 3, style, hood, stories: style === 'colonial' ? 2 : style === 'cape' ? 1.5 : 1, address: '42 Depot St', features: fs.map(x => [x, 0]), colors: { siding: '#c9b48f', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } });
  const inPoly = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const kinds = [['ranch', 'maple'], ['ranch', 'maple', ['Carport, no garage']], ['ranch', 'ridgeline'], ['colonial', 'brookfield'], ['colonial', 'ridgeline'], ['bungalow', 'railside'], ['cape', 'railside']];
  for (const [style, hood, fs] of kinds) {
    const svg = A.cutaway(house(style, hood, fs), lv, { tappable: true });
    // Each tap area's shapes, in the order they're drawn (a later one is on top).
    const hots = [...svg.matchAll(/<g class="hot[^"]*" data-act="area" data-area="(\w+)"[^>]*aria-label="([^"]+)"><title>[^<]*<\/title>(.*?)<\/g>/g)].map(([, area, label, inner]) => ({
      area, label,
      shapes: [...inner.matchAll(/<polygon points="([^"]+)"/g)].map(m => ({ pts: m[1].split(' ').map(p => p.split(',').map(Number)) }))
        .concat([...inner.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => ({ rect: m.slice(1).map(Number) }))),
    }));
    const hit = (g, x, y) => g.shapes.some(s => (s.pts ? inPoly(s.pts, x, y) : x >= s.rect[0] && x <= s.rect[0] + s.rect[2] && y >= s.rect[1] && y <= s.rect[1] + s.rect[3]));
    // What a tap at each unit lands on, then the biggest square of each.
    const best = new Map(hots.map(g => [g.label, 0])), prev = new Array(400).fill(0), cur = new Array(400).fill(0), top = new Array(400);
    let above = new Array(400).fill(null);
    for (let y = 0; y < 300; y++) {
      for (let x = 0; x < 400; x++) {
        let on = null;
        for (const g of hots) if (hit(g, x + 0.5, y + 0.5)) on = g.label;
        top[x] = on;
        cur[x] = !on ? 0 : x && on === top[x - 1] && on === above[x] && on === above[x - 1] ? 1 + Math.min(prev[x], cur[x - 1], prev[x - 1]) : 1;
        if (on && cur[x] > best.get(on)) best.set(on, cur[x]);
      }
      prev.splice(0, 400, ...cur);
      above = [...top];
    }
    for (const [label, side] of best) assert.ok(side >= 52, `${style} in ${hood}${fs ? `, ${fs}` : ''}: the ${label}'s tap area holds only a ${side}-unit square (${Math.round(side * 338 / 400)} px on a phone)`);
    // A room's tap area is the room drawn there.
    for (const g of hots.filter(x => !['roof', 'hvac', 'plumbing', 'electric', 'foundation'].includes(x.area))) {
      const s = g.shapes[0];
      if (s.rect) assert.ok(svg.includes(`<svg x="${s.rect[0]}" y="${s.rect[1]}" width="${s.rect[2]}" height="${s.rect[3]}" viewBox`), `${style} in ${hood}: the ${g.label}'s tap area isn't over a room`);
    }
  }
});

// The 70% rule's number is said one way everywhere, down to the $1,000 (the coach, the plan's 'For this plan that's' and
// the offer sheet's verdict), and judged by the number said: an offer at the coach's number reads green, within the
// rule, and a hundred over it doesn't. (It was shown to the nearest $1,000 and judged unrounded, so an offer at the
// coach's own $92,000 against a rule of $91,699 read amber 'Thin' on the sheet the coach had just sent you to.)
test('an offer at the 70% rule\'s number on screen reads green, on the same number the coach and the plan say', async () => {
  const { newcomerPlan } = await import('./bot.mjs');
  let n = 0;
  for (let s = 1; s <= 25; s++) for (const mode of ['easy', 'standard']) {
    const G = S.newGame(s * 7919, { mode });
    for (const l of G.listings) {
      l.draft = { plan: newcomerPlan(G, l.house), contractor: 'gc' };
      const p = S.projections(G, l.house, l.house.levels, l.draft.plan, 'gc', l.asking, S.payWith(G, l.asking)), line = V.ruleLine(p);
      if (line < 20000 || p.profit < 0) continue;
      assert.equal(line % 1000, 0);
      assert.ok(line <= p.max70 && p.max70 - line < 1000, `${line} isn't the rule ${p.max70} down to the $1,000`);
      const ui = { screen: 'listing', listing: l.id, tab: 'inside', open: {} };
      const sheet = amount => V.sheetHTML(V.offerSheet(G, { ...ui, offer: { amount, financing: S.payWith(G, amount), inspection: 'general', result: null } }));
      const at = sheet(line);
      assert.match(at, /data-verdict="good"/, `${l.house.address}: an offer at the shown ${S.money(line)} isn't green`);
      assert.ok(at.includes(`within the 70% rule (${S.money(line)})`), 'the verdict says another number');
      assert.match(sheet(line + 100), /data-verdict="(thin|loss)"/, 'an offer over the number shown still reads within the rule');
      const plan = V.plan(G, { ...ui, screen: 'plan' }).map(x => x[1]).join('');
      assert.ok(plan.includes(`For this plan that's <b>${S.money(line)}</b>`), 'the plan says another number');
      n++;
    }
  }
  assert.ok(n > 150, `only ${n} listings checked`);
});

// The guided first flip has a plan B. On a hot listing whose 70% rule is under asking, the coach says it goes to the best
// sealed offer and to try a house that isn't Hot (and the listings say to open one that isn't). After a turn-down it
// says to go up or try another house, and an amount already turned down (or less) isn't the next step; more is. A hot
// house lost to another buyer is said on the listings. (It used to say the same $92,000 the seller had turned down,
// and send you to lose a hot house at the rule.)
test('the guided first flip says what to do after a turn-down or on a hot house', () => {
  const line = (G, ui, offer) => V.coachStep(G, ui, offer)?.join(' ');
  const town = { screen: 'town', open: {} };
  let hot = null, plain = null;
  for (let seed = 1; seed < 400 && !(hot && plain); seed++) {
    const G = S.newGame(seed, { mode: 'easy' });
    G.coach = 'sales';
    for (const l of G.listings) {
      l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), kitchen: 1, paint: 1, curb: 1 }, contractor: 'gc' };
      const r = V.ruleLine(S.projections(G, l.house, l.house.levels, l.draft.plan, 'gc', l.asking, S.payWith(G, l.asking)));
      if (!S.offerTerms(G, l, r, S.payWith(G, r), 'general').ok) continue;
      if (!hot && l.kind === 'hot' && r < l.asking && r > 30000) hot = { G, l, r };
      if (!plain && l.kind !== 'hot' && r < l.asking * 0.9 && r > 30000 && G.listings.some(x => x.kind === 'hot')) plain = { G, l, r };
    }
  }
  assert.ok(hot && plain, 'setup: no hot listing, or no ordinary one beside a hot one');
  // The listings, with a hot one among them, say to open one that isn't Hot.
  assert.equal(line(plain.G, town), '2 Open a house you can afford that isn\'t Hot.');
  // A hot listing under its rule: the page and the sheet say to try another house, whatever the amount.
  const H = { screen: 'listing', listing: hot.l.id, open: {} };
  const hotLine = `4 Hot: it goes to the best sealed offer, usually over asking. The 70% rule says ${S.money(hot.r)}, so try a house that isn't Hot.`;
  assert.equal(line(hot.G, H), hotLine);
  assert.equal(line(hot.G, H, { amount: hot.r }), hotLine, 'on a hot house the rule\'s number was the next step');
  // Lost to another buyer: the listings say so, that week.
  const lostG = JSON.parse(JSON.stringify(hot.G));
  assert.equal(S.makeOffer(lostG, hot.l.id, hot.r, S.payWith(lostG, hot.r), 'general').status, 'lost', 'setup: the hot house wasn\'t lost');
  assert.equal(line(lostG, town), '2 That one went to another buyer. Open another house.');
  lostG.week += 4;
  assert.match(line(lostG, town), /^2 Open a house you can afford/, 'the lost house is still talked about a month on');
  // Turned down: the coach says to go up or try another house, on the page and on the sheet at that amount or less;
  // more than that is the next step.
  const { G, l, r } = plain, ui = { screen: 'listing', listing: l.id, open: {} };
  assert.equal(line(G, ui), `4 Offer ${S.money(r)} or less: the 70% rule.`);
  const low = Math.round(l.reserve * 0.8 / 1000) * 1000;
  assert.equal(S.makeOffer(G, l.id, low, S.payWith(G, low), 'general').status, 'rejected', 'setup: not turned down');
  const no = '4 Turned down. Go up, or try another house: every lowball makes the seller firmer.';
  assert.equal(line(G, ui), no);
  assert.equal(line(G, { ...ui, screen: 'plan' }), no);
  assert.equal(line(G, ui, { amount: low }), no, 'the amount turned down was the next step');
  assert.equal(line(G, ui, { amount: low - 1000 }), no);
  assert.equal(line(G, ui, { amount: low + 1000 }), '5 Pick an inspection, then send it.', 'going up wasn\'t the next step');
  // Going up to a price where the plan loses money isn't the next step either: it says so.
  const keep = l.draft;
  l.draft = { ...keep, plan: Object.fromEntries(AREA_IDS.map(a => [a, 3])) };
  assert.ok(S.projections(G, l.house, l.house.levels, l.draft.plan, 'gc', low + 1000, S.payWith(G, low + 1000)).profit < 0, 'setup: the dear plan makes money');
  assert.equal(line(G, ui, { amount: low + 1000 }), '4 At this price the plan loses money. Try another house.', 'a losing price after a turn-down was the next step');
  l.draft = keep;
  assert.ok(V.sheetHTML(V.offerSheet(G, { ...ui, offer: { amount: low, financing: S.payWith(G, low), inspection: 'general', result: null } })).includes('<b>4 of 7</b> Turned down. Go up'), 'the offer sheet after Try again doesn\'t say it');
});

// The seller's counter and the inspection report each say what the plan makes: the counter at their number, against
// the 70% rule; the report with what the inspector found fixed (each problem at what its fix comes to with the plan,
// on the right, with its own part under its name), against what it made at the offer. (They asked for a decision with
// no figure: the offer sheet said $40,000, and the house's screen right after closing said $17,000.)
test('the seller\'s counter and the inspection report say what the plan makes', () => {
  const none = Object.fromEntries(AREA_IDS.map(a => [a, 0]));
  let counter = null, report = null;
  for (let seed = 1; seed < 600 && !(counter && report); seed++) {
    const G = S.newGame(seed, { mode: 'easy' });
    for (const l of G.listings.filter(x => x.kind !== 'hot')) {
      l.draft = { plan: { ...none, kitchen: 1, paint: 1, curb: 1 }, contractor: 'gc' };
      if (!counter) {
        const amount = Math.round(l.asking * 0.9 / 500) * 500;
        const T = JSON.parse(JSON.stringify(G));
        if (S.offerTerms(T, l, amount, 'hard', 'general').ok && S.makeOffer(T, l.id, amount, 'hard', 'general').status === 'countered') counter = { G: T, id: l.id };
      }
      if (!report && l.house.issues.some(i => ISSUES[i].needs)) {
        const T = JSON.parse(JSON.stringify(G));
        T.cash = 1e6;
        const r = S.makeOffer(T, l.id, Math.round(l.asking * 1.02 / 500) * 500, 'cash', 'full');
        const d = T.deal;
        if (r.status === 'accepted' && d.pending?.found.some(f => S.estimateFix(d, f.iid) > f.cost) && (x => x > 5000 && Math.abs(x - d.pending.found.reduce((t, f) => t + S.estimateFix(d, f.iid), 0)) > 1000)(S.projections(T, d.house, d.levels, d.plan, d.contractor, d.price, d.financing).profit)) report = T;
      }
    }
  }
  assert.ok(counter && report, 'setup: no counter, or no report with a fix that forces more work');
  {
    const { G, id } = counter, l = G.listings.find(x => x.id === id), c = l.counter;
    const html = V.sheetHTML(V.offerSheet(G, { listing: id, offer: { amount: c.amount, financing: c.financing, inspection: c.inspection, result: { status: 'countered', amount: c.amount, text: S.counterText(c) } } }));
    const p = S.projections(G, l.house, l.house.levels, l.draft.plan, 'gc', c.amount, c.financing), rule = V.ruleLine(p), o = V.outlook(p, c.amount);
    const make = S.money(M.round(Math.abs(p.profit), 1000));
    const want = o === 'loss' ? `At ${S.money(c.amount)} your plan loses about <b class="down">${make}</b>. The 70% rule says ${S.money(rule)}.`
      : `At ${S.money(c.amount)} your plan makes about <b class="${o === 'good' ? 'up' : 'thin'}">${make}</b>, ${o === 'good' ? `within the 70% rule (${S.money(rule)})` : `${S.money(c.amount - rule)} over the 70% rule (${S.money(rule)})`}.`;
    assert.ok(html.includes(want), `the counter doesn't say what the plan makes: ${html.match(/counter-net[^]*?<\/p>/)?.[0]}`);
    assert.ok(html.includes('data-act="take-counter"'), 'the counter lost its Take it');
  }
  {
    const G = report, d = G.deal, html = V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', open: {} }));
    let fix = 0;
    for (const f of d.pending.found) {
      const full = S.estimateFix(d, f.iid);
      fix += full;
      assert.ok(html.includes(`<b>${S.money(full)}</b></li>`), `${f.name}: the row's figure isn't what fixing it comes to`);
      if (full > f.cost) assert.ok(html.includes(`<span class="small muted">${S.money(f.cost)}, plus `), `${f.name}: the problem's own part isn't under it`);
    }
    const p = S.projections(G, d.house, d.levels, d.plan, d.contractor, d.price, d.financing);
    const now = M.round(p.profit - fix, 1000), was = M.round(p.profit, 1000);
    assert.ok(was > 0, 'setup: the plan lost money at the offer');
    const o = V.outlook({ ...p, profit: p.profit - fix, max70: Math.max(0, p.max70 - fix) }, d.price);
    const want = `With ${d.pending.found.length > 1 ? 'all of it' : 'it'} fixed, your plan ${now < 0 ? 'loses' : 'makes'} about <b class="${{ good: 'up', thin: 'thin', loss: 'down' }[o]}">${S.money(Math.abs(now))}</b> (it was ${S.money(was)}).`;
    assert.ok(html.includes(want), `the report doesn't say what the plan makes with what was found: ${html.match(/insp-net[^]*?<\/p>/)?.[0]}`);
    assert.ok(now < was, 'fixing what was found didn\'t cost anything');
  }
});

// While you sell, the guided first flip keeps up: a buyer's offer card says what near your price means (within about
// 3%, to the $500), and under contract the coach says what comes next. An offer more than 5% under your price has the
// halfway counter as the button that stands out, not Accept (the choices are the same). (Under contract it still said
// to take an offer near your price, and the orange Accept on an FHA offer 7.5% under the list ended in a thin flip.)
test('selling, the coach says what near your price means and what comes next, and a low offer leads with the counter', () => {
  const G = S.newGame(20261206, { mode: 'easy' });
  G.coach = 'sales'; G.cash = 1e6;
  const l = G.listings.filter(x => x.kind !== 'hot').sort((a, b) => a.asking - b.asking)[0];
  l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), paint: 1 }, contractor: 'gc' };
  S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'cash', 'none');
  S.startWork(G);
  const answer = () => S.resolve(G, { sloppy: 'keep', walkoff: 'gc', crisis: 'borrow', issue: 'fix', buyerInspection: 'credit', fha: 'fix', appraisal: 'match', final: 'accept' }[G.deal.pending.kind] || 'ok');
  for (let i = 0; i < 300 && G.deal.phase !== 'ready'; i++) { if (G.deal.pending) answer(); else S.tick(G); }
  S.listHouse(G, S.agentRange(G, G.deal).mid, false);
  for (let i = 0; i < 200 && G.deal.pending?.kind !== 'offer'; i++) { if (G.deal.pending) answer(); else S.tick(G); }
  const d = G.deal, p = d.pending, price = d.sale.price;
  assert.equal(p?.kind, 'offer', 'setup: no offer');
  const near = Math.ceil(price * 0.97 / 500) * 500, ui = { screen: 'deal', tab: 'inside', open: {} };
  const card = () => V.sheetHTML(V.decision(G, ui));
  const primary = () => [...card().matchAll(/<button class="btn( primary)?" data-act="resolve" data-c="(\w+)">/g)].filter(m => m[1]).map(m => m[2]);
  assert.ok(card().includes(`<div class="coach"><p><b>7 of 7</b> Near your price means within about 3% (${S.money(near)} or more): accept. Under that, counter.</p></div>`), 'the offer card doesn\'t say what near your price means');
  p.amount = Math.round(price * 0.98 / 500) * 500;
  assert.deepEqual(primary(), ['accept'], 'an offer 2% under: Accept should stand out');
  p.amount = Math.round(price * 0.93 / 500) * 500;
  assert.deepEqual(primary(), ['mid'], 'an offer 7% under: the halfway counter should stand out');
  // The coach's own number decides it: at it, Accept; $500 under it (about 4% under), the counter, as the coach says.
  p.amount = near;
  assert.deepEqual(primary(), ['accept'], 'an offer at the coach\'s number: Accept should stand out');
  p.amount = near - 500;
  assert.deepEqual(primary(), ['mid'], 'an offer under the coach\'s number: the counter the coach says should stand out');
  assert.ok(card().includes('data-c="accept"') && card().includes('data-c="list"') && card().includes('data-c="decline"'), 'a choice went missing');
  // Not in the guided flip: no line, the same buttons.
  G.coach = 'off';
  assert.ok(!card().includes('class="coach"') && primary()[0] === 'mid');
  G.coach = 'sales';
  // Accepted: under contract, what comes next.
  p.amount = price;
  S.resolve(G, 'accept');
  for (let i = 0; i < 20 && d.phase !== 'contract'; i++) { if (d.pending) answer(); else S.tick(G); }
  assert.equal(d.phase, 'contract', 'setup: not under contract');
  assert.equal(V.coachStep(G, ui).join(' '), `7 Keep going: their inspection, ${d.contract.type === 'cash' ? '' : 'the appraisal, '}then closing.`);
});

// On a Failing or Failed system or roof, the tile that gets it past a buyer's inspection is marked 'Passes inspection';
// with a problem found that needs more (a cracked heat exchanger needs a new furnace), the tile its fix needs is marked
// 'Fixes it', and the plan says when the tile chosen won't fix it. (The roof and systems marked no tile, and a repair
// chosen before knob-and-tube needed a rewire anyway was money spent twice.)
test('a failing system marks the tile that passes inspection, and a problem found marks the tile that fixes it', () => {
  const tags = html => [...html.matchAll(/data-t="(\d)"[^>]*>\s*(?:<i class="exp[^"]*">([^<]+)<\/i>)?/g)].filter(m => m[2]).map(m => [+m[1], m[2]]);
  let G, l;
  for (let seed = 1; seed < 100 && !l; seed++) { G = S.newGame(seed, { mode: 'easy' }); l = G.listings.find(x => x.house.levels.roof <= 1); }
  assert.ok(l, 'setup: no failing roof');
  const ui = { screen: 'plan', listing: l.id, area: 'roof', tab: 'inside', open: {} };
  const roof = V.sheetHTML(V.areaSheet(G, ui));
  assert.deepEqual(tags(roof), [[1, 'Passes inspection']], 'the failing roof\'s Repair isn\'t marked');
  assert.ok(roof.includes('the tile marked Passes inspection gets it past'));
  // A system that isn't failing marks nothing.
  const fine = AREA_IDS.find(a => ['hvac', 'electric', 'plumbing', 'foundation'].includes(a) && l.house.levels[a] >= 2);
  if (fine) assert.deepEqual(tags(V.sheetHTML(V.areaSheet(G, { ...ui, area: fine }))), []);
  // A finish marks what pays best (Expected in Hard).
  const fin = ['kitchen', 'baths', 'floors', 'paint'].find(a => l.house.levels[a] < HOODS[l.house.hood].expect - 0.5);
  if (fin) assert.equal(tags(V.sheetHTML(V.areaSheet(G, { ...ui, area: fin })))[0][1], 'Pays best');
  // Your own house with a cracked heat exchanger found: Replace fixes it, and a Repair planned says it won't.
  let D = null;
  for (let seed = 1; seed < 800 && !D; seed++) {
    const H = S.newGame(seed, { mode: 'easy' });
    H.cash = 1e6;
    for (const x of H.listings.filter(y => y.kind !== 'hot' && y.house.issues.includes('hx') && y.house.levels.hvac < 3)) {
      const T = JSON.parse(JSON.stringify(H));
      if (S.makeOffer(T, x.id, Math.round(x.asking * 1.05 / 500) * 500, 'cash', 'full').status !== 'accepted' || !T.deal.pending?.found.some(f => f.iid === 'hx')) continue;
      S.inspectionChoice(T, 'proceed');
      D = T; break;
    }
  }
  assert.ok(D, 'setup: no house with a cracked heat exchanger found');
  const deal = { screen: 'deal', area: 'hvac', tab: 'inside', open: {} };
  const hv = V.sheetHTML(V.areaSheet(D, deal));
  assert.deepEqual(tags(hv).filter(([, t]) => t !== 'Pays best'), [[2, 'Fixes it']], 'Replace isn\'t marked as what fixes the heat exchanger');
  assert.ok(hv.includes('Fixing the cracked heat exchanger takes the tile marked Fixes it.'));
  const rows = () => V.plan(D, { screen: 'deal', tab: 'inside', open: {} }).map(x => x[1]).join('');
  D.deal.plan.hvac = 1;
  assert.ok(rows().includes('<span class="row-note">Repair won\'t fix the cracked heat exchanger: that takes Replace.</span>'), 'the plan doesn\'t say Repair won\'t fix it');
  D.deal.plan.hvac = 2;
  assert.ok(!rows().includes('row-note'), 'Replace still said it won\'t fix it');
});

// In Easier and As-Is, and during the guided first flip in Hard, the plan screen has one button that fills in the plan
// that pays best: each finish to the tile marked Pays best, Repair on anything Failing or Failed, and on your own
// house the tile a problem found needs. It's the plan the newcomer bot plays (one function for both), and every tile
// stays adjustable. Hard, and a run from before modes, which plays as Hard, plan room by room.
test('Plan it the way that pays best fills in the newcomer\'s plan, in Easier, As-Is and Hard\'s guided first flip', async () => {
  const { newcomerPlan } = await import('./bot.mjs');
  const E = S.newGame(20261206, { mode: 'easy' }), A = S.newGame(20261206, { mode: 'standard' }), H = S.newGame(20261206, { mode: 'hard' }), O = S.newGame(20261206);
  const button = (G, l) => V.plan(G, { screen: 'plan', listing: l.id, tab: 'inside', open: {} }).map(x => x[1]).join('').includes('data-act="plan-expected"');
  assert.ok(button(E, E.listings[0]), 'no button in Easier');
  assert.ok(button(A, A.listings[0]), 'no button in As-Is');
  A.flips.push({ profit: 1 });
  assert.ok(button(A, A.listings[0]), 'no button in As-Is after the first sale');
  assert.ok(!button(H, H.listings[0]), 'a button in Hard with the steps not taken');
  assert.ok(!button(O, O.listings[0]), 'a button in a run from before modes');
  H.coach = 'sales';
  assert.ok(button(H, H.listings[0]), 'no button during the guided first flip in Hard');
  H.flips.push({ profit: 1 });
  assert.ok(!button(H, H.listings[0]), 'still a button in Hard after the first sale');
  // On the house you own too.
  const own = playRun(4242, { mode: 'standard', stop: G => G.deal?.phase === 'plan' });
  assert.equal(own.deal?.phase, 'plan', 'setup: no house to plan');
  assert.ok(V.plan(own, { screen: 'deal', tab: 'inside', open: {} }).map(x => x[1]).join('').includes('data-act="plan-expected"'), 'no button on your own house in As-Is');
  // The plan: what the tiles marked Pays best and Passes inspection say, for every listing of a few runs, and the bot's.
  for (let seed = 1; seed <= 10; seed++) {
    const G = S.newGame(seed * 101, { mode: 'easy' });
    for (const l of G.listings) {
      const plan = S.advisedPlan(G, l.house), lv = l.house.levels;
      assert.deepEqual(newcomerPlan(G, l.house), plan, 'the bot plans another way');
      for (const a of AREA_IDS) {
        const html = V.sheetHTML(V.areaSheet(G, { screen: 'plan', listing: l.id, area: a, tab: 'inside', open: {} }));
        const tagged = html.match(/data-t="(\d)"[^>]*>\s*<i class="exp[^"]*">(Pays best|Passes inspection)<\/i>/);
        const want = tagged ? +tagged[1] : 0;
        // (A finish best left as it is has its Pays best on Leave it.)
        assert.equal(plan[a], want, `${l.house.address}, ${a}: planned ${plan[a]}, the tile marked is ${want}`);
      }
      assert.ok(Object.values(plan).every((t, i) => !t || M.tierUseful(lv, AREA_IDS[i], t)));
    }
  }
});

// A house sold with its ledger still on screen is a flip: the record counts it (in the headline, the tallies, the net
// and the flips, its row opening the house's own screen), its cash is the cash now, and Start over says it keeps its
// ledger. Ending the run (app.js recordRun) finishes it first, so past runs keep it.
test('a sale whose ledger is still up counts in the record, and ending the run keeps it', () => {
  const G = playRun(4242, { stop: G => G.deal?.phase === 'closed' });
  assert.equal(G.deal?.phase, 'closed', 'setup: no sale');
  const n = G.flips.length, sum = G.deal.summary;
  const rec = V.record(G)[0][1];
  assert.ok(rec.includes(`${n + 1 === 1 ? '1 flip' : `${n + 1} flips`} in `), 'the headline leaves the sale out');
  assert.ok(rec.includes(`data-act="go" data-to="deal"><span><b>${sum.address}</b>`), 'the sale\'s row doesn\'t open its ledger');
  assert.ok(!rec.includes('Cash before the house you\'re working on'), 'the sold house is still the house on the go');
  assert.deepEqual(S.recordFacts(G).before, G.cash);
  assert.ok(V.title(G, { confirmNew: true }, []).map(x => x[1]).join('').includes(`its ${n + 1 === 1 ? '1 ledger' : `${n + 1} ledgers`}`), 'Start over doesn\'t count its ledger');
  // What app.js does before it keeps a run that ends.
  S.finishDeal(G);
  const kept = S.archiveRun([], G, 'quit', 0)[0];
  assert.equal(kept.flips.length, n + 1);
  assert.equal(kept.flips[n].address, sum.address);
  assert.equal(S.recordRun([], G, 'quit', 0)[0].flips, n + 1);
});

// Until the first sale (or the first house rented out), the screens show less, with each thing a tap away: the market's
// own tile without rates and prices, the licensed crew with a line to change it, hard money with a line to change it
// (open when the lender won't lend at the price), selling as-is folded under your house's plan instead of beside Start
// the work, and staging under More. The tags and the plan say what Stale, Hot, points and the FHA wait mean. After the
// first sale everything shows as before.
test('until the first sale the screens show less, each thing a tap away', () => {
  const G = S.newGame(20261206, { mode: 'easy' });
  const l = G.listings.filter(x => x.kind !== 'hot').sort((a, b) => a.asking - b.asking)[0];
  l.draft = { plan: { ...Object.fromEntries(AREA_IDS.map(a => [a, 0])), paint: 1 }, contractor: 'gc' };
  const html = parts => parts.map(x => x[1]).join('');
  const town = () => html(V.town(G, { screen: 'town', open: {} }));
  const plan = () => html(V.plan(G, { screen: 'plan', listing: l.id, tab: 'inside', open: {} }));
  const sheet = (amount = l.asking) => V.sheetHTML(V.offerSheet(G, { screen: 'listing', listing: l.id, open: {}, offer: { amount, financing: S.payWith(G, amount), inspection: 'general', result: null } }));
  const sold = { address: '1 Test St', hood: 'maple', weeks: 20, profit: 9000, sold: 150000, lines: [] };
  const later = fn => { G.flips.push(sold); try { return fn(); } finally { G.flips.pop(); } };
  // The market.
  assert.ok(town().includes('<div class="market one">') && !town().includes('Mortgage rates'));
  assert.ok(later(town).includes('<small>Mortgage rates</small>') && !later(town).includes('market one'));
  // The crews: the one chosen, the others folded.
  const crewCards = h => (h.match(/<button class="crew/g) || []).length;
  assert.ok(plan().includes('<summary>Change crew</summary>') && /<div class="crews"><button class="crew on" data-act="crew" data-c="gc"/.test(plan()));
  assert.equal(crewCards(plan().split('<summary>Change crew</summary>')[0]), 1, 'more than one crew before Change crew');
  assert.equal(crewCards(plan()), 3, 'a crew went missing');
  assert.ok(!later(plan).includes('Change crew') && crewCards(later(plan)) === 3);
  // Paying with: one line, open to change; the lender's limit opens it.
  assert.ok(sheet().includes('<summary>Paying with: <b>Hard money</b> · <span class="chg">change</span></summary>') && !sheet().includes('<h4>Paying with</h4>'));
  assert.ok(sheet().includes('Points: the lender\'s fee up front, 1% of the loan each.'));
  assert.ok(later(sheet).includes('<h4>Paying with</h4>') && !later(sheet).includes('<summary>Paying with'));
  const cap = S.lenderLimit(G).cap + 10000;
  assert.ok(V.sheetHTML(V.offerSheet(G, { screen: 'listing', listing: l.id, open: {}, offer: { amount: cap, financing: 'hard', inspection: 'general', result: null } })).includes('<h4>Paying with</h4>'), 'over the lender\'s limit, Paying with is folded');
  // Your house's plan: Start the work alone in the bar, selling as-is folded under the numbers.
  G.cash = 1e6;
  S.makeOffer(G, l.id, Math.round(l.asking * 1.1 / 500) * 500, 'cash', 'none');
  const own = () => V.plan(G, { screen: 'deal', tab: 'inside', open: {} });
  const bar = () => own().find(x => x[0] === 'act')[1];
  assert.ok(!bar().includes('data-act="asis"') && bar().includes('data-act="start"'));
  assert.ok(html(own()).includes('<summary>Or sell it as-is</summary>') && html(own()).includes('data-act="asis"'));
  assert.ok(later(bar).includes('data-act="asis"') && !later(() => html(own())).includes('Or sell it as-is'));
  // The ready screen: staging under More (open once ticked).
  S.startWork(G);
  for (let i = 0; i < 300 && G.deal.phase !== 'ready'; i++) { if (G.deal.pending) S.resolve(G, { sloppy: 'keep', walkoff: 'gc', crisis: 'borrow', issue: 'fix' }[G.deal.pending.kind] || 'ok'); else S.tick(G); }
  const ready = (ui = {}) => html(V.deal(G, { screen: 'deal', tab: 'inside', open: {}, ...ui }));
  assert.ok(/<details class="fold" data-details="stage"><summary>More<\/summary><label class="toggle">/.test(ready()));
  assert.ok(/<details class="fold" data-details="stage" open><summary>More<\/summary>/.test(ready({ stage: true })));
  assert.ok(!later(ready).includes('<summary>More</summary>') && later(ready).includes('data-input="stage"'));
  // The words.
  for (const [kind, line] of [['hot', 'Hot: several buyers, one sealed round, usually over asking.'], ['stale', 'Stale: 90+ days on the market; the seller takes less.']]) {
    const H = S.newGame(20261206, { mode: 'easy' });
    H.listings[0].kind = kind === 'hot' ? 'hot' : 'normal';
    if (kind === 'stale') { H.listings.forEach(x => { x.kind = 'normal'; }); H.listings[0].dom = 120; }
    assert.ok(html(V.town(H, { screen: 'town', open: {} })).includes(line), `no ${kind} in the key`);
  }
  assert.ok(!V.help()[0][1].includes('Halvorsen fits you in'), 'How it works still lists each crew\'s perks');
});

// 'an $800 credit', not 'a $800 credit': the article before an amount goes by how it's said aloud. And the foundation's
// problem, which turns up late in the job as often as early, doesn't say it comes before anything else.
test('an amount said with a vowel sound takes an, and the foundation problem doesn\'t claim to come first', () => {
  const cases = { '$800': 'an', '$850': 'an', '$8,000': 'an', '$8,500': 'an', '$11,000': 'an', '$11,500': 'an', '$18,000': 'an', '$80,000': 'an', '$89,999': 'an', '$800,000': 'an', '8.25': 'an', '11.75': 'an', '$18': 'an',
    '$1,800': 'a', '$180': 'a', '$110,000': 'a', '$180,000': 'a', '$1,100': 'a', '$90,000': 'a', '$7,800': 'a', '6.40': 'a', '$100': 'a', '$118,000': 'a' };
  for (const [amount, want] of Object.entries(cases)) assert.equal(S.an(amount), want, amount);
  const G = playRun(4242, { stop: G => G.deal?.phase === 'contract' });
  assert.equal(G.deal?.phase, 'contract', 'setup: not under contract');
  for (const [amount, word] of [[800, 'an'], [1800, 'a'], [8400, 'an'], [11000, 'an'], [2500, 'a']]) {
    G.deal.pending = { kind: 'buyerInspection', items: [{ label: 'Roof', amount }], amount, halfTried: false };
    assert.ok(V.sheetHTML(V.decision(G, { screen: 'deal', tab: 'inside', open: {} })).includes(`They want ${word} <b>${S.money(amount)}</b> credit at closing.`), `${amount}`);
  }
  assert.ok(!ISSUES.settle.text.includes('before anything else'));
});
