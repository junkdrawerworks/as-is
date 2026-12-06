// The balance check: the casual and careful bots over seeded runs, one line of JSON each.
//   node test/balance.mjs [runs] [root]
// runs: how many runs per style (30 if left out), seeds 7919, 2 × 7919, ... and ten game years each. root: another copy
// of the game to measure instead of this one (to compare before and after a change). lossRate is the share of flips
// that lost more than $2,000, profitPerSale the mean profit, marginPct the mean profit as a share of the sale price.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const runs = Math.max(1, +(process.argv[2] || 30));
const root = process.argv[3];
const { playRun } = await import(root ? pathToFileURL(resolve(root, 'test/bot.mjs')).href : './bot.mjs');

for (const style of ['casual', 'sensible']) {
  const flips = [];
  let broke = 0, won = 0;
  for (let s = 1; s <= runs; s++) {
    const G = playRun(s * 7919, { style, maxWeeks: 520 });
    flips.push(...G.flips);
    if (G.over) broke++;
    if (G.won) won++;
  }
  const n = Math.max(1, flips.length);
  const lost = flips.filter(f => f.profit < -2000).length;
  console.log(JSON.stringify({
    style, runs, flips: flips.length,
    lossRate: +(100 * lost / n).toFixed(1),
    profitPerSale: Math.round(flips.reduce((a, f) => a + f.profit, 0) / n),
    marginPct: +(100 * flips.reduce((a, f) => a + f.profit / f.sold, 0) / n).toFixed(1),
    broke, won,
  }));
}
