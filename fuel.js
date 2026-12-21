// ---------- Fuel ----------
function litersToKg(liters) { return liters * CONFIG.fuelDensityKgPerLiter; }
function kgToLiters(kg) { return kg / CONFIG.fuelDensityKgPerLiter; }

// Fuel for a flight of this many kilometres
function fuelForKm(plane, km) {
  return Math.ceil((km / plane.speedKmh) * fuelBurnOf(plane));
}

// How much fuel the plane's current (or next) flight needs
function fuelNeededKg(plane) {
  const leg = currentLeg(plane);
  if (!leg) return 0;
  const p = flightProfile(plane, leg.from, leg.to, leg.distanceKm);
  const hours = p.airborne / 60 + ((p.taxiOut + p.taxiIn) / 60) * TAXI_FUEL_FACTOR;
  return Math.ceil(hours * fuelBurnOf(plane));
}

// ---------- Fuel price history ----------
// state.fuel.history holds one entry per game day: { d: day number, p: price per kg }.
// Day number = days since 1 January 1970 (UTC), the same "step" updateFuelPrice uses.
const FUEL_HISTORY_DAYS = 365;   // how many days of prices are kept (the chart shows up to 1 year)
const FUEL_SPEND_DAYS = 90;      // how many days of your own fuel use are kept

function fuelDayOf(ms) { return Math.floor(ms / 60000 / CONFIG.fuelPriceUpdateMinutes); }
function fuelDayStartMs(day) { return day * CONFIG.fuelPriceUpdateMinutes * 60000; }

// One random daily move of 0.5% to 3%, up or down.
// When the price is far from normal, a move back toward normal is a bit more likely.
function fuelPriceMove(price) {
  const base = CONFIG.fuelBasePricePerKg;
  const upChance = Math.min(0.8, Math.max(0.2, 0.5 + ((base - price) / base) * 0.25));
  const size = CONFIG.fuelChangeMinPct + Math.random() * (CONFIG.fuelChangeMaxPct - CONFIG.fuelChangeMinPct);
  const direction = Math.random() < upChance ? 1 : -1;
  const next = price * (1 + (direction * size) / 100);
  return Math.round(Math.min(base * 2, Math.max(base * 0.5, next)) * 10000) / 10000;
}

// Makes sure the history is in the new format and covers a full year.
// Old saves kept up to 60 plain numbers; those get dates. A new game (or a short
// history) gets the market's earlier prices filled in, so the chart is never empty.
function ensureFuelHistory() {
  const fuel = state.fuel;
  if (!Array.isArray(fuel.history) || fuel.history.length === 0) fuel.history = [fuel.price];
  if (typeof fuel.history[0] === "number") {
    const last = fuel.lastUpdateStep;
    const n = fuel.history.length;
    fuel.history = fuel.history.map((p, i) => ({ d: last - (n - 1 - i), p }));
  }
  const h = fuel.history;
  const missing = FUEL_HISTORY_DAYS - h.length;
  if (missing > 0) {
    // Play the market forward for the missing days, then scale it so it joins
    // up smoothly with the oldest real price
    const made = [CONFIG.fuelBasePricePerKg];
    for (let i = 0; i < missing; i++) made.push(fuelPriceMove(made[made.length - 1]));
    const scale = h[0].p / made[made.length - 1];
    const firstDay = h[0].d - missing;
    const past = made.slice(0, missing).map((p, i) => ({ d: firstDay + i, p: Math.round(p * scale * 10000) / 10000 }));
    fuel.history = past.concat(h);
  }
  if (!fuel.daily || typeof fuel.daily !== "object") fuel.daily = {};
}

// Called when a flight lands: remembers how much fuel your airline used each day
function recordFuelUse(kg, cost) {
  ensureFuelHistory();
  const day = fuelDayOf(state.clockMs);
  const entry = state.fuel.daily[day] || [0, 0];
  entry[0] += kg;
  entry[1] += cost;
  state.fuel.daily[day] = entry;
  for (const d of Object.keys(state.fuel.daily)) {
    if (Number(d) <= day - FUEL_SPEND_DAYS) delete state.fuel.daily[d];
  }
}

// Called every tick. Once every fuelPriceUpdateMinutes (24 hours) the price moves by
// 0.5% to 3%, up or down.
function updateFuelPrice() {
  ensureFuelHistory();
  const fuel = state.fuel;
  const step = fuelDayOf(state.clockMs);
  if (step === fuel.lastUpdateStep) return;
  fuel.lastUpdateStep = step;

  fuel.price = fuelPriceMove(fuel.price);
  fuel.history.push({ d: step, p: fuel.price });
  fuel.history = fuel.history.slice(-FUEL_HISTORY_DAYS);
}
