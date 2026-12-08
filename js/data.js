// Everything the game is made of: the town, the parts of a house, what work costs, who does it, what goes wrong.

export const TOWN = 'Ashby Falls';
export const START_CASH = 110000;
export const GOAL = 1000000;
export const START_DATE = Date.UTC(2027, 2, 1); // the first Monday of March 2027
export const BROKE_BELOW = 20000; // with no house and less than this, no lender will touch you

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
    text: 'A corner of the house is sinking. It needs helical piers before anything else.' },
  water: { name: 'Basement water intrusion', area: 'foundation', years: [1900, 2000], p: 0.25, inspect: 0.45, extra: 6500, weeks: 1, leaks: 0.04,
    text: 'The first heavy rain put two inches of water in the basement. It needs drainage and a sump.' },
  hx: { name: 'Cracked heat exchanger', area: 'hvac', years: [1900, 2005], p: 0.15, inspect: 0.8, extra: 0, weeks: 0.2, needs: 2, safety: true,
    text: 'The furnace\'s heat exchanger is cracked, leaking carbon monoxide. It gets replaced, not repaired.' },
};

export const REMARKS = {
  motivated: ['Estate sale. The family wants it gone.', 'Seller relocating. Bring offers.', 'The seller already closed on their next house.', 'Bank-owned. Sold as-is, no disclosures.', 'Tired landlord, tenant just moved out.'],
  normal: ['Needs updating. Great bones.', 'Handyman special.', 'Original owner, lovingly lived in.', 'Bring your vision.', 'Investor opportunity.', 'Solid house in a good spot.'],
  hot: ['Multiple offers expected. Highest and best by Monday.', 'Rare find on this street.', 'Won\'t last.'],
};

export const COLORS = {
  siding: ['#c9b48f', '#9fb3a6', '#b7c4cc', '#d8cdb5', '#a7998a', '#c7a38a', '#8fa0a8', '#d6c19a', '#b9b29b', '#e1dbcc'],
  trim: ['#f4efe4', '#efe9dc', '#ffffff', '#e8e2d2'],
  roof: ['#5b5550', '#4a4744', '#6a5a4c', '#3f4a52', '#5c4a3e', '#56514a'],
  door: ['#7a3b2e', '#2f4b63', '#355d4b', '#6b5b45', '#8a6d3b', '#3a3a3a'],
  bold: ['#1f3a5f', '#a33a2c', '#2f6f6a', '#c08a2b', '#283d33'],
};
