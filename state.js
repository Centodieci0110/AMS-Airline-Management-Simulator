// ---------- State: everything the game knows ----------
const state = {
  money: CONFIG.startMoney,
  ledger: { base: CONFIG.startMoney, net: 0 },   // every money change is also recorded here
  clockMs: Date.now(),       // the game clock: a real date and time, in milliseconds
  lastRealMs: Date.now(),    // when the game last advanced, in real time
  deliveryAirportId: CONFIG.deliveryAirportId,   // where new planes are delivered
  registrations: {},                              // how many registrations each format has handed out
  planes: [],
  routes: [],
  finance: { income: 0, fuel: 0, fees: 0, fuelBought: 0, upgrades: 0, checks: 0, repairs: 0, hubs: 0, leaseRent: 0, interest: 0, leaseFees: 0, compensation: 0, bankInterest: 0, wages: 0, staffCosts: 0, crewTravel: 0, hedging: 0,
             aircraftBought: 0, aircraftSold: 0, deposits: 0, loanPrincipal: 0, creditLine: 0, hubInvest: 0, byRoute: {} },
    fuel: {
    price: CONFIG.fuelBasePricePerKg,      // current market price, $ per kg
    history: [CONFIG.fuelBasePricePerKg],
    lastUpdateStep: Math.floor(Date.now() / 60000 / CONFIG.fuelPriceUpdateMinutes),
  },  nextPlaneId: 1,
  log: [],
  hubs: { [CONFIG.deliveryAirportId]: { level: "base", paid: 0 } },   // your bases and hubs
  hubDay: null,              // the last game day the hub running costs were charged
  usedMarket: null,
  orders: [],                // aircraft that are bought but not delivered yet
  contracts: [],             // leases and loans (leasing.js)
  nextContractId: 1,
  credit: null,              // credit score and rating (credit.js)
  bank: null,                // credit line and overdraft interest (bank.js)
  statement: null,           // daily snapshots of the money totals, for the income statement (statement.js)
  hedges: [],                // fuel hedges (hedging.js)
  staff: null,               // employees, pay and hiring (staff.js)
  settings: { planeSize: 2, theme: "dark", showRoutes: true },
  airline: { name: "", foundedMs: Date.now() },   // the airline's name and when it started (airline.js)
  stats: { flights: 0, ferryFlights: 0, passengers: 0 },   // counted when each flight lands
  punctuality: { days: {} },   // on-time flights per day (delays.js)
  awareness: {},             // how well known your airline is at each airport, 0 to 1 (demand.js)
};

// How fast the game runs compared to real time. 1 = real time. 0 = paused.
// Only dev.js changes this.
let gameSpeed = 1;

// ---------- Money ledger (stops players from editing their balance) ----------
// false = only warn in the console (for testing). true = undo edits to the balance.
const LEDGER_ENFORCE = true;

// ALL changes to the balance must go through this function
function changeMoney(amount) {
  state.money += amount;
  state.ledger.net += amount;
}

// The balance must equal the ledger. If not, someone has edited it.
function verifyLedger() {
  const expected = state.ledger.base + state.ledger.net;
  if (Number.isFinite(state.money) && Math.abs(state.money - expected) <= 1) return true;
  console.warn("Ledger mismatch: balance is", state.money, "but should be", expected);
  if (LEDGER_ENFORCE) {
    state.money = expected;
    toastSystem(false, "Balance corrected", "An unexpected change to your balance was undone.");
  }
  return false;
}

// ---------- Save / load ----------
let SAVE_KEY = "airline-sim-save";   // main.js adds the account id, so every account has its own save
const SAVE_VERSION = 3;   // raise this number whenever the saved data format changes
let resetting = false;    // stops auto-save from re-saving while we reset
let gameReady = false;    // true once the game is loaded: before that there is nothing real to save

// What is saved of each route. Everything else is worked out again by makeRoute() when the game loads.
const ROUTE_SAVED = ["aId", "bId", "fareVersion", "ticketPrice", "prices", "priceRef", "priceRefs", "conn", "transfer"];

function savedRoute(route) {
  const saved = {};
  ROUTE_SAVED.forEach(key => { if (route[key] !== undefined) saved[key] = route[key]; });
  saved.waiting = { a: roundedValues(route.waiting.a), b: roundedValues(route.waiting.b) };
  return saved;
}

// { economy: 29.378929172 } becomes { economy: 29.379 }
function roundedValues(values) {
  const rounded = {};
  Object.keys(values).forEach(key => { rounded[key] = Math.round(values[key] * 1000) / 1000; });
  return rounded;
}

// The whole game as text, ready to save
function saveText() {
  const saved = Object.assign({}, state, { routes: state.routes.map(savedRoute) });
  return JSON.stringify({ version: SAVE_VERSION, savedAt: Date.now(), state: saved });
}

let saveSoon = false;      // true after the player did something, so it is saved at the next tick
let lastSaveAt = 0;
const AUTO_SAVE_MS = 10000;

// Called every second. Writing the whole game takes time with a big airline, so it is only saved
// right after you did something, and otherwise every 10 seconds. Nothing is lost in between:
// the game plays out the time since the last save when it is opened again.
function autoSave() {
  if (saveSoon || performance.now() - lastSaveAt > AUTO_SAVE_MS) saveGame();
  else verifyLedger();
}
["click", "change", "keyup", "pointerup"].forEach(type => document.addEventListener(type, event => {
  if (event.target.closest && event.target.closest("#map")) return;   // moving the map changes nothing
  saveSoon = true;
}, true));

