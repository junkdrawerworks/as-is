// Everything the game is made of: the town, the parts of a house, what work costs, who does it, what goes wrong.

export const TOWN = 'Ashby Falls';
export const START_CASH = 110000;
export const GOAL = 1000000;
export const START_DATE = Date.UTC(2027, 2, 1); // the first Monday of March 2027
export const BROKE_BELOW = 20000; // with no house and less than this, no lender will touch you
// The hard-money lender starts small and lends on bigger houses as you prove yourself: on houses priced up to caps[0]
// (or the run's mode's lend: see MODES) until you've sold sold[0] at a profit (over $2,000 made, the ledger's Flipped
// or Thin), up to caps[1] until sold[1], then on anything. Cash still buys anything.
export const LENDER = { caps: [225000, 425000], sold: [2, 4] };

// How hard a run is, chosen on Start a run and kept on the run (G.mode). Each is a handful of numbers the rules read;
// none adds a rule. cash: what you start with. ask: sellers' asking prices, against Hard's. give: what a seller takes at
// the least, against Hard's (under 1, they come down further). hidden: the odds of each hidden problem, against Hard's.
// credits: what a buyer's inspector asks for, against Hard's. lend: what the hard-money lender lends on until your first
// sales at a profit (LENDER's first cap). maple: the share of the starter houses dealt in Maple Heights rather than
// Railside, whose old houses hide the costliest problems. coach: the guided first flip is on when the run starts. work:
// how far work costs follow house prices, against Hard's (model.js costIndex; at 0 they stay what they were when the run
// started, so a long career gets easier as prices climb). ease: how Easier's buyers forgive a plan or a sale that isn't
// perfect (kept on each house it deals; a house without it plays by the usual numbers). Its back is the least share of
// its cost that work past what buyers expect gets back in the price (model.js moneyBack), quirk how far buyers' liking
// of a house strays from its comps, against the usual, offer how much nearer a house's value their offers come in,
// stale and grace what a listing loses each week it sits and after how many weeks (sim.js staleShare), and haggle what a
// sale usually comes in under the agent's number by (sim.js HAGGLE). A run saved before there were modes has none, and plays by
// Hard's numbers, which are the game's as it was then (and its start, START_CASH).
export const MODES = {
  easy: {
    name: 'Easier', cash: 150000, ask: 0.94, give: 0.97, hidden: 0.6, credits: 0.6, lend: 250000, maple: 0.8, coach: true, work: 0,
    ease: { back: 0.6, quirk: 0.5, offer: 0.015, stale: 0.002, grace: 8, haggle: 0.015 },
    line: 'Sellers come down more, walls hide less, and buyers forgive more.',
  },
  standard: {
    name: 'As-Is', cash: 110000, ask: 0.97, give: 0.985, hidden: 0.85, credits: 0.85, lend: 225000, maple: 0.5, coach: false, work: 1,
    line: 'The game as it\'s meant to be played: some flips lose money, for real reasons.',
  },
  hard: {
    name: 'Hard', cash: 110000, ask: 1, give: 1, hidden: 1, credits: 1, lend: 225000, maple: 0.5, coach: false, work: 1,
    line: 'Firm sellers, more hidden problems, and buyers who ask for more.',
  },
};
export const MODE_IDS = Object.keys(MODES);
export const OLD_MODE = 'hard';

