// ---------- Used aircraft market ----------
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

// Used to turn cycles into an age. Fill in your own numbers if you like.
const CYCLES_PER_YEAR = { "Turboprop": 3000, "Regional jet": 2500, "Narrowbody": 1800, "Widebody": 800 };

function randomBetween(min, max) { return min + Math.random() * (max - min); }

// The cycle limit of a model, the same way the maintenance code finds it
function cycleLimitOf(model) {
  if (model.pressurizationCycleLimit) return model.pressurizationCycleLimit;
  const defaults = MAINTENANCE_DEFAULTS[model.category] || MAINTENANCE_DEFAULTS["Narrowbody"];
  return defaults.cycleLimit;
}

// More cycles = cheaper. Price falls from priceUsed down to priceUsed * usedPriceFloor.
function usedPriceFor(model, cycles) {
  const info = marketInfo(model);
  if (info.priceUsed === null) return null;
  const worn = Math.min(1, cycles / cycleLimitOf(model));
  const floor = CONFIG.usedPriceFloor;
  return info.priceUsed * (floor + (1 - floor) * Math.pow(1 - worn, 1.3));
}

// The youngest and oldest age (in years) a used plane of this model can have right now
function usedAgeRange(model, nowMs) {
  const nowYear = 1970 + nowMs / (365.2425 * DAY_MS);   // the game date as a year with decimals
  const years = productionYearsOf(model);
  if (!years) return [0.5, 20];                          // not filled in: any age up to 20 years
  const oldest = Math.max(0.5, nowYear - years[0]);      // built in the first production year
  const youngest = years[1] === null
    ? 0.5                                                // still produced: nearly new ones exist
    : Math.max(0.3, nowYear - (years[1] + 1));           // built in the last production year
  return [Math.min(youngest, oldest), oldest];
}

// elapsedFraction: how far through its time on the market the listing already is (0 = just listed)
function makeUsedListing(model, nowMs, elapsedFraction) {
  // The age comes first, and it must fit the years this model was really built.
  // The cycles follow from the age. Some planes fly more than others.
  const [youngest, oldest] = usedAgeRange(model, nowMs);
  const ageYears = Math.round(randomBetween(youngest, oldest) * 10) / 10;
  const perYear = CYCLES_PER_YEAR[model.category] || 1800;
  const cycles = Math.min(Math.round(cycleLimitOf(model) * 0.92),
                          Math.round(ageYears * perYear * randomBetween(0.7, 1.3)));
  const noise = randomBetween(0.95, 1.05);   // each listing is a little cheaper or dearer than the model's price
  const engineId = randomEngineId(model.id);
  const price = Number((enginePrice(usedPriceFor(model, cycles), model.id, engineId) * noise).toPrecision(3));

  const lifeMs = randomBetween(CONFIG.usedListingDays[0], CONFIG.usedListingDays[1]) * DAY_MS;
  const listedAtMs = Math.round(nowMs - lifeMs * elapsedFraction);
  return {
    id: model.id + "-" + Math.random().toString(36).slice(2, 8),
    modelId: model.id,
    cycles: cycles,
    ageYears: Math.round(ageYears * 10) / 10,
    engineId: engineId,
    price: price,
    noise: Math.round(noise * 10000) / 10000,
    listedAtMs: listedAtMs,
    expiresAtMs: Math.round(listedAtMs + lifeMs),
  };
}

// A random whole number with this average (how many new listings turn up in an hour, for example)
function poissonCount(lambda) {
  if (lambda <= 0) return 0;
  if (lambda > 30) {   // for big numbers a bell curve is close enough
    const u1 = Math.random() || 1e-9;
    const u2 = Math.random();
    const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss));
  }
  const limit = Math.exp(-lambda);
  let count = 0;
  let p = 1;
  do { count++; p *= Math.random(); } while (p > limit);
  return count - 1;
}

// How many were built: from the model's line, or the old table
function builtCountOf(model) {
  if (model.built !== undefined) return model.built;
  return typeof AIRCRAFT_BUILT !== "undefined" ? AIRCRAFT_BUILT[model.id] : undefined;
}

