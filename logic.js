// ---------- Helpers ----------

// "Sat 28 Nov 2026, 14:35:10" (24-hour clock, in your computer's time zone)
function formatClock(ms) {
  return new Date(ms).toLocaleString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
}

// The clock for phones, on two lines so it always fits: "Tue 22 Dec 2026" and "14:35:07"
function formatClockPhone(ms) {
  const date = new Date(ms);
  const day = date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const time = date.toLocaleTimeString("en-GB", { hour12: false });
  return `${day.replace(",", "")}\n${time}`;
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

// Looking a route up by its id happens thousands of times per second, so there is an index.
// It is made again when routes are opened or closed.
let routeIndex = { list: null, length: 0, byId: new Map() };
function getRoute(plane) {
  if (!plane.routeId) return undefined;
  if (routeIndex.list !== state.routes || routeIndex.length !== state.routes.length) {
    routeIndex = { list: state.routes, length: state.routes.length, byId: new Map(state.routes.map(r => [r.id, r])) };
  }
  return routeIndex.byId.get(plane.routeId);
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
  // Time held at the gate (delays.js) comes first
  return leg ? flightProfile(plane, leg.from, leg.to, leg.distanceKm).block + (plane.flightDelay || 0) : 0;
}

// Demand (airport sizes, seasons, time of day, awareness, prices, connections) is in demand.js
const FARE_VERSION = 2;   // 2 = normal prices from FARE_CURVE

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
    toastError("Can't depart", `${plane.name} is out of service: ${grounded}.`);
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
  const noCrew = crewProblem(plane, leg);   // staff.js
  if (noCrew) {
    plane.ferryToId = null;
    toastError("No crew for this flight", `${plane.name}: ${noCrew}.`);
    render();
    return;
  }
  assignCrew(plane, leg);

  // The fuel is paid out of this flight's revenue when the plane lands, at today's price
  const needed = fuelNeededKg(plane);
  plane.flightFuelKg = needed;
  plane.flightFuelCost = Math.round(needed * state.fuel.price);

  if (plane.ferryToId) {
    plane.flightPassengers = 0;      // ferry flights carry nobody
    plane.flightPax = null;
    plane.flightTicketPrice = 0;
    plane.flightPrices = null;
    plane.flightDiscount = 0;
    plane.flightOnward = null;
  } else {
    // Board the passengers who are waiting at this airport (demand.js)
    const side = routeSide(plane);
    const plan = boardingPlan(plane, leg.route, side, true);
    plane.flightPax = plan.pax;
    plane.flightPassengers = CLASS_IDS.reduce((sum, id) => sum + plan.pax[id], 0);
    plane.flightPrices = routePrices(leg.route);       // the prices on the day of departure
    plane.flightTicketPrice = 0;
    plane.flightDiscount = plan.discount;              // connecting passengers pay a bit less
    plane.flightOnward = plan.onward;                  // passengers who change planes at the other end
    // People at both ends see your plane: your airline becomes better known
    gainAwareness(leg.from.id, plane.seats);
    gainAwareness(leg.to.id, plane.seats);
  }

  plane.status = "flying";
  plane.minutesFlown = 0;
  applyDepartureDelay(plane, leg.from);   // maybe held at the gate for a while (delays.js)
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
  settleFuelHedges(plane.flightFuelKg || flight.fuelKg || 0, flight.fuel);   // hedging.js

  if (leg.route) {
    state.stats.flights += 1;
    state.stats.passengers += flight.passengers || 0;
    const stats = state.finance.byRoute[leg.route.id] ||
                  (state.finance.byRoute[leg.route.id] = { flights: 0, income: 0, costs: 0 });
    stats.flights += 1;
    stats.income += flight.income;
    stats.costs += flight.fuel + flight.fee;

    deliverConnections(plane, leg.from.id, leg.to.id);   // passengers changing planes here (demand.js)
    const block = flightProfile(plane, leg.from, leg.to, leg.distanceKm).block;
    const late = recordArrival(plane, leg, block, flight.passengers || 0);   // on time or late (delays.js)
    addLog(`${plane.name} landed in ${airportLabel(leg.to)}${late > DELAY_SETTINGS.onTimeMinutes ? ` ${formatHM(late)} late` : ""}: ` +
           `${flight.passengers}/${plane.seats} pax, ` +
           `${formatMoney(flight.profit)} (income $${flight.income.toLocaleString()}, ` +
           `fuel used $${flight.fuel.toLocaleString()}, fee $${flight.fee.toLocaleString()})`);
  } else {
    state.stats.ferryFlights += 1;
    addLog(`${plane.name} landed in ${airportLabel(leg.to)} (ferry flight): ${formatMoney(flight.profit)} ` +
           `(fuel used $${flight.fuel.toLocaleString()}, fee $${flight.fee.toLocaleString()})`);
  }

  releaseCrew(plane, leg, flightProfile(plane, leg.from, leg.to, leg.distanceKm).block);   // staff.js
  plane.locationId = leg.to.id;
  plane.ferryToId = null;
  plane.flightFuelKg = 0;
  plane.flightFuelCost = 0;
  plane.flightPassengers = 0;
  plane.flightPax = null;
  plane.flightPrices = null;
  plane.flightDiscount = 0;
  plane.flightOnward = null;
  plane.flightSched = null;
  plane.flightDelay = 0;
  plane.flightDelayReason = "";
  plane.status = "turnaround";
  plane.turnaroundLeft = CONFIG.turnaroundMinutes;
  // A plane that flies a schedule is ready after the shortest turnaround, then waits for its departure time
  if (scheduleFlies(plane)) plane.turnaroundLeft = Math.min(plane.turnaroundLeft, CONFIG.minTurnaroundMinutes);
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

// True while the game is being moved forward. render() does nothing then: the screen is drawn once
// afterwards. Drawing it for every departure froze the game after a night away with many schedules.
let advancing = false;

// Long jumps (fast speeds, or time spent away) are split into steps, so that
// landings, turnarounds and fuel price changes happen at the right moments.
function stepSizeFor(ms) {
  return Math.max(60000, ms / 5000);
}

// Moves the whole game forward by this many game milliseconds.
// With budgetMs it stops after about that much real time, so the page keeps responding.
// Returns the game milliseconds that are still left to play.
function advanceGame(ms, stepMs = stepSizeFor(ms), budgetMs = Infinity) {
  if (ms <= 0) return 0;
  const startedAt = performance.now();
  advancing = true;
  try {
    while (ms > 0) {
      const step = Math.min(stepMs, ms);
      state.clockMs += step;
      state.planes.forEach(plane => tickPlane(plane, step / 60000));
      tickDemand(step / 60000);   // passengers turning up, awareness, connections (demand.js)
      runSchedules();
      updateFuelPrice();
    updateStatement();   // statement.js: daily snapshot for the income statement
    updateHedges();      // hedging.js: ends hedges that have run out
      processDeliveries();
      processStaff();   // wages, hiring, people who quit (staff.js)
      processContracts();
      updateCredit();
      processBank();
      chargeHubCosts();
      ms -= step;
      if (performance.now() - startedAt > budgetMs) break;
    }
  } finally {
    advancing = false;
  }
  return ms;
}

// ---------- Ticks, and catching up after time away ----------
const TICK_BUDGET_MS = 150;            // how long one piece of catching up may keep the page busy
const CATCH_UP_FROM_MS = 5000;         // further behind than this: show the "catching up" cover
const CATCH_UP_SAVE_MS = 5000;         // save this often meanwhile, so a reload goes on where it was
let catchUp = null;                    // while catching up: { totalMs, stepMs, savedAt }

// Runs every second
function tick() {
  if (catchUp) return;   // while catching up, playToNow calls itself
  if (gameSpeed === 1 && waitForZoom(lastTickTime)) return;   // the next tick makes up for it (map.js)
  playToNow();
}

function playToNow() {
  lastTickTime = performance.now();
  const now = Date.now();

  // In the released game the game clock always equals the real date and time.
  // If it fell behind (the game was closed, the tab slept, or the clock was stuck),
  // it catches up to now, playing out everything that happened in between.
  // It can never run ahead of real time, which stops fast-forwarding by editing
  // gameSpeed, lastRealMs or clockMs.
  // With the dev tools the game follows the real time that has passed, times the game speed.
  if (!DEV_MODE && state.clockMs > now) state.clockMs = now;
  const behindMs = DEV_MODE ? (now - state.lastRealMs) * gameSpeed : now - state.clockMs;

  const fast = DEV_MODE && gameSpeed > 1;
  const left = advanceGame(behindMs, catchUp ? catchUp.stepMs : stepSizeFor(behindMs), TICK_BUDGET_MS);
  // What is left is played next time. At the fast dev speeds it is skipped instead:
  // a computer that can't keep up would only fall further and further behind.
  state.lastRealMs = fast ? now : now - left;

  if (left > CATCH_UP_FROM_MS && !fast) {
    if (!catchUp) catchUp = { totalMs: behindMs, stepMs: stepSizeFor(behindMs), savedAt: now };
    showCatchUp(1 - left / catchUp.totalMs);
    if (now - catchUp.savedAt > CATCH_UP_SAVE_MS) {
      catchUp.savedAt = now;
      saveGame();
    }
    setTimeout(playToNow, 0);   // the page can draw and react in between
    return;
  }

  if (catchUp) {
    catchUp = null;
    document.getElementById("catch-up-cover").remove();
  }
  if (!document.hidden) render();   // nobody is looking at a hidden tab
  autoSave();
}

// Draws the newest numbers as soon as the tab is looked at again
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && gameReady && !catchUp) tick();
});