// Four neighborhoods. ppsf: what an updated house sells for per square foot when the market index is 1.
// expect: the finish level buyers here compare against (3 clean, 4 updated, 5 high-end).
// ceiling: about the most any house here has sold for. heat: how fast houses sell.
export const HOODS = {
  railside: {
    name: 'Railside', short: 'Starter homes by the tracks',
    blurb: 'Small 1920s–40s houses near the rail yard. First-time buyers, many with FHA loans, which come with strict appraisals and a federal rule that keeps them out for the first 90 days after you buy. The old houses often hide expensive problems, like a sewer line or the wiring, that asking prices don\'t allow for.',
    ppsf: 172, expect: 3.0, ceiling: 255000, heat: 1.1, costF: 0.95, rentYield: 0.105, tax: 0.022,
    sqft: [820, 1320], years: [1916, 1948], styles: ['bungalow', 'cape'], beds: [2, 3], baths: [1, 1.5],
    buyers: { fha: 0.55, conventional: 0.35, cash: 0.10 },
    streets: ['Depot St', 'Freight Ave', 'Signal St', 'Coal Row', 'Mill St', 'Linden St', 'Tanner St', 'Switch Ln'],
    features: [['Backs onto the rail line', -0.06], ['Detached garage', 0.02], ['Corner lot', 0.02], ['Walk to the train', 0.03], ['Next to a body shop', -0.04]],
  },
  maple: {
    name: 'Maple Heights', short: '1950s ranches, young families',
    blurb: 'Postwar ranches on quarter-acre lots. Young families who want it clean and working, not fancy.',
    ppsf: 212, expect: 3.6, ceiling: 375000, heat: 1.0, costF: 1.0, rentYield: 0.085, tax: 0.021,
    sqft: [1080, 1650], years: [1951, 1968], styles: ['ranch'], beds: [3, 3], baths: [1, 2],
    buyers: { fha: 0.30, conventional: 0.60, cash: 0.10 },
    streets: ['Maple Dr', 'Sycamore Ln', 'Hillcrest Rd', 'Birch Ct', 'Elmwood Dr', 'Juniper Way', 'Aspen Pl'],
    features: [['Big flat yard', 0.02], ['On a busy road', -0.07], ['Cul-de-sac', 0.03], ['Carport, no garage', -0.015], ['Near the elementary school', 0.025]],
  },
  brookfield: {
    name: 'Brookfield', short: '1980s colonials, move-up buyers',
    blurb: 'Colonials on cul-de-sacs. Move-up buyers with good loans who want it done: updated kitchen, updated baths.',
    ppsf: 232, expect: 4.0, ceiling: 590000, heat: 0.95, costF: 1.08, rentYield: 0.07, tax: 0.021,
    sqft: [1780, 2480], years: [1981, 1998], styles: ['colonial'], beds: [3, 4], baths: [2.5, 2.5],
    buyers: { fha: 0.08, conventional: 0.80, cash: 0.12 },
    streets: ['Brookfield Cir', 'Fox Run', 'Heron Ct', 'Stonebridge Ln', 'Meadowview Dr', 'Kestrel Way', 'Wren Ct'],
    features: [['Cul-de-sac', 0.03], ['Backs onto the highway', -0.065], ['Three-car garage', 0.03], ['Pond view', 0.03], ['Under the power lines', -0.05]],
  },
  ridgeline: {
    name: 'Ridgeline', short: 'Big lots, high-end buyers',
    blurb: 'Older custom homes on big lots up the ridge. Buyers expect high-end finishes, and many pay cash.',
    ppsf: 350, expect: 4.6, ceiling: 1250000, heat: 0.8, costF: 1.15, rentYield: 0.05, tax: 0.02,
    sqft: [2350, 3300], years: [1962, 1990], styles: ['colonial', 'ranch'], beds: [4, 5], baths: [2.5, 3.5],
    buyers: { fha: 0, conventional: 0.55, cash: 0.45 },
    streets: ['Ridgeline Rd', 'Summit Dr', 'High Meadow Ln', 'Overlook Ct', 'Laurel Ridge', 'Hawk Hill Rd'],
    features: [['Valley views', 0.05], ['Two acres', 0.03], ['Near the quarry', -0.05], ['Pool needs work', -0.02], ['Long shared driveway', -0.03]],
  },
};
export const HOOD_IDS = Object.keys(HOODS);

// The parts of a house. Finishes are what buyers see and pay for; w is each one's share of that.
// Systems barely move the price when new, but a failing one costs you at the buyer's inspection.
export const FINISHES = ['kitchen', 'baths', 'floors', 'paint', 'curb'];
export const SYSTEMS = ['roof', 'hvac', 'electric', 'plumbing', 'foundation'];
export const AREA_IDS = [...FINISHES, ...SYSTEMS];

export const AREAS = {
  kitchen: { name: 'Kitchen', w: 0.30, room: 'kitchen' },
  baths: { name: 'Bathrooms', w: 0.20, room: 'bath' },
  floors: { name: 'Floors', w: 0.15, room: 'living' },
  paint: { name: 'Paint & trim', w: 0.12, room: 'bedroom' },
  curb: { name: 'Curb appeal', w: 0.23, room: 'outside' },
  roof: { name: 'Roof', bump: [0, 0, 0, 0, 0.012, 0.02], room: 'roof' },
  hvac: { name: 'Heating & cooling', bump: [0, 0, 0, 0, 0.01, 0.016], room: 'hvac' },
  electric: { name: 'Electrical', bump: [0, 0, 0, 0, 0.004, 0.008], room: 'electric' },
  plumbing: { name: 'Plumbing', bump: [0, 0, 0, 0, 0.003, 0.006], room: 'plumbing' },
  foundation: { name: 'Foundation', bump: [0, 0, 0, 0, 0.004, 0.007], room: 'foundation' },
};

