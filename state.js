// ---------- State: everything the game knows ----------
const state = {
  money: CONFIG.startMoney,
  clockMs: Date.now(),       // the game clock: a real date and time, in milliseconds
  lastRealMs: Date.now(),    // when the game last advanced, in real time
  deliveryAirportId: CONFIG.deliveryAirportId,   // where new planes are delivered
  registrations: {},                              // how many registrations each format has handed out
  planes: [],
  routes: [],
  finance: { income: 0, fuel: 0, fees: 0, fuelBought: 0, upgrades: 0, checks: 0, repairs: 0, hubs: 0, byRoute: {} },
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
  settings: { planeSize: 2, theme: "dark" },
};

// How fast the game runs compared to real time. 1 = real time. 0 = paused.
// Only dev.js changes this.
let gameSpeed = 1;

// ---------- Save / load ----------
let SAVE_KEY = "airline-sim-save";   // main.js adds the account id, so every account has its own save
const SAVE_VERSION = 3;   // raise this number whenever the saved data format changes
let resetting = false;    // stops auto-save from re-saving while we reset

function saveGame() {
  if (resetting || saveBlocked) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, savedAt: Date.now(), state: state }));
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
    state.hubs = saved.hubs || { [state.deliveryAirportId]: { level: "base", paid: 0 } };
    state.hubDay = saved.hubDay ?? null;
    if (!state.hubs[state.deliveryAirportId]) state.deliveryAirportId = Object.keys(state.hubs)[0];
    state.settings = Object.assign(state.settings, saved.settings);
    
    // Routes: rebuild them from the airport codes, keep the saved ticket prices
    state.routes = saved.routes
      .filter(r => AIRPORT_BY_ID[r.aId] && AIRPORT_BY_ID[r.bId])
      .map(r => {
        const route = makeRoute(r.aId, r.bId);
        if (r.ticketPrice >= 1) route.ticketPrice = r.ticketPrice;
        if (r.waiting && typeof r.waiting.a === "object") route.waiting = r.waiting;   // old saves had one number per end
        return route;
      });

    // Planes: if a plane's route no longer exists, take the route away from it
    state.planes = saved.planes.map(plane => {
      ensureMaint(plane);
      ensureRegistration(plane);
      ensureSeating(plane);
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
