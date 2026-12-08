// The balance check: the casual, careful and newcomer bots over seeded runs in each mode, one line of JSON each.
//   node test/balance.mjs [runs] [root] [modes]
// runs: how many runs per style (30 if left out), seeds 7919, 2 × 7919, ... and ten game years each. root: another copy
// of the game to measure instead of this one (to compare before and after a change). modes: which of data.js MODES to
// play, comma-separated (all of them if left out; a copy from before modes plays its one game). lossRate is the share of
// flips that lost more than $2,000, profitPerSale the mean profit, marginPct the mean profit as a share of the sale
// price; firstThree is the loss rate over each run's first three flips, the newcomer's measure.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const runs = Math.max(1, +(process.argv[2] || 30));
const root = process.argv[3] && process.argv[3] !== '.' ? process.argv[3] : null;
const at = f => (root ? pathToFileURL(resolve(root, f)).href : new URL(`../${f}`, import.meta.url).href);
const { playRun } = await import(at('test/bot.mjs'));
const { MODES } = await import(at('js/data.js'));
const modes = process.argv[4] ? process.argv[4].split(',') : MODES ? Object.keys(MODES) : [null];

for (const mode of modes) {
  for (const style of ['casual', 'sensible', 'newcomer']) {
    const flips = [], first = [];
    let broke = 0, won = 0;
    for (let s = 1; s <= runs; s++) {
      const G = playRun(s * 7919, { style, maxWeeks: 520, mode });
      flips.push(...G.flips);
      first.push(...G.flips.slice(0, 3));
      if (G.over) broke++;
      if (G.won) won++;
    }
    const n = Math.max(1, flips.length), lost = list => list.filter(f => f.profit < -2000).length;
    console.log(JSON.stringify({
      ...(mode ? { mode } : {}), style, runs, flips: flips.length,
      lossRate: +(100 * lost(flips) / n).toFixed(1),
      firstThree: +(100 * lost(first) / Math.max(1, first.length)).toFixed(1),
      profitPerSale: Math.round(flips.reduce((a, f) => a + f.profit, 0) / n),
      marginPct: +(100 * flips.reduce((a, f) => a + f.profit / f.sold, 0) / n).toFixed(1),
      broke, won,
    }));
  }
}