export const FINISH_LEVELS = ['Gutted', 'Rough', 'Dated', 'Clean', 'Updated', 'High-end'];
export const SYSTEM_LEVELS = ['Failed', 'Failing', 'Old', 'Serviced', 'New', 'Top of the line'];
export const FINISH_TIERS = ['Leave it', 'Refresh', 'Update', 'High-end'];
export const SYSTEM_TIERS = ['Leave it', 'Repair', 'Replace', 'Top of the line'];
export const TIER_TARGET = [null, 3, 4, 5];

export const isSystem = a => SYSTEMS.includes(a);
export const levelName = (a, l) => (isSystem(a) ? SYSTEM_LEVELS : FINISH_LEVELS)[Math.max(0, Math.min(5, Math.round(l)))];
export const tierName = (a, t) => (isSystem(a) ? SYSTEM_TIERS : FINISH_TIERS)[t];

// What each area looks like at each level, in a line.
export const LOOKS = {
  kitchen: [
    'Cabinets torn out, no appliances, water damage on the wall.',
    'Dark 1970s cabinets with a door missing, a harvest-gold fridge, peeling floor.',
    'Oak cabinets, laminate counters, almond appliances, a fluorescent light box.',
    'Painted cabinets, new hardware and counters, white appliances.',
    'White shaker cabinets, quartz, stainless appliances, subway tile.',
    'Two-tone custom cabinets, an island with pendants, a pro range and stone.',
  ],
  baths: [
    'Toilet pulled, tile cracked, black mold in the corners.',
    'Pink 1950s tile, a stained tub, a medicine cabinet rusting at the hinges.',
    'Almond tub, oak vanity, a bar of bulbs over the mirror.',
    'New vanity, mirror, lights and toilet. The old tub, re-glazed.',
    'Tiled shower with a glass door, a modern vanity, black fixtures.',
    'Freestanding tub, walk-in shower, double vanity in marble and brass.',
  ],
  floors: [
    'Bare plywood subfloor with soft spots.',
    'Stained wall-to-wall carpet that smells like the last owner\'s dogs.',
    'Worn carpet and patterned vinyl.',
    'Refinished boards or new budget vinyl plank, all one color.',
    'Wide-plank floors throughout, tile in the wet rooms.',
    'Herringbone oak and natural stone.',
  ],
  paint: [
    'Holes in the drywall, water stains, smoke-yellowed ceilings.',
    'Scuffed, dingy walls and broken trim.',
    'Faded peach and wood paneling, builder trim.',
    'Fresh greige paint, white trim, new outlet covers.',
    'Fresh paint, new doors and trim, crown in the main rooms.',
    'Designer colors, wainscoting, an accent wall, new millwork.',
  ],
  curb: [
    'Boarded windows, dead lawn, junk in the yard.',
    'Peeling paint, overgrown bushes, a hanging shutter.',
    'Faded siding, scraggly bushes, a cracked walk.',
    'Washed and touched up, trimmed, fresh mulch.',
    'Painted siding, a bold front door, new lights and plantings.',
    'New siding and stone, a wood door, landscaping and path lights.',
  ],
  roof: [
    'Leaking. A blue tarp covers the worst of it.',
    'Missing shingles, curling edges, moss. Near the end.',
    'Worn but holding. Maybe five years left.',
    'Patched, flashing redone, good for a while.',
    'Architectural shingles and new gutters.',
    'Standing-seam metal. Fifty years.',
  ],
  hvac: [
    'The furnace is red-tagged. No heat.',
    'A 1960s furnace that runs, loudly. No central air.',
    'An older furnace and an aging AC unit.',
    'Cleaned, serviced, new filter and thermostat.',
    'A high-efficiency furnace and central air.',
    'Heat pump with zones and a smart thermostat.',
  ],
  electric: [
    'Exposed wiring and a scorched fuse box.',
    'A fuse box and two-prong outlets.',
    'An old 100-amp panel, mostly fine.',
    'Hazards fixed, GFCIs added, panel labeled.',
    'Rewired with a new 200-amp panel.',
    'New panel, recessed lighting and an EV charger.',
  ],
  plumbing: [
    'Pipes burst. The water is off.',
    'Rusty galvanized pipes and a leaking water heater.',
    'Mixed copper and galvanized, an older water heater.',
    'Leaks fixed, new shutoffs, water heater flushed.',
    'Repiped in PEX with a new water heater.',
    'Repiped with a tankless heater and filtration.',
  ],
  foundation: [
    'A wall is bowing in. Water on the floor.',
    'A stair-step crack and a damp basement.',
    'Block walls with some staining. Dry enough.',
    'Cracks sealed and the grading fixed.',
    'Waterproofed, sump pump, braced where needed.',
    'Waterproofed, dry and finished with an epoxy floor.',
  ],
};