// Covers the page while the time away is played out. share = 0 to 1, how much is done
function showCatchUp(share) {
  let cover = document.getElementById("catch-up-cover");
  if (!cover) {
    cover = document.createElement("div");
    cover.id = "catch-up-cover";
    cover.innerHTML = "<div>Catching up on your flights…</div><progress max='1'></progress>";
    document.body.appendChild(cover);
  }
  cover.querySelector("progress").value = Math.max(0, share);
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
  const basePrice = normalTicketPrice(distanceKm);   // demand.js
  const character = routeCharacter(A.id, B.id);
  const route = {
    id: `${A.id}-${B.id}`,
    fareVersion: FARE_VERSION,             // prices use FARE_CURVE (config.js)
    aId: A.id,
    bId: B.id,
    a: airportLabel(A),
    b: airportLabel(B),
    distanceKm: distanceKm,
    demand: baseDemandPerDay(A.size, B.size) * character.factor,   // passengers per day each way at the base price
    classShares: character.shares,       // this route's split over the cabin classes
    basePrice: basePrice,
    ticketPrice: basePrice,              // the economy price (the same as prices.economy)
  };
  route.prices = routePrices(route);     // the price in each cabin class, starting at the normal prices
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
  return boardingPlan(plane, route, side, false).pax;
}