function saveGame() {
  if (!gameReady || resetting || saveBlocked) return;
  verifyLedger();
  try {
    localStorage.setItem(SAVE_KEY, saveText());
    lastSaveAt = performance.now();
    saveSoon = false;
  } catch (error) {
    console.error("Could not save:", error);
  }
  cloudMaybeSave();
}

// Returns true if a save was found and loaded
function loadGame() {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return false;

    const data = JSON.parse(text);
    if (data.version !== SAVE_VERSION) return false;

    const saved = data.state;
    if (typeof saved.money !== "number" || !Array.isArray(saved.planes)) return false;

    state.money = saved.money;
    const ledger = saved.ledger;
    state.ledger = (ledger && Number.isFinite(ledger.base) && Number.isFinite(ledger.net))
      ? { base: ledger.base, net: ledger.net }
      : { base: saved.money, net: 0 };   // old saves: start counting from the current balance
    verifyLedger();
    state.clockMs = saved.clockMs;
    state.lastRealMs = saved.lastRealMs;
    state.nextPlaneId = saved.nextPlaneId;
    state.log = saved.log;
    state.finance = Object.assign(state.finance, saved.finance);
    if (saved.fuel) state.fuel = saved.fuel;
    state.deliveryAirportId = AIRPORT_BY_ID[saved.deliveryAirportId]
      ? saved.deliveryAirportId
      : CONFIG.deliveryAirportId;
    state.registrations = saved.registrations || {};
    state.usedMarket = saved.usedMarket || null;
    state.orders = saved.orders || [];
    state.contracts = Array.isArray(saved.contracts) ? saved.contracts : [];
    state.nextContractId = saved.nextContractId || 1;
    state.credit = saved.credit || null;
    if (state.credit && typeof state.credit.rating !== "number") state.credit.rating = null;   // old letter ratings
    state.bank = saved.bank || null;
    state.statement = saved.statement || null;
    state.hedges = Array.isArray(saved.hedges) ? saved.hedges : [];
    state.staff = saved.staff || null;   // startStaff() in main.js checks it
    state.hubs = saved.hubs || { [state.deliveryAirportId]: { level: "base", paid: 0 } };
    state.hubDay = saved.hubDay ?? null;
    if (!state.hubs[state.deliveryAirportId]) state.deliveryAirportId = Object.keys(state.hubs)[0];
    state.settings = Object.assign(state.settings, saved.settings);
    loadAirlineProfile(saved);
    loadAwareness(saved);
    loadPunctuality(saved);   // delays.js
    
    // Routes: rebuild them from the airport codes, keep the saved ticket prices
    state.routes = saved.routes
      .filter(r => AIRPORT_BY_ID[r.aId] && AIRPORT_BY_ID[r.bId])
      .map(r => {
        const route = makeRoute(r.aId, r.bId);
        if (r.ticketPrice >= 1) route.ticketPrice = r.ticketPrice;
        // Prices per class. Old saves had one price: the other classes follow it, as they did before.
        route.prices = (r.prices && CLASS_IDS.every(id => r.prices[id] >= 1))
          ? Object.assign({}, r.prices)
          : CLASS_IDS.reduce((o, id) => { o[id] = classTicketPrice(route.ticketPrice, id); return o; }, {});
        // Saves from before FARE_CURVE: keep how far each price is from normal, at the new normal prices
        if (r.fareVersion !== FARE_VERSION) {
          const scale = route.basePrice / oldNormalTicketPrice(route.distanceKm);
          CLASS_IDS.forEach(id => { route.prices[id] = Math.max(1, Math.round(route.prices[id] * scale)); });
        }
        route.ticketPrice = route.prices.economy;
        if (r.waiting && typeof r.waiting.a === "object") route.waiting = r.waiting;   // old saves had one number per end
        loadRouteDemand(route, r);   // price mood and connecting passengers (demand.js)
        return route;
      });

    // Planes: if a plane's route no longer exists, take the route away from it
    state.planes = saved.planes.map(plane => {
      ensureMaint(plane);
      ensureRegistration(plane);
      ensureSeating(plane);
      upgradeSchedule(plane);   // schedules from before the weekly calendar (schedule.js)
      if (!plane.deliveredAt) plane.deliveredAt = state.clockMs;
      const route = state.routes.find(r => r.id === plane.routeId);

      // Saves from before planes had a location: work it out
      if (!plane.locationId) {
        plane.locationId = route
          ? (plane.at === "a" ? route.aId : route.bId)
          : CONFIG.deliveryAirportId;
      }

      // If a plane's route no longer exists, take the route away from it
      if (plane.routeId && !route) {
        plane.routeId = null;
        plane.status = "idle";
        plane.minutesFlown = 0;
        plane.turnaroundLeft = 0;
      }
      return plane;
    });

    // Leases and loans must belong to a plane we have, or to one on order
    state.contracts = state.contracts.filter(c =>
      c.planeId ? state.planes.some(p => p.id === c.planeId)
                : state.orders.some(o => o.contractId === c.id));
    state.planes.forEach(plane => {
      if (plane.contractId && !state.contracts.some(c => c.id === plane.contractId)) delete plane.contractId;
    });

    return true;
  } catch (error) {
    console.error("Could not load save:", error);
    return false;
  }
}

function resetGame() {
  resetting = true;
  localStorage.removeItem(SAVE_KEY);
  // The cloud save has to go too, otherwise it would come back
  const done = () => location.reload();
  cloudDeleteSave().then(done, done);
}
