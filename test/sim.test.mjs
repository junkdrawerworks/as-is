// The engine, without a browser:  node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as S from '../js/sim.js';
import * as M from '../js/model.js';
import { AREA_IDS, FINISHES, HOODS } from '../js/data.js';
import { playRun } from './bot.mjs';

const total = lines => lines.reduce((s, l) => s + l.amount, 0);
// A ledger adds up when its lines come to the cash that moved (each line is rounded, hence the slack).
const adds = s => Math.abs(total(s.lines) - s.profit) <= s.lines.length + 2;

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
  S.startWork(R);
  for (let i = 0; i < 200 && R.deal.phase === 'reno'; i++) { if (R.deal.pending) S.resolve(R, 'fix'); else S.tick(R); }
  while (R.deal.pending) S.resolve(R, 'ok');
  S.rentOut(R);
  assert.equal(R.deal.phase, 'renting');
  for (let i = 0; i < 70 && R.deal.phase === 'renting'; i++) { if (R.deal.pending) S.resolve(R, 'ok'); else S.tick(R); }
  assert.equal(R.deal.phase, 'closed');
  assert.equal(R.deal.summary.how, 'rental');
  const sum2 = R.deal.summary.lines.reduce((s, x) => s + x.amount, 0);
  assert.ok(Math.abs(sum2 - R.deal.summary.profit) < 30, `rental ledger ${sum2} vs ${R.deal.summary.profit}`);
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
