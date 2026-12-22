// Every screen as HTML, built from the game and the screen's own state (ui). The controller (app.js) puts it on the page.
import * as S from './sim.js';
import { exterior, cutaway, detail, problem, issueList, splitFor } from './art.js';
import {
  HOODS, HOOD_IDS, AREAS, AREA_IDS, FINISHES, SYSTEMS, LOOKS, CONTRACTORS, ISSUES, TIER_TARGET, GOAL, MODES, MODE_IDS, OLD_MODE,
  isSystem, levelName, tierName, TOWN, BROKE_BELOW,
} from './data.js';
import { tierCost, tierUseful, levelsAfter, planCraft, planCost, expectedCredits as buyerCredits, round, value, needsPermit, estimateWeeks, crewRate, seasonOf, hmRate, newMarket, HM, COMMISSION, SELL_CLOSING } from './model.js';

const $ = (n, o) => S.money(n, o);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Dates, with their formats made once: toLocaleDateString builds one on every call, which was a third of the job
// screen's drawing time on a slow phone (nine dates a week).
const fmt = o => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' });
const MONTH = fmt({ month: 'short', year: 'numeric' }), DAY = fmt({ month: 'short', day: 'numeric' }), FULL = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
const when = w => MONTH.format(S.dateOf(w));
const day = w => DAY.format(S.dateOf(w));
const fullDay = w => FULL.format(S.dateOf(w));
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// A rate as a percentage, no more digits than it needs: '11%', '11.75%'.
const pctRate = r => `${+(r * 100).toFixed(2)}%`;
const chip = (a, lv) => `<span class="lv l${Math.max(0, Math.min(5, Math.round(lv)))}">${levelName(a, lv)}</span>`;
const styleName = { ranch: 'Ranch', colonial: 'Colonial', bungalow: 'Bungalow', cape: 'Cape Cod' };
// Each fact stays on one line ('1,380 sq ft', 'Cape Cod, 1947'); a line breaks only between them.
const nb = s => String(s).replace(/ /g, '\u00a0');
const facts = h => `${nb(`${h.beds} bd`)} · ${nb(`${h.baths} ba`)} · ${nb(`${h.sqft.toLocaleString()} sq ft`)} · ${nb(`${styleName[h.style]}, ${h.year}`)}`;
const GROUPS = [['Inside', ['kitchen', 'baths', 'floors', 'paint']], ['Outside', ['curb', 'roof']], ['Systems', ['hvac', 'electric', 'plumbing', 'foundation']]];
// The work a problem forces, by area and the tier it needs (knob-and-tube needs the electrical replaced: a rewire).
const FORCES = {
  hvac: [null, 'heating repairs', 'a new furnace and central air'],
  electric: [null, 'electrical repairs', 'a rewire with a new panel'],
  plumbing: [null, 'plumbing repairs', 'replacing the plumbing'],
  foundation: [null, 'foundation repairs', 'waterproofing and bracing the foundation'],
};
// Under a problem on the buyer's inspection or the FHA lender's list, the work its price includes: 'includes a rewire
// with a new panel'. (Items asked in a save from before it was kept say nothing.)
const includes = i => (i.forced && i.iid && FORCES[i.forced] ? `<br><span class="small muted">includes ${FORCES[i.forced][ISSUES[i.iid].needs]}</span>` : '');
// What rushed work looks like, by area (the ones a crew can rush: the finishes and the roof).
const SLOPPY = {
  kitchen: 'Crooked tile, gaps in the trim, paint on the hardware.',
  baths: 'Crooked tile, gaps in the trim, paint on the hardware.',
  paint: 'Gaps in the trim, drips on the floor, paint on the hardware.',
  floors: 'Seams that don\'t meet, gaps along the walls, a board that squeaks.',
  curb: 'A patchy lawn, a crooked walk, mulch dumped over the weeds.',
  roof: 'Lifted shingles, missing flashing around the vents, nails showing.',
};
const ICON = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>',
  step: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l10 7-10 7zM16 5h3v14h-3z" fill="currentColor"/></svg>',
};

// ---------- Top bar ----------
// Cash in hand and everything owed, side by side (pinned on a phone, with the goal under them), then who it's owed to:
// the hard-money loan as drawn on the house on the go (a mortgage once it's been rented), a private loan, the rentals'
// mortgages, and while the work runs, what's left of the lender's money for it. Then the tabs.
export function header(G, ui) {
  if (!G || ['title', 'modes', 'past', 'past-ledger'].includes(ui.screen)) return '';
  // The goal: $1M, then once that's made, the next target.
  const goal = S.goalOf(G), pct = Math.max(0, Math.min(100, (G.cash / goal) * 100));
  const d = G.deal, o = S.owedNow(G), short = n => $(n, { short: true });
  const owing = [
    o.loan && `${o.mortgage ? 'Mortgage' : 'Hard money'} <b>${short(o.loan)}</b> on ${esc(d.house.address)}`,
    o.priv && `Private loan${o.privs > 1 ? 's' : ''} <b>${short(o.priv)}</b>`,
    o.rentals && `Rental mortgages <b>${short(o.rentals)}</b>`,
    o.work && (o.work.left > 0 ? `Lender's work money left <b>${short(o.work.left)}</b> of ${short(o.work.of)}` : 'The lender\'s work money is spent: the rest comes from your cash'),
  ].filter(Boolean);
  return `<div class="pin"><div class="bar">
    <button class="brand" data-act="title" aria-label="As-Is menu">As-Is</button>
    <div class="when">${when(G.week)}</div>
    <div class="money"><div class="cash${G.cash < 0 ? ' neg' : ''}"><small>Cash</small><b>${$(G.cash)}</b></div>${o.total ? `<div class="owe"><small>Owe</small><b>${short(o.total)}</b></div>` : ''}</div>
  </div>
  <div class="goal" title="${Math.round(pct)}% of the way to ${$(goal)}"><i style="width:${pct.toFixed(1)}%"></i></div></div>
  ${owing.length ? `<p class="owing">${owing.join(' · ')}</p>` : ''}
  <nav class="tabs">
    ${d ? `<button data-act="go" data-to="deal" class="${['deal', 'plan'].includes(ui.screen) && !ui.listing ? 'on' : ''}">Your house</button>` : ''}
    <button data-act="go" data-to="town" class="${['town', 'listing'].includes(ui.screen) || (ui.screen === 'plan' && ui.listing) ? 'on' : ''}">For sale</button>
    <button data-act="go" data-to="record" class="${ui.screen === 'record' || ui.screen === 'ledger' ? 'on' : ''}">Record</button>
  </nav>`;
}

// ---------- The guided first flip ----------
// Until the first sale, a line at the top of each screen on what to do next, step by step (G.coach: 'on', 'sales' once
// a neighborhood's sales have been read, 'offer' where it's offered and not taken, 'off' once dismissed; a run from
// before it has none). One line, with a way to dismiss it. offer: the offer sheet's (its amount, against the 70% rule).
// It has a plan B: a hot house is for elsewhere, an offer turned down means going up or trying another house, and a
// hot house lost is said on the listings.
const STEPS = 7;
// Whether the guided first flip is on now.
const guided = G => !!G && ['on', 'sales'].includes(G.coach) && !G.flips.length;
// Until the first sale (or the first house rented out), the screens show less: the market's own tile without rates and
// prices, the licensed crew with a line to change it, hard money with a line to change it, selling as-is and staging
// folded away. After it, everything shows.
const early = G => !S.flipsSoFar(G).length && !S.rentalsOf(G).length;
// What near your list price means for a buyer's offer: within about 3%, rounded up to the $500 (the ledger calls taking
// more than 3% under a lesson). The coach says it, and an offer under it makes a counter the button that stands out.
const nearPrice = price => Math.ceil(price * 0.97 / 500) * 500;
export function coachStep(G, ui, offer = null) {
  if (!guided(G)) return null;
  const d = G.deal;
  if (d) {
    if (!['deal', 'plan'].includes(ui.screen) || ui.listing) return null;
    // (The inspection's report is still step 5: its sheet asks what to do before there's any work to start.)
    if (d.pending?.kind === 'inspection') return [5, 'Read what the inspector found, then choose.'];
    if (['inspection', 'closing', 'plan'].includes(d.phase)) return [6, 'Tap Start the work, below.'];
    if (d.phase === 'reno') return [6, 'Keep going runs the weeks.'];
    if (d.phase === 'ready') return [7, `List it at the agent's ${$(S.agentRange(G, d).mid)}.`];
    // A buyer's offer, on its card: what near your price means, to the $500.
    if (d.pending?.kind === 'offer' && d.sale) return [7, `Near your price means within about 3% (${$(nearPrice(d.sale.price))} or more): accept. Under that, counter.`];
    if (d.phase === 'listed') return [7, 'Take an offer near your price.'];
    // Under contract: what comes next (a cash buyer's lender has no appraiser).
    if (d.phase === 'contract') return [7, `Keep going: their inspection, ${d.contract?.type === 'cash' ? '' : 'the appraisal, '}then closing.`];
    return null;
  }
  if (ui.screen === 'town') {
    // A hot house just lost to another buyer's sealed offer: say so, and send them on to another.
    const lost = G.passed[0];
    if (G.coach === 'sales' && lost?.w === G.week && /^Went to another buyer/.test(lost.text)) return [2, 'That one went to another buyer. Open another house.'];
    // A hot listing goes to the best of several sealed offers, usually over asking: a first flip starts elsewhere.
    return G.coach === 'sales' ? [2, `Open a house you can afford${G.listings.some(x => x.kind === 'hot') ? ' that isn\'t Hot' : ''}.`] : [1, 'Read a neighborhood\'s sales, under the houses.'];
  }
  const l = ['listing', 'plan'].includes(ui.screen) && G.listings.find(x => x.id === ui.listing);
  if (!l) return null;
  // The plan screen's one button fills in the plan that pays best (the Pays best tile in each room, Repair on anything
  // Failing), to look over.
  if (!planned(l)) return [3, ui.screen === 'plan' ? 'Tap Plan it the way that pays best, then look it over.' : 'Tap Plan the work, then Plan it the way that pays best.'];
  const h = l.house, line = ruleLine(S.projections(G, h, h.levels, l.draft.plan, l.draft.contractor, l.asking, S.payWith(G, l.asking)));
  // The game's own words for it are the 70% rule (the plan and the offer sheet say it). An ordinary listing whose rule
  // comes out over its asking price isn't offered more than it asks.
  const over = l.kind !== 'hot' && line >= l.asking;
  // A hot one whose rule is under asking won't be won at the rule: it goes to the best sealed offer, usually over asking.
  if (l.kind === 'hot' && line < l.asking) return [4, `Hot: it goes to the best sealed offer, usually over asking. The 70% rule says ${$(line)}, so try a house that isn't Hot.`];
  // Turned down (and the asking still over what was offered): go up or go elsewhere. An amount already turned down,
  // or less, isn't the next step; more is, as long as the plan still makes money there.
  const no = l.offered?.status === 'rejected' && l.offered.amount < l.asking ? l.offered.amount : null;
  if (no != null) {
    if (offer && offer.amount > no && offer.amount <= l.asking) {
      const at = S.projections(G, h, h.levels, l.draft.plan, l.draft.contractor, offer.amount, offer.financing || S.payWith(G, offer.amount));
      return at.profit < 0 ? [4, 'At this price the plan loses money. Try another house.'] : [5, 'Pick an inspection, then send it.'];
    }
    return [4, 'Turned down. Go up, or try another house: every lowball makes the seller firmer.'];
  }
  if (offer && offer.amount <= (over ? l.asking : line)) return [5, 'Pick an inspection, then send it.'];
  if (over) return [4, `Offer under asking: the 70% rule allows ${$(line)}.`];
  return [4, `Offer ${$(line)} or less: the 70% rule.`];
}
// The line itself: at the top of the screen with a way to dismiss it, or on the offer sheet (sheet), under its heading.
export function coach(G, ui, offer = null) {
  if (G?.coach === 'offer' && !G.flips.length && !G.deal && ['town', 'listing'].includes(ui.screen) && !offer) {
    return `<div class="coach"><p>First flip? Get it step by step.</p><button class="btn" data-act="coach-on">Show me</button><button class="x" data-act="coach-off" aria-label="No thanks">×</button></div>`;
  }
  const step = coachStep(G, ui, offer);
  return !step ? '' : `<div class="coach"><p><b>${step[0]} of ${STEPS}</b> ${step[1]}</p>${offer ? '' : '<button class="x" data-act="coach-off" aria-label="Stop the steps">×</button>'}</div>`;
}

// ---------- Title ----------
// What Past runs keeps of the run being played when it ends: 'Past runs keeps it, with its record and its 3 ledgers,
// until 5 newer runs have ended.'
const keptLine = G => { const n = S.flipsSoFar(G).length; return `Past runs keeps it, with its record${n ? ` and its ${plural(n, 'ledger')}` : ''}, until ${S.RECORDS} newer runs have ended.`; };
// Whether starting another run ends one worth keeping (a run with nothing done yet is just replaced).
export const hasRun = G => !!G && !G.over && !!(G.flips.length || G.deal || S.rentalsOf(G).length);
// The mode a past run's town is played again in: its own, or for a run from before modes, Hard (its numbers).
const modeFor = r => (MODE_IDS.includes(r.mode) ? r.mode : OLD_MODE);
// Each line in Past runs opens that run: its kept record (records, sim.js archiveRun) where there is one, with a way to
// play its town again; the run being played (a run that made $1M and kept going) opens its own record. A town someone
// shared (ui.shared, from a link) is offered at the top.
export function title(G, ui, runs, records = []) {
  const demo = { id: 5, style: 'bungalow', stories: 1, address: '23 Coal Row', colors: { siding: '#9fb3a6', trim: '#f4efe4', roof: '#5b5550', door: '#7a3b2e', bold: '#1f3a5f', tree: 1 } };
  const lv = n => Object.fromEntries(AREA_IDS.map(a => [a, n]));
  const live = G && !G.over, best = S.bestRun(runs);
  return [['title', `<div class="title">
    <h1>As-Is</h1>
    <p class="tagline">Buy it, fix it, sell it, and see what's left.</p>
    ${ui.shared ? `<div class="confirm shared"><p>A town someone shared, in ${MODES[ui.shared.mode].name}: you start with the same houses for sale and the same recent sales they did.</p>${hasRun(G) ? `<p class="small">Your run in progress ends here. ${keptLine(G)}</p>` : ''}
      <div class="actions"><button class="btn" data-act="shared-no">Not now</button><button class="btn primary" data-act="replay" data-town="${ui.shared.town}" data-mode="${ui.shared.mode}" data-sure="1">Play this town</button></div></div>` : ''}
    ${slider(exterior(demo, lv(1), { label: 'A rundown bungalow' }), exterior(demo, lv(4), { label: 'The same bungalow, fixed up', phase: 'listed' }), 'Before', 'After', 38)}
    <p class="lede">You start with cash and a hard-money lender who returns your calls. Find houses in ${TOWN} that are priced right, fix what the neighborhood will pay for, and sell before the carrying costs eat you. Get to ${$(GOAL)}. Fall under ${$(BROKE_BELOW)} with nothing to sell, or go a year with nothing for sale you can finance, and you're out.</p>
    ${ui.unreadable && !G ? `<p class="small muted notice">Your saved run couldn't be opened.${ui.unreadable.kept ? ' It\'s kept in this browser in case a later version can read it, and Copy the saved run, below, makes a code of it.' : ''}</p>` : ''}
    ${ui.noStore ? `<p class="small muted notice">${ui.noStore}</p>` : ''}
    <div class="stack">
      ${live ? `<button class="btn primary" data-act="continue">Continue: ${$(G.cash)}, ${when(G.week)}</button>` : ''}
      ${ui.confirmNew ? `<div class="confirm"><p>Start over? This run ends here. ${keptLine(G)}</p><div class="actions"><button class="btn" data-act="keep-run">Keep playing</button><button class="btn primary" data-act="new">Start over</button></div></div>`
        : `<button class="btn ${live ? '' : 'primary'}" data-act="new">${live ? 'Start over' : 'Start a run'}</button>`}
      ${G?.over ? '<button class="btn ghost" data-act="go" data-to="record">Your last run\'s record</button>' : ''}
      <button class="btn ghost" data-act="go" data-to="help">How it works</button>
    </div>
    ${carry(G, ui)}
    ${runs.length ? `<h3>Past runs</h3>${best ? `<p class="best"><b>Best:</b> ${$(GOAL, { short: true })} in ${(best.weeks / 52).toFixed(1)} years, ${plural(best.flips, 'flip')}${MODES[best.mode] ? `, ${MODES[best.mode].name}` : ''}</p>` : ''}
      <ul class="runs">${runs.slice(0, 8).map(r => {
        const now = live && r.seed === G.seed, line = runLine(r, now);
        return `<li class="opens"><button ${now ? 'data-act="go" data-to="record"' : `data-act="past" data-seed="${r.seed}"`}><span>${line}</span>${NEXT}</button></li>`;
      }).join('')}</ul>` : ''}
  </div>`]];
}