// [first delivery year, last delivery year or null if still produced]: from the model's line, or the old table
function productionYearsOf(model) {
  if (model.firstDelivery !== undefined) {
    return [model.firstDelivery, model.lastDelivery === undefined ? null : model.lastDelivery];
  }
  return typeof PRODUCTION_YEARS !== "undefined" ? PRODUCTION_YEARS[model.id] : undefined;
}

// How many used aircraft of this model are for sale on average:
// the number built, times the share still flying, times the share that is on the market
function usedTarget(model) {
  if (marketInfo(model).priceUsed === null) return 0;   // not sold used
  const built = builtCountOf(model);
  if (built === undefined) return CONFIG.usedListingsPerModel;   // not filled in: the old number

  const nowYear = 1970 + state.clockMs / (365.2425 * DAY_MS);
  const years = productionYearsOf(model);
  let flying = 1;   // still in production: nearly all of them are flying
  if (years && years[1] !== null) {
    flying = Math.max(0.1, 1 - (nowYear - years[1]) / USED_INACTIVE_YEARS);
  }
  return built * flying * USED_FOR_SALE_SHARE;
}

function ensureUsedMarket() {
  if (state.usedMarket) return;
  state.usedMarket = { listings: [], lastUpdateMs: state.clockMs };
  PLANE_MODELS.forEach(model => {
    const count = poissonCount(usedTarget(model));
    for (let i = 0; i < count; i++) {
      // pretend they were listed a while ago, so they do not all expire at once
      state.usedMarket.listings.push(makeUsedListing(model, state.clockMs, Math.random() * 0.9));
    }
  });
}

// Runs every tick: removes expired listings and adds new ones
function updateUsedMarket() {
  ensureUsedMarket();
  const market = state.usedMarket;
  const avgLifeDays = (CONFIG.usedListingDays[0] + CONFIG.usedListingDays[1]) / 2;

  let steps = 0;
  while (state.clockMs - market.lastUpdateMs >= HOUR_MS && steps < 24 * 30) {
    market.lastUpdateMs += HOUR_MS;
    steps++;

    const counts = {};
    market.listings.forEach(l => { counts[l.modelId] = (counts[l.modelId] || 0) + 1; });
    PLANE_MODELS.forEach(model => {
      const target = usedTarget(model);
      if (target <= 0) return;
      // New listings this hour. With a 7 to 14 day life, this keeps about "target" listings on the market.
      const arrivals = poissonCount(target / avgLifeDays / 24);
      const room = Math.ceil(target * 2) + 1 - (counts[model.id] || 0);
      for (let i = 0; i < Math.min(arrivals, room); i++) {
        market.listings.push(makeUsedListing(model, market.lastUpdateMs, 0));
      }
    });
  }
  if (steps >= 24 * 30) market.lastUpdateMs = state.clockMs;   // very long jump: skip the rest

  market.listings = market.listings.filter(l => l.expiresAtMs > state.clockMs);
}

// Listings for one model, cheapest first
function usedListingsFor(modelId) {
  ensureUsedMarket();
  return state.usedMarket.listings
    .filter(l => l.modelId === modelId)
    .sort((a, b) => a.price - b.price);
}

function removeUsedListing(listingId) {
  state.usedMarket.listings = state.usedMarket.listings.filter(l => l.id !== listingId);
}

// Random delivery time for a purchase, in hours
function rollDeliveryHours(model, kind) {
  let key = "used";
  if (kind === "new") key = marketInfo(model).status === "uncertified" ? "uncertified" : "new";
  const range = CONFIG.deliveryHours[key];
  return randomBetween(range[0], range[1]);
}

function formatDeliveryRange(range) {
  if (range[0] >= 48 && range[1] >= 48) return `${Math.round(range[0] / 24)}–${Math.round(range[1] / 24)} days`;
  return `${range[0]}–${range[1]} h`;
}

function formatTimeLeft(ms) {
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  return days > 0 ? `${days} d ${hours} h` : `${hours} h`;
}