// How much less than full fares the next flight's connecting passengers pay
function boardableDiscount(plane) {
  const route = getRoute(plane);
  const side = routeSide(plane);
  return route && side ? boardingPlan(plane, route, side, false).discount : 0;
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
    prices: plane.flightPrices || plane.flightTicketPrice || 0,   // flights from older saves have one economy price
    discount: plane.flightDiscount || 0,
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
  const prices = actual ? actual.prices : (leg && leg.route ? routePrices(leg.route) : 0);
  const discount = actual ? (actual.discount || 0) : (leg && leg.route ? boardableDiscount(plane) : 0);
  const income = paxIncome(pax, prices) - discount;
  const fuel = actual ? actual.fuelCost : Math.round(fuelKg * state.fuel.price);
  const fee = leg ? landingFee(plane, leg.to) : 0;
  return { passengers, income, fuelKg, fuel, fee, profit: income - fuel - fee };
}

const MODEL_BY_ID = {};
PLANE_MODELS.forEach(model => { MODEL_BY_ID[model.id] = MODEL_BY_ID[model.id] || model; });

function modelOf(plane) {
  return MODEL_BY_ID[plane.modelId] ||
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
    book("aircraftSold", value);
    book("loanPrincipal", contract.balance);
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
  book("aircraftSold", value);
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