// Copy a run to another device, as a code, and open one copied from another (sim.js runCode). ui.carry, while opening
// one: the code pasted (text), what was wrong with it (error), and the run it holds once read (next), to ask before it
// replaces a run in progress. ui.codeShown: the code, to copy by hand when the clipboard won't take it. A saved run
// that couldn't be opened can be copied too, for a version that can read it.
export const runSummary = R => `${MODES[R.mode] ? `${MODES[R.mode].name} · ` : ''}${$(R.cash)} in cash, ${when(R.week)} · ${plural(R.flips.length, 'flip')}${R.over ? ' · ended' : R.won ? ` · made ${$(GOAL, { short: true })}` : ''}`;
function carry(G, ui) {
  const c = ui.carry, kept = !G && ui.unreadable?.kept;
  if (c?.next) {
    const same = G && G.seed === c.next.seed;
    return `<div class="confirm carry"><p>Open this run? ${runSummary(c.next)}.</p>
      ${same ? `<p class="small">It's the run in this browser, as the copy has it: it replaces the one here (${runSummary(G)}).</p>` : hasRun(G) ? `<p class="small">Your run in progress ends here. ${keptLine(G)}</p>` : ''}
      <div class="actions"><button class="btn" data-act="carry-cancel">Cancel</button><button class="btn primary" data-act="carry-open">Open it</button></div></div>`;
  }
  if (c) {
    return `<div class="confirm carry"><label class="field"><span>Paste the code from Copy this run on the other device</span>
      <textarea data-input="code" rows="4" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="The run's code">${esc(c.text || '')}</textarea></label>
      ${c.error ? `<p class="warn small">${esc(c.error)}</p>` : ''}
      <div class="actions"><button class="btn" data-act="carry-cancel">Cancel</button><button class="btn primary" data-act="carry-read">Open it</button></div></div>`;
  }
  return `<div class="carry-btns">${G || kept ? `<button class="btn ghost" data-act="copy-run">${G ? 'Copy this run' : 'Copy the saved run'}</button>` : ''}<button class="btn ghost" data-act="open-run">Open a run</button></div>
    ${ui.codeShown ? `<label class="field code-shown"><span>The clipboard wasn't available: copy the code from here</span><textarea readonly data-input="shown" rows="4" aria-label="This run's code">${esc(ui.codeShown)}</textarea></label>` : ''}`;
}

// How hard a new run is: three plain choices on one screen, each starting the run. Easier is marked as the place to
// start for anyone with no past runs.
export function modes(G, ui, runs) {
  const fresh = !runs.length;
  return [['modes', `<div class="page modes">
    <button class="back" data-act="title">${ICON.back}<span>Back</span></button>
    <h2>How hard?</h2>
    <div class="pick">${MODE_IDS.map(id => {
      const m = MODES[id];
      return `<button data-act="start-run" data-mode="${id}"><b>${m.name}${fresh && id === 'easy' ? ' <i class="tag new">Start here</i>' : ''}</b><span>${$(m.cash)} to start. ${m.line}</span></button>`;
    }).join('')}</div>
    <p class="small muted">Easier walks you through your first flip; the others offer to.</p>
  </div>`]];
}

// One past run. A run that made $1M and kept going says how far it went; one that stopped with a house says what it
// was worth, the house counted at the agent's number less what was owed. The run being played (live) is still going.
// A run with a mode says it first.
function runLine(r, live = false) {
  const line = runText(r, live);
  return MODES[r.mode] ? `${MODES[r.mode].name} · ${line}` : line;
}
function runText(r, live) {
  const short = n => $(n, { short: true }), yrs = w => (w / 52).toFixed(1), e = r.end;
  if (live && r.result === 'won') return `<b>Made ${short(GOAL)}</b> · ${plural(r.flips, 'flip')} · ${yrs(r.weeks)} yrs · still going`;
  const housed = e && Number.isFinite(e.worth) && e.worth !== e.cash;
  const ended = e?.result === 'broke' ? 'then went broke' : e?.result === 'priced-out' ? 'then got priced out' : housed ? `worth ${short(e.worth)}` : `ended with ${short(e ? e.cash : r.cash)}`;
  if (r.result === 'won') {
    return e && (e.flips > r.flips || e.weeks > r.weeks) ? `<b>Made ${short(GOAL)}</b> in ${yrs(r.weeks)} yrs, kept going: ${plural(e.flips, 'flip')}, ${ended}`
      : `<b>Made ${short(GOAL)}</b> · ${plural(r.flips, 'flip')} · ${yrs(r.weeks)} yrs · ended with ${short(r.cash)}`;
  }
  return `<b>${{ quit: 'Started over', 'priced-out': 'Priced out' }[r.result] || 'Went broke'}</b> · ${plural(r.flips, 'flip')} · ${yrs(r.weeks)} yrs · ${r.result === 'quit' && housed ? `worth ${short(e.worth)}` : `ended with ${short(r.cash)}`}`;
}

// What staging costs the house in front of you (your own, else an example at each end of the town's sizes).
function stagingFor(G) {
  const h = G?.deal?.house;
  const at = x => { const c = S.stagingCost(x); return `${$(c.upfront)} and ${$(c.weekly)} a week`; };
  return h ? `For ${esc(h.address)}, ${h.sqft.toLocaleString('en-US')} sq ft: ${at(h)}.` : `That's ${at({ sqft: 820 })} for an 820 sq ft cottage, ${at({ sqft: 3300 })} for a 3,300 sq ft house up the ridge.`;
}

export function help(G) {
  const rate = pctRate(hmRate(G?.market || newMarket()));
  return [['help', `<div class="page prose">
    <button class="back" data-act="back">${ICON.back}<span>Back</span></button>
    <h2>How it works</h2>
    <p><b>How hard.</b> You choose when you start a run: Easier (${$(MODES.easy.cash)} to start, sellers who come down more, fewer hidden problems, buyers who ask for less and pay back more of what you put in, and work that stays at the prices the run started with), As-Is, or Hard (firm sellers, more hidden problems, buyers who ask for more).</p>
    <p><b>Buy.</b> Every house is priced by its seller, not by what it's worth to you. Check the neighborhood's recent sales, plan the work, and see whether the numbers hold before you offer. Most deals don't. Waiting a month costs nothing but time.</p>
    <p><b>The market.</b> It moves in stretches of one to three years, each with a headline when it turns: steady, a boom (prices climb fast, more hot listings and bidding wars), cooling (prices slip, more motivated sellers and price cuts) and now and then a bust. Mortgage rates move buyers, and the hard-money rate moves with them.</p>
    <p><b>Offer.</b> Cash or hard money (85% of the price at ${rate} today and 1.5 points for a year, plus most of the work if the house will be worth it). Waiving the inspection makes your offer stronger and leaves you blind. A general inspection finds some of what's hiding; the full one finds more.</p>
    <p><b>Plan.</b> Each part of the house gets a tier. Buyers in each neighborhood expect a certain finish: fall short and they pay a lot less, overshoot and they barely pay more (in Easier, about ${Math.round(MODES.easy.ease.back * 100)} cents on the dollar). Tap a part of the house to see what each choice is worth after its cost. Failing systems hardly move the price, but a buyer's inspector will find them.</p>
    <p><b>Build.</b> Cheap crews start sooner and cut corners. The top crew's updated and high-end finishes sell for more. Crews remember the work you've done together. Permits take weeks. Walls hide things. Every week you own the house costs interest, taxes, insurance and utilities. Winter (December to February) stops outside work about half the weeks, and December and January bring fewer buyers.</p>
    <p><b>Sell.</b> Price it near the comps. Buyers make offers, inspect, and ask for credits; appraisers can come in low; FHA lenders require repairs. If it won't sell, or you'd rather keep it, rent it out once a tenant can live in it: it runs on its own, rent in and repairs out each week, while you buy the next house, and once the year's lease is up you can sell it the usual way. Or sell it as-is to an investor at a discount.</p>
    <p><b>The ledger.</b> Every flip ends with where the money went and what to do differently. Some of them lose money. That's the game.</p>
    <h3 class="h">Words you'll see</h3>
    <dl class="words">
      <dt>Hard money</dt><dd>A short loan from a lender who lends on the house, not on you. Here: ${Math.round(HM.ltv * 100)}% of the price at ${rate} and ${+(HM.points * 100).toFixed(2)} points, plus most of the work if the house will be worth it, for one year. Each quarter past the year costs another point. The rate runs about ${+(HM.spread * 100).toFixed(1)} percentage points over mortgage rates and moves with them; a loan keeps the rate it started at.</dd>
      <dt>Points</dt><dd>A lender's fee, paid up front. One point is 1% of the loan.</dd>
      <dt>The 70% rule</dt><dd>Pay no more than 70% of what it will sell for fixed up, less the work. The other 30% covers buying, holding and selling it, the surprises, and your profit.</dd>
      <dt>Comps</dt><dd>Recent sales of similar houses in the neighborhood. The agent prices from them, and so do buyers and appraisers.</dd>
      <dt>FHA buyers</dt><dd>Buyers with a loan insured by the Federal Housing Administration and a small down payment. Their appraiser can require safety repairs before the loan closes, and on a house built before 1978, peeling paint scraped and repainted. A federal rule against quick flips keeps them from signing in the first 90 days after you buy a house.</dd>
      <dt>Appraisal</dt><dd>The buyer's lender's own estimate of what the house is worth. If it comes in under the price you agreed, the lender won't lend on the gap.</dd>
      <dt>Staging</dt><dd>Renting furniture so the house shows like a home, priced by its size: about $1.10 a square foot up front and 3 cents a square foot a week. ${stagingFor(G)} Buyers pay a little more and show up a little faster.</dd>
      <dt>Selling as-is</dt><dd>Selling to an investor without finishing or listing it. Fast and cheap to close, at the investor's price, which leaves room for their profit and for what an inspection would likely turn up.</dd>
    </dl>
    <p class="fine">The town, the streets and the people are made up. The numbers are a model, close enough to real life to teach the shape of it, and not advice.</p>
  </div>`]];
}

// ---------- Sheets ----------
// A sheet is drawn as named parts, like a screen: { key, label, cls, parts: [[name, html], ...] }. While the same
// sheet stays open (same key), the page keeps it and replaces only the parts that changed, so it doesn't jump back to
// the top or slide in again on every tap.
const sheet = (key, label, parts, cls = '') => ({ key, label: esc(label), cls, parts: parts.filter(Boolean) });
export const sheetHTML = s => (s ? s.parts.map(p => p[1]).join('') : '');
// Each decision gets its own sheet, so a new one slides in even when it's the same kind as the last.
const seen = new WeakMap();
let seq = 0;
const idOf = o => { if (!seen.has(o)) seen.set(o, ++seq); return seen.get(o); };
const closeX = '<button class="x" data-act="close" aria-label="Close">×</button>';

// ---------- Before / after ----------
export function slider(before, after, l = 'Now', r = 'After', p = 50, cls = '') {
  return `<div class="ba${cls ? ` ${cls}` : ''}" style="--p:${p}%" data-ba>
    <div class="ba-after">${after}</div>
    <div class="ba-before">${before}</div>
    <div class="ba-line"></div>
    <button class="ba-knob" role="slider" aria-label="Before and after" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}"><span></span></button>
    <span class="ba-tag left">${l}</span><span class="ba-tag right">${r}</span>
  </div>`;
}

// Outside or inside. tab and act are for a picture with its own choice (the ledger's), not the screen's.
function views(ui, extra = '', tab = ui.tab, act = 'data-act="tab"') {
  return `<div class="segs"><div class="seg" role="tablist">
    <button role="tab" ${act} data-tab="outside" aria-selected="${tab === 'outside'}">Outside</button>
    <button role="tab" ${act} data-tab="inside" aria-selected="${tab !== 'outside'}">Inside</button>
  </div>${extra}</div>`;
}

function houseArt(h, lv, ui, opts = {}) {
  return ui.tab === 'outside' ? exterior(h, lv, opts) : cutaway(h, lv, opts);
}

// ---------- Town ----------
export function town(G, ui) {
  const m = G.market;
  const d = G.deal;
  const out = [];
  const sn = seasonOf(m);
  // (Until the first sale, the market's own tile only: rates and prices since you started come once there's a sale.)
  const few = early(G);
  out.push(['market', `<div class="market${few ? ' one' : ''}">
    <div><small>Market</small><b>${sn.name}</b>${m.season ? `<span>since ${when(m.season.since)}</span>` : ''}</div>
    ${few ? '' : `<div><small>Mortgage rates</small><b>${m.rate.toFixed(2)}%</b></div>
    <div><small>Prices</small>${(() => {
      const pct = (m.index - 1) * 100, flat = Math.abs(pct) < 0.05;
      return `<b class="${flat ? 'muted' : pct > 0 ? 'up' : 'down'}">${flat ? '' : pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%</b><span>since you started</span>`;
    })()}</div>`}
  </div>${G.news[0] && G.week - G.news[0].w < 8 ? `<p class="news">${esc(G.news[0].text)}</p>` : ''}
  ${marketMore(G, ui)}`]);
  // Months in a row with nothing for sale within reach, from the third: a year of them ends the run.
  if (!d && G.dry >= 3 && !G.over) out.push(['dry', `<p class="news dry">Nothing for sale has been within your reach for ${G.dry} months: no seller would take a price you could finance. After ${S.DRY_MONTHS} months of that, the run is over.</p>`]);
  if (d) out.push(['owned', `<button class="owned" data-act="go" data-to="deal">You're working on <b>${esc(d.house.address)}</b>. One house on the go at a time: finish it before you buy another. <span>Go to it →</span></button>`]);
  if (S.rentalsOf(G).length) out.push(['rentals', rentals(G, ui)]);
  const list = G.listings.slice().sort((a, b) => a.asking - b.asking);
  // Until the first offer, a line on what to do first. Under the first card with a tag, what the tags mean.
  const first = !G.flips.length && !d && !S.rentalsOf(G).length && !G.passed.length && !G.listings.some(l => l.lowballs || l.counter);
  // Under the first card with a tag (or the first card), what 'to close' counts and what the tags mean.
  const tags = ['hot', 'new', 'cutnow', 'cut', 'stale'].filter(t => list.some(l => tagOf(G, l) === t));
  // Once a house has sold, the key is folded under one line: by then it's known.
  const key = [CLOSE_KEY, ...tags.map(t => TAGS[t])].join(' ');
  const legend = !G.flips.length ? `<p class="small muted tag-legend">${key}</p>`
    : `<details class="small muted tag-legend" data-details="key"${ui.open?.key ? ' open' : ''}><summary>What the tags and 'to close' mean</summary><p>${key}</p></details>`;
  const firstTagged = list.find(l => tagOf(G, l)) || list[0];
  // What it takes to close on each house, from the offer sheet's own numbers. With no house on the go, one whose
  // starting offer you can't close on with the lender's reserve left over is out of reach for now, and so is every one
  // when no seller would take a price you could finance (the run-ending rule's own check: see sim.js monthly), which the
  // line under Wait a month then says too. With a house on the go the cash is in it, so nothing is marked.
  const none = !d && !list.some(l => S.withinReach(G, l));
  const far = l => !d && (none || !S.closeTerms(G, l).ok);
  const later = S.rentalsOf(G).length ? 'Listings turn over every month, and your rentals run while you wait.' : null;
  // What the hard-money lender lends on for now, under the houses (a bigger one's card says it's cash only).
  const lender = S.lenderLine(G);
  out.push(['listings', `<h2 class="h">For sale <small>${plural(list.length, 'house')}</small></h2>
    ${first && !['on', 'sales', 'offer'].includes(G.coach) ? '<p class="first-run">Tap a house you can afford, plan the work, and see what you\'d make before you offer.</p>' : ''}
    <div class="cards">${list.map(l => card(G, l, far(l)) + (l === firstTagged ? legend : '')).join('')}</div>
    <div class="wait">${lender ? `<p class="lender-line">${lender}</p>` : ''}<button class="btn" data-act="wait"${d ? ' disabled' : ''}>Wait a month</button><p>${d ? 'Time moves with your house.'
      : none ? `Nothing here you can close on with ${$(G.cash)}. ${later || 'Listings turn over every month.'}`
        : later ? `Nothing worth buying? ${later}` : 'Nothing worth buying? Listings turn over every month, and waiting costs nothing but time.'}</p></div>
    ${G.passed.length ? `<details class="passed" data-details="passed"${ui.open?.passed ? ' open' : ''}><summary>Houses that got away</summary><ul>${G.passed.slice(0, 6).map(p => `<li><b>${esc(p.address)}</b> ${esc(p.text)}</li>`).join('')}</ul></details>` : ''}`]);
  out.push(['hoods', `<h2 class="h">Neighborhoods</h2><div class="hoods">${HOOD_IDS.map(id => {
    const hd = HOODS[id], open = ui.hood === id;
    return `<div class="hood${open ? ' open' : ''}">
      <button data-act="hood" data-id="${id}" aria-expanded="${open}"><b>${hd.name}</b><span>${hd.short}</span>${CHEVRON}<em>${$(Math.round(hd.ppsf * m.index))}/sq ft fixed up · ${nb(`tops out near ${$(round(hd.ceiling * m.index, 5000), { short: true })}`)}</em></button>
      ${open ? `<div class="hood-more"><p>${hd.blurb}</p>${comps(G, id)}</div>` : ''}
    </div>`;
  }).join('')}</div>`]);
  return out;
}

// Where the market has been, folded under the market card once a month has gone by: what the season means, prices and
// mortgage rates over the last two years, and the last twelve headlines. Only shown: it reads what the run keeps.
function marketMore(G, ui) {
  const m = G.market, sn = seasonOf(m);
  if (!G.week || !Array.isArray(m.history) || m.history.length < 2) return '';
  const news = G.news.length ? `<ul class="news-list">${G.news.map(n => `<li><span>${when(n.w)}</span>${esc(n.text)}</li>`).join('')}</ul>` : '<p class="small muted">No market news yet.</p>';
  return `<details class="market-more" data-details="market"${ui.open?.market ? ' open' : ''}><summary>Where the market has been</summary>
    <p class="small"><b>${sn.name}</b>${m.season ? ` since ${when(m.season.since)}` : ''}: ${sn.line}.</p>
    ${marketChart(G)}
    <h4>Market news</h4>${news}
  </details>`;
}

// Prices (against where they started, as the card says) and mortgage rates, a month apart over the last two years: two
// small charts on one time line, each with its own scale and its latest value at the end of its line. A panel's height
// stands for at least a set change (floor: 10 points of prices, a point of rates), so a wobble of a few hundredths of a
// point draws as one instead of filling the panel like a jump.
function marketChart(G) {
  const m = G.market, pts = m.history.filter(p => p.w >= G.week - 104);
  if (pts.length < 2) return '';
  const W = 340, x0 = pts[0].w, x1 = Math.max(x0 + 1, pts[pts.length - 1].w);
  const x = w => 6 + (W - 70) * (w - x0) / (x1 - x0);
  const panel = (top, label, vals, fmt, floor) => {
    const lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(hi - lo, floor), base = (hi + lo - span) / 2;
    const y = v => top + 34 - (30 * (v - base) / span + 2);
    const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(pts[i].w).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const ex = x(pts[pts.length - 1].w), ey = y(vals[vals.length - 1]);
    return `<text x="6" y="${top - 4}">${label}</text>
      <line x1="6" x2="${(W - 64).toFixed(1)}" y1="${top + 36}" y2="${top + 36}" class="ref"/>
      <path d="${d}" class="mkt-line"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="3" class="mkt-dot"/>
      <text x="${(ex + 8).toFixed(1)}" y="${(ey + 4).toFixed(1)}" class="val">${fmt(vals[vals.length - 1])}</text>`;
  };
  const pct = i => { const v = (i - 1) * 100; return Math.abs(v) < 0.05 ? '0.0%' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`; };
  const first = pts[0], last = pts[pts.length - 1];
  return `<svg class="chart mkt" viewBox="0 0 ${W} 132" role="img" aria-label="From ${when(first.w)} to ${when(last.w)}, prices went from ${pct(first.i)} to ${pct(last.i)} since you started, and mortgage rates from ${first.r.toFixed(2)}% to ${last.r.toFixed(2)}%">
    ${panel(18, 'Prices, since you started', pts.map(p => p.i), pct, 0.1)}
    ${panel(76, 'Mortgage rates', pts.map(p => p.r), r => `${r.toFixed(2)}%`, 1)}
    <text x="6" y="128">${when(first.w)}</text><text x="${(W - 64).toFixed(1)}" y="128" text-anchor="end">${when(last.w)}</text>
  </svg>`;
}

// A listing you've planned: at least one part of the house has a tier chosen.
const planned = l => !!l.draft && AREA_IDS.some(a => l.draft.plan[a]);
// A listing's tag, one at most. After a month turns, what changed is marked: a house new to the list this month, and a
// price cut this month with its amount ('Cut $6,000 this month'); an older cut is plain Reduced. (Listings change only
// when a month turns, every fourth week; a run's first month has nothing new.)
const thisMonth = (G, w) => w != null && G.week >= 4 && w === G.week - (G.week % 4);
const tagOf = (G, l) => (l.kind === 'hot' ? 'hot' : thisMonth(G, l.week) ? 'new' : l.cut && thisMonth(G, l.cut.week) ? 'cutnow' : l.reduced ? 'cut' : l.dom > 90 ? 'stale' : '');
const TAG_NAME = { hot: 'Hot', new: 'New', cut: 'Reduced', stale: 'Stale' };
const TAGS = {
  hot: 'Hot: several buyers, one sealed round, usually over asking.', new: 'New: on the list since the month turned.', cutnow: 'Cut: the seller lowered the price this month.',
  cut: 'Reduced: the seller cut the price in an earlier month.', stale: 'Stale: 90+ days on the market; the seller takes less.',
};
// This month's cut says its amount ('Cut $6,000') and the key under the cards says it's this month, so the tag stays
// beside the price on a phone ('Cut $6,000 this month' took a line of its own).
const tagHTML = (G, l) => {
  const t = tagOf(G, l);
  return !t ? '' : `<span class="tag ${t === 'cutnow' ? 'cut' : t}">${t === 'cutnow' ? `Cut ${$(l.cut.amount)}` : TAG_NAME[t]}</span>`;
};
const HOT = 'Several buyers, one sealed round. Asking rarely wins.';
const NEXT = '<svg class="next" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// What a house takes to close, on its card in one short line ('About $24,500 to close', or 'Out of reach: $24,500 to
// close'), so it reads against the cash in the top bar: the cash at closing at the offer sheet's starting offer with
// hard money and the inspection waived, and the reserve the lender wants left after it. The key says so once.
const CLOSE_KEY = 'To close: the cash it takes with hard money, the lender\'s reserve included.';
// far: out of reach for now (town says when); the card dims a little and says so, and still opens.
function card(G, l, far = false) {
  const h = l.house, hd = HOODS[h.hood];
  const tag = tagHTML(G, l);
  // To the $500, never under what it takes when it's out of reach, nor over your cash when it isn't (with no house on
  // the go), so the number agrees with the words beside the cash in the top bar.
  const t = S.closeTerms(G, l), raw = t.need + t.reserve, cash = t.financing === 'cash';
  const need = $(far ? Math.ceil(raw / 500) * 500 : G.deal ? round(raw, 500) : Math.min(round(raw, 500), Math.floor(G.cash / 500) * 500));
  return `<button class="card${far ? ' far' : ''}" data-act="listing" data-id="${l.id}">
    <div class="thumb">${exterior(h, h.levels, { label: h.address, fill: true })}</div>
    <div class="card-body">
      <div class="price">${$(l.asking)} ${tag}</div>
      <div class="addr">${esc(h.address)} <span>${hd.name}</span></div>
      <div class="meta">${facts(h)}</div>
      <div class="meta">${plural(l.dom, 'day')} on market · <i>${esc(l.offered ? offeredLine(l, true) : l.remark)}</i></div>
      ${planned(l) ? planLine(G, l) : ''}
      <div class="meta close">${far ? `<b>Out of reach:</b> ${need} to close${cash ? ', cash only' : ''}` : cash ? `<b>Cash only:</b> about ${need} to close` : `About ${need} to close`}</div>
    </div>
  </button>`;
}

// The last offer you made on a listing and what came of it, on its card (in the remark's place), its page and the
// offer sheet: 'You offered $74,000 (70% of asking) in Mar 2027. Turned down.' A seller who turns down offer after
// offer is getting firmer, so the line says how many. A counter says whether it still stands. short: the card's,
// without the share of asking and the month ('You offered $74,000. Turned down.', 'Countered at $84,000; you walked
// away.'), so the card stays quick to scan.
const NTH = ['', '', 'again', 'a third time', 'a fourth time'];
function offeredLine(l, short = false) {
  const o = l.offered;
  if (!o) return '';
  const n = l.lowballs || 1;
  const what = o.status === 'countered'
    ? (short ? `Countered at ${$(o.counter)}${l.counter ? (l.counter.over ? ', cash only.' : '.') : o.walked ? '; you walked away.' : ', since lapsed.'}`
      : `The seller countered at ${$(o.counter)}${l.counter ? (l.counter.over ? `: over your lender's ${$(l.counter.over)} limit, so cash only.` : '.') : o.walked ? ', and you walked away.' : ', which lapsed when the month turned.'}`)
    : `Turned down${n > 1 ? ` ${NTH[n] || `for the ${n}th time`}` : ''}.`;
  return `You offered ${$(o.amount)}${short ? '' : ` (${o.pct}% of asking) in ${when(o.week)}`}. ${what}`;
}

// What the plan costs and what it would make at the asking price, worded and coloured as the offer sheet does it:
// 'Your plan: $28,000 of work · makes about $45,000 at asking' (on the card and the listing's bar), or with the work
// as 'Work $28,000' (on the plan's own bar, where it's all plan).
function planWords(G, l, work = c => `Your plan: ${$(c)} of work`) {
  const h = l.house, p = S.projections(G, h, h.levels, l.draft.plan, l.draft.contractor, l.asking, S.payWith(G, l.asking)), o = outlook(p, l.asking);
  // A figure that rounds to nothing is 'about breaks even', not 'makes about $0'.
  if (!round(p.profit, 1000)) return `${work(p.cost)} · <b class="thin">about breaks even</b> at asking`;
  return `${work(p.cost)} · <b class="${{ good: 'up', thin: 'thin', loss: 'down' }[o]}">${p.profit < 0 ? 'loses' : 'makes'} about ${$(round(Math.abs(p.profit), 1000))}</b> at asking${o === 'thin' ? `, ${overRule(p, l.asking)}` : ''}`;
}
const planLine = (G, l) => `<div class="meta draft">${planWords(G, l)}</div>`;
// The bar pinned to the foot of the screen on a listing and a plan, like the week clock on the job: one line on what the
// plan comes to, and the buttons that move it on.
const actBar = (line, buttons) => `<div class="act"><p class="act-line">${line}</p><div class="actions">${buttons}</div></div>`;
const ONE_HOUSE = 'One house on the go at a time: finish yours first.';

// Your rentals, one line each: what it rents for and clears a month after its costs (repairs at what they average), what
// it has cleared so far, and Sell it once the first year's lease is up (asked twice, like renting). Past three, the rest
// fold under them, so the houses for sale stay near the top.
function rentals(G, ui) {
  const list = S.rentalsOf(G), d = G.deal;
  const row = r => {
    const m = S.rentalMonth(r), net = round(m.net, 10), sofar = round(r.ledger.rent - r.ledger.rentCosts, 10);
    const empty = G.week < m.emptyUntil ? ` Empty until ${day(m.emptyUntil)}.` : '';
    const clears = !net ? `Rents for ${$(m.rent)} a month and about breaks even.` : `Rents for ${$(m.rent)} and ${net > 0 ? `clears about <b class="up">${$(net)}</b>` : `loses about <b class="down">${$(-net)}</b>`} a month.`;
    const up = S.leaseUp(r), asked = ui.confirmSell === r.listingId;
    const btn = d ? '' : up ? `<button class="btn${asked ? ' primary' : ''}" data-act="sell-rental" data-id="${r.listingId}">${asked ? 'Yes: sell it' : 'Sell it'}</button>` : '';
    const when = up ? (d ? 'Lease up: you can sell it once your house on the go is done.' : asked ? 'The tenant moves out and it comes back to you to list.' : '') : `You can sell it once the lease is up, ${fullDay(S.leaseUpWeek(G, r))}.`;
    return `<li><div><b>${esc(r.house.address)}</b> <span>${HOODS[r.house.hood].name}</span>
      <p>${clears} So far ${sofar < 0 ? '−' : '+'}${$(Math.abs(sofar))}.${empty}${when ? ` <span class="muted">${when}</span>` : ''}</p></div>${btn}</li>`;
  };
  const more = list.slice(3);
  // What a rental clears is said once, above them, so each line stays short on a phone and the houses for sale stay
  // near the top.
  return `<h2 class="h">Your rentals <small>${plural(list.length, 'house')}</small></h2><p class="small muted rent-note">What each clears is after the mortgage, tax, insurance, upkeep and repairs.</p><ul class="rentals">${list.slice(0, 3).map(row).join('')}</ul>
    ${more.length ? `<details class="more-rentals" data-details="rentals"${ui.open?.rentals || more.some(r => ui.confirmSell === r.listingId) ? ' open' : ''}><summary>${plural(more.length, 'more rental')}</summary><ul class="rentals">${more.map(row).join('')}</ul></details>` : ''}`;
}

function comps(G, hid) {
  const list = G.comps[hid] || [];
  return `<table class="comps"><caption>Recent sales</caption><thead><tr><th>House</th><th>Shape</th><th>Sold</th><th>$/sq ft</th></tr></thead><tbody>${list.map(c => `<tr>
    <td>${esc(c.address)}<small>${nb(`${c.beds} bd`)} · ${nb(`${c.sqft.toLocaleString()} sq ft`)} · ${nb(plural(c.days, 'day'))}</small></td>
    <td><span class="lv l${Math.round(Math.min(5, c.avg))}">${c.cond}</span></td><td>${$(c.price, { short: true })}</td><td>${$(c.price / c.sqft)}</td>
  </tr>`).join('')}</tbody></table>`;
}

// ---------- A listing ----------
const gone = () => [['gone', '<div class="page"><p>That house is gone.</p><button class="btn" data-act="go" data-to="town">Back to the listings</button></div>']];
export function listing(G, ui) {
  const l = G.listings.find(x => x.id === ui.listing);
  if (!l) return gone();
  const h = l.house, hd = HOODS[h.hood];
  const sel = null;
  const out = [];
  out.push(['top', `<div class="page"><button class="back" data-act="go" data-to="town">${ICON.back}<span>All listings</span></button>
    <div class="headline"><h2>${esc(h.address)}</h2><p>${hd.name} · ${facts(h)}</p></div></div>`]);
  out.push(['art', `<div class="art-wrap">${views(ui)}${houseArt(h, h.levels, ui, { tappable: true, furnish: 'old', selected: sel })}
    <p class="caption">Tap any part of the house to see what shape it's in and choose what you'd do about it.</p></div>`]);
  const ppsf = l.asking / h.sqft;
  const draft = planned(l) ? l.draft : null;
  let numbers = '<p class="muted">Plan the work to see what it could sell for and what you\'d make.</p>';
  if (draft) {
    const p = S.projections(G, h, h.levels, draft.plan, draft.contractor, l.asking, S.payWith(G, l.asking));
    numbers = projBox(p, l.asking, 'at the asking price');
  }
  out.push(['facts', `<div class="page">
    <div class="ask"><div><small>Asking</small><b>${$(l.asking)}</b><span>${$(ppsf)}/sq ft · ${plural(l.dom, 'day')} on market</span></div>${tagHTML(G, l)}</div>
    ${l.kind === 'hot' ? `<p class="small hot-note">${HOT}</p>` : ''}
    <blockquote>${esc(l.remark)}</blockquote>
    ${l.offered ? `<p class="small offered">${offeredLine(l)}</p>` : ''}
    ${h.features.length ? `<ul class="feats">${h.features.map(([t, v]) => `<li class="${v > 0 ? 'up' : 'down'}">${esc(t)}</li>`).join('')}</ul>` : ''}
    <h3 class="h">What you can see${draft ? ' <small>and your plan</small>' : ''}</h3>
    ${condition(h, h.levels, draft ? levelsAfter(h.levels, draft.plan) : null)}
    <p class="muted small">What you can't see stays hidden until an inspection, the demo crew, or the buyer's inspector finds it.</p>
    <h3 class="h">${hd.name}</h3>
    <p class="small">${hd.blurb} Buyers here expect <b>${expectText(h.hood)}</b>.</p>
    ${comps(G, h.hood)}
    <h3 class="h">The numbers</h3>${numbers}
    ${l.counter && l.counter.amount <= l.asking && !l.offered ? `<p class="countered">The seller countered at <b>${$(l.counter.amount)}</b>${l.counter.over ? `: over your lender's ${$(l.counter.over)} limit, so cash only` : ''}.</p>` : ''}
  </div>`]);
  out.push(['act', actBar(G.deal ? ONE_HOUSE : draft ? planWords(G, l) : 'Plan the work to see what you\'d make.',
    `<button class="btn" data-act="plan">${draft ? 'Change the plan' : 'Plan the work'}</button><button class="btn primary" data-act="offer"${G.deal ? ' disabled' : ''}>Make an offer</button>`)]);
  return out;
}

export function expectText(hid) {
  const e = HOODS[hid].expect;
  return e <= 3.1 ? 'clean' : e < 3.8 ? 'clean to updated' : e < 4.3 ? 'updated' : 'updated to high-end';
}

// What going past what buyers expect gets you: hardly anything, or in Easier, part of its cost back (data.js ease.back).
const over = h => (h.ease?.back ? `above it you get back about ${Math.round(h.ease.back * 100)} cents on the dollar` : 'above it they barely pay more');

function condition(h, lv, after) {
  return `<div class="cond">${GROUPS.map(([g, list]) => `<div class="cond-g"><h4>${g}</h4>${list.map(a => `<button class="cond-row" data-act="area" data-area="${a}">
    <span>${AREAS[a].name}</span>${chip(a, lv[a])}${after && after[a] !== lv[a] ? `<span class="to">→</span>${chip(a, after[a])}` : ''}
  </button>`).join('')}</div>`).join('')}</div>`;
}

// What a plan costs and makes. The costs besides the price and the work are split into parts that add up: buying
// and the loan, holding it (a week's cost times the weeks), selling, and credits for failing systems left alone.
function projBox(p, price, label) {
  const week = Math.round(p.perWeek);
  return `<div class="proj">
    <div><small>Work</small><b>${$(p.cost)}</b><span>about ${plural(p.weeks, 'week')}</span></div>
    <div><small>Could sell for</small><b>${$(p.lo, { short: true })}–${$(p.hi, { short: true })}</b><span>the agent's range</span></div>
  </div>
  <div class="terms costs">
    <div><span>Buying and the loan<small>closing costs and points</small></span><b>${$(p.buyCost)}</b></div>
    <div><span>Holding it<small>about ${$(week)} a week × ${plural(p.holdWeeks, 'week')}${p.fhaWait ? `, with the ${S.FHA_WAIT} days before FHA buyers can sign` : ''}</small></span><b>${$(week * p.holdWeeks)}</b></div>
    <div><span>Selling it<small>commission and closing costs, ${Math.round((COMMISSION + SELL_CLOSING) * 100)}%</small></span><b>${$(p.sellCost)}</b></div>
    ${Math.round(p.credits) ? `<div><span>Buyer credits<small>for failing systems left alone</small></span><b>${$(p.credits)}</b></div>` : ''}
  </div>
  <div class="proj"><div class="wide ${{ good: 'up', thin: 'thin', loss: 'down' }[outlook(p, price)]}"><small>${p.profit < 0 ? 'You\'d lose' : 'You\'d make'}</small><b>${$(round(Math.abs(p.profit), 1000))}</b><span>${label}${outlook(p, price) === 'thin' ? `, ${overRule(p, price)}` : ''}</span></div></div>
  ${asideLine(p.profit, p)}
  <p class="small muted">${RULE70} For this plan that's <b>${$(ruleLine(p))}</b>. A long delay or a soft market isn't in these numbers.</p>`;
}

// Under 'You'd make', what it already takes off for what usually goes wrong, and what it comes to if nothing does: a
// typical surprise (sim.js setAside: the game's odds of hidden problems for a house like this, and 3% of the work for
// theft, fines and price rises) and what buyers usually haggle off. 'That counts about $7,000 for surprises and $8,000
// for haggling at the sale. If nothing goes wrong: about $43,000.'
function asideLine(profit, p) {
  if (!(p.aside > 0)) return '';
  const best = round(profit + p.aside + p.haggle, 1000), set = Math.max(500, round(p.aside, 500)), off = round(p.haggle, 500);
  return `<p class="small set-aside">That counts about <b>${$(set)}</b> for surprises and <b>${$(off)}</b> for haggling at the sale. If nothing goes wrong: ${!best ? 'about break even' : best > 0 ? `about ${$(best)}` : `a loss of about ${$(-best)}`}.</p>`;
}

// ---------- Planning ----------
// What the plan screen and an area's sheet work on: a listing's plan, or your own house's. Drawing never changes the
// game: a listing with no plan gets an empty one that isn't kept until a choice is made (app.js keeps it then).
export function planTarget(G, ui) {
  if (ui.listing) {
    const l = G.listings.find(x => x.id === ui.listing);
    if (!l) return null;
    const draft = l.draft || { plan: Object.fromEntries(AREA_IDS.map(a => [a, 0])), contractor: 'gc' };
    return { draft: true, house: l.house, levels: l.house.levels, plan: draft.plan, contractor: draft.contractor, price: l.asking, financing: S.payWith(G, l.asking), obj: draft, listing: l };
  }
  const d = G.deal;
  if (!d) return null;
  return { draft: false, house: d.house, levels: d.levels, plan: d.plan, contractor: d.contractor, price: d.price, financing: d.financing, obj: d, deal: d };
}

const quickPlan = G => G.mode === 'easy' || G.mode === 'standard' || guided(G);
export function plan(G, ui) {
  const t = planTarget(G, ui);
  if (!t) return gone();
  const { house: h, levels, plan: pl } = t;
  const after = levelsAfter(levels, pl);
  const shown = ui.view === 'now' ? levels : after;
  const out = [];
  out.push(['top', `<div class="page">${t.draft ? `<button class="back" data-act="listing" data-id="${t.listing.id}">${ICON.back}<span>${esc(h.address)}</span></button>` : ''}
    <div class="headline"><h2>${t.draft ? 'Plan the work' : `Plan the work at ${esc(h.address)}`}</h2>${t.draft ? '' : `<p class="phase"><span>Bought</span>Owned ${plural(G.week - (t.deal.ownedWeek ?? G.week), 'week')} · bought for ${$(t.deal.price)}</p>`}<p>${t.draft ? 'A plan before you buy is only an estimate, but it\'s the only way to know what to offer.' : `You own it. The clock is running: ${$(S.weeklyBurn(G))} a week to hold it${t.deal.loan && AREA_IDS.some(a => pl[a]) ? ', more once the lender is paying for the work' : ''}.`}</p></div></div>`]);
  const issues = t.deal ? issueList(t.deal) : [];
  out.push(['art', `<div class="art-wrap">${views(ui, `<div class="seg small" role="tablist"><button role="tab" data-act="view" data-v="now" aria-selected="${ui.view === 'now'}">Now</button><button role="tab" data-act="view" data-v="after" aria-selected="${ui.view !== 'now'}">After</button></div>`)}
    ${houseArt(h, shown, ui, { tappable: true, furnish: ui.view === 'now' ? 'old' : 'staged', issues })}
    <p class="caption">Tap a room, the roof or anything in the basement to choose what to do with it.</p></div>`]);
  const hd = HOODS[h.hood];
  // In Easier and As-Is, and during the guided first flip in Hard, one button fills in the plan that pays best
  // (sim.js advisedPlan), every tile still yours to change. Hard is where planning is the skill.
  const quick = quickPlan(G);
  out.push(['list', `<div class="page">
    <p class="small">${hd.name} buyers expect <b>${expectText(h.hood)}</b>. Below that they pay a lot less; ${over(h)}.</p>
    ${quick ? `<div class="quick-plan"><button class="btn" data-act="plan-expected">Plan it the way that pays best</button><p class="small muted">Each room to the choice that leaves you the most after its cost, and Repair on anything failing${t.deal && AREA_IDS.some(a => needsFor(t.deal, a)) ? ', and what the problems found need' : ''}. Every tile stays yours to change.</p></div>` : ''}
    ${GROUPS.map(([g, list]) => `<h3 class="h">${g}</h3><div class="rows">${list.map(a => planRow(t, a)).join('')}</div>`).join('')}
    <h3 class="h">Who does the work</h3>
    ${crews(G, ui, t)}
  </div>`]);
  const p = S.projections(G, h, levels, pl, t.contractor, t.price, t.financing);
  const empty = !AREA_IDS.some(a => pl[a]);
  // On your house until the first sale, selling it as-is is folded under the numbers (the bar has Start the work).
  const fold = !t.draft && early(G);
  out.push(['sum', `<div class="page">${t.draft ? (empty ? '<p class="muted">Choose what to do with at least one part of the house to see what it could sell for and what you\'d make.</p>' : projBox(p, t.price, 'at the asking price')) : dealProj(G, t.deal, p)}
    ${fold ? `<details class="alt" data-details="asis-plan"${ui.open?.['asis-plan'] ? ' open' : ''}><summary>Or sell it as-is</summary><p>An investor buys it as it stands: fast and cheap to close, at a discount.</p><button class="btn" data-act="asis">Get an investor's offer</button></details>` : ''}</div>`]);
  if (t.draft) {
    out.push(['act', actBar(G.deal ? ONE_HOUSE : empty ? 'Nothing planned yet.' : planWords(G, t.listing, c => `Work ${$(c)}`),
      `<button class="btn" data-act="listing" data-id="${t.listing.id}">Done</button><button class="btn primary" data-act="offer"${G.deal ? ' disabled' : ''}>Make an offer</button>`)]);
  } else {
    const n = S.ownedNet(G, p);
    out.push(['act', actBar(`Work ${$(p.cost)} · ${!round(n, 1000) ? '<b class="thin">about breaks even</b>' : `<b class="${n < 0 ? 'down' : 'up'}">you'd ${n < 0 ? 'lose' : 'make'} about ${$(round(Math.abs(n), 1000))}</b>`}`,
      `${fold ? '' : '<button class="btn ghost" data-act="asis">Sell it as-is</button>'}<button class="btn primary" data-act="start">${p.cost ? 'Start the work' : 'Skip the work and list it'}</button>`)]);
  }
  return out;
}

// The crews, a card each. Until the first sale, the one chosen (the licensed contractor, unless you've changed it),
// with the others folded under 'Change crew'.
function crews(G, ui, t) {
  const { house: h, levels, plan: pl } = t;
  const card = id => {
    const c = CONTRACTORS[id];
    // How long this plan takes with this crew, start to finish (a faster crew isn't always done sooner: it starts later).
    const start = S.crewStart(G, id), wk = estimateWeeks(h, levels, pl, id, start);
    return `<button class="crew${t.contractor === id ? ' on' : ''}" data-act="crew" data-c="${id}" aria-pressed="${t.contractor === id}">
      <b>${c.name}</b><span>${c.short}</span><p>${c.blurb}</p>
      <em>${crewPrice(h, levels, pl, id)} · starts in ${plural(start, 'week')}${wk ? ` · about ${plural(wk, 'week')} with this plan` : ''}</em>
      ${crewMemo(G, id)}
    </button>`;
  };
  const ids = Object.keys(CONTRACTORS);
  if (!early(G)) return `<div class="crews">${ids.map(card).join('')}</div>`;
  return `<div class="crews">${card(t.contractor)}</div>
    <details class="fold crews-more" data-details="crews"${ui.open?.crews ? ' open' : ''}><summary>Change crew</summary><div class="crews">${ids.filter(id => id !== t.contractor).map(card).join('')}</div></details>`;
}

// What a crew charges against standard prices, on its card. A crew that subs out permitted work at licensed rates
// (Dale) is cheaper only on the rest, so with a plan it says what that comes to on this plan, from what the plan costs
// with it and with the licensed contractor ('about 6% cheaper on this plan'); with nothing planned, which work it's
// cheaper on.
function crewPrice(h, levels, plan, id) {
  const c = CONTRACTORS[id];
  if (c.permitCost != null && c.permitCost !== c.cost) {
    const std = planCost(h, levels, plan, 'gc');
    if (!std) return `${Math.round(Math.abs(1 - c.cost) * 100)}% ${c.cost < 1 ? 'cheaper' : 'more'} on work without a permit`;
    const own = planCost(h, levels, plan, id);
    if (own === std) return 'Standard prices on this plan: all of it needs a permit';
    const k = Math.max(1, Math.round(Math.abs(1 - own / std) * 100));
    return `About ${k}% ${own < std ? 'cheaper' : 'more'} on this plan`;
  }
  return c.cost < 1 ? `${Math.round((1 - c.cost) * 100)}% cheaper` : c.cost > 1 ? `${Math.round((c.cost - 1) * 100)}% more` : 'Standard prices';
}

// What a crew remembers of you, in a line on its card once there's something to remember: 'Two jobs together. After
// three they start a week sooner.'
function crewMemo(G, id) {
  const k = S.crewHistory(G, id), on = S.remembers(G, id), r = CONTRACTORS[id].remember;
  const n = k.jobs <= 3 ? ['No', 'One', 'Two', 'Three'][k.jobs] : String(k.jobs);
  const text = id === 'gc' ? (on ? `${n} jobs together, so they start a week sooner.` : k.jobs ? `${n} job${k.jobs > 1 ? 's' : ''} together. After ${['', 'one', 'two', 'three'][r.jobs] || r.jobs} they start a week sooner.` : '')
    : id === 'budget' ? (on ? 'Sloppy less often since you made them redo work.' : '')
      : on ? 'They fit you in sooner since the big job you did together.' : '';
  return text ? `<em class="memo">${text}</em>` : '';
}

function dealProj(G, d, p) {
  const spentSoFar = -S.ownCash(G, d);
  const loanRoom = d.loan ? Math.max(0, 0.7 * p.arv - d.loan.purchase) : 0;
  const fromCash = d.loan ? Math.max(0, p.cost - Math.min(p.cost, loanRoom)) : p.cost;
  const short = fromCash > G.cash;
  return `<div class="proj">
    <div><small>Work</small><b>${$(p.cost)}</b><span>about ${plural(p.weeks, 'week')}</span></div>
    <div><small>Could sell for</small><b>${$(p.lo, { short: true })}–${$(p.hi, { short: true })}</b><span>the agent's range</span></div>
    <div><small>Already in</small><b>${$(spentSoFar)}</b><span>cash out so far</span></div>
    <div class="${short ? 'down' : ''}"><small>From your cash</small><b>${$(fromCash)}</b><span>${d.loan ? 'after the lender\'s share' : 'cash deal'}</span></div>
    ${(() => { const n = S.ownedNet(G, p); return `<div class="wide ${n < 0 ? 'down' : 'up'}"><small>${n < 0 ? 'You\'d lose' : 'You\'d make'}</small><b>${$(round(Math.abs(n), 1000))}</b><span>if it sells at the agent's middle number, counting what's already in</span></div>`; })()}
  </div>
  ${asideLine(S.ownedNet(G, p), p)}
  ${short ? '<p class="warn">You don\'t have the cash for this plan. Trim it, or you\'ll be borrowing from a private lender at 15% halfway through.</p>' : ''}`;
}

// The highest tier a problem found in an area needs before the work starts, and its name (a found problem not yet
// dealt with, on your own house): { tier, name }, or null.
function needsFor(d, a) {
  if (!d || d.workers) return null;
  const list = Object.entries(d.issues || {}).filter(([iid, s]) => s.state === 'known' && !s.decided && ISSUES[iid].area === a && ISSUES[iid].needs);
  if (!list.length) return null;
  const [iid] = list.reduce((m, x) => (ISSUES[x[0]].needs > ISSUES[m[0]].needs ? x : m));
  return { tier: ISSUES[iid].needs, name: ISSUES[iid].name };
}

function planRow(t, a) {
  const lv = t.levels[a], tier = t.plan[a] || 0;
  const target = tier ? TIER_TARGET[tier] : lv;
  const cost = tier ? round(tierCost(t.house, a, tier, lv) * crewRate(t.contractor, a, tier), 100) : 0;
  const known = t.deal ? issueList(t.deal, a) : [];
  // A tile chosen that won't fix a problem found here: it says so, and what will.
  const need = t.deal ? needsFor(t.deal, a) : null, short = need && tier && tier < need.tier && tierUseful(t.levels, a, need.tier);
  return `<button class="row" data-act="area" data-area="${a}">
    <span class="row-name">${AREAS[a].name}${known.length ? ' <i class="flag-dot" title="Known issue">!</i>' : ''}</span>
    <span class="row-lv">${chip(a, lv)}${tier ? `<span class="to">→</span>${chip(a, target)}` : ''}</span>
    <span class="row-tier">${tier ? `${tierName(a, tier)} · ${$(cost)}` : '<em>Leave it</em>'}</span>
    ${short ? `<span class="row-note">${tierName(a, tier)} won't fix the ${need.name.toLowerCase()}: that takes ${tierName(a, need.tier)}.</span>` : ''}
  </button>`;
}

// The sheet for one area: what it looks like now, what each tier would make it, and the slider between.
export function areaSheet(G, ui) {
  const a = ui.area;
  // You can choose tiers anywhere the plan is still open: on a listing, on the plan screen, and on your house before work starts.
  const planning = ui.screen === 'plan' || ui.screen === 'listing' || (ui.screen === 'deal' && G.deal?.phase === 'plan');
  const t = planning ? planTarget(G, ui) : null;
  const l = ui.screen === 'listing' ? G.listings.find(x => x.id === ui.listing) : null;
  const d = G.deal;
  const h = t?.house || l?.house || d?.house;
  if (!h) return null;
  const levels = t?.levels || l?.house.levels || d.levels;
  const lv = levels[a];
  const tier = t ? (t.plan[a] || 0) : 0;
  const after = { ...levels, [a]: tier ? Math.max(lv, TIER_TARGET[tier]) : lv };
  const preview = ui.preview ?? tier;
  const pv = { ...levels, [a]: preview ? Math.max(lv, TIER_TARGET[preview]) : lv };
  const issues = d && (!t || !t.draft) ? issueList(d, a) : [];
  const furnishNow = 'old', furnishAfter = 'staged';
  const art = preview
    ? slider(detail(h, levels, a, { furnish: furnishNow, issues, label: `${AREAS[a].name} now` }), detail(h, pv, a, { furnish: furnishAfter, label: `${AREAS[a].name} after` }), 'Now', tierName(a, preview), ui.split ?? splitFor(a), isSystem(a) ? 'sys' : '')
    : `<div class="solo">${detail(h, levels, a, { furnish: furnishNow, issues })}</div>`;
  void after;
  const hd = HOODS[h.hood];
  // Each tile shows the level it reaches. For a finish, the first tile that reaches what this neighborhood's buyers
  // expect is marked: below it they pay a lot less, above it they barely pay more. On a Failing or Failed system or
  // roof, the first tile that gets it past a buyer's inspection (to Old or better) is marked; and on your own house
  // before the work starts, with a problem found that needs more (knob-and-tube needs a rewire), the tile its fix needs
  // is marked instead.
  const reach = n => (n ? Math.max(lv, TIER_TARGET[n]) : lv);
  const meets = isSystem(a) ? -1 : [0, 1, 2, 3].find(n => tierUseful(levels, a, n) && reach(n) >= hd.expect - 1e-9) ?? -1;
  // Where one tap fills in the plan (quickPlan), a finish marks the tile that plan takes instead: the one that leaves the
  // most after its cost, which in some neighborhoods is short of what buyers expect.
  const best = t && quickPlan(G) ? S.advisedPlan(G, h, levels, t.draft ? null : d, t.contractor)[a] || 0 : -1, advised = isSystem(a) ? -1 : best;
  const needed = t && !t.draft ? needsFor(d, a) : null;
  const fixes = needed && tierUseful(levels, a, needed.tier) ? needed.tier : -1;
  const passes = isSystem(a) && lv <= 1 ? [1, 2, 3].find(n => tierUseful(levels, a, n) && reach(n) >= 2) ?? -1 : -1;
  const tagOn = n => (n === fixes ? 'Fixes it' : n === passes && !(fixes > passes) ? 'Passes inspection' : n === advised ? 'Pays best' : advised < 0 && n === meets ? 'Expected' : '');
  // Each tile says what it adds to the job's time with the crew chosen, against leaving this part alone: '+3 wk', or
  // 'no extra time' when the crew fits it in.
  const start = t ? S.crewStart(G, t.contractor) : 0, without = t ? estimateWeeks(h, levels, { ...t.plan, [a]: 0 }, t.contractor, start) : 0;
  const tiers = t ? [0, 1, 2, 3].map(n => {
    const ok = tierUseful(levels, a, n);
    const cost = n ? round(tierCost(h, a, n, lv) * crewRate(t.contractor, a, n), 100) : 0;
    const more = n && ok ? estimateWeeks(h, levels, { ...t.plan, [a]: n }, t.contractor, start) - without : 0;
    const tag = tagOn(n);
    return `<button class="tier${tier === n ? ' on' : ''}${tag ? ' meets' : ''}" data-act="tier" data-area="${a}" data-t="${n}" ${ok ? '' : 'disabled'} aria-pressed="${tier === n}">
      ${tag ? `<i class="exp${tag.length > 8 ? ' long' : ''}">${tag}</i>` : ''}<b>${tierName(a, n)}</b><span>${n ? $(cost) : '$0'}</span>${chip(a, reach(n))}<em>${!ok ? 'Already better' : n ? `${more > 0 ? `+${more} wk` : 'no extra time'}${needsPermit(a, n) ? ' · permit' : ''}` : 'as it is'}</em>
    </button>`;
  }).join('') : '';
  const permits = t && [1, 2, 3].some(n => tierUseful(levels, a, n) && needsPermit(a, n)) ? ' Permits take 2–5 weeks.' : '';
  const math = t ? tileMath(G, t, a, fixes > 0 ? -1 : best) : '';
  return sheet(`area:${a}`, AREAS[a].name, [
    ['head', `<div class="sheet-head"><h3>${AREAS[a].name}</h3>${closeX}</div>`],
    ['art', art],
    ['now', `<p class="now"><b>Now:</b> ${chip(a, lv)} ${LOOKS[a][lv]}</p>
    ${preview ? `<p class="now"><b>${tierName(a, preview)}:</b> ${chip(a, pv[a])} ${LOOKS[a][pv[a]]}</p>` : ''}
    ${issues.map(i => `<p class="issue"><b>${esc(i.name)}.</b> ${esc(ISSUES[i.iid].text)}${!d.workers && d.issues[i.iid].state === 'known' && !d.issues[i.iid].decided ? `<br>Fixing it: about <b>${$(S.estimateFix(d, i.iid))}</b>.` : ''}</p>`).join('')}`],
    t && ['tiers', `<div class="tiers${passes > 0 && !(fixes > passes) ? ' tall' : ''}">${tiers}</div>`],
    t && ['note', `<p class="small muted">${isSystem(a) ? `${h.ease?.back ? `A new system gets back about ${Math.round(h.ease.back * 100)} cents on the dollar, and` : 'Buyers barely pay for new systems, but'} a failing one comes back to you at their inspection${passes > 0 && !(fixes > passes) ? '; the tile marked Passes inspection gets it past' : ''}.` : `${hd.name} buyers expect ${expectText(h.hood)}${advised >= 0 ? '; the tile marked Pays best leaves you the most after its cost' : meets === 0 ? ', and it\'s there already' : meets > 0 ? '; the tile marked Expected gets you there' : ''}.`}${fixes > 0 ? ` Fixing the ${needed.name.toLowerCase()} takes the tile marked Fixes it.` : ''}${permits}</p>${math}`],
    !t && d && ['note', '<p class="small muted">The plan is set once the work starts. Anything new that turns up comes to you as a decision.</p>'],
    ['done', '<div class="actions pin"><button class="btn primary wide" data-act="close">Done</button></div>'],
  ]);
}

// What a choice for one part of the house is worth at the sale, against leaving it: what it adds to the agent's number
// after the cost of selling, and for a failing system the credit a buyer won't ask for; and what's left of that after its cost. (It used to give
// only what it adds, '+$41,000', which read as money made on a $62,000 kitchen.)
export function tileWorth(G, t, a, tier) {
  if (!tier) return { worth: 0, cost: 0, net: 0 };
  const at = n => { const pl = { ...t.plan, [a]: n }, lv = levelsAfter(t.levels, pl); return S.afterSelling(value(t.house, lv, G.market, { hidden: false, craft: planCraft(t.levels, pl, t.contractor) })) - buyerCredits(t.house, lv) * S.modeOf(G).credits; };
  const worth = at(tier) - at(0), cost = round(tierCost(t.house, a, tier, t.levels[a]) * crewRate(t.contractor, a, tier), 100);
  return { worth, cost, net: worth - cost };
}
// The same in words, under the tiles: 'Worth about $41,000 at the sale, for $62,000 of work: you'd lose about $21,000 on
// it.' With the tile that pays best known (best, -1 when it isn't said: in Hard, or on a problem whose fix needs its own
// tile), what taking that one instead would leave you, from $2,000.
function tileMath(G, t, a, best) {
  const now = t.plan[a] || 0, m = tileWorth(G, t, a, now), k = n => $(round(Math.abs(n), 1000)), out = [];
  if (now) {
    out.push(`Worth about <b>${$(Math.max(0, round(m.worth, 1000)))}</b> at the sale, for ${$(m.cost)} of work: ${!round(m.net, 1000) ? 'it about pays for itself' : m.net > 0 ? `you'd come out about <b class="up">${k(m.net)}</b> ahead on it` : `you'd lose about <b class="down">${k(m.net)}</b> on it`}.`);
  }
  const more = best >= 0 && best !== now ? tileWorth(G, t, a, best).net - m.net : 0;
  if (more >= 2000) out.push(`You'd do about <b>${k(more)}</b> better ${best ? `with <b>${tierName(a, best)}</b>` : 'leaving it as it is'}.`);
  return out.length ? `<p class="small tile-math">${out.join(' ')}</p>` : '';
}

// ---------- Offer ----------
// What the plan makes at a price, said plainly: green only within the 70% rule, amber ('Over the 70% rule') between
// that and breaking even, red for a loss. The rule is the game's own: 70% of what it will sell for fixed up, less the work.
export const RULE70 = 'The 70% rule: pay no more than 70% of what it will sell for, less the work.';
// The rule's number as the screens say it, down to the $1,000 (the coach, the plan and the verdict all use this one),
// and judged by the same number: an offer at the number shown is within the rule, and a dollar over it isn't.
export const ruleLine = p => Math.floor(p.max70 / 1000) * 1000;
export const outlook = (p, price) => (p.profit < 0 ? 'loss' : price <= ruleLine(p) ? 'good' : 'thin');
// A price past the rule that still makes money says by how much it's past it: 'over the 70% rule by $15,000'. ('Thin'
// is the ledger's word, for a profit under 5% of the sale: the two aren't the same, and a plan over the rule can still
// make a good deal.)
const overRule = (p, price) => `over the 70% rule by ${$(price - ruleLine(p))}`;
// What the plan makes at one price, in a line, coloured like the verdict: 'At $129,000 your plan makes about $42,000,
// $12,000 over the 70% rule ($117,000).' (The seller's counter.)
function atPrice(p, price) {
  const o = outlook(p, price), make = round(Math.abs(p.profit), 1000), rule = $(ruleLine(p));
  if (!make) return `At ${$(price)} your plan about breaks even. The 70% rule says ${rule}.`;
  if (o === 'loss') return `At ${$(price)} your plan loses about <b class="down">${$(make)}</b>. The 70% rule says ${rule}.`;
  return `At ${$(price)} your plan makes about <b class="${o === 'good' ? 'up' : 'thin'}">${$(make)}</b>, ${o === 'good' ? `within the 70% rule (${rule})` : `${$(price - ruleLine(p))} over the 70% rule (${rule})`}.`;
}
function verdict(p, price) {
  const make = $(round(Math.abs(p.profit), 1000)), rule = $(ruleLine(p));
  const text = {
    good: `At ${$(price)} your plan would make about <b>${make}</b>, and you're within the 70% rule (${rule}), which leaves room for surprises.`,
    thin: `<b>Over the 70% rule.</b> At ${$(price)} your plan makes about <b>${make}</b>, ${$(price - ruleLine(p))} over the rule's ${rule}. The rule leaves room for surprises, a slow sale and a buyer's credits.`,
    loss: `At ${$(price)} your plan would lose about <b>${make}</b>. The 70% rule says ${rule}.`,
  }[outlook(p, price)];
  return `<p class="${{ good: 'good', thin: 'thin', loss: 'warn' }[outlook(p, price)]}" data-verdict="${outlook(p, price)}">${text}</p>${asideLine(p.profit, p)}<p class="small muted">${RULE70}</p>`;
}

export function offerSheet(G, ui) {
  const l = G.listings.find(x => x.id === ui.listing);
  const o = ui.offer;
  // A hot listing lost to another buyer is gone from the market: the sheet tells you from what it kept when it opened.
  if (!l) return o.result && o.address ? sheet(`offer:${ui.listing}`, 'Make an offer', [
    ['head', `<div class="sheet-head"><h3>Offer on ${esc(o.address)}</h3>${closeX}</div>
    <p class="small muted">Asking ${$(o.asking)}</p>`],
    ['result', `<div class="result bad"><p>${esc(o.result.text)}</p></div><div class="actions"><button class="btn primary" data-act="go" data-to="town">Back to the listings</button></div>`],
  ]) : null;
  const terms = S.offerTerms(G, l, o.amount, o.financing, o.inspection);
  const plan = planned(l) ? planCost(l.house, l.house.levels, l.draft.plan, l.draft.contractor) : null;
  const pct = Math.round((o.amount / l.asking) * 100);
  const proj = plan != null ? S.projections(G, l.house, l.house.levels, l.draft.plan, l.draft.contractor, o.amount, o.financing) : null;
  // The work that comes out of your own cash once you own it: all of it paying cash; with hard money, what the lender's
  // share (startWork's holdback: up to 70% of the value fixed up, less the loan) leaves. Less than that left in the
  // bank means running out of cash partway through the job.
  const fromCash = proj && terms.ok ? plan - (o.financing === 'cash' ? 0 : round(Math.min(plan, Math.max(0, HM.arvCap * proj.arv - terms.loan)), 100)) : 0;
  const short = fromCash > 0 && terms.left < fromCash ?`<p class="warn">That leaves ${$(terms.left)} for ${$(fromCash)} of work out of your cash${o.financing === 'cash' ? ' (paying cash, the lender pays for none of it)' : ''}. You'd run out partway and borrow from a private lender at 15%, or sell to an investor.</p>` : '';
  // One line under the amount that follows the typing (data-live, its colours inside it): what the plan makes at this
  // price, in the verdict's words and colours, and what's left in the bank, in red when it isn't enough.
  const out = proj && outlook(proj, o.amount);
  const makes = proj && !round(proj.profit, 1000) ? 'About breaks even at this price'
    : proj ? `${out === 'loss' ? 'Loses' : 'Makes'} about <b class="${{ good: 'up', thin: 'thin', loss: 'down' }[out]}">${$(round(Math.abs(proj.profit), 1000))}</b> at this price${out === 'good' ? ', within the 70% rule' : out === 'thin' ? `, ${overRule(proj, o.amount)}` : ''}`
    : 'Plan the work first to see what it makes';
  const left = terms.capped ? `<b class="down">over your lender's ${$(terms.capped)} limit</b>` : terms.left < 0 ? `<b class="down">${$(-terms.left)} short at closing</b>` : !terms.ok ? `<b class="down">leaves ${$(terms.left)}, under the lender's reserve</b>`
    : short ? `<b class="down">leaves ${$(terms.left)} for ${$(fromCash)} of work</b>` : `leaves ${$(terms.left)}`;
  const r = o.result;
  const step = !r ? coach(G, ui, o) : '';
  const parts = [
    ['head', `<div class="sheet-head"><h3>Offer on ${esc(l.house.address)}</h3>${closeX}</div>
    <p class="small muted">Asking ${$(l.asking)} · ${plural(l.dom, 'day')} on market</p>${l.kind === 'hot' ? `<p class="small hot-note">${HOT}</p>` : ''}${l.offered && !r ? `<p class="small offered">${offeredLine(l)}</p>` : ''}`],
    step && ['coach', step],
  ];
  if (r?.status === 'countered') {
    // A counter over the lender's limit is for cash: what that takes, when it's more than you have. With a plan, what it
    // makes at their number, against the 70% rule.
    const c = l.counter, cash = c?.over && S.offerTerms(G, l, c.amount, 'cash', c.inspection), noCash = cash && !cash.ok;
    const at = planned(l) ? S.projections(G, l.house, l.house.levels, l.draft.plan, l.draft.contractor, r.amount, c?.financing || o.financing) : null;
    parts.push(['result', `<div class="result"><p>${esc(r.text)}</p>${at ? `<p class="small counter-net" data-verdict="${outlook(at, r.amount)}">${atPrice(at, r.amount)}</p>` : ''}<p class="small muted">${noCash ? `Paying cash takes ${$(cash.need)} at closing, and you have ${$(G.cash)}.` : 'Their number, take it or leave it.'}</p></div>
      <div class="actions"><button class="btn" data-act="walk-counter">Walk away</button><button class="btn primary" data-act="take-counter"${noCash ? ' disabled' : ''}>Take it at ${$(r.amount)}${c?.over ? ' in cash' : ''}</button></div>`]);
  } else if (r && ['rejected', 'lost', 'error'].includes(r.status)) {
    parts.push(['result', `<div class="result bad"><p>${esc(r.text)}</p></div><div class="actions"><button class="btn" data-act="close">OK</button>${r.status === 'rejected' ? '<button class="btn primary" data-act="offer-again">Try again</button>' : ''}</div>`]);
  } else {
    parts.push(
      ['amount', `<label class="field"><span>Your offer <em data-live="pct">${pct}% of asking</em></span>
      <div class="stepper"><button data-act="amt" data-d="-5000" aria-label="Five thousand less">−5K</button><button data-act="amt" data-d="-1000" aria-label="One thousand less">−1K</button>
      <input type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" data-input="amount" value="${o.amount.toLocaleString('en-US')}" aria-label="Offer amount">
      <button data-act="amt" data-d="1000" aria-label="One thousand more">+1K</button><button data-act="amt" data-d="5000" aria-label="Five thousand more">+5K</button></div></label>
      <p class="small offer-live" data-live="offer-net">${makes} · ${left}</p>`],
      ['chips', `<div class="chips">${[0.85, 0.9, 0.95, 1].map(k => Math.round(l.asking * k / 500) * 500).map((v, i) => `<button data-act="amt-set" data-v="${v}" aria-pressed="${v === o.amount}">${i === 3 ? 'Asking' : `${[85, 90, 95][i]}%`}</button>`).join('')}</div>`],
      ['terms', `<div class="terms">
        <div><span>Cash at closing</span><b>${$(terms.cashAtClosing + terms.fee)}</b></div>
        <div><span>Left in the bank</span><b class="${terms.left < 0 ? 'down' : ''}">${$(terms.left)}</b></div>
        ${plan != null ? `<div><span>Your plan's work</span><b>${$(plan)}</b></div>` : ''}
      </div>`],
      ['financing', (() => {
        const choices = `${S.lenderLimit(G) ? `<p class="small lender-line${terms.capped ? ' down' : ''}">${S.lenderLine(G)}</p>` : ''}
      <div class="pick">${[['hard', 'Hard money', `Lender covers ${$(terms.loan || S.offerTerms(G, l, o.amount, 'hard', 'none').loan)} at ${pctRate(hmRate(G.market))} + 1.5 points for a year (each extra quarter costs a point), and most of the work.`], ['cash', 'All cash', `No interest, and worth about ${+(S.SELLER_EDGE * 100).toFixed(1)}% of the price to a seller. Ties up your money.`]].map(([k, n, b]) => `<button class="${o.financing === k ? 'on' : ''}" data-act="fin" data-f="${k}" aria-pressed="${o.financing === k}"><b>${n}</b><span>${b}</span></button>`).join('')}</div>
      <p class="small muted">Points: the lender's fee up front, 1% of the loan each.</p>`;
        // Until the first sale, one line to change it (open while the lender won't lend at this price).
        return early(G) && !terms.capped ? `<details class="fold pay" data-details="paying"${ui.open?.paying ? ' open' : ''}><summary>Paying with: <b>${o.financing === 'cash' ? 'All cash' : 'Hard money'}</b> · <span class="chg">change</span></summary>${choices}</details>` : `<h4>Paying with</h4>${choices}`;
      })()],
      ['inspection', `<h4>Inspection</h4>
      <div class="pick">${Object.entries(S.INSPECTIONS).map(([k, i]) => `<button class="${o.inspection === k ? 'on' : ''}" data-act="insp" data-i="${k}" aria-pressed="${o.inspection === k}"><b>${i.name}${i.fee ? ` · ${$(i.fee)}` : ''}</b><span>${i.blurb}</span></button>`).join('')}</div>`],
      ['verdict', `${short}${proj ? verdict(proj, o.amount) : '<p class="small muted">Plan the work first to see what you would make at this price.</p>'}
      ${terms.reserve && !terms.capped ? `<p class="small muted">The lender wants to see ${$(terms.reserve)} left over after closing, about three months of payments.</p>` : ''}
      ${!terms.ok ? `<p class="warn">${terms.capped ? `Your lender won't lend on a house priced over ${$(terms.capped)} yet. Pay cash, or offer ${$(terms.capped)} or less.` : terms.left < 0 ? 'You don\'t have the cash to close at that price.' : `That leaves ${$(terms.left)}, under the lender's ${$(terms.reserve)} reserve.`}</p>` : terms.left < 15000 && !short ? '<p class="warn">That leaves almost nothing for carrying costs and surprises.</p>' : ''}`],
      ['actions', `<div class="actions pin"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="send-offer"${terms.ok ? '' : ' disabled'}>Send the offer</button></div>`],
    );
  }
  return sheet(`offer:${l.id}`, 'Make an offer', parts);
}

// ---------- Your house ----------
export function deal(G, ui) {
  const d = G.deal;
  if (!d) return town(G, ui);
  if (d.phase === 'plan') return plan(G, ui);
  if (d.phase === 'closed') return ledger(G, ui, d.summary, true);
  const h = d.house, out = [];
  const phaseName = { inspection: 'Inspection', closing: 'Closing', reno: 'Renovation', ready: 'Ready to list', listed: 'For sale', contract: 'Under contract', renting: 'Rented out', wholesale: 'Selling as-is' }[d.phase];
  const owned = G.week - (d.ownedWeek ?? G.week);
  out.push(['top', `<div class="page"><div class="headline"><h2>${esc(h.address)}</h2><p>${HOODS[h.hood].name} · ${facts(h)}</p>
    <p class="phase"><span>${phaseName}</span>${d.owned ? `Owned ${plural(owned, 'week')} · bought for ${$(d.price)}` : ''}</p></div></div>`]);
  const progress = d.phase === 'reno' ? Object.fromEntries(d.tasks.map(t => [t.area, t.complete ? 1 : t.done / t.total])) : null;
  const ph = d.phase === 'reno' ? 'reno' : d.phase === 'listed' ? 'listed' : d.phase === 'contract' ? 'contract' : '';
  const furnish = ['listed', 'contract', 'ready'].includes(d.phase) && d.staged !== false ? (d.staged || d.phase === 'ready' ? 'staged' : 'empty') : d.phase === 'reno' ? 'empty' : 'old';
  // Done and not yet listed, the house as you bought it against as it is now (once there's work to see); otherwise the
  // house as it stands, every part tappable.
  const art = d.phase === 'ready' && AREA_IDS.some(a => d.levels[a] !== d.startLevels[a]) ? reveal(h, d, ui, 'Now', furnish)
    : houseArt(h, d.levels, ui, { tappable: true, progress, phase: ph, furnish, issues: issueList(d) });
  out.push(['art', `<div class="art-wrap">${views(ui)}${art}</div>`]);
  if (d.phase === 'reno') out.push(['job', job(G, d)]);
  if (d.phase === 'ready') out.push(['ready', ready(G, d, ui)]);
  if (d.phase === 'listed') out.push(...listed(G, d, ui));
  if (d.phase === 'contract') out.push(['contract', contract(G, d)]);
  if (d.phase === 'renting') out.push(['renting', renting(G, d)]);
  if (d.phase === 'wholesale') out.push(['ws', `<div class="page"><p>Selling to an investor for <b>${$(d.wholesalePrice)}</b>. Closing ${day(d.wholesaleWeek)}.</p></div>`]);
  out.push(['log', logView(d, ui)]);
  // Last, so it can stay pinned to the bottom of the screen over the whole page.
  if (S.canTick(G)) out.push(['clock', clock(G, ui)]);
  return out;
}

// The house as you bought it against as it is now, outside or in as the tab says.
function reveal(h, d, ui, now, furnish) {
  // A problem still in the house is flagged on both sides: it was in the walls when you bought it too.
  const issues = issueList(d);
  return slider(houseArt(h, d.startLevels, ui, { furnish: 'old', issues, label: 'When you bought it' }), houseArt(h, d.levels, ui, { furnish, issues, label: 'Now' }), 'Bought', now, 45);
}

function clock(G, ui) {
  // What a week of holding it costs, in two short lines beside the buttons ('Apr 19' over '$793 a week'). Rented out:
  // what the coming week nets after the rent, or loses with no tenant, signed.
  const r = S.rentWeek(G), d = G.deal;
  const cost = `${!r ? $(S.weeklyBurn(G)) : `${r.net >= 0 ? '+' : '−'}${$(Math.abs(r.net))}`} a\u00a0week`;
  // The week's news over the buttons: the newest note while it's from this week or last, cut to one line (a tap goes to
  // the notes). On a quiet week the line stays, empty, so the bar doesn't jump as the weeks go by.
  const e = d.log[d.log.length - 1];
  const ticker = e && e.w >= G.week - 1 ? `<button class="ticker t-${e.tone}" data-act="notes"><span>${day(e.w)}</span> ${esc(e.text)}</button>` : '<p class="ticker quiet" aria-hidden="true"></p>';
  return `<div class="clock">${ticker}<div class="clock-row">
    <div class="clock-info"><b>${day(G.week)}</b><span>${cost}</span></div>
    ${ui.running
      ? `<button class="btn primary" data-act="pause">${ICON.pause}<span>Pause</span></button>`
      : `<button class="btn" data-act="step">${ICON.step}<span>Next week</span></button><button class="btn primary" data-act="run">${ICON.play}<span>Keep going</span></button>`}
  </div></div>`;
}
const KEEP_GOING = '<p class="small muted">Keep going stops when something needs you.</p>';

function job(G, d) {
  const c = CONTRACTORS[d.workers];
  const weeks = G.week - d.renoStart;
  const spent = d.tasks.reduce((s, t) => s + t.spent, 0);
  const committed = d.tasks.reduce((s, t) => s + t.cost, 0);
  const total = d.tasks.reduce((s, t) => s + t.total, 0), done = d.tasks.reduce((s, t) => s + t.done, 0);
  const rows = d.tasks.map(t => {
    const p = t.complete ? 1 : t.done / t.total;
    let state = t.complete ? 'Done' : G.week < d.crewStart ? `Crew starts ${day(d.crewStart)}` : t.permit && G.week < t.permitWeek ? `Waiting on the permit, ${day(t.permitWeek)}` : G.week < (t.pausedUntil || 0) ? `Backordered until ${day(t.pausedUntil)}` : t.done > 0 ? `${Math.round(p * 100)}%` : 'Not started';
    return `<div class="task${t.complete ? ' done' : ''}"><span>${AREAS[t.area].name}${t.tier ? ` · ${tierName(t.area, t.tier).toLowerCase()}` : ' · fix'}</span><i><b style="width:${(p * 100).toFixed(0)}%"></b></i><em>${state}</em></div>`;
  }).join('');
  return `<div class="page">
    <div class="stats">
      <div><small>Week</small><b>${weeks}</b><span>estimate ${d.estimate.weeks}</span></div>
      <div><small>Spent</small><b>${$(spent, { short: true })}</b><span>of ${$(committed, { short: true })}</span></div>
      <div><small>Crew</small><b>${c.short}</b><span>${Math.round((done / Math.max(1, total)) * 100)}% done</span></div>
    </div>
    <div class="tasks">${rows}</div>
    ${KEEP_GOING}
    <button class="link" data-act="asis">Sell it as-is to an investor instead</button>
  </div>`;
}

function ready(G, d, ui) {
  const a = S.agentRange(G, d);
  const price = ui.listPrice ?? a.mid;
  const rt = S.rentTerms(G);
  return `<div class="page">
    <h3 class="h">List it</h3>
    ${marketLine(G, d.ownedWeek, 'bought')}
    <p>The agent says <b>${$(a.lo)} to ${$(a.hi)}</b>, most likely about <b>${$(a.mid)}</b>.</p>
    ${comps(G, d.house.hood)}
    ${priceField(price, a.mid)}
    ${saleLine(G, d, price, ui.stage)}
    ${(() => {
      // Until the first sale, staging is folded under More.
      const toggle = `<label class="toggle"><input type="checkbox" data-input="stage" ${ui.stage ? 'checked' : ''}><span><b>Stage it</b> · ${$(S.stagingCost(d.house).upfront)} up front and ${$(S.stagingCost(d.house).weekly)} a week for this house. Buyers pay a little more and show up a little faster.</span></label>`;
      return early(G) ? `<details class="fold" data-details="stage"${ui.open?.stage || ui.stage ? ' open' : ''}><summary>More</summary>${toggle}</details>` : toggle;
    })()}
    <div class="actions"><button class="btn primary wide" data-act="list" data-live="list">List it at ${$(price)}</button></div>
    <details class="alt" data-details="later"${ui.open?.later || ui.confirmRent ? ' open' : ''}><summary>Or don't sell it yet</summary>
      <p><b>Rent it out</b> at about ${$(rt.rent)} a month. It joins your rentals and runs on its own while you buy the next house; you can sell it once the year's lease is up. ${d.loan ? `The hard money gets refinanced into ${S.an(rt.rate.toFixed(2))} ${rt.rate.toFixed(2)}% mortgage of ${$(rt.refi)}${rt.cashNeeded ? `, and you'd need ${$(rt.cashNeeded)} in cash to do it` : ''}.` : ''}</p>
      ${rentLine(rt)}
      <button class="btn${ui.confirmRent ? ' primary' : ''}" data-act="rent"${rt.ok ? '' : ' disabled'}>${rt.needs.length ? S.tenantLine(rt.needs) : !rt.cash ? 'Not enough cash to refinance' : ui.confirmRent ? 'Yes: rent it out' : 'Rent it out'}</button>
      <p><b>Sell it as-is to an investor.</b> Fast and cheap to close, at a discount.</p>
      <button class="btn" data-act="asis">Get an investor's offer</button>
    </details>
  </div>`;
}

// The market in one line, against where rates stood when you bought it or listed it (the rate in force that week):
// 'Market cooling · rates 7.04%, up 0.6 since you listed', 'Market in a bust · ...'.
function marketLine(G, since, what) {
  const m = G.market, then = m.history.filter(x => x.w <= since).pop() || m.history[0];
  const diff = then ? m.rate - then.r : 0;
  const move = Math.abs(diff) < 0.05 ? `unchanged since you ${what}` : `${diff > 0 ? 'up' : 'down'} ${Math.abs(diff).toFixed(1)} since you ${what}`;
  return `<p class="small market-line">Market ${seasonOf(m).adj} · rates ${m.rate.toFixed(2)}%, ${move}</p>`;
}

// What renting would make or lose a month, in the game's own costs: 'Rent $4,575. Mortgage, tax, insurance, upkeep and
// repairs about $6,200. You'd lose about $1,600 a month.'
function rentLine(rt) {
  const net = round(rt.net, 100);
  const result = net < 0 ? `You'd lose about <b class="down">${$(-net)}</b> a month.` : net > 0 ? `You'd clear about <b class="up">${$(net)}</b> a month.` : 'It about breaks even.';
  // And the cash it leaves you for the next house: the down payment and the work stay in this one. When that wouldn't
  // buy any house for sale now (sim.js buysAny), a line in red says so; renting is still yours to choose.
  const left = rt.cash ? ` It leaves you ${$(round(rt.left, 100))} in cash for the next house.` : '';
  return `<p class="small rent-line">Rent ${$(rt.rent)}. ${rt.monthly.interest ? 'Mortgage, tax' : 'Tax'}, insurance, upkeep and repairs about ${$(round(rt.monthly.total, 100))}. ${result}${left}</p>${rt.short ? '<p class="small down rent-short">That won\'t buy any house for sale now.</p>' : ''}`;
}

// What the flip comes to at a list price, if it sells there and closes in about the time a house at the agent's number
// takes (sim.js saleWeeksNow: from this week, staged or not, and on a listing after the weeks it has sat), after the credits
// a buyer's inspector will want for what's known. It follows the typing (data-live). Before you've owned it 91 days,
// where FHA buyers shop, the weeks count the wait for them and say so.
function saleLine(G, d, price, stage) {
  const { weeks, usual } = S.saleWeeksNow(G, d, d.phase === 'listed' ? !!d.staged : !!stage), credits = S.expectedCredits(d, d.levels, G);
  const wait = weeks > usual ? ` (FHA buyers can't sign until ${day(S.fhaFrom(d))})` : '';
  const sc = S.stagingCost(d.house), net = S.flipNetAt(G, price, credits, weeks) - (stage && d.phase === 'ready' ? sc.upfront + sc.weekly * weeks : 0);
  const result = !round(net, 500) ? 'At this price the flip about breaks even' : `At this price you'd ${net < 0 ? 'lose' : 'make'} about <b class="${net < 0 ? 'down' : 'up'}">${$(round(Math.abs(net), 500))}</b> on this flip`;
  return `<p class="small sale-line" data-live="${d.phase === 'ready' ? 'lp-net' : 'rp-net'}">${result}, if it sells and closes in about ${plural(weeks, 'week')}${wait}${credits ? `, after about ${$(credits)} in credits for what the buyer's inspector will find` : ''}.</p>`;
}
// A choice's result, for the selling decisions: 'about +$1,200', or 'a loss of about $3,400'.
const gain = n => (!round(n, 100) ? 'about break even' : n > 0 ? `about +${$(round(n, 100))}` : `a loss of about ${$(round(-n, 100))}`);
// The credits a buyer's inspector will want, by name: 'the failing roof and the root-choked sewer line (disclosed)'.
function creditNames(d) {
  const names = SYSTEMS.filter(a => d.levels[a] <= 1).map(a => `the ${levelName(a, d.levels[a]).toLowerCase()} ${AREAS[a].name.toLowerCase()}`)
    .concat(Object.entries(d.issues).filter(([, s]) => s.state === 'known').map(([iid]) => `the ${ISSUES[iid].name.toLowerCase()} (disclosed)`));
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function priceField(price, mid) {
  // Rounded before the sign is chosen, so a price just under the agent's number isn't '−0%'.
  const pct = Math.round((price / mid - 1) * 100);
  return `<label class="field"><span>List price <em data-live="lp-pct">${pct ? `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% vs. the agent` : 'at the agent\'s number'}</em></span>
    <div class="stepper"><button data-act="lp" data-d="-5000" aria-label="Five thousand less">−5K</button><button data-act="lp" data-d="-1000" aria-label="One thousand less">−1K</button>
    <input type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" data-input="listPrice" value="${price.toLocaleString('en-US')}" aria-label="List price">
    <button data-act="lp" data-d="1000" aria-label="One thousand more">+1K</button><button data-act="lp" data-d="5000" aria-label="Five thousand more">+5K</button></div></label>
    <div class="chips">${[-0.03, 0, 0.03, 0.06].map(k => [k, round(mid * (1 + k), 1000) - 100]).map(([k, v]) => `<button data-act="lp-set" data-v="${v}" aria-pressed="${Math.abs(v - price) <= 100}">${k ? `${k > 0 ? '+' : '−'}${Math.abs(k * 100)}%` : 'Agent\'s number'}</button>`).join('')}</div>`;
}

// What the agent says about a listing that isn't selling (sim.js dropTo): the price to drop to, why, what the flip comes
// to there, and a button that does it.
function dropAdvice(G, d) {
  const to = S.dropTo(G, d), s = d.sale;
  if (!to) return '';
  const said = `${plural(s.weeks, 'week')}, ${plural(s.showings, 'showing')} and ${s.offers ? plural(s.offers, 'offer') : 'no offers'}`;
  const why = s.agentMid && s.price > 1.02 * s.agentMid ? `${said}: it's priced over what the agent said to list it at.`
    : S.listedValue(G, d) < 0.985 * S.saleValue(G, d, false) * S.staleShare(s.weeks, d.house) ? `${said}: buyers like this house less than the recent sales suggest.` : `${said}: buyers are paying less than when you listed it.`;
  return `<div class="confirm drop-advice"><p><b>The agent would drop it to ${$(to)}.</b> ${why}</p>${saleLine(G, d, to, false).replace('At this price', 'There')}
    <button class="btn primary wide" data-act="drop-to">Drop it to ${$(to)}</button></div>`;
}

function listed(G, d, ui) {
  const s = d.sale, a = S.agentRange(G, d), rt = S.rentTerms(G);
  const price = ui.listPrice ?? s.price;
  return [
    ['listed', `<div class="page">
    <div class="stats">
      <div><small>Listed at</small><b>${$(s.price, { short: true })}</b><span>${s.drops ? plural(s.drops, 'price drop') : `started ${$(s.start, { short: true })}`}</span></div>
      <div><small>On market</small><b>${plural(s.weeks, 'wk')}</b><span>${plural(s.offers, 'offer')} so far</span></div>
      <div><small>Showings</small><b>${s.lastShowings ?? 0}</b><span>this week, ${s.showings} total</span></div>
    </div>
    ${dropAdvice(G, d) || `<p class="small">The agent's range today: ${$(a.lo)}–${$(a.hi)}.</p>`}
    ${HOODS[d.house.hood].buyers.fha && d.ownedWeek != null && G.week < S.fhaFrom(d) ? `<p class="small">FHA buyers can sign from ${day(S.fhaFrom(d))}, once you've owned it more than 90 days.</p>` : ''}
    ${marketLine(G, s.week, 'listed')}
    ${KEEP_GOING}
  </div>`],
    ['price', `<div class="page"><details class="alt" data-details="price"${ui.open?.price ? ' open' : ''}><summary>Change the price</summary>
      ${priceField(price, a.mid)}
      ${saleLine(G, d, price, false)}
      <button class="btn" data-act="reprice" data-live="reprice"${price === s.price ? ' disabled' : ''}>Change it to ${$(price)}</button>
    </details></div>`],
    ['alt', `<div class="page"><details class="alt" data-details="other"${ui.open?.other || ui.confirmRent ? ' open' : ''}><summary>Rent it out or sell it as-is</summary>
      ${rentLine(rt)}
      <button class="btn${ui.confirmRent ? ' primary' : ''}" data-act="rent"${rt.ok ? '' : ' disabled'}>${rt.needs.length ? S.tenantLine(rt.needs) : !rt.cash ? 'Not enough cash to refinance' : ui.confirmRent ? 'Yes: take it off the market and rent it' : `Rent it out at about ${$(rt.rent)} a month`}</button>
      <button class="btn" data-act="asis">Get an investor's offer</button>
    </details>
  </div>`],
  ];
}

function contract(G, d) {
  const k = d.contract;
  const step = (done, label) => `<li class="${done ? 'done' : ''}">${label}</li>`;
  return `<div class="page">
    <div class="stats">
      <div><small>Sale price</small><b>${$(k.price, { short: true })}</b><span>${S.buyerName(k.type)} buyer</span></div>
      <div><small>Closing</small><b>${day(k.close)}</b><span>in ${plural(Math.max(0, k.close - G.week), 'week')}</span></div>
      <div><small>Credits</small><b>${$((k.credit || 0) + (k.concession || 0), { short: true })}</b><span>to the buyer</span></div>
    </div>
    <ol class="steps">${step(true, 'Offer accepted')}${step(k.inspected, k.type === 'cash' ? 'Inspection (cash buyers sometimes skip it)' : 'Buyer\'s inspection')}${k.type !== 'cash' ? step(k.appraised, 'Appraisal') : ''}${step(false, 'Closing')}</ol>
  </div>`;
}

// A house rented out (a rental the cash ran out on, while its choice is up; or, in a save from before rentals ran on
// their own, the house on the go): past its first year, the weeks left in this year's lease.
function renting(G, d) {
  const r = d.rental;
  return `<div class="page"><div class="stats">
    <div><small>Rent</small><b>${$(r.rent)}</b><span>a month</span></div>
    <div><small>Lease</small><b>${52 - (r.weeks % 52)} wk</b><span>${r.weeks < 52 ? 'left, then you sell it' : 'left this year'}</span></div>
    <div><small>Collected</small><b>${$(d.ledger.rent, { short: true })}</b><span>${$(d.ledger.rentCosts, { short: true })} out</span></div>
  </div></div>`;
}

// The newest 14 notes, newest first; the rest folded under them.
const noteLi = e => `<li class="t-${e.tone}"><span>${day(e.w)}</span>${esc(e.text)}</li>`;
function logView(d, ui) {
  const older = d.log.slice(0, -14).reverse();
  return `<div class="page"><h3 class="h" id="notes">Notes</h3><ul class="log">${d.log.slice(-14).reverse().map(noteLi).join('')}</ul>
    ${older.length ? `<details class="more-notes" data-details="notes"${ui.open?.notes ? ' open' : ''}><summary>All ${d.log.length} notes</summary><ul class="log">${older.map(noteLi).join('')}</ul></details>` : ''}</div>`;
}

// ---------- Decisions ----------
export function decision(G, ui) {
  const d = G.deal, p = d?.pending;
  if (!p) return null;
  const h = d.house;
  const opt = (c, label, sub, primary) => `<button class="btn${primary ? ' primary' : ''}" data-act="resolve" data-c="${c}"><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</button>`;
  let head = '', body = '', opts = '';
  switch (p.kind) {
    case 'inspection': {
      head = 'The inspection report';
      // Each problem with its picture, the one the sheet that finds it shows, and what fixing it comes to with the plan
      // as it stands, on the right: some fixes force more work (a rewire, a repipe), and the problem's own part is said
      // under its name. Then what the plan makes with all of it fixed, against what it made at your offer.
      body = p.found.length
        ? `<p>The inspector found:</p><ul class="items found">${p.found.map(f => {
          const full = S.estimateFix(d, f.iid), is = ISSUES[f.iid];
          return `<li><span class="pic">${problem(h, d.levels, f.iid, { decorative: true })}</span><span>${esc(f.name)}${full > f.cost ? `<br><span class="small muted">${$(f.cost)}, plus ${FORCES[is.area]?.[is.needs] || 'the work it forces'}</span>` : ''}</span><b>${$(full)}</b></li>`;
        }).join('')}</ul>${withFound(G, d, p.found)}<p class="small muted">Inspections never find everything.</p>`
        : '<p>Nothing major turned up. That doesn\'t mean nothing is there.</p>';
      if (p.refused) body += '<p class="warn">The seller won\'t give a credit.</p>';
      opts = `<button class="btn" data-act="insp-choice" data-c="walk"><span>Walk away</span><small>lose the ${$(d.ledger.inspection)} fee</small></button>
        ${p.found.length && !p.asked ? '<button class="btn" data-act="insp-choice" data-c="credit"><span>Ask for a credit</span><small>the seller may say no</small></button>' : ''}
        <button class="btn primary" data-act="insp-choice" data-c="proceed"><span>Go ahead and close</span><small>${d.financing === 'cash' ? 'in two weeks' : 'in three weeks'}</small></button>`;
      break;
    }
    case 'issue': {
      const is = ISSUES[p.iid];
      head = p.known ? `As expected: ${is.name.toLowerCase()}` : `Found: ${is.name.toLowerCase()}`;
      // One that showed itself while the house sat listed says what happened first (the basement water's own
      // description already starts with the rain).
      const lead = p.late && p.iid !== 'water' && S.LEAKED[p.iid] ? `${S.LEAKED[p.iid]} ` : '';
      // The problem itself, drawn: what the crew opened up.
      body = `<div class="solo">${problem(h, d.levels, p.iid)}</div><p>${esc(lead + is.text)}</p>`;
      // With no job under way there's nothing to add it to: the fix is paid for at once and takes no extra time.
      opts = opt('fix', 'Fix it properly', d.phase === 'reno' ? `${$(p.cost)} and more time` : `${$(p.cost)}, paid now`, true)
        + (is.safety ? '' : opt('patch', 'Patch it', `${$(S.patchCost(h, p.iid))}; a buyer's inspector may still find it`))
        + opt('leave', 'Leave it and disclose it', is.safety ? 'FHA buyers can\'t close; others want the full cost' : 'buyers will want a credit');
      break;
    }
    case 'sloppy': head = `Sloppy work on the ${AREAS[p.area].name.toLowerCase()}`; body = `<p>The crew rushed it. ${SLOPPY[p.area] || SLOPPY.paint} It won't fool a buyer.</p>`;
      opts = opt('redo', 'Make them redo it', `${$(p.redo)} in materials, plus ${S.weeks(p.weeks)} of work`, true) + opt('keep', 'Live with it', 'it counts as one level worse'); break;
    case 'walkoff': head = 'The crew walked off the job';
      body = `<p>${CONTRACTORS.budget.name} took the deposit and stopped answering. ${$(p.lost)} is gone, and ${$(p.left)} of work is left.</p>`;
      // What a new crew adds to the rest of the job, as resolve charges it.
      opts = opt('gc', 'Hire Northgate Builders', `about ${$(round(S.newCrewExtra(d, 'gc'), 100))} more for the rest · licensed, starts in ${plural(S.crewStart(G, 'gc'), 'week')}`, true)
        + opt('another', 'Find another handyman', `about ${$(round(S.newCrewExtra(d, 'budget'), 100))} more for the rest · starts in 2 weeks, same risks`); break;
    case 'done': {
      // The payoff: the house as you bought it against as it is now, then the job's weeks and money and what the agent
      // would put it at.
      head = 'The work is done';
      const a = S.agentRange(G, d), over = p.spent > p.planned * 1.03, k = n => $(n, { short: true });
      // The agent's range, short enough for a third of a phone: '$230–250K'.
      const lo = k(a.lo), hi = k(a.hi), range = /[KM]$/.test(lo) && lo.slice(-1) === hi.slice(-1) ? `${lo.slice(0, -1)}–${hi.slice(1)}` : `${lo}–${hi}`;
      body = `<p>The crew's gone. Here's what you bought and what you have now.</p>
        <div class="reveal">${views(ui)}${reveal(h, d, ui, 'Done', 'staged')}</div>
        <div class="stats done-tiles">
          <div><small>Weeks</small><b>${p.weeks}</b><span>estimate ${p.est}</span></div>
          <div class="${over ? 'down' : ''}"><small>Spent</small><b>${k(p.spent)}</b><span>of ${k(p.planned)} planned</span></div>
          <div><small>Worth</small><b>${k(a.mid)}</b><span class="range">${range}</span></div>
        </div>`;
      opts = opt('ok', 'Get it ready to list', '', true); break;
    }
    case 'crisis': {
      head = 'You\'re out of cash';
      // The bills that ran it out, for where the house is: interest only on a loan.
      const bills = d.phase === 'reno' ? [d.loan && 'interest', 'taxes', 'the crew'] : d.phase === 'renting' ? [d.loan && 'the mortgage', 'taxes', 'insurance', 'upkeep'] : [d.loan && 'interest', 'taxes', 'insurance', 'utilities'];
      const terms = `15% and 3 points: ${$(round(p.amount * 0.03, 10))} now, then about ${$(p.amount * 0.15 / 52)} a week`;
      // The cash ran out with no house on the go, and this is the rental worth the most to you, its tenant still in:
      // borrowing keeps it rented; selling brings it back to be sold.
      if (p.rental) {
        body = `<p>You're ${$(-G.cash)} short with no house on the go, and this is the rental worth the most to you. Borrow, and the tenant stays: the loan and its interest go on this rental's ledger. Or sell it: the tenant moves out and it comes back to be sold.</p>`;
        opts = opt('borrow', `Borrow ${$(p.amount)} from a private lender`, `${terms} · the tenant stays`, true) + opt('sell', 'Sell it', 'the tenant moves out: borrow to list it, or sell it as-is');
        break;
      }
      // A rental brought back this week to be sold because the cash ran out with no house on the go: say why it's here
      // (and, once the private lender has lent on it, that it sells as-is).
      const back = d.phase === 'ready' && d.log.some(e => e.w === G.week && /^Out of cash, so this one has to be sold/.test(e.text));
      // No Borrow because the private loan, less its points, wouldn't cover what you're short: what it would have been.
      const wont = p.wontCover ? `The private lender would lend only ${$(p.amount)}, ${$(p.amount - round(p.amount * 0.03, 10))} after its points, so it sells as-is.` : '';
      body = back ? `<p>You're ${$(-G.cash)} short with no house on the go, so the rental worth the most to you comes back to be sold, and its tenant has moved out. ${p.canBorrow ? 'Borrow to carry it while you list it, or sell it as-is.' : wont || 'The private lender has already lent on it, so it sells as-is.'}</p>`
        : `<p>The bills don't stop: ${bills.filter(Boolean).join(', ')}. You're ${$(-G.cash)} short.</p>${wont ? `<p>${wont}</p>` : ''}`;
      opts = (p.canBorrow ? opt('borrow', `Borrow ${$(p.amount)} from a private lender`, terms, true) : '') + opt('sell', `Sell it as-is for ${$(p.offer)}`, `an investor closes in two weeks · ${gain(S.flipNetAt(G, p.offer, 0, 2, true))} on this flip`, !p.canBorrow);
      break;
    }
    case 'wholesale': head = 'An investor\'s offer';
      body = `<p>An investor will pay <b>${$(p.offer)}</b> for it as it stands, closing in two weeks with no commission.</p><p class="small muted">They do their own math: their profit, and what an inspection would likely turn up.</p>`;
      opts = opt('keep', 'No thanks') + opt('sell', `Sell for ${$(p.offer)}`, `${gain(S.flipNetAt(G, p.offer, 0, 2, true))} on this flip`, true); break;
    case 'offer': case 'final': {
      const s = d.sale;
      head = p.kind === 'final' ? 'Their last offer' : `An offer${p.multiple ? ', one of several' : ''}`;
      body = `<div class="offer-card"><b>${$(p.amount)}</b><span>from ${S.buyerLabel(p.type)}, closing in ${p.weeks} weeks${p.concession ? `, asking ${$(p.concession)} toward closing costs` : ''}</span></div>
        <p class="small">You're listed at ${$(s.price)}. ${p.type === 'cash' ? 'Cash buyers close fast and don\'t need an appraisal.' : p.type === 'fha' ? 'FHA loans come with a strict appraisal and required repairs.' : 'A conventional loan needs an appraisal.'}</p>`;
      const mid = round((s.price + p.amount) / 2, 500);
      // What each answer would leave you with if the sale closes, counting the credits their inspector will want for
      // what's known (a counter keeps the same closing-cost request).
      const credits = S.expectedCredits(d, d.levels, G), at = price => S.flipNetAt(G, price, credits + p.concession, p.weeks);
      if (credits) body += `<p class="small muted">The figures count about ${$(credits)} in credits for what their inspector will find: ${esc(creditNames(d))}.</p>`;
      // An offer under what near your price means (nearPrice, the coach's number): the halfway counter is the button that
      // stands out (or, with no halfway, the counter at your price), not Accept. Only which one is coloured changes.
      const counters = p.kind === 'offer' && p.amount < s.price, half = counters && mid > p.amount && mid < s.price;
      const low = counters && p.amount < nearPrice(s.price);
      opts = opt('decline', 'Turn it down') + (counters ? opt('list', `Counter at ${$(s.price)}`, `${gain(at(s.price))} if they take it`, low && !half) + (half ? opt('mid', `Counter at ${$(mid)}`, `${gain(at(mid))} if they take it`, low) : '') : '')
        + opt('accept', `Accept ${$(p.amount)}`, `${p.concession ? `they want ${$(p.concession)} toward closing · ` : ''}${gain(at(p.amount))} on this flip`, !low);
      // During the guided first flip, what near your price means, under the heading.
      const step = p.kind === 'offer' && coachStep(G, { screen: 'deal' });
      if (step) body = `<div class="coach"><p><b>${step[0]} of ${STEPS}</b> ${step[1]}</p></div>${body}`;
      break;
    }
    case 'buyerInspection': head = 'The buyer\'s inspection';
      body = `<p>Their inspector wrote up:</p><ul class="items">${p.items.map(i => `<li><span>${esc(i.label)}${includes(i)}</span><b>${$(i.amount)}</b></li>`).join('')}</ul><p>They want ${S.an($(p.amount))} <b>${$(p.amount)}</b> credit at closing.</p>`
        // Offered half and turned down: the sheet comes back without that choice, and says why.
        + (p.halfTried ? `<p class="warn">They turned down ${$(round(p.amount / 2, 100))}. They want the full ${$(p.amount)}.</p>` : '');
      {
        const k = d.contract, left = Math.max(0, k.close - G.week), at = c => S.flipNetAt(G, k.price, c, left);
        opts = opt('refuse', 'Refuse', `they may walk · ${gain(at(0))} if they let it go`) + (p.halfTried ? '' : opt('half', `Offer ${$(round(p.amount / 2, 100))}`, `half · ${gain(at(round(p.amount / 2, 100)))} if they take it`))
          + opt('credit', `Give the ${$(p.amount)} credit`, `${gain(at(p.amount))} on this flip`, true);
      }
      break;
    case 'fha': head = 'Repairs the FHA lender requires';
      body = `<p>The FHA appraiser flagged items that have to be fixed before the loan can close:</p><ul class="items">${p.items.map(i => `<li><span>${esc(i.label)}${includes(i)}</span><b>${$(i.fix)}</b></li>`).join('')}</ul>`;
      opts = opt('walk', 'Don\'t do them', 'the deal dies') + opt('fix', `Do the repairs: ${$(p.cost)}`, `pushes closing two weeks · ${gain(S.flipNetAt(G, d.contract.price, p.cost, Math.max(0, d.contract.close - G.week) + 2))} on this flip`, true); break;
    case 'appraisal': head = 'The appraisal came in low';
      body = `<p>The appraiser says <b>${$(p.appraised)}</b>. You're under contract at ${$(p.price)}. The lender won't lend on the gap.</p>`;
      {
        const split = round((p.price + p.appraised) / 2, 500), at = price => S.flipNetAt(G, price, 0, Math.max(0, d.contract.close - G.week));
        opts = opt('hold', 'Hold your price', `they may walk · ${gain(at(p.price))} if they bring the cash`) + opt('split', `Split it: ${$(split)}`, `they may walk · ${gain(at(split))} if they take it`)
          + opt('match', `Drop to ${$(p.appraised)}`, `${gain(at(p.appraised))} on this flip`, true);
      }
      break;
    case 'news': head = 'The deal fell through';
      body = `<p>${esc(p.text)}</p>${/Back on the market\.$/.test(p.text) || !d.sale ? '' : `<p class="small muted">It's back on the market at ${$(d.sale.price)}.</p>`}`; opts = opt('ok', 'OK', '', true); break;
    default: head = 'Something happened'; opts = opt('ok', 'OK', '', true);
  }
  return sheet(`decision:${p.kind}:${idOf(p)}`, head, [
    ['head', `<div class="sheet-head"><h3>${esc(head)}</h3></div>`],
    ['body', body],
    ['opts', `<div class="opts">${opts}</div>`],
  ], 'decide');
}

// On the inspection report, with a plan: what it makes with what the inspector found fixed (each at what its fix
// comes to with the plan, as the rows say), against what it made at your offer, coloured like the offer sheet's verdict
// with the fixes counted as work: 'With all of it fixed, your plan makes about $17,000 (it was $40,000).'
function withFound(G, d, found) {
  if (!AREA_IDS.some(a => d.plan[a])) return '';
  const p = S.projections(G, d.house, d.levels, d.plan, d.contractor, d.price, d.financing);
  const fix = found.reduce((t, f) => t + S.estimateFix(d, f.iid), 0), now = p.profit - fix;
  const o = outlook({ ...p, profit: now, max70: Math.max(0, p.max70 - fix) }, d.price);
  const amt = n => $(round(Math.abs(n), 1000)), was = round(p.profit, 1000);
  const then = !was ? 'it about broke even' : was > 0 ? `it was ${amt(was)}` : `it lost about ${amt(was)}`;
  const text = !round(now, 1000) ? `your plan about breaks even (${then})` : `your plan ${now < 0 ? 'loses' : 'makes'} about <b class="${{ good: 'up', thin: 'thin', loss: 'down' }[o]}">${amt(now)}</b> (${then})`;
  return `<p class="small insp-net" data-verdict="${o}">With ${found.length > 1 ? 'all of it' : 'it'} fixed, ${text}.</p>`;
}

// ---------- The ledger ----------
// A ledger's picture: the house as you bought it against as you sold it, outside or in (ledgerTab), each drawing on its
// own (for the slider, and for the picture Save the before and after makes). aspect: its height over its width.
const ledgerKey = sum => `${sum.id}:${sum.closedWeek}`;
export const ledgerTab = (ui, sum) => (ui.ledgerTab?.key === ledgerKey(sum) ? ui.ledgerTab.tab : ['curb', 'roof'].some(a => sum.levels[a] !== sum.startLevels[a]) ? 'outside' : 'inside');
export function beforeAfter(sum, tab) {
  const h = sum.house;
  return tab === 'outside'
    ? { before: exterior(h, sum.startLevels, { label: 'When you bought it' }), after: exterior(h, sum.levels, { label: 'When you sold it', phase: sum.how === 'wholesale' ? '' : 'sold' }), aspect: 250 / 400 }
    : { before: cutaway(h, sum.startLevels, { furnish: 'old', label: 'Inside, when you bought it' }), after: cutaway(h, sum.levels, { furnish: sum.staged ? 'staged' : 'empty', label: 'Inside, when you sold it' }), aspect: 300 / 400 };
}
// In thousands, with one decimal under $10K: $0.4K, $9.8K, $22K.
const thousands = n => { const a = Math.abs(n); return a < 50 ? '$0' : a < 9950 ? `$${(a / 1000).toFixed(1)}K` : `$${Math.round(a / 1000)}K`; };
// What the flip did with your cash, under the profit. Cash below zero at the end: all you started with gone and more,
// which a percentage doesn't say. A loss says what came back of the cash put in (a percentage of a loss read 100%
// whenever none did). A house rented out first counts the most cash it had in it, not what you started with (the run
// went on without it), so below zero it says how far on its own. So does a flip that didn't lose all it tied up, when
// your rentals took the cash below zero meanwhile. Under $500 isn't a figure to go on: a rental's ledger closed before
// that was counted could keep $1, so it's left out.
function cashLine(sum) {
  const k = n => $(n, { short: true }), put = k(sum.invested), known = sum.invested >= 500;
  const short = sum.endCash < 0 ? k(-sum.endCash) : '', rented = sum.rented || sum.how === 'rental';
  const none = sum.invested + sum.profit < 500;
  if (short && known && !rented && none) return `You lost the ${put} you started with and came out ${short} short.`;
  const pct = Math.round(sum.roi * 100);
  const said = !known ? '' : sum.profit >= 0 ? `${S.an(pct) === 'an' ? 'An' : 'A'} ${pct}% return on the ${put} of your cash it tied up.`
    : `You put ${put} of your cash into it and ${none ? 'none of it came back' : `got ${k(sum.invested + sum.profit)} back`}.`;
  return [said, short && `You came out ${short} short.`].filter(Boolean).join(' ');
}
// past: a flip of a past run (G is that run's kept record): it leads back to that run's record.
export function ledger(G, ui, sum, fresh, past = false) {
  if (!sum) return [['x', '<div class="page"><p>No ledger.</p></div>']];
  const out = [];
  // The stamp and the profit's colour: green for a flip, amber for a thin one (under 5% of the sale), red for a flop.
  const verdict = S.verdictOf(sum), tone = S.VERDICT_TONE[verdict];
  // (A ledger just closed isn't among the run's flips yet.)
  const rank = rankLine(sum, fresh ? G.flips.concat(sum) : G.flips, past);
  const how = sum.rented ? `Rented out ${S.rentSpan(sum.rented)}, then sold${sum.how === 'wholesale' ? ' as-is' : ''}.` : sum.how === 'wholesale' ? 'Sold as-is.' : sum.how === 'rental' ? 'Rented a year, then sold.' : '';
  out.push(['head', `<div class="page">${past ? `<button class="back" data-act="past" data-seed="${G.seed}">${ICON.back}<span>The run's record</span></button>` : ''}<div class="headline"><h2>${esc(sum.address)}</h2><p>${HOODS[sum.hood].name} · ${plural(sum.weeks, 'week')} from closing to closing</p></div>
    <div class="verdict ${tone}${fresh ? ' land' : ''}"><span class="stamp">${verdict}</span><b>${sum.profit >= 0 ? '' : '−'}${$(Math.abs(sum.profit))}</b><small>${[how, cashLine(sum)].filter(Boolean).join(' ')}</small></div>${rank ? `<p class="rank">${rank}</p>` : ''}</div>`]);
  // The house as you bought it against as you sold it, outside or in: on the inside when nothing outside changed (curb
  // appeal, the roof). Sold furnished if it was staged, otherwise empty; an investor's sale has no sign. The choice is
  // this ledger's own, kept while it's open.
  const key = ledgerKey(sum), tab = ledgerTab(ui, sum), art = beforeAfter(sum, tab);
  out.push(['art', `<div class="art-wrap">${views(ui, '', tab, `data-act="ledger-tab" data-key="${esc(key)}"`)}${slider(art.before, art.after, 'Bought', 'Sold', 42)}</div>`]);
  const order = AREA_IDS.map(a => AREAS[a].name);
  const lines = sum.lines.map(l => {
    // Renovation by area in the order used everywhere else (Inside, Outside, Systems), older ledgers included.
    const sub = l.areas ? l.areas.slice().sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)) : l.items;
    // Items show without a sign, except one that goes against the rest (a fix not finished before an as-is sale).
    const subSum = sub ? sub.reduce((a, [, v]) => a + v, 0) : 0;
    return `<li class="${l.strong ? 'strong' : ''}"><div><span>${esc(l.label)}</span><b class="${l.amount < 0 ? 'down' : 'up'}">${l.amount < 0 ? '−' : '+'}${$(Math.abs(l.amount)).replace('−', '')}</b></div>${sub?.length ? `<ul>${sub.map(([n, v]) => `<li><span>${esc(n)}</span><b>${v * subSum < 0 ? '−' : ''}${$(Math.abs(v))}</b></li>`).join('')}</ul>` : ''}</li>`;
  }).join('');
  out.push(['lines', `<div class="page"><h3 class="h">Where the money went</h3><ul class="ledger">${lines}<li class="total"><div><span>${sum.profit >= 0 ? 'Profit' : 'Loss'}</span><b class="${tone}">${sum.profit >= 0 ? '' : '−'}${$(Math.abs(sum.profit))}</b></div></li></ul></div>`]);
  if (sum.perArea.length) {
    const max = Math.max(...sum.perArea.map(p => Math.max(p.spent, p.added, 1)));
    // On a sale to an investor the rows say what the investor paid for the work; otherwise what it added in the agent's
    // estimate, or saved at the buyer's inspection (a failing system put right). Older ledgers keep the agent's caption.
    const investor = sum.worthBy === 'investor';
    const caption = investor ? 'What each part of the work cost, against what the investor paid for it. Investors pay for finished work, not started work.'
      : `What each part of the job cost, against what it added in the agent's estimate${sum.perArea.some(p => p.saved) ? ', or saved at the buyer\'s inspection' : ''}.`;
    const note = p => [p.half && 'Half done', ISSUES[p.forcedBy] && `because of the ${ISSUES[p.forcedBy].name.toLowerCase()}`, p.saved && `incl. ${$(p.saved)} a buyer would have asked off`].filter(Boolean).join(' · ');
    out.push(['areas', `<div class="page"><h3 class="h">What the work was worth</h3><p class="small muted">${caption}</p>
      <div class="worth">${sum.perArea.map(p => `<div class="w-row"><span>${AREAS[p.area].name}<small>${esc(p.label || (p.tier ? tierName(p.area, p.tier) : 'Required fix'))}</small></span>
        <div class="bars"><i class="spent" style="width:${(100 * p.spent / max).toFixed(1)}%"></i><i class="added" style="width:${(100 * Math.max(0, p.added) / max).toFixed(1)}%"></i></div>
        <em class="${p.added >= p.spent ? 'up' : 'down'}">${p.added >= p.spent ? '+' : '−'}${thousands(p.added - p.spent)}</em>${note(p) ? `<p class="w-note">${note(p)}</p>` : ''}</div>`).join('')}
      <p class="legend"><i class="spent"></i>Cost <i class="added"></i>${investor ? 'What the investor paid for it' : 'Added to the price'}</p></div></div>`]);
  }
  if (sum.lessons.length) out.push(['lessons', `<div class="page"><h3 class="h">What happened</h3><ul class="lessons">${sum.lessons.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`]);
  // Every note the flip wrote, in order, folded away (flips closed before the notes were kept have none).
  if (sum.log?.length) out.push(['weeks', `<div class="page"><details class="more-notes" data-details="ledger-log"${ui.open?.['ledger-log'] ? ' open' : ''}><summary>Week by week</summary><ul class="log">${sum.log.map(noteLi).join('')}</ul></details></div>`]);
  // Save the before and after: a picture of the two drawings with the stamp and the profit, offered to the share sheet
  // or as a download once it's made (ui.pic, for this ledger). Not in the one-file copy (ui.single), whose host may
  // block downloads.
  if (!ui.single) {
    const pic = ui.pic?.key === key ? ui.pic : null;
    out.push(['save', `<div class="page save-pic">${pic ? `<figure><img src="${pic.url}" alt="${esc(`${sum.address}, when you bought it and when you sold it: ${verdict}, ${sum.profit >= 0 ? '' : '−'}${$(Math.abs(sum.profit))}`)}" width="${pic.w}" height="${pic.h}"></figure>
      <div class="actions">${pic.share ? '<button class="btn" data-act="share-pic">Share it</button>' : ''}<a class="btn${pic.share ? '' : ' primary'}" href="${pic.url}" download="${esc(pic.name)}">Download it</a></div>`
      : `<button class="btn wide" data-act="save-pic" data-key="${esc(key)}"${ui.picking ? ' disabled' : ''}>Save the before and after</button>`}</div>`]);
  }
  out.push(['go', `<div class="page"><div class="actions">${fresh ? '<button class="btn primary wide" data-act="finish">Back to the listings</button>' : past ? `<button class="btn wide" data-act="past" data-seed="${G.seed}">All the run's flips</button>` : '<button class="btn wide" data-act="go" data-to="record">All your flips</button>'}</div></div>`]);
  return out;
}

// ---------- Record ----------
// row: a past run's line in Past runs, with G its kept record (sim.js archiveRun), read-only: it says how the run went
// and leads back to the menu, and its flips open their ledgers there.
export function record(G, row = null) {
  // (The run being played counts a house sold whose ledger is still up: it opens from its own screen.)
  const past = !!row, f = past ? G.flips : S.flipsSoFar(G), closed = f.length > G.flips.length;
  const won = f.filter(x => x.profit > 2000).length, lost = f.filter(x => x.profit < -2000).length, even = f.length - won - lost;
  const total = f.reduce((s, x) => s + x.profit, 0);
  // Inspection fees lost on houses you walked away from belong to no flip. Cash moves only with a house or with them,
  // so they're what's left of the start plus every flip and what your rentals have moved (bought, fixed, rented), once
  // the cash (or, with a house on the go, the cash before it) is taken away. A past run's are as it ended.
  const facts = past ? G : S.recordFacts(G), rent = facts.rentRows, inRentals = facts.inRentals, before = facts.before;
  // Each flip, a row that opens its ledger; the best (the most made), on its own above them once there are two.
  const flipRow = (x, i) => `<li><button ${closed && i === G.flips.length ? 'data-act="go" data-to="deal"' : `data-act="${past ? 'past-flip' : 'flip'}" data-i="${i}"`}><span><b>${esc(x.address)}</b><small>${HOODS[x.hood].name} · ${plural(x.weeks, 'wk')}${[(x.rented || x.how === 'rental') && 'rented', x.how === 'wholesale' && 'as-is'].filter(Boolean).map(t => ` · ${t}`).join('')}</small></span><em class="${S.VERDICT_TONE[S.verdictOf(x)]}">${x.profit >= 0 ? '+' : '−'}${thousands(x.profit)}</em></button></li>`;
  const best = f.length >= 2 ? f.reduce((b, x, i) => (x.profit > f[b].profit ? i : b), 0) : -1;
  const fees = round(S.startCash(G) + total + inRentals - before, 10);
  const sumUp = fees >= 50 || rent.length ? `<ul class="sum-up">
      <li><span>Started with</span><b>${$(S.startCash(G))}</b></li>
      <li><span>Net from ${past ? 'its' : 'your'} flips</span><b>${total >= 0 ? '+' : ''}${$(total)}</b></li>
      ${rent.length ? `<li><span>${past ? 'Its' : 'Your'} rentals${past ? '' : ' so far'}: what they cost${past ? '' : ' you'}, less the rent</span><b>${inRentals < 0 ? '−' : '+'}${$(Math.abs(round(inRentals, 10)))}</b></li>` : ''}
      ${fees >= 50 ? `<li><span>Inspection fees on houses ${past ? 'it' : 'you'} walked away from</span><b>−${$(fees)}</b></li>` : ''}
      <li class="total"><span>${facts.house ? (past ? 'Cash before the house it ended with' : 'Cash before the house you\'re working on') : past ? 'Cash at the end' : 'Cash now'}</span><b>${$(before)}</b></li>
    </ul>` : '';
  // Rentals, one line each: how long it's been rented, what it clears a month now, what it's worth (the agent's number)
  // and what's owed on it, and what it has cleared so far.
  const rentList = rent.length ? `<h3 class="h">${past ? 'Its' : 'Your'} rentals</h3><ul class="flips rent-rows">${rent.map(r => {
    const { net, owe, sofar } = r;
    return `<li><div class="rent-row"><span><b>${esc(r.address)}</b><small>${HOODS[r.hood].name} · rented ${S.rentSpan(r.weeks)} · ${!net ? 'breaks even' : net > 0 ? `clears ${$(net)}` : `loses ${$(-net)}`} a month · worth ${$(r.worth, { short: true })}${owe ? `, owe ${$(owe, { short: true })}` : ''}</small></span><em class="${sofar > 2000 ? 'up' : sofar < -2000 ? 'down' : ''}">${sofar >= 0 ? '+' : '−'}${thousands(sofar)}</em></div></li>`;
  }).join('')}</ul>` : '';
  // Milestones reached, with when, and the win among them; after the win, the targets still to aim for.
  // (The win's own line says how many years, so the one for under five isn't said again.)
  const marks = S.marksOf(G).filter(m => !(G.won && m.id === 'fast')).map(m => [m.w, S.markLine(m, G)]);
  if (G.won) marks.push([G.won.week, `${$(GOAL)} in cash, in ${(G.won.week / 52).toFixed(1)} years`]);
  marks.sort((a, b) => a[0] - b[0]);
  const have = new Set(S.marksOf(G).map(m => m.id));
  const next = G.won && !past ? [S.TARGETS.find(t => !have.has(`cash:${t}`)) && `${$(S.TARGETS.find(t => !have.has(`cash:${t}`)))} in cash`, !have.has('every') && 'A flip that made money in every neighborhood', !have.has('clean') && 'A flip sold with no credits to the buyer'].filter(Boolean) : [];
  const milestones = marks.length ? `<h3 class="h">Milestones</h3><ul class="marks">${marks.map(([w, t]) => `<li><span>${when(w)}</span>${esc(t)}</li>`).join('')}</ul>
    ${next.length ? `<h4 class="marks-next">Next to aim for</h4><ul class="marks next">${next.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}` : '';
  return [['rec', `<div class="page">
    ${past ? `<button class="back" data-act="title">${ICON.back}<span>Menu</span></button>` : ''}
    <div class="headline"><h2>${past ? 'A past run' : 'Your record'}</h2><p>${past ? `${runLine(row)} · started with ${$(S.startCash(G))}` : `${plural(f.length, 'flip')} in ${((G.week) / 52).toFixed(1)} years · ${G.mode ? `${S.modeOf(G).name} · ` : ''}started with ${$(S.startCash(G))}`}</p></div>
    ${chart(G, past ? G.worth : S.worth(G), f)}
    <div class="stats four"><div><small>Made money</small><b>${won}</b></div><div><small>Broke even</small><b>${even}</b></div><div><small>Lost money</small><b>${lost}</b></div><div><small>Net</small><b class="${total >= 0 ? 'up' : 'down'}">${$(total, { short: true })}</b></div></div>
    ${sumUp}
    ${milestones}
    ${rentList}
    ${byHood(f)}
    ${best >= 0 ? `<h3 class="h">Best flip</h3><ul class="flips">${flipRow(f[best], best)}</ul>` : ''}
    ${f.length && (rent.length || best >= 0) ? `<h3 class="h">${past ? 'Its' : 'Your'} flips</h3>` : ''}
    ${f.length ? `<ul class="flips">${f.map(flipRow).reverse().join('')}</ul>` : '<p class="muted">No flips yet.</p>'}
    ${past ? '' : `<div class="actions"><button class="btn ghost" data-act="title">Menu</button>${G.over ? '<button class="btn primary" data-act="new-now">Start a new run</button>' : ''}</div>`}
  </div>`]];
}

// A past run without a kept record (one that ended before records were kept, or more than five runs ago): its line.
export function pastHead(row) {
  return [['rec', `<div class="page">
    <button class="back" data-act="title">${ICON.back}<span>Menu</span></button>
    <div class="headline"><h2>A past run</h2><p>${runLine(row)}</p></div>
    <p class="muted">Its record wasn't kept: only the last ${S.RECORDS} runs that ended keep theirs.</p>
  </div>`]];
}
// Under a past run: its town, to play again from the start (asked first when it would end a run in progress), or to
// share as a link (ui.shareLink: the link, in a field to copy from, when it couldn't go to the share sheet or the
// clipboard).
export function townAgain(G, ui, row) {
  const town = S.townOf(row), mode = modeFor(row), data = `data-town="${town}" data-mode="${mode}"`;
  return [['again', `<div class="page"><h3 class="h">This town</h3>
    <p class="small">Play it again from the start, in ${MODES[mode].name}: the same first houses for sale and the same recent sales, until your choices take the run somewhere else. Or share it: whoever opens the link starts where this run did.</p>
    ${ui.confirmTown ? `<div class="confirm"><p>Play this town again? Your run in progress ends here. ${keptLine(G)}</p><div class="actions"><button class="btn" data-act="keep-run">Keep playing</button><button class="btn primary" data-act="replay" ${data} data-sure="1">Play this town</button></div></div>`
      : `<div class="actions"><button class="btn" data-act="share-town" ${data}>Share this town</button><button class="btn primary" data-act="replay" ${data}>Play it again</button></div>`}
    ${ui.shareLink ? `<label class="field share-link"><span>Copy the link from here</span><input type="text" readonly data-input="link" value="${esc(ui.shareLink)}"></label>` : ''}
    <div class="actions"><button class="btn ghost" data-act="title">Menu</button></div>
  </div>`]];
}

// The run over time: its net worth (cash, plus each house it owns at the agent's number less what's owed on it) as the
// line, with its cash faint behind it, a dot at each sale (in its verdict's colour), and the point where $1M came. The
// stored points are every other week (points saved before net worth was kept read as their cash); the line ends at
// today (drawn only, not saved), so a sale just made is on it, and today's date sits under that end. now: the run's
// net worth today (a past run's, as it ended).
function chart(G, now = S.worth(G), flips = G.flips) {
  const last = G.history[G.history.length - 1], today = { w: G.week, c: Math.round(G.cash), n: Math.round(now) };
  const pts = (last && last.w === G.week ? G.history.slice(0, -1) : G.history).concat(today);
  if (pts.length < 2) return '';
  const nw = p => p.n ?? p.c, all = pts.flatMap(p => [p.c, nw(p)]);
  const W = 340, H = 132, maxW = Math.max(52, G.week), maxC = Math.max(GOAL * 0.25, ...all), minC = Math.min(0, ...all);
  const x = w => 4 + (W - 8) * w / maxW, y = c => H - 20 - (H - 32) * (c - minC) / (maxC - minC);
  const path = v => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.w).toFixed(1)} ${y(v(p)).toFixed(1)}`).join(' ');
  // Where the line is at a week: the first point at or after it (the sale's week, or the one after).
  const at = w => nw(pts.find(p => p.w >= w) || today);
  const sales = flips.map(f => `<circle cx="${x(f.closedWeek ?? G.week).toFixed(1)}" cy="${y(at(f.closedWeek ?? G.week)).toFixed(1)}" r="2.6" class="sale ${S.VERDICT_TONE[S.verdictOf(f)] || 'even'}"/>`).join('');
  const goalY = y(Math.min(maxC, GOAL)), endX = x(G.week), labelX = Math.max(endX, 110);
  const won = G.won && Number.isFinite(G.won.week) ? { x: x(G.won.week), y: y(G.won.cash ?? GOAL) } : null;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Net worth over time, ${$(S.startCash(G))} to ${$(now)}, with cash behind it (${$(G.cash)} now) and a dot at each sale${won ? `; ${$(GOAL)} came in ${when(G.won.week)}` : ''}">
    <line x1="4" x2="${W - 4}" y1="${y(S.startCash(G))}" y2="${y(S.startCash(G))}" class="ref"/>
    ${maxC >= GOAL ? `<line x1="4" x2="${W - 4}" y1="${goalY}" y2="${goalY}" class="goal-line"/>${won ? '' : `<text x="${W - 6}" y="${goalY - 4}" text-anchor="end">$1M</text>`}` : ''}
    <path d="${path(p => p.c)}" class="cash-line faint"/>
    <path d="${path(nw)}" class="worth-line"/>
    ${sales}
    ${won ? `<circle cx="${won.x.toFixed(1)}" cy="${won.y.toFixed(1)}" r="4.5" class="won"/><text x="${Math.min(W - 6, Math.max(6, won.x)).toFixed(1)}" y="${(won.y - 8).toFixed(1)}" text-anchor="${won.x > W - 60 ? 'end' : won.x < 60 ? 'start' : 'middle'}" class="val won-label">${$(GOAL, { short: true })}, ${when(G.won.week)}</text>` : ''}
    <circle cx="${endX.toFixed(1)}" cy="${y(today.n).toFixed(1)}" r="3" class="worth-dot"/>
    <text x="6" y="${H - 4}">${when(0)}</text><text x="${Math.min(W - 6, labelX).toFixed(1)}" y="${H - 4}" text-anchor="end">${when(G.week)}</text>
  </svg>
  <p class="legend chart-key"><i class="k-worth"></i>Net worth <i class="k-cash"></i>Cash <i class="k-sale"></i>A sale</p>
  <p class="small muted">Net worth is the cash plus what the houses would sell for, at the agent's number, less what's owed on them.</p>`;
}

// The flips by neighborhood (each one with any: how many, their net, their average weeks from closing to closing),
// once there are two or more.
function byHood(f) {
  if (f.length < 2) return '';
  const rows = HOOD_IDS.map(h => [h, f.filter(x => x.hood === h)]).filter(([, l]) => l.length);
  return `<h3 class="h">By neighborhood</h3><table class="by-hood"><thead><tr><th>Neighborhood</th><th>Flips</th><th>Net</th><th>Avg weeks</th></tr></thead><tbody>${rows.map(([h, l]) => {
    const net = l.reduce((t, x) => t + x.profit, 0), wk = l.reduce((t, x) => t + x.weeks, 0) / l.length;
    return `<tr><th>${HOODS[h].name}</th><td>${l.length}</td><td class="${net > 2000 ? 'up' : net < -2000 ? 'down' : ''}">${net >= 0 ? '+' : '−'}${Math.abs(net) >= 1e6 ? $(Math.abs(net), { short: true }) : thousands(net)}</td><td>${Math.round(wk)}</td></tr>`;
  }).join('')}</tbody></table>`;
}

// Where a flip ranks by profit among the run's (the ledger's 'Your best flip so far', '3rd of 12 by profit'), once
// there are two. all: the run's flips, this one among them.
const ORD = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
function rankLine(sum, all, past) {
  if (all.length < 2) return '';
  const r = 1 + all.filter(x => x.profit > sum.profit).length;
  return r === 1 ? (past ? 'The run\'s best flip' : 'Your best flip so far') : `${ORD(r)} of ${all.length} by profit`;
}

export function endCard(G) {
  // Priced out: a year with nothing for sale within reach (sim.js DRY_MONTHS).
  const priced = G.over?.reason === 'priced-out', head = priced ? `Nothing in ${TOWN} you can finance` : 'Out of the business';
  if (G.over) return sheet('end:over', head, [
    ['head', `<div class="sheet-head"><h3>${head}</h3></div>`],
    ['body', `<p>${priced ? `For a year, nothing for sale was within your reach: with ${$(G.cash)} you couldn't close on any house, with hard money, at a price its seller would take.`
      : G.over.reason === 'debt' ? `You owe ${$(-G.cash)} more than you have.` : `${$(G.cash)} left, and no lender will touch you.`} ${plural(G.flips.length, 'flip')} in ${(G.week / 52).toFixed(1)} years.</p>
    ${G.flips.length ? '<p class="small muted">The ledgers stay in your record, and under Past runs once you start a new one.</p>' : ''}`],
    ['opts', '<div class="opts"><button class="btn" data-act="go" data-to="record">Look at the record</button><button class="btn primary" data-act="new-now">Start a new run</button></div>'],
  ], 'decide');
  return sheet('end:won', 'You made it', [
    ['head', `<div class="sheet-head"><h3>${$(GOAL)}</h3></div>`],
    ['body', `<p>You turned ${$(S.startCash(G))} into ${$(G.cash)} in ${(G.won.week / 52).toFixed(1)} years and ${plural(G.won.flips, 'flip')}.</p>`],
    ['opts', '<div class="opts"><button class="btn" data-act="new-now">Start a new run</button><button class="btn primary" data-act="keep-going">Keep flipping</button></div>'],
  ], 'decide');
}

export { when, day, fullDay, plural };
