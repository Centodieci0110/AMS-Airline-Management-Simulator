// ---------- Helpers ----------

// "Sat 28 Nov 2026, 14:35:10" (24-hour clock, in your computer's time zone)
function formatClock(ms) {
  return new Date(ms).toLocaleString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
}

// "14:35"
function formatTimeOnly(ms) {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
}

// "28 Nov, 14:35"
function formatStamp(ms) {
  return new Date(ms).toLocaleString("en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

// "1 d 3 h", "2 h 5 min", "36 min 12 s", "20 s"
function formatDuration(minutes) {
  const totalSeconds = Math.max(0, Math.round(minutes * 60));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${mins} min`;
  if (mins > 0) return `${mins} min ${secs} s`;
  return `${secs} s`;
}

// When the game runs faster than real time (development), also show the real time
function realTimeNote(gameMinutes) {
  if (gameSpeed === 0 || gameSpeed === 1) return "";
  return ` · ${formatDuration(gameMinutes / gameSpeed)} real time`;
}

function getRoute(plane) {
  return state.routes.find(r => r.id === plane.routeId);
}

// Which end of its route the plane is at: "a", "b", or null (not at either end)
function routeSide(plane) {
  const route = getRoute(plane);
  if (!route) return null;
  if (plane.locationId === route.aId) return "a";
  if (plane.locationId === route.bId) return "b";
  return null;
}

function isAtRouteEnd(plane) {
  return routeSide(plane) !== null;
}

// The flight the plane is flying, or would fly next: { from, to, distanceKm, route }.
// An empty ferry flight has no route. Returns null if there is no flight to fly.
function currentLeg(plane) {
  if (plane.ferryToId) {
    const from = AIRPORT_BY_ID[plane.locationId];
    const to = AIRPORT_BY_ID[plane.ferryToId];
    return { from: from, to: to, distanceKm: Math.round(haversineKm(from, to)), route: null };
  }
  const route = getRoute(plane);
  const side = routeSide(plane);
  if (!route || !side) return null;
  return {
    from: AIRPORT_BY_ID[side === "a" ? route.aId : route.bId],
    to: AIRPORT_BY_ID[side === "a" ? route.bId : route.aId],
    distanceKm: route.distanceKm,
    route: route,
  };
}

// The end of the plane's route that is closest to where it is parked
function nearestRouteEnd(plane) {
  const route = getRoute(plane);
  const here = AIRPORT_BY_ID[plane.locationId];
  const a = AIRPORT_BY_ID[route.aId];
  const b = AIRPORT_BY_ID[route.bId];
  return haversineKm(here, a) <= haversineKm(here, b) ? a : b;
}

function fromCity(plane) {
  const leg = currentLeg(plane);
  return leg ? airportLabel(leg.from) : "nowhere";
}

function toCity(plane) {
  const leg = currentLeg(plane);
  return leg ? airportLabel(leg.to) : "nowhere";
}

function flightDurationMinutes(plane) {
  const leg = currentLeg(plane);
  return leg ? flightProfile(plane, leg.from, leg.to, leg.distanceKm).block : 0;
}

// Passengers per day, each way, between two airports at the base price.
// Sizes run from 1 (tiny) to 10 (huge). 1 to 1 gives less than one a day, so none.
function baseDemandPerDay(sizeA, sizeB) {
  const a = sizeA || 1;
  const b = sizeB || 1;
  return CONFIG.maxDemandPerDay * Math.pow((a * b) / 100, CONFIG.demandSteepness);
}

// A list of numbers between 0 and 1 that is always the same for the same two airports,
// whichever way round they are. Used to make every route a little different.
function routeRandoms(idA, idB, count) {
  const key = [idA, idB].sort().join("-");
  let h = 2166136261;                                  // FNV-1a hash of the airport pair
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out = [];
  for (let i = 0; i < count; i++) {                    // mulberry32 random numbers from that hash
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out.push(((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }
  return out;
}

// How this route's demand and class split differ from a plain route between airports of the same sizes
function routeCharacter(idA, idB) {
  const r = routeRandoms(idA, idB, 1 + DEMAND_CLASSES.length);
  const factor = 1 + (r[0] * 2 - 1) * CONFIG.demandVariation;
  const raw = DEMAND_CLASSES.map((c, i) => c.share * (1 + (r[i + 1] * 2 - 1) * CONFIG.classShareVariation));
  const sum = raw.reduce((x, y) => x + y, 0);
  const shares = {};
  DEMAND_CLASSES.forEach((c, i) => { shares[c.id] = raw[i] / sum; });
  return { factor, shares };
}

// The share of a route's passengers in one cabin class
function classShare(route, id) {
  return (route.classShares && route.classShares[id]) ?? classDef(id).share;
}

// Passengers per day each way at the current ticket price
function demandPerDay(route) {
  return route.demand * hubDemandFactor(route) * Math.pow(route.basePrice / route.ticketPrice, 1.5);
}

// Splits a daily demand into whole passengers per class that add up to the rounded total
function demandSplit(route, total) {
  const exact = DEMAND_CLASSES.map(c => total * classShare(route, c.id));
  const whole = exact.map(Math.floor);
  let left = Math.round(total) - whole.reduce((x, y) => x + y, 0);
  exact.map((x, i) => [x - whole[i], i])
    .sort((p, q) => q[0] - p[0])
    .forEach(([, i]) => { if (left > 0) { whole[i]++; left--; } });
  const split = {};
  DEMAND_CLASSES.forEach((c, i) => { split[c.id] = whole[i]; });
  return split;
}

// The passengers waiting at the start of a route, per class
function startWaiting(route) {
  const waiting = {};
  const total = demandPerDay(route);
  DEMAND_CLASSES.forEach(c => { waiting[c.id] = total * classShare(route, c.id); });
  return waiting;
}

// Passengers keep arriving at both ends of a route, in each class
function accrueDemand(route, minutes) {
  const perDay = demandPerDay(route);
  DEMAND_CLASSES.forEach(c => {
    const rate = perDay * classShare(route, c.id);
    const cap = rate * CONFIG.demandPoolDays;
    ["a", "b"].forEach(side => {
      route.waiting[side][c.id] = Math.min(cap, route.waiting[side][c.id] + (rate / 1440) * minutes);
    });
  });
}

// Whole passengers: "0", "8" or "1,735"
function formatDemand(perDay) {
  return Math.round(perDay).toLocaleString();
}

function addLog(text) {
  state.log.unshift(`[${formatStamp(state.clockMs)}] ${text}`);
  state.log = state.log.slice(0, 8);
}

// ---------- Logic ----------
function createPlane(model, options) {
  options = options || {};
  const airportId = AIRPORT_BY_ID[options.airportId] ? options.airportId : state.deliveryAirportId;
  const id = state.nextPlaneId++;
  const registration = issueRegistration(AIRPORT_BY_ID[airportId].country);
  // The engine changes fuel burn, range and the runway it needs (see engines.js)
  const specs = engineSpecs(model, options.engineId);
  const plane = {
    id: id,
    name: registration,
    registration: registration,
    modelName: model.name,
    deliveredAt: options.deliveredAt || state.clockMs,
    grounded: false,
    speedKmh: model.speedKmh,
    seats: model.seats,
    rangeKm: specs.rangeKm,          // optional specs (undefined = no limit)
    minRunwayM: specs.minRunwayM,
    fuelBurnKgPerHour: specs.fuelBurnKgPerHour,
    engineId: specs.engine.id,
    modelId: model.id,
    price: options.price || model.price,   // what it cost
    maint: newMaintenance(),
    minutesFlown: 0,
    turnaroundLeft: 0,
    status: "idle",          // "idle", "flying" or "turnaround"
    routeId: null,           // which route this plane flies (null = none yet)
    locationId: airportId,
    at: "a",                 // which end of the route it is at: "a" or "b"
  };
  plane.seatCapacity = model.seats;   // cabin space, counted in economy seats
  setSeatConfig(plane, options.seatConfig || defaultSeatConfig(model.seats));
  if (options.cycles) applyUsedCondition(plane, model, options.cycles);
  return plane;
}

function depart(plane) {
  if (plane.status !== "idle") return;
  if (!getRoute(plane)) return;   // no route, nowhere to fly

  if (!isAtRouteEnd(plane)) {
    // Parked away from the route: fly an empty ferry flight to the nearer end first
    startFlight(plane, nearestRouteEnd(plane).id);
    return;
  }
  startFlight(plane, null);
}

// An empty positioning flight to any airport
function ferryTo(plane, toId) {
  if (plane.status !== "idle") return;
  if (toId === plane.locationId) {
    toastError("Can't ferry", `${plane.name} is already at that airport.`);
    return;
  }
  startFlight(plane, toId);
}

// Starts a flight. With ferryToId it is an empty ferry flight to that airport.
function startFlight(plane, ferryToId) {
  const grounded = groundedReason(plane);
  if (grounded) {
    toastError("Can't depart", `${plane.name} is grounded: ${grounded}.`);
    return;
  }
  plane.ferryToId = ferryToId || null;
  const leg = currentLeg(plane);

  const reason = whyCannotFly(plane, { distanceKm: leg.distanceKm, aId: leg.from.id, bId: leg.to.id });
  if (reason) {
    plane.ferryToId = null;
    toastError("Can't fly this route", reason);
    render();
    return;
  }

  // The fuel is paid out of this flight's revenue when the plane lands, at today's price
  const needed = fuelNeededKg(plane);
  plane.flightFuelKg = needed;
  plane.flightFuelCost = Math.round(needed * state.fuel.price);

  if (plane.ferryToId) {
    plane.flightPassengers = 0;      // ferry flights carry nobody
    plane.flightPax = null;
    plane.flightTicketPrice = 0;
  } else {
    // Board the passengers who are waiting at this airport
    const side = routeSide(plane);
    const seated = seatPassengers(plane.seatConfig, leg.route.waiting[side]);
    CLASS_IDS.forEach(id => { leg.route.waiting[side][id] = seated.left[id]; });
    plane.flightPax = seated.pax;
    plane.flightPassengers = CLASS_IDS.reduce((sum, id) => sum + seated.pax[id], 0);
    plane.flightTicketPrice = leg.route.ticketPrice;   // the price on the day of departure
  }

  plane.status = "flying";
  plane.minutesFlown = 0;
  plane.flightSched = null;   // a timetable flight gets its printed times from runSchedules (schedule.js)
  addLog(`${plane.name} departed ${airportLabel(leg.from)} for ${airportLabel(leg.to)}` +
         `${plane.ferryToId ? " (ferry flight, no passengers)" : ""} (${needed.toLocaleString()} kg fuel)`);
  render();
}

function changeRoute(plane, routeId) {
  if (plane.status !== "idle") return;

  if (routeId === "") {   // "No route" chosen: the plane stays where it is
    plane.routeId = null;
    render();
    return;
  }

  const route = state.routes.find(r => r.id === routeId);
  const reason = whyCannotFly(plane, route);
  if (reason) {
    toastError("Can't change route", reason);
    render();   // puts the dropdown back to the old route
    return;
  }

  // The plane stays where it is. If it is not at either end of the route,
  // it has to ferry there first (the card offers that).
  plane.routeId = routeId;
  toastSuccess("Route changed", `${plane.name} now flies ${route.a} ⇄ ${route.b}`);
  render();
}

function land(plane) {
  const leg = currentLeg(plane);
  const flight = flightEconomics(plane, currentFlightActual(plane));

  // The flight's fuel and landing fee are paid out of its revenue
  changeMoney(flight.income - flight.fuel - flight.fee);
  state.finance.income += flight.income;
  state.finance.fuel += flight.fuel;
  state.finance.fees += flight.fee;
  recordFuelUse(plane.flightFuelKg || flight.fuelKg || 0, flight.fuel);

  if (leg.route) {
    state.stats.flights += 1;
    state.stats.passengers += flight.passengers || 0;
    const stats = state.finance.byRoute[leg.route.id] ||
                  (state.finance.byRoute[leg.route.id] = { flights: 0, income: 0, costs: 0 });
    stats.flights += 1;
    stats.income += flight.income;
    stats.costs += flight.fuel + flight.fee;

    addLog(`${plane.name} landed in ${airportLabel(leg.to)}: ${flight.passengers}/${plane.seats} pax, ` +
           `${formatMoney(flight.profit)} (income $${flight.income.toLocaleString()}, ` +
           `fuel used $${flight.fuel.toLocaleString()}, fee $${flight.fee.toLocaleString()})`);
  } else {
    state.stats.ferryFlights += 1;
    addLog(`${plane.name} landed in ${airportLabel(leg.to)} (ferry flight): ${formatMoney(flight.profit)} ` +
           `(fuel used $${flight.fuel.toLocaleString()}, fee $${flight.fee.toLocaleString()})`);
  }

  plane.locationId = leg.to.id;
  plane.ferryToId = null;
  plane.flightFuelKg = 0;
  plane.flightFuelCost = 0;
  plane.flightPassengers = 0;
  plane.flightPax = null;
  plane.flightSched = null;
  plane.status = "turnaround";
  plane.turnaroundLeft = CONFIG.turnaroundMinutes;
  if (leg.route) scheduleLanded(plane, leg);   // a scheduled flight: next leg, scheduled turnaround
  plane.minutesFlown = 0;
  recordLanding(plane, flightProfile(plane, leg.from, leg.to, leg.distanceKm).airborne / 60);
}

// Moves one plane forward by this many game minutes
function tickPlane(plane, minutes) {
  if (plane.status === "flying") {
    plane.minutesFlown += minutes;
    if (plane.minutesFlown >= flightDurationMinutes(plane)) {
      land(plane);
    }
  } else if (plane.status === "turnaround") {
    plane.turnaroundLeft -= minutes;
    if (plane.turnaroundLeft <= 0) {
      plane.status = "idle";
      plane.turnaroundLeft = 0;
      addLog(`${plane.name} is ready for takeoff`);
    }
  } else if (plane.status === "maintenance") {
    tickMaintenance(plane, minutes);
  }
}

// Moves the whole game forward by this many game milliseconds.
// Long jumps (fast speeds, or time spent away) are split into steps, so that
// landings, turnarounds and fuel price changes happen at the right moments.
function advanceGame(ms) {
  if (ms <= 0) return;
  const stepMs = Math.max(60000, ms / 5000);
  while (ms > 0) {
    const step = Math.min(stepMs, ms);
    state.clockMs += step;
    state.planes.forEach(plane => tickPlane(plane, step / 60000));
    state.routes.forEach(route => accrueDemand(route, step / 60000));
    runSchedules();
    updateFuelPrice();
    processDeliveries();
    processContracts();
    chargeHubCosts();
    ms -= step;
  }
}

function tick() {
  lastTickTime = performance.now();

  // The game follows real time (times the game speed, which is 1 in the released game)
  const now = Date.now();
  const realElapsedMs = now - state.lastRealMs;
  state.lastRealMs = now;
  if (DEV_MODE) {
    advanceGame(realElapsedMs * gameSpeed);
  } else {
    // In the released game the game clock always equals the real date and time.
    // If it fell behind (the game was closed, the tab slept, or the clock was stuck),
    // it catches up to now, playing out everything that happened in between.
    // It can never run ahead of real time, which stops fast-forwarding by editing
    // gameSpeed, lastRealMs or clockMs.
    if (state.clockMs > now) state.clockMs = now;
    advanceGame(now - state.clockMs);
  }
  render();
  saveGame();
}

// ---------- Airports and routes ----------
function haversineKm(a, b) {
  const R = 6371;
  const rad = d => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 +
            Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function airportLabel(airport) {
  return `${airport.city} (${airport.iata || airport.id})`;
}

// Finds an airport from text like "ENGM", "OSL" or "ENGM Oslo - Oslo-Gardermoen..."
function findAirport(text) {
  const token = text.trim().split(" ")[0].toUpperCase();
  const byCode = AIRPORT_BY_ID[token] || AIRPORTS.find(a => a.iata === token);
  if (byCode) return byCode;

  // Otherwise look for a city name, preferring the biggest airport
  const name = text.trim().toLowerCase();
  const matches = AIRPORTS
    .filter(a => a.city.toLowerCase().startsWith(name))
    .sort((x, y) => y.size - x.size);
  return matches[0] || null;
}

function makeRoute(idA, idB) {
  const A = AIRPORT_BY_ID[idA];
  const B = AIRPORT_BY_ID[idB];
  const distanceKm = Math.round(haversineKm(A, B));
  const basePrice = Math.round(40 + 0.1 * distanceKm);
  const character = routeCharacter(A.id, B.id);
  const route = {
    id: `${A.id}-${B.id}`,
    aId: A.id,
    bId: B.id,
    a: airportLabel(A),
    b: airportLabel(B),
    distanceKm: distanceKm,
    demand: baseDemandPerDay(A.size, B.size) * character.factor,   // passengers per day each way at the base price
    classShares: character.shares,       // this route's split over the cabin classes
    basePrice: basePrice,
    ticketPrice: basePrice,
  };
  route.waiting = { a: startWaiting(route), b: startWaiting(route) };
  return route;
}

// Returns "" if the plane can fly this route, otherwise the reason it can't
function whyCannotFly(plane, route) {
  if (plane.minRunwayM) {
    for (const id of [route.aId, route.bId]) {
      const airport = AIRPORT_BY_ID[id];
      if (airport.runwayM < plane.minRunwayM) {
        return `${airport.city} has a ${airport.runwayM} m runway, but ${plane.name} needs ${plane.minRunwayM} m.`;
      }
    }
  }
  // Twin-engine planes must stay close enough to an airport, if needed with a detour (see etops.js)
  const etops = whyEtopsBlocks(plane, route.aId, route.bId);
  if (etops) return etops;
  if (plane.rangeKm) {
    const A = AIRPORT_BY_ID[route.aId], B = AIRPORT_BY_ID[route.bId];
    const km = flownKm(plane, A, B, route.distanceKm);
    if (km > plane.rangeKm) {
      const detour = km > route.distanceKm ? ` (${km} km with the ETOPS detour)` : "";
      return `${plane.name} has a range of ${plane.rangeKm} km, but this route is ${route.distanceKm} km${detour}.`;
    }
  }
  return "";
}

// ---------- Costs ----------
// "+$1,200" or "-$800"
function formatMoney(amount) {
  return `${amount < 0 ? "-" : "+"}$${Math.abs(amount).toLocaleString()}`;
}

// Planes bought before fuel burn was stored have no value: use a default for them
function fuelBurnOf(plane) {
  return plane.fuelBurnKgPerHour || 2000;
}

// The airport the plane is flying to
function destinationAirport(plane) {
  const leg = currentLeg(plane);
  return leg ? leg.to : null;
}

function landingFee(plane, airport) {
  const fee = CONFIG.landingFeePerAirportSize * (airport.size || 1) +
              CONFIG.landingFeePerSeat * plane.seats;
  return Math.round(fee * hubFeeFactor(airport.id));
}

// The passengers who could board this plane now, per class
function boardableByClass(plane) {
  const route = getRoute(plane);
  const side = routeSide(plane);
  if (!route || !side) {
    const none = {};
    CLASS_IDS.forEach(id => { none[id] = 0; });
    return none;
  }
  return seatPassengers(plane.seatConfig, route.waiting[side]).pax;
}

function boardableNow(plane) {
  const pax = boardableByClass(plane);
  return CLASS_IDS.reduce((sum, id) => sum + pax[id], 0);
}

function currentFlightActual(plane) {
  return {
    fuelCost: plane.flightFuelCost || 0,
    passengers: plane.flightPassengers || 0,
    pax: plane.flightPax || { economy: plane.flightPassengers || 0 },   // flights from older saves were all economy
    ticketPrice: plane.flightTicketPrice || 0,
  };
}

// What one flight earns and costs. "actual" is given for a flight in the air or
// landing: { fuelCost, passengers, ticketPrice }. Without it, this is an estimate
// for the next flight, based on the passengers waiting now.
function flightEconomics(plane, actual) {
  const leg = currentLeg(plane);
  const fuelKg = fuelNeededKg(plane);
  const pax = actual ? actual.pax : boardableByClass(plane);
  const passengers = CLASS_IDS.reduce((sum, id) => sum + (pax[id] || 0), 0);
  const ticketPrice = actual ? actual.ticketPrice : (leg && leg.route ? leg.route.ticketPrice : 0);
  const income = paxIncome(pax, ticketPrice);
  const fuel = actual ? actual.fuelCost : Math.round(fuelKg * state.fuel.price);
  const fee = leg ? landingFee(plane, leg.to) : 0;
  return { passengers, income, fuelKg, fuel, fee, profit: income - fuel - fee };
}

function modelOf(plane) {
  return PLANE_MODELS.find(m => m.id === plane.modelId) ||
         PLANE_MODELS.find(m => m.name === plane.modelName) ||
         PLANE_MODELS.find(m => plane.name.startsWith(m.name));
}

function sellValue(plane) {
  const model = modelOf(plane);
  const condition = 1 - 0.3 * plane.maint.wear / 100;
  if (!model) return Math.round((plane.price || 0) * CONFIG.resaleFraction * condition);
  return Math.round(marketValue(model, plane.maint.cycles) * CONFIG.resaleFraction * condition);
}

function sellPlane(plane) {
  if (plane.status === "flying") return;
  const contract = contractOf(plane);
  if (contract && contract.type === "lease") {
    toastError("Can't sell", "This plane is leased, so it belongs to the leasing company. You can return it or buy it.");
    return;
  }

  const value = sellValue(plane);
  if (contract) {
    // The bank is paid back first from the sale
    const left = value - contract.balance;
    if (state.money + left < 0) {
      toastError("Can't sell", `The sale doesn't cover the loan: you need ${money(-left)} more to pay the bank.`);
      return;
    }
    changeMoney(left);
    removeContract(contract);
    state.planes = state.planes.filter(p => p.id !== plane.id);
    removeMapPlane(plane.id);
    removePlaneUI(plane.id);
    addLog(`Sold ${plane.name} for ${money(value)}; ${money(value - left)} went to pay off the loan`);
    toastSuccess("Aircraft sold", `${plane.name} was sold for ${money(value)}. After the loan, you got ${formatMoney(left)}.`);
    render();
    return;
  }

  changeMoney(value);
  state.planes = state.planes.filter(p => p.id !== plane.id);
  removeMapPlane(plane.id);
  removePlaneUI(plane.id);
  addLog(`Sold ${plane.name} for $${value.toLocaleString()}`);
  toastSuccess("Aircraft sold", `${plane.name} was sold for $${value.toLocaleString()}`);
  render();
}

function closeRoute(route) {
  const inUse = state.planes.some(p => p.routeId === route.id && p.status === "flying" && !p.ferryToId);
  if (inUse) {
    toastError("Can't close route", "A plane is still flying this route. Wait until it has landed.");
    return;
  }

  const assigned = state.planes.filter(p => p.routeId === route.id);

  assigned.forEach(plane => { plane.routeId = null; });
  state.routes = state.routes.filter(r => r.id !== route.id);

  closeRouteDialog();
  addLog(`Closed route ${route.a} ⇄ ${route.b}`);
  toastSuccess("Route closed", `${route.a} ⇄ ${route.b}` +
    (assigned.length > 0 ? `. ${assigned.length} plane(s) now have no route.` : ""));
  render();
}