// Price used for sorting and for the "affordable only" filter
function sortPrice(model) {
  const info = marketInfo(model);
  return info.priceNew ?? info.priceUsed;
}
// withLeasing = true: the least money needed now, counting leases and loans
function cheapestPrice(model, withLeasing) {
  const info = marketInfo(model);
  const prices = [];
  if (info.priceNew !== null) {
    prices.push(withLeasing ? cheapestUpfront({ kind: "new", value: info.priceNew, ageYears: 0 }) : info.priceNew);
  }
  const used = usedListingsFor(model.id);
  used.forEach(l => {
    prices.push(withLeasing ? cheapestUpfront({ kind: "used", value: l.price, ageYears: l.ageYears }) : l.price);
  });
  return prices.length > 0 ? Math.min(...prices) : Infinity;
}

// ---------- Buying, orders and delivery ----------
let instantDelivery = false;   // dev.js can switch this on: new orders then arrive immediately

// Roughly how many flight hours one cycle is, to fill in the hours of a used plane
const HOURS_PER_CYCLE = { "Turboprop": 1, "Regional jet": 1.3, "Narrowbody": 1.8, "Widebody": 5 };

// The price a model is worth on the market (used for cabin refit costs)
function referencePrice(model) {
  if (!model || !model.id) return 0;
  const info = marketInfo(model);
  return info.priceNew ?? info.priceUsed ?? 0;
}

// What a plane with this many cycles is worth (used for the resale value)
function marketValue(model, cycles) {
  const info = marketInfo(model);
  const ref = info.priceUsed ?? Math.round(info.priceNew * 0.8);
  const worn = Math.min(1, cycles / cycleLimitOf(model));
  const floor = CONFIG.usedPriceFloor;
  return ref * (floor + (1 - floor) * Math.pow(1 - worn, 1.3));
}

// Gives a used plane its history: cycles, hours, wear and part-used checks
function applyUsedCondition(plane, model, cycles) {
  const m = plane.maint;
  const spec = maintSpec(plane);
  m.cycles = cycles;
  m.hours = cycles * (HOURS_PER_CYCLE[model.category] || 1.8);
  m.wear = Math.min(100, 25 * Math.min(1, cycles / spec.cycleLimit) + randomBetween(0, 15));
  ["a", "c", "d"].forEach(key => {
    const fraction = randomBetween(0, 0.6);
    m.since[key] = {
      hours: (spec.checks[key].intervalHours || 0) * fraction,
      flights: (spec.checks[key].intervalFlights || 0) * fraction,
    };
  });
}

// kind is "new" or "used". For used, listingId is the listing that was clicked.
// payment (optional): { method: "cash" | "loan" | "lease", months, schedule } (see leasing.js)
// engineId (new planes only): the engine chosen in the order dialog. A used plane keeps its own.
// Returns false if nothing was bought.
function buyAircraft(modelId, kind, listingId, seatConfig, payment, engineId) {
  const model = PLANE_MODELS.find(m => m.id === modelId);
  const info = marketInfo(model);
  let price, cycles = 0, ageYears = 0;

  if (kind === "used") {
    ensureUsedMarket();
    const listing = state.usedMarket.listings.find(l => l.id === listingId);
    if (!listing) { toastError("Can't buy", "That aircraft is no longer for sale."); return false; }
    price = listing.price;
    cycles = listing.cycles;
    ageYears = listing.ageYears;
    engineId = listing.engineId;
  } else {
    if (info.priceNew === null) return false;
    price = enginePrice(info.priceNew, modelId, engineId);
  }
  engineId = findEngine(modelId, engineId).id;
  price = Math.round(price);
  const deal = { kind: kind, value: price, ageYears: ageYears };
  const quote = quoteDeal(deal, payment || { method: "cash" });
  if (quote.problem) {
    toastError("Can't do that", quote.problem);
    return false;
  }
  if (state.money < quote.upfront) {
    toastError("Not enough money", `You need $${quote.upfront.toLocaleString()} to pay now.`);
    return false;
  }

  const contractId = signContract(deal, quote, modelId);   // pays the deposit or down payment
  if (contractId === null) { changeMoney(-price); book("aircraftBought", price); }
  if (kind === "used") removeUsedListing(listingId);

  const hours = instantDelivery ? 0 : rollDeliveryHours(model, kind);
  state.orders.push({
    modelId: modelId,
    kind: kind,
    price: price,
    cycles: cycles,
    ageYears: ageYears,
    airportId: state.deliveryAirportId,
    orderedAtMs: state.clockMs,
    seatConfig: seatConfig || null,
    engineId: engineId,
    contractId: contractId,
    deliverAtMs: state.clockMs + hours * HOUR_MS,
  });
  const how = quote.method === "lease"
    ? `Leased a ${kind} ${model.name} for ${formatTerm(quote.months)} at ${money(quote.monthly)} a month`
    : quote.method === "loan"
      ? `Ordered a ${kind} ${model.name} for ${money(price)} with a loan (${money(quote.down)} down)`
      : `Ordered a ${kind} ${model.name} for ${money(price)}`;
  addLog(how);
  if (hours > 0) {
    toastSuccess("Aircraft ordered", `${how}. Delivery in about ${formatDuration(hours * 60)}.`);
  }
  processDeliveries();
  render();
}

// Turns every order that has arrived into a plane. Called from advanceGame.
function processDeliveries() {
  if (!state.orders || state.orders.length === 0) return;
  const due = state.orders.filter(o => o.deliverAtMs <= state.clockMs);
  if (due.length === 0) return;
  state.orders = state.orders.filter(o => o.deliverAtMs > state.clockMs);

  due.forEach(order => {
    const model = PLANE_MODELS.find(m => m.id === order.modelId);
    if (!model) return;
    const plane = createPlane(model, {
      airportId: order.airportId,
      price: order.price,
      seatConfig: order.seatConfig,
      engineId: order.engineId,
      cycles: order.cycles,
      deliveredAt: order.kind === "used"
        ? state.clockMs - order.ageYears * 365.25 * DAY_MS
        : state.clockMs,
    });
    state.planes.push(plane);
    if (order.contractId) startContract(order.contractId, plane);
    buildPlaneElement(plane);
    addLog(`${plane.name} (${model.name}) was delivered to ${airportLabel(AIRPORT_BY_ID[order.airportId])}`);
    toastSuccess("Aircraft delivered",
      `${plane.name} (${model.name}) arrived at ${airportLabel(AIRPORT_BY_ID[order.airportId])}`);
  });
}

// Dev tool: everything on order arrives now
function deliverAllNow() {
  state.orders.forEach(order => { order.deliverAtMs = state.clockMs; });
  processDeliveries();
  if (state.staff) state.staff.coming.forEach(c => { c.atMs = state.clockMs; });   // new staff start now too
  if (state.staff) Object.keys(state.staff.execsComing).forEach(id => { state.staff.execsComing[id] = state.clockMs; });
  processStaff();
  render();
}

// Runs when the game starts: takes listings off the market that no longer fit,
// gives the others the price from the current MARKET table, and tops up thin models
function repriceUsedMarket() {
  ensureUsedMarket();
  const market = state.usedMarket;

  market.listings = market.listings.filter(listing => {
    const model = PLANE_MODELS.find(m => m.id === listing.modelId);
    if (!model || marketInfo(model).priceUsed === null) return false;   // not sold used any more
    // an age that does not fit the years the model was built goes off the market
    const [youngest, oldest] = usedAgeRange(model, state.clockMs);
    if (listing.ageYears > oldest + 0.1 || listing.ageYears < youngest - 0.1) return false;
    if (!listing.noise) listing.noise = randomBetween(0.95, 1.05);
    if (!listing.engineId) listing.engineId = randomEngineId(model.id);   // listings from before engines were added
    listing.price = Number((enginePrice(usedPriceFor(model, listing.cycles), model.id, listing.engineId) *
                            listing.noise).toPrecision(3));
    return true;
  });

  // A model with fewer listings than it normally has gets more
  const counts = {};
  market.listings.forEach(l => { counts[l.modelId] = (counts[l.modelId] || 0) + 1; });
  PLANE_MODELS.forEach(model => {
    const minimum = Math.floor(usedTarget(model) * 0.7);
    for (let n = counts[model.id] || 0; n < minimum; n++) {
      market.listings.push(makeUsedListing(model, state.clockMs, Math.random() * 0.9));
    }
  });
}