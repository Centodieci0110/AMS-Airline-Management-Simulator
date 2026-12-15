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

// Called every tick. Once every fuelPriceUpdateMinutes (24 hours) the price moves by
// 0.5% to 3%, up or down. When it is far from normal, a move back is a bit more likely.
function updateFuelPrice() {
  const fuel = state.fuel;
  const step = Math.floor(state.clockMs / 60000 / CONFIG.fuelPriceUpdateMinutes);
  if (step === fuel.lastUpdateStep) return;
  fuel.lastUpdateStep = step;

  const base = CONFIG.fuelBasePricePerKg;
  const upChance = Math.min(0.8, Math.max(0.2, 0.5 + ((base - fuel.price) / base) * 0.25));
  const size = CONFIG.fuelChangeMinPct + Math.random() * (CONFIG.fuelChangeMaxPct - CONFIG.fuelChangeMinPct);
  const direction = Math.random() < upChance ? 1 : -1;

  let price = fuel.price * (1 + (direction * size) / 100);
  price = Math.min(base * 2, Math.max(base * 0.5, price));   // between 50% and 200% of normal
  fuel.price = Math.round(price * 10000) / 10000;

  fuel.history.push(fuel.price);
  fuel.history = fuel.history.slice(-60);
}