// Costs, before the neighborhood's cost factor. For finishes, index by tier (1 refresh, 2 update, 3 high-end).
export const COST = {
  kitchen: { flat: [0, 9000, 30000, 62000], weeks: [0, 1.5, 4.5, 7], permit: 2 },
  baths: { perBath: [0, 4000, 13000, 28000], weeks: [0, 1, 2.5, 4], permit: 3 },
  floors: { perSqft: [0, 3.2, 6.5, 12], weeks: [0, 1, 2, 3] },
  paint: { perSqft: [0, 2.1, 3.1, 5], weeks: [0, 1, 1.5, 2.5] },
  curb: { flat: [0, 4500, 13000, 30000], weeks: [0, 1, 2.5, 4.5] },
  roof: { flat: [0, 3500, 0, 0], perRoof: [0, 0, 7.5, 15.5], weeks: [0, 0.5, 1.5, 2.5], permit: 2 },
  hvac: { flat: [0, 1800, 8500, 15000], perSqft: [0, 0, 2.2, 3.2], weeks: [0, 0.5, 1.5, 2], permit: 2 },
  electric: { flat: [0, 2800, 3000, 8000], perSqft: [0, 0, 6, 6.5], weeks: [0, 0.5, 2.5, 3], permit: 2 },
  plumbing: { flat: [0, 2200, 2500, 8000], perSqft: [0, 0, 4, 4.5], weeks: [0, 0.5, 2, 2.5], permit: 2 },
  foundation: { flat: [0, 7500, 24000, 34000], weeks: [0, 1.5, 4, 5], permit: 1 },
};
// Which crew works on what, and in what order (see sim.js).
export const LANES = {
  outside: ['roof', 'curb'],
  rough: ['foundation', 'plumbing', 'electric', 'hvac'],
  finish: ['kitchen', 'baths', 'paint', 'floors'],
};

// How much better the top crew's finish work counts with buyers, in levels: workmanship they notice and pay for.
export const CRAFT = 0.5;

export const CONTRACTORS = {
  budget: {
    name: 'Dale & Son Handyman', short: 'Budget crew',
    blurb: 'Lowest bid by a mile and can start Monday. Reviews mention "eventually." Subs out permitted work at licensed rates.',
    // permitCost: work that needs a permit is subbed out to licensed trades, at their prices.
    cost: 0.85, permitCost: 1.0, speed: 1.25, outside: 0.8, start: 1,
    risk: { noshow: 0.1, sloppy: 0.3, walkoff: 0.02, inspect: 0.32 },
    // Crews remember you (sim.js remembers): once you've made this crew redo sloppy work, it's sloppy less often.
    remember: { redos: 1, sloppy: 0.2 },
  },
  gc: {
    name: 'Northgate Builders', short: 'Licensed contractor',
    blurb: 'Licensed and insured, solid references.',
    cost: 1.0, speed: 2.0, outside: 1.0, start: 3,
    risk: { noshow: 0.015, sloppy: 0.07, walkoff: 0, inspect: 0.12 },
    // After three jobs together, this crew starts a week sooner.
    remember: { jobs: 3, start: 2 },
  },
  premium: {
    name: 'Halvorsen Design-Build', short: 'Top crew',
    blurb: 'The best crew in town, and they know it. Buyers pay more for their updated and high-end finishes.',
    // craft: the finishes this crew updates or takes high-end count CRAFT of a level better with buyers (model.js crafted).
    cost: 1.15, speed: 2.9, outside: 1.3, start: 5, craft: true,
    risk: { noshow: 0, sloppy: 0.02, walkoff: 0, inspect: 0.05 },
    // After a big job together (this much work or more), this crew fits you in sooner.
    remember: { big: 100000, start: 3 },
  },
};

// The market moves in stretches of one to three years (months: four-week months, 13 to a year), each announced with a
// headline when it turns. trend: where the monthly price trend heads (0.008 is about 11% a year). mix: how much more
// often a new listing is a motivated seller's or a hot one. cuts: how much more often sellers cut their price. bids: the
// chance several buyers bid on a house of yours priced under what they'd pay. next: what can come after it. adj and line:
// how the screens say it ('Market booming', and what it means under the market card). A run starts Steady for one to
// two years.
export const SEASONS = {
  boom: {
    name: 'Boom', adj: 'booming', trend: 0.008, months: [13, 39], mix: { motivated: 0.6, hot: 1.8 }, cuts: 0.6, bids: 0.8, tone: 'good',
    next: { steady: 0.6, cooling: 0.4 },
    news: 'The market is booming. Prices are climbing fast, and buyers are bidding against each other.',
    line: 'prices climbing fast, more hot listings and bidding wars, fewer bargains',
  },
  steady: {
    name: 'Steady', adj: 'steady', trend: 0.0035, months: [13, 39], first: [13, 26], mix: { motivated: 1, hot: 1 }, cuts: 1, bids: 0.6, tone: 'info',
    next: { boom: 0.55, cooling: 0.45 },
    news: 'The market has settled down. Prices are rising at an ordinary pace.',
    line: 'prices rising at an ordinary pace',
  },
  cooling: {
    name: 'Cooling', adj: 'cooling', trend: -0.003, months: [13, 39], mix: { motivated: 1.6, hot: 0.5 }, cuts: 1.5, bids: 0.45, tone: 'bad',
    next: { steady: 0.55, boom: 0.25, bust: 0.2 },
    news: 'The market is cooling. Prices are slipping, and more sellers are cutting.',
    line: 'prices slipping, more motivated sellers and price cuts, fewer bidders',
  },
  bust: {
    name: 'Bust', adj: 'in a bust', trend: -0.008, months: [13, 26], mix: { motivated: 2.2, hot: 0.25 }, cuts: 2, bids: 0.3, tone: 'bad',
    next: { steady: 0.6, boom: 0.4 },
    news: 'The market has gone bust. Prices are falling hard, and sellers who have to sell are taking what they can get.',
    line: 'prices falling hard, desperate sellers, few bidders',
  },
};

// Things you can't see from the listing. inspect: the chance a paid inspection finds it.
// area: the work that uncovers it. needs: the area tier the fix requires (rewire, repipe…) beyond its extra cost.
// safety: can't be patched, and FHA lenders won't close with it.
export const ISSUES = {
  knob: { name: 'Knob-and-tube wiring', area: 'electric', also: ['kitchen', 'paint'], years: [1900, 1950], p: 0.45, inspect: 0.65, extra: 2500, weeks: 0.5, needs: 2, safety: true,
    text: 'The walls are full of 1920s knob-and-tube wiring. Many insurers won\'t cover a house with it, and an FHA buyer\'s lender won\'t close on it.' },
  panel: { name: 'Recalled breaker panel', area: 'electric', years: [1955, 1990], p: 0.18, inspect: 0.85, extra: 2200, weeks: 0.3, needs: 1, safety: true,
    text: 'The panel is a model known for breakers that don\'t trip. It has to be replaced.' },
  aluminum: { name: 'Aluminum branch wiring', area: 'electric', years: [1964, 1975], p: 0.35, inspect: 0.6, extra: 3500, weeks: 1, needs: 1, safety: true,
    text: 'The branch circuits are 1970s aluminum wire. Every connection needs to be remediated.' },
  galv: { name: 'Corroded galvanized pipes', area: 'plumbing', also: ['kitchen', 'baths'], years: [1900, 1965], p: 0.45, inspect: 0.5, extra: 1500, weeks: 0.5, needs: 2,
    text: 'The supply lines are galvanized steel, rusted nearly shut inside. Water pressure is a trickle.' },
  sewer: { name: 'Root-choked sewer line', area: 'plumbing', years: [1900, 1990], p: 0.22, inspect: 0.15, scope: 0.95, extra: 9500, weeks: 1.5, leaks: 0.02,
    text: 'Tree roots have crushed the clay sewer line under the front yard. It has to be dug up and replaced.' },
  subfloor: { name: 'Rotted subfloor under the tub', area: 'baths', also: ['floors'], years: [1900, 2000], p: 0.25, inspect: 0.3, extra: 4200, weeks: 1,
    text: 'Decades of slow leaks rotted the subfloor and a joist under the tub.' },
  mold: { name: 'Mold behind the shower wall', area: 'baths', years: [1900, 2000], p: 0.22, inspect: 0.35, extra: 3800, weeks: 0.7,
    text: 'Opening the shower wall found black mold across the studs. It needs professional remediation.' },
  decking: { name: 'Rotted roof decking', area: 'roof', years: [1900, 2000], p: 0.3, inspect: 0.25, extra: 0, perRoof: 2.6, weeks: 0.5,
    text: 'Under the old shingles, a third of the plywood decking is soft. It all has to be replaced.' },
  termite: { name: 'Termite damage in the sills', area: 'floors', also: ['foundation'], years: [1900, 2000], p: 0.16, inspect: 0.55, extra: 7500, weeks: 1.5,
    text: 'Termites ate through the sill plate along the back wall. It needs treatment and new framing.' },
  asbestos: { name: 'Asbestos floor tile', area: 'floors', also: ['kitchen'], years: [1920, 1980], p: 0.3, inspect: 0.5, extra: 4800, weeks: 0.7,
    text: 'Under the carpet, 9-by-9 asbestos tile. It has to be abated by a licensed crew before anyone touches it.' },
  settle: { name: 'Foundation settlement', area: 'foundation', also: ['floors'], years: [1900, 2000], p: 0.12, inspect: 0.7, extra: 4000, weeks: 1, needs: 2, safety: true,
    text: 'A corner of the house is sinking. It needs helical piers.' },
  water: { name: 'Basement water intrusion', area: 'foundation', years: [1900, 2000], p: 0.25, inspect: 0.45, extra: 6500, weeks: 1, leaks: 0.04,
    text: 'The first heavy rain put two inches of water in the basement. It needs drainage and a sump.' },
  hx: { name: 'Cracked heat exchanger', area: 'hvac', years: [1900, 2005], p: 0.15, inspect: 0.8, extra: 0, weeks: 0.2, needs: 2, safety: true,
    text: 'The furnace\'s heat exchanger is cracked, leaking carbon monoxide. It gets replaced, not repaired.' },
};

// What a listing says, in the seller's agent's words, by the kind of listing: a motivated seller's (they say why they
// want out), an ordinary one, a hot one (buyers are lining up), and a hot one still for sale a month later. Most are for
// some houses only: when says what has to be true of the house as you can see it (its neighborhood, style, age, shape,
// a feature on its listing). {style}, {year}, {decade}, {beds}, {baths}, {street} and {hood} are filled in from the
// house; none just repeats what the card's line of facts above it says ('Cape Cod, 1945'). No two listings on the board
// say the same thing (model.js pickRemark), so each kind has at least eight that fit any house. None claims a price cut
// or anything about what can't be seen.
const lvl = (h, a) => h.levels[a];
const has = (h, f) => h.features.some(([t]) => t === f);
const inside = h => (lvl(h, 'kitchen') + lvl(h, 'baths') + lvl(h, 'paint') + lvl(h, 'floors')) / 4;
export const REMARKS = {
  motivated: [
    { t: 'Seller relocating. Bring offers.' },
    { t: 'The seller already closed on their next house.' },
    { t: 'Job transfer. All offers considered.' },
    { t: 'Seller wants it closed by the end of the month.' },
    { t: 'Vacant, and the seller is paying two mortgages.' },
    { t: 'Divorce sale. Both sides want it done.' },
    { t: 'Out-of-state owner. Sold as-is. Make an offer.' },
    { t: 'The heirs live three states away. Bring offers.' },
    { t: 'Seller says make an offer.' },
    { t: 'Estate sale. The family wants it gone.', when: h => h.kind === 'estate' },
    { t: 'Estate sale. {decade} original, kept spotless.', when: h => h.kind === 'estate' },
    { t: 'Estate sale. Same owner since {year}, and it shows.', when: h => h.kind === 'estate' },
    { t: 'Bank-owned. Sold as-is, no disclosures.', when: h => h.kind === 'distressed' },
    { t: 'Bank-owned and winterized. Sold as-is.', when: h => h.kind === 'distressed' },
    { t: 'Back from the bank. Needs everything, priced like it.', when: h => h.kind === 'distressed' },
    { t: 'Tired landlord, tenant just moved out.', when: h => h.kind === 'tired' || h.kind === 'distressed' },
    { t: 'Rented out for twenty years. The landlord is done.', when: h => h.kind === 'tired' },
    { t: 'The seller started fixing it up and ran out of money.', when: h => h.kind === 'partial' },
    { t: 'Half-finished flip. The investor wants out.', when: h => h.kind === 'partial' },
    { t: 'Seller moving closer to the grandkids. Make an offer.', when: h => h.hood === 'railside' || h.hood === 'maple' },
    { t: 'The owners already moved to Arizona. Make an offer.', when: h => h.hood === 'ridgeline' || h.hood === 'brookfield' },
  ],
  normal: [
    { t: 'Bring your vision.' },
    { t: 'Investor opportunity.' },
    { t: 'Make it your own.' },
    { t: 'Priced for the work it needs.' },
    { t: 'Bring your contractor.' },
    { t: 'Plenty of {decade} charm, and {decade} everything else.' },
    { t: 'Sold as-is. Inspections welcome.' },
    { t: 'Lots to like, lots to do.' },
    { t: 'Needs updating. Great bones.', when: h => h.kind !== 'distressed' },
    { t: 'Solid house in a good spot.', when: h => h.features.every(([, f]) => f > 0) },
    { t: 'Handyman special.', when: h => h.kind === 'tired' || h.kind === 'distressed' },
    { t: 'Original owner, lovingly lived in.', when: h => h.kind === 'estate' },
    { t: 'Same family since {year}.', when: h => h.kind === 'estate' },
    { t: 'Mostly cosmetic, by the look of it.', when: h => h.kind === 'cosmetic' },
    { t: 'Lived in, and it shows.', when: h => h.kind === 'tired' },
    { t: 'Needs a little of everything.', when: h => h.kind === 'tired' },
    { t: 'Needs everything. Bring a flashlight.', when: h => h.kind === 'distressed' },
    { t: 'Not for the faint of heart.', when: h => h.kind === 'distressed' },
    { t: 'Someone started fixing it up and stopped.', when: h => h.kind === 'partial' },
    { t: 'New roof. The inside is another story.', when: h => lvl(h, 'roof') >= 4 && inside(h) < 2.5 },
    { t: 'New furnace and central air. The rest is original.', when: h => lvl(h, 'hvac') >= 4 && inside(h) < 2.5 },
    { t: 'The kitchen\'s been redone. The baths haven\'t.', when: h => lvl(h, 'kitchen') >= 3 && lvl(h, 'baths') <= 2 },
    { t: 'The bath\'s been redone. Start in the kitchen.', when: h => lvl(h, 'baths') >= 3 && lvl(h, 'kitchen') <= 2 },
    { t: 'New floors throughout. The rest is up to you.', when: h => lvl(h, 'floors') >= 3 && inside(h) < 2.5 },
    { t: 'Pretty from the street. Come see the inside.', when: h => lvl(h, 'curb') >= 3 && inside(h) < 2.5 },
    { t: 'Original {decade} kitchen, kept spotless.', when: h => h.kind === 'estate' && lvl(h, 'kitchen') === 2 },
    { t: 'Pink tile bath, original to the house.', when: h => lvl(h, 'baths') === 1 && h.year >= 1946 && h.year <= 1965 },
    { t: 'Harvest-gold kitchen, untouched.', when: h => lvl(h, 'kitchen') === 1 && h.year >= 1955 },
    { t: 'Hardwood may be under the carpet.', when: h => h.year < 1960 && lvl(h, 'floors') >= 1 && lvl(h, 'floors') <= 2 },
    { t: 'The roof is near the end of its life.', when: h => lvl(h, 'roof') === 1 },
    { t: 'A tarp on the roof. Priced for it.', when: h => lvl(h, 'roof') === 0 },
    { t: 'The furnace runs, loudly. No central air.', when: h => lvl(h, 'hvac') === 1 },
    { t: 'No heat: the furnace is red-tagged.', when: h => lvl(h, 'hvac') === 0 },
    { t: 'Fuse box and two-prong outlets. Call an electrician.', when: h => lvl(h, 'electric') === 1 },
    { t: 'Old galvanized pipes and a tired water heater.', when: h => lvl(h, 'plumbing') === 1 },
    { t: 'A damp basement and a crack to look at.', when: h => lvl(h, 'foundation') === 1 },
    { t: '{decade} bungalow with a deep front porch.', when: h => h.style === 'bungalow' },
    { t: 'Slanted ceilings upstairs. Mind your head.', when: h => h.style === 'cape' },
    { t: 'One-floor living on a quarter acre.', when: h => h.style === 'ranch' && h.hood === 'maple' },
    { t: 'Single-level {decade} ranch with a garage.', when: h => h.style === 'ranch' && !has(h, 'Carport, no garage') },
    { t: '{decade} colonial in its {decade} finishes.', when: h => h.style === 'colonial' && inside(h) <= 2 },
    { t: 'Starter home by the tracks.', when: h => h.hood === 'railside' },
    { t: 'Small house, small payment, once it\'s fixed.', when: h => h.hood === 'railside' && h.sqft < 1100 },
    { t: 'Quarter-acre lot on a street full of strollers.', when: h => h.hood === 'maple' },
    { t: '{beds} beds, {baths} baths, all of them from the {decade}.', when: h => h.hood === 'brookfield' && lvl(h, 'baths') <= 2 && lvl(h, 'paint') <= 2 },
    { t: 'Builder-grade everything, all original.', when: h => h.hood === 'brookfield' && inside(h) <= 2 },
    { t: 'Custom-built in {year}. Untouched since.', when: h => h.hood === 'ridgeline' && inside(h) <= 2 },
    { t: 'Big lot, big house, big to-do list.', when: h => h.hood === 'ridgeline' },
    { t: 'Valley views and a {decade} kitchen.', when: h => has(h, 'Valley views') && lvl(h, 'kitchen') <= 2 },
    { t: 'Two acres up the ridge.', when: h => has(h, 'Two acres') },
    { t: 'Corner lot, {decade} house.', when: h => has(h, 'Corner lot') },
    { t: 'Quiet cul-de-sac. The house needs the work.', when: h => has(h, 'Cul-de-sac') },
    { t: 'Backs onto the pond.', when: h => has(h, 'Pond view') },
    { t: 'Detached garage for the workshop.', when: h => has(h, 'Detached garage') },
    { t: 'Walk to the train.', when: h => has(h, 'Walk to the train') },
    { t: 'Walk to the elementary school.', when: h => has(h, 'Near the elementary school') },
    { t: 'Trains go by. Priced like it.', when: h => has(h, 'Backs onto the rail line') },
    { t: 'Easy to find, right on the main road.', when: h => has(h, 'On a busy road') },
  ],
  hot: [
    { t: 'Multiple offers expected. Highest and best by Monday.' },
    { t: 'Rare find on this street.' },
    { t: 'Won\'t last.' },
    { t: 'Offers reviewed Sunday at six. Best and final.' },
    { t: 'First showing Saturday. Expect a crowd.' },
    { t: 'Showings booked all weekend.' },
    { t: 'Seller will review all offers at once.' },
    { t: 'Hard to find in {hood} at this price.' },
    { t: 'Just listed. Highest and best only.' },
    { t: 'Cosmetic fixer, and every investor in town knows it.', when: h => h.kind === 'cosmetic' },
    { t: 'New roof, good street. Offers due Monday.', when: h => lvl(h, 'roof') >= 4 },
    { t: 'Ranches on this street go in a weekend.', when: h => h.style === 'ranch' && h.hood === 'maple' },
    { t: 'Starter homes here go fast. Offers Monday.', when: h => h.hood === 'railside' },
    { t: 'A ridge house at this price draws a crowd.', when: h => h.hood === 'ridgeline' },
  ],
  // A hot listing still for sale when the month turns didn't get its bidding war: it's an ordinary listing now.
  cooled: [
    { t: 'Back on the market. The first round of offers fell short.' },
    { t: 'Still for sale after the first weekend. Open to offers.' },
    { t: 'The bidding war never came. The seller is listening.' },
    { t: 'Back on the market: the buyer\'s financing fell through.' },
    { t: 'Still here, and the seller is ready to talk.' },
  ],
};

export const COLORS = {
  siding: ['#c9b48f', '#9fb3a6', '#b7c4cc', '#d8cdb5', '#a7998a', '#c7a38a', '#8fa0a8', '#d6c19a', '#b9b29b', '#e1dbcc'],
  trim: ['#f4efe4', '#efe9dc', '#ffffff', '#e8e2d2'],
  roof: ['#5b5550', '#4a4744', '#6a5a4c', '#3f4a52', '#5c4a3e', '#56514a'],
  door: ['#7a3b2e', '#2f4b63', '#355d4b', '#6b5b45', '#8a6d3b', '#3a3a3a'],
  bold: ['#1f3a5f', '#a33a2c', '#2f6f6a', '#c08a2b', '#283d33'],
};
