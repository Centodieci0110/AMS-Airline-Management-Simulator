// ---------- The Routes page and the Fleet page ----------

const planeUI = {};          // plane id -> { row: its row on the Routes page, card: its card on the Fleet page }
const fleetModelEls = {};    // model id -> its card on the Fleet page
let fleetModelId = null;     // the model whose aircraft are shown (null = the list of models)
let routeDialogRouteId = null;

// ---------- Small helpers ----------
function airportCode(airport) {
  return airport.iata || airport.id;
}

// "1h 05m", "35m"
function formatHM(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return hours > 0 ? `${hours}h ${String(mins).padStart(2, "0")}m` : `${mins}m`;
}

// "5 hours", "12 days", "3 months", "2 y 4 m"
function formatAge(ms) {
  const safe = Math.max(0, ms);
  const days = Math.floor(safe / 86400000);
  if (days < 1) return `${Math.floor(safe / 3600000)} hours`;
  if (days < 60) return `${days} days`;
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  return years > 0 ? `${years} y ${months} m` : `${months} months`;
}

function planeById(id) {
  return state.planes.find(p => String(p.id) === String(id));
}

// Hours until a check is due. Flights are turned into hours with the route's flight time.
function hoursToCheck(plane, key) {
  const spec = maintSpec(plane).checks[key];
  const since = plane.maint.since[key];
  const route = getRoute(plane);
  const hoursPerFlight = route ? flightHours(plane, route) : 1;
  const options = [];
  if (spec.intervalHours) options.push(spec.intervalHours - since.hours);
  if (spec.intervalFlights) options.push((spec.intervalFlights - since.flights) * hoursPerFlight);
  return options.length > 0 ? Math.min(...options) : Infinity;
}

// "134h to A check" for whichever check comes first
function nextCheckText(plane) {
  let best = null;
  ["a", "c", "d"].forEach(key => {
    const hours = hoursToCheck(plane, key);
    if (!best || hours < best.hours) best = { key: key, hours: hours };
  });
  const letter = best.key.toUpperCase();
  if (best.hours <= 0) return `${letter} check due`;
  return `${Math.round(best.hours).toLocaleString()}h to ${letter} check`;
}

// "Connecting passengers waiting: 12 at OSL, 3 at ARN. " or ""
function connectingWaitingText(route) {
  const a = connectingWaiting(route, "a"), b = connectingWaiting(route, "b");
  if (a + b === 0) return "";
  return `Connecting passengers waiting: ${a} at ${airportCode(AIRPORT_BY_ID[route.aId])}, ` +
         `${b} at ${airportCode(AIRPORT_BY_ID[route.bId])}. `;
}

// The daily demand of a route (each way), split over the cabin classes
function demandByClass(route) {
  const split = demandSplit(route, demandPerDay(route));
  return DEMAND_CLASSES.map(c => split[c.id]).join(" - ");
}

// A short line about what the plane is doing, or "" if it is simply ready
function planeStatusText(plane) {
  const here = AIRPORT_BY_ID[plane.locationId];
  if (isHeldAtGate(plane)) return delayStatusText(plane);   // delays.js
  if (plane.status === "flying") {
    const remaining = Math.max(0, flightDurationMinutes(plane) - plane.minutesFlown);
    return `${plane.ferryToId ? "Ferry flight" : "Flying"}, lands in ${formatHM(remaining)}${realTimeNote(remaining)}`;
  }
  if (plane.status === "turnaround") {
    return `Turnaround, ready in ${formatHM(plane.turnaroundLeft)}`;
  }
  if (plane.status === "maintenance") {
    const job = plane.maint.job;
    return `${job ? job.label : "Maintenance"}, back in ${formatDuration(job ? job.minutesLeft : 0)}`;
  }
  const scheduledText = scheduleStatusText(plane);
  if (scheduledText) return scheduledText;
  const reason = groundedReason(plane);
  if (reason) return `Out of service: ${reason}`;
  if (getRoute(plane) && !isAtRouteEnd(plane)) {
    return `Parked at ${airportCode(here)}, away from its route`;
  }
  const noCrew = crewProblem(plane, currentLeg(plane));   // staff.js
  if (noCrew) return `No crew: ${noCrew}`;
  return "";
}

// The label and state of the Dispatch button
function departState(plane) {
  const off = { label: "Dispatch", enabled: false };
  if (scheduleFlies(plane)) return { label: "Scheduled", enabled: false };
  if (plane.status !== "idle") return off;
  if (!getRoute(plane)) return off;
  if (groundedReason(plane)) return { label: "Out of service", enabled: false };

  if (!isAtRouteEnd(plane)) {
    // Parked away from the route: the next step is an empty ferry flight
    const target = nearestRouteEnd(plane);
    const km = haversineKm(AIRPORT_BY_ID[plane.locationId], target);
    return { label: `Ferry to ${airportCode(target)}`, enabled: true };
  }
  if (crewProblem(plane, currentLeg(plane))) return { label: "No crew", enabled: false };
  return { label: "Dispatch", enabled: true };
}

// The "Take out of service" button: the plane stays parked until you put it back in service
function toggleGround(plane) {
  if (plane.status === "flying") return;
  plane.grounded = !plane.grounded;
  addLog(plane.grounded ? `${plane.name} was taken out of service` : `${plane.name} is back in service`);
  toastSuccess(plane.grounded ? "Out of service" : "Back in service",
               plane.grounded ? `${plane.name} stays parked until you put it back in service` : `${plane.name} can fly again`);
  render();
}

// ---------- Drawing only the cards you can see ----------
// With hundreds of aircraft most cards are far outside the screen. Those wait: a card is drawn again
// just before it scrolls into view.
const cardDraw = new Map();       // card element -> the function that draws it
const cardsNearScreen = new Set();
const cardWatcher = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) {
      cardsNearScreen.delete(entry.target);
      return;
    }
    cardsNearScreen.add(entry.target);
    const draw = cardDraw.get(entry.target);
    if (draw) draw();
  });
}, { root: document.getElementById("panel"), rootMargin: "800px 0px" });

function watchCard(root, draw) {
  cardDraw.set(root, draw);
  cardWatcher.observe(root);
}

function unwatchCard(root) {
  cardDraw.delete(root);
  cardsNearScreen.delete(root);
  cardWatcher.unobserve(root);
}

// Shows or hides a card. Returns true if its contents must be drawn now:
// it is near the screen, has just appeared, or was never drawn.
function showCard(root, visible) {
  const appeared = visible && root.classList.contains("hidden");
  root.classList.toggle("hidden", !visible);
  if (!visible) return false;
  const first = !root.dataset.drawn;
  root.dataset.drawn = "1";
  return appeared || first || cardsNearScreen.has(root);
}

// ---------- Building the pages ----------
function buildPlaneElement(plane) {
  const ui = planeUI[plane.id] = { row: buildRouteRow(plane), card: buildFleetCard(plane) };
  watchCard(ui.row.root, () => renderRouteRow(plane, ui.row));
  watchCard(ui.card.root, () => renderFleetCard(plane, ui.card));
  buildMaintenanceRow(plane);
}

function removePlaneUI(planeId) {
  const ui = planeUI[planeId];
  if (ui) {
    unwatchCard(ui.row.root);
    unwatchCard(ui.card.root);
    ui.row.root.remove();
    ui.card.root.remove();
    delete planeUI[planeId];
  }
  removeMaintenanceRow(planeId);
}

// One row on the Routes page
function buildRouteRow(plane) {
  const root = document.createElement("div");
  root.className = "route-row hidden";
  root.innerHTML = `
    <div class="rr-left">
      <div class="rr-reg"></div>
      <div class="rr-demand"></div>
      <div class="rr-wear"></div>
    </div>
    <div class="rr-center">
      <div class="rr-route"></div>
      <div class="rr-time"></div>
      <div class="rr-status"></div>
    </div>
    <div class="rr-buttons">
      <button class="rr-depart">Dispatch</button>
      <button class="rr-ground">Take out of service</button>
    </div>`;

  const row = {
    root: root,
    reg: root.querySelector(".rr-reg"),
    demand: root.querySelector(".rr-demand"),
    wear: root.querySelector(".rr-wear"),
    codes: root.querySelector(".rr-route"),
    time: root.querySelector(".rr-time"),
    status: root.querySelector(".rr-status"),
    depart: root.querySelector(".rr-depart"),
    ground: root.querySelector(".rr-ground"),
  };
  row.demand.title = `${DEMAND_CLASSES.map(c => c.name).join(" - ")} (passengers per day each way)`;

  row.depart.addEventListener("click", () => depart(plane));
  row.ground.addEventListener("click", () => toggleGround(plane));
  root.addEventListener("click", event => {
    if (event.target.closest("button")) return;   // the buttons do their own thing
    if (getRoute(plane)) openRouteDialog(plane);
  });

  document.getElementById("route-rows").appendChild(root);
  return row;
}

// One aircraft on the Fleet page (shown when its model is open)
function buildFleetCard(plane) {
  const root = document.createElement("div");
  root.className = "aircraft-card hidden";
  root.innerHTML = `
    <h3 class="ac-reg"></h3>
    <p class="ac-status"></p>
    <div class="specs ac-specs"></div>
    <div class="card-buttons">
      <button class="ac-ferry">Ferry to…</button>
      <button class="ac-schedule">Schedule</button>
      <button class="ac-maint">Maintenance ▸</button>
      <button class="ac-sell">Sell</button>
      <button class="ac-return hidden">Return</button>
      <button class="ac-buyout hidden">Buy</button>
      <button class="ac-extend hidden">Extend lease</button>
      <button class="ac-payoff hidden">Pay off loan</button>
      <button class="ac-leaseback hidden">Sale and leaseback</button>
    </div>`;

  const specs = root.querySelector(".ac-specs");
  const fields = {};
  const addField = (key, label) => {
    const name = document.createElement("span");
    name.textContent = label;
    const value = document.createElement("span");
    specs.append(name, value);
    fields[key] = value;
  };

  addField("route", "Route");
  addField("location", "Location");
  addField("crewBase", "Crew base");
  addField("age", "Age");
  addField("delivered", "Delivered");
  addField("hours", "Flight hours");
  addField("cycles", "Pressurization cycles");
  addField("wear", "Airframe condition");
  addField("checks", "Checks used");
  addField("nextCheck", "Next check");
  addField("ratings", "Maintenance / repair rating");
  addField("parts", "Parts availability");
  fields.parts.innerHTML = partsBadge(modelOf(plane) || {});
  addField("seats", "Seats");
  addField("engines", "Engines");
  addField("etops", "ETOPS");
  addField("value", "Value");
  addField("ownership", "Ownership");

  const select = document.createElement("select");
  fields.route.appendChild(select);
  showRouteInSelect(select, getRoute(plane));
  ["pointerenter", "pointerdown", "focus"].forEach(type => {
    select.addEventListener(type, () => fillRouteSelect(select));
  });
  select.addEventListener("change", () => changeRoute(plane, select.value));

  const baseSelect = document.createElement("select");
  baseSelect.title = "The base whose pilots, cabin crew and mechanics look after this aircraft";
  fields.crewBase.appendChild(baseSelect);
  baseSelect.addEventListener("change", () => setCrewBase(plane, baseSelect.value));

  const card = {
    root: root,
    baseSelect: baseSelect,
    reg: root.querySelector(".ac-reg"),
    status: root.querySelector(".ac-status"),
    fields: fields,
    select: select,
    ferry: root.querySelector(".ac-ferry"),
    schedule: root.querySelector(".ac-schedule"),
    sell: root.querySelector(".ac-sell"),
    returnBtn: root.querySelector(".ac-return"),
    buyout: root.querySelector(".ac-buyout"),
    extend: root.querySelector(".ac-extend"),
    payoff: root.querySelector(".ac-payoff"),
    leaseback: root.querySelector(".ac-leaseback"),
  };

  card.ferry.addEventListener("click", () => {
    openPicker(airport => ferryTo(plane, airport.id), "Ferry to");
  });
  card.schedule.addEventListener("click", () => openScheduleDialog(plane));
  root.querySelector(".ac-maint").addEventListener("click", () => showPanel("maintenance"));
  card.sell.addEventListener("click", () => sellPlane(plane));
  card.returnBtn.addEventListener("click", () => returnLeasedPlane(plane));
  card.buyout.addEventListener("click", () => buyLeasedPlane(plane));
  card.extend.addEventListener("click", () => openExtendLeaseDialog(plane));
  card.payoff.addEventListener("click", () => payOffLoan(plane));
  card.leaseback.addEventListener("click", () => openSaleLeaseback(plane));

  document.getElementById("fleet-aircraft-list").appendChild(root);
  return card;
}

function addRouteOption(select, route) {
  const option = document.createElement("option");
  option.value = route ? route.id : "";
  option.textContent = route ? `${route.a} ⇄ ${route.b} (${route.distanceKm} km)` : "No route";
  select.appendChild(option);
}

// A closed dropdown only holds the plane's own route. Hundreds of aircraft times hundreds of
// routes would be far too many options to build at once, and that made the game freeze.
function showRouteInSelect(select, route) {
  const value = route ? route.id : "";
  if (select.value === value && select.options.length > 0) return;
  if (![...select.options].some(option => option.value === value)) {
    select.innerHTML = "";
    addRouteOption(select, route);
    select.dataset.routes = "";   // the full list has to be made again
  }
  select.value = value;
}

// The full list of routes, made just before the player opens the dropdown
function fillRouteSelect(select) {
  const signature = state.routes.map(r => r.id).join(",") || "none";
  if (select.dataset.routes === signature) return;
  const current = select.value;
  select.innerHTML = "";
  addRouteOption(select, null);
  state.routes.forEach(route => addRouteOption(select, route));
  select.value = current;
  select.dataset.routes = signature;
}

// Called once when the game starts
function buildPages() {
  // The Fleet page: a card for every model, shown only when you own one
  PLANE_MODELS.forEach(model => {
    const root = document.createElement("div");
    root.className = "model-card hidden";
    root.innerHTML = `
      <div class="shop-photo">
        <span class="shop-photo-fallback">✈️</span>
        <img alt="">
      </div>
      <h3></h3>
      <p class="shop-sub"></p>
      <p class="model-count"></p>
      <p class="model-status"></p>`;
    root.querySelector("h3").textContent = model.name;
    root.querySelector(".shop-sub").textContent =
      `${model.manufacturer || ""} · ${model.category || ""}`;
    const img = root.querySelector("img");
    img.alt = model.name;
    img.addEventListener("error", () => { img.style.display = "none"; });
    img.loading = "lazy";   // only load the photo when the card is on screen
    img.src = aircraftPhoto(model.id);
    root.addEventListener("click", () => openFleetModel(model.id));

    document.getElementById("fleet-model-list").appendChild(root);
    fleetModelEls[model.id] = {
      root: root,
      count: root.querySelector(".model-count"),
      status: root.querySelector(".model-status"),
    };
  });
  document.getElementById("fleet-back").addEventListener("click", showFleetModels);

  // The Routes page
  document.getElementById("new-route").addEventListener("click", openNewRouteDialog);
  document.getElementById("nr-close").addEventListener("click", closeNewRouteDialog);
  document.getElementById("nr-create").addEventListener("click", createRoute);
  document.getElementById("nr-plane").addEventListener("change", () => {
    const plane = planeById(document.getElementById("nr-plane").value);
    setNewRouteAirport("nr-from", plane ? AIRPORT_BY_ID[plane.locationId] : null);
    renderNewRouteDemand();
  });
  [["nr-from", "From"], ["nr-to", "To"]].forEach(([id, label]) => {
    document.getElementById(id).addEventListener("click", () => {
      openPicker(airport => { setNewRouteAirport(id, airport); renderNewRouteDemand(); }, label);
    });
  });

  // Clicking the dark background or pressing Escape closes the dialogs
  document.getElementById("new-route-dialog").addEventListener("click", event => {
    if (event.target.id === "new-route-dialog") closeNewRouteDialog();
  });
  document.getElementById("route-dialog").addEventListener("click", event => {
    if (event.target.id === "route-dialog") closeRouteDialog();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeNewRouteDialog();
      closeRouteDialog();
    }
  });

  updateFleetLevel();
}

// ---------- The Fleet page ----------
function updateFleetLevel() {
  document.getElementById("fleet-models").classList.toggle("hidden", fleetModelId !== null);
  document.getElementById("fleet-aircraft").classList.toggle("hidden", fleetModelId === null);
}

function openFleetModel(modelId) {
  fleetModelId = modelId;
  updateFleetLevel();
  render();
}

function showFleetModels() {
  fleetModelId = null;
  updateFleetLevel();
  render();
}

function renderFleetModels() {
  const counts = {};
  state.planes.forEach(plane => {
    const model = modelOf(plane);
    if (!model) return;
    const c = counts[model.id] || (counts[model.id] = { total: 0, flying: 0, parked: 0, service: 0 });
    c.total += 1;
    if (plane.status === "flying") c.flying += 1;
    else if (plane.status === "maintenance") c.service += 1;
    else c.parked += 1;
  });

  PLANE_MODELS.forEach(model => {
    const els = fleetModelEls[model.id];
    const c = counts[model.id];
    els.root.classList.toggle("hidden", !c);
    if (!c) return;
    setTextIfChanged(els.count, `${c.total} aircraft`);
    setTextIfChanged(els.status, `${c.flying} flying · ${c.parked} on the ground · ${c.service} in maintenance`);
  });

  document.getElementById("fleet-empty").classList.toggle("hidden", state.planes.length > 0);

  if (fleetModelId !== null) {
    const c = counts[fleetModelId];
    if (!c) {   // the last aircraft of this model was sold
      showFleetModels();
      return;
    }
    const model = PLANE_MODELS.find(m => m.id === fleetModelId);
    document.getElementById("fleet-aircraft-title").textContent = `${model.name} · ${c.total} aircraft`;
  }
}

function renderFleetCard(plane, card) {
  const model = modelOf(plane);
  const visible = Boolean(model) && fleetModelId === model.id;
  if (!showCard(card.root, visible)) return;

  const m = plane.maint;
  const spec = maintSpec(plane);
  const here = AIRPORT_BY_ID[plane.locationId];
  const idle = plane.status === "idle";
  const percent = key => `${key.toUpperCase()} ${Math.round(checkProgress(plane, key) * 100)}%`;

  setTextIfChanged(card.reg, plane.name);
  setTextIfChanged(card.status, planeStatusText(plane) || `Parked at ${airportLabel(here)}`);

  showRouteInSelect(card.select, getRoute(plane));
  const scheduled = scheduleFlies(plane);
  card.select.disabled = !idle || scheduled;

  const bases = Object.keys(state.hubs);
  const baseKey = bases.join();
  if (card.baseSelect.dataset.key !== baseKey) {   // a base was opened or closed
    card.baseSelect.dataset.key = baseKey;
    card.baseSelect.innerHTML = bases.map(id => `<option value="${id}">${escapeHtml(airportLabel(AIRPORT_BY_ID[id]))}</option>`).join("");
  }
  const crewBase = ensureCrewBase(plane);
  if (card.baseSelect.value !== crewBase && document.activeElement !== card.baseSelect) card.baseSelect.value = crewBase;

  const f = card.fields;
  setTextIfChanged(f.location, plane.status === "flying" ? "In the air" : airportLabel(here));
  setTextIfChanged(f.age, formatAge(state.clockMs - plane.deliveredAt));
  setTextIfChanged(f.delivered, new Date(plane.deliveredAt).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  }));
  setTextIfChanged(f.hours, `${Math.floor(m.hours).toLocaleString()} h`);
  setTextIfChanged(f.cycles, `${m.cycles.toLocaleString()} / ${spec.cycleLimit.toLocaleString()} (${Math.round(lifeFraction(plane) * 100)}%)`);
  setTextIfChanged(f.wear, conditionText(plane));
  setTextIfChanged(f.checks, `${percent("a")} · ${percent("c")} · ${percent("d")}`);
  setTextIfChanged(f.nextCheck, nextCheckText(plane));
  setTextIfChanged(f.ratings, `${spec.maintRating}/10 · ${spec.repairRating}/10`);
  setTextIfChanged(f.seats, seatText(plane));
  setTextIfChanged(f.engines, engineText(plane));
  setTextIfChanged(f.etops, etopsLabel(plane.modelId));

  card.ferry.disabled = !idle || scheduled;
  const scheduleLabel = !plane.schedule ? "Schedule" : (plane.schedule.enabled ? "Schedule: on" : "Schedule: paused");
  if (card.schedule.textContent !== scheduleLabel) setTextIfChanged(card.schedule, scheduleLabel);
  // Leases and loans
  const contract = contractOf(plane);
  const leased = Boolean(contract && contract.type === "lease");
  const financed = Boolean(contract && contract.type === "loan");
  setTextIfChanged(f.ownership, contractText(plane));
  setTextIfChanged(f.value, `$${sellValue(plane).toLocaleString()}${leased ? " (the leasing company's)" : ""}`);

  card.sell.classList.toggle("hidden", leased);
  card.sell.disabled = plane.status === "flying";
  setTextIfChanged(card.sell, financed
    ? `Sell (${formatMoney(sellProceeds(plane))} after loan)`
    : `Sell ($${sellValue(plane).toLocaleString()})`);

  card.returnBtn.classList.toggle("hidden", !leased);
  card.buyout.classList.toggle("hidden", !leased);
  card.extend.classList.toggle("hidden", !leased);
  card.payoff.classList.toggle("hidden", !financed);
  card.leaseback.classList.toggle("hidden", leased);
  if (leased) {
    const net = leaseReturnNet(plane, contract, true);
    setTextIfChanged(card.returnBtn, net > 0 ? `Return early (pay ${money(net)})` : `Return early (get ${money(-net)} back)`);
    card.returnBtn.disabled = plane.status === "flying";
    setTextIfChanged(card.buyout, `Buy it (${money(leaseBuyoutPrice(plane, contract) - contract.deposit)})`);
  }
  if (financed) setTextIfChanged(card.payoff, `Pay off loan (${money(loanPayoffAmount(contract))})`);
}

// ---------- The Routes page ----------
function renderRouteRow(plane, row) {
  const route = getRoute(plane);
  const show = Boolean(route) || plane.status === "flying";
  if (!showCard(row.root, show)) return;

  const leg = currentLeg(plane);
  let codes = "";
  let minutes = 0;
  if (leg) {
    codes = `${airportCode(leg.from)} - ${airportCode(leg.to)}`;
    minutes = flightProfile(plane, leg.from, leg.to, leg.distanceKm).block;
  } else if (route) {
    codes = `${airportCode(AIRPORT_BY_ID[route.aId])} - ${airportCode(AIRPORT_BY_ID[route.bId])}`;
    minutes = flightProfile(plane, AIRPORT_BY_ID[route.aId], AIRPORT_BY_ID[route.bId], route.distanceKm).block;
  }

  setTextIfChanged(row.reg, plane.name);
  setTextIfChanged(row.demand, route ? `Demand ${demandByClass(route)}` : "Ferry flight");
  setTextIfChanged(row.wear, `Condition ${conditionText(plane)} - ${nextCheckText(plane)}`);
  setTextIfChanged(row.codes, codes);
  setTextIfChanged(row.time, formatHM(minutes));
  setTextIfChanged(row.status, planeStatusText(plane));

  const dep = departState(plane);
  setTextIfChanged(row.depart, dep.label);
  row.depart.disabled = !dep.enabled;
  setTextIfChanged(row.ground, plane.grounded ? "Put back in service" : "Take out of service");
  row.ground.disabled = plane.status === "flying";
}

// ---------- The New Route dialog ----------
function setNewRouteAirport(inputId, airport) {
  const input = document.getElementById(inputId);
  input.value = airport ? airportLabel(airport) : "";
  if (airport) input.dataset.airportId = airport.id;
  else delete input.dataset.airportId;
}

function openNewRouteDialog() {
  const select = document.getElementById("nr-plane");
  select.innerHTML = "";
  state.planes.forEach(plane => {
    const option = document.createElement("option");
    option.value = plane.id;
    option.textContent =
      `${plane.name} · ${plane.modelName} · ${airportLabel(AIRPORT_BY_ID[plane.locationId])}`;
    select.appendChild(option);
  });

  const first = state.planes[0];
  setNewRouteAirport("nr-from", first ? AIRPORT_BY_ID[first.locationId] : null);
  setNewRouteAirport("nr-to", null);
  document.getElementById("nr-message").textContent =
    first ? "" : "You need an aircraft first. Buy one in the Shop.";
  renderNewRouteDemand();
  document.getElementById("new-route-dialog").classList.remove("hidden");
}

function closeNewRouteDialog() {
  document.getElementById("new-route-dialog").classList.add("hidden");
}

function createRoute() {
  const plane = planeById(document.getElementById("nr-plane").value);
  const fromId = document.getElementById("nr-from").dataset.airportId;
  const toId = document.getElementById("nr-to").dataset.airportId;

  if (!plane) { toastError("Can't create route", "You need an aircraft first. Buy one in the Shop."); return; }
  if (!fromId || !toId) { toastError("Can't create route", "Choose both airports."); return; }
  if (fromId === toId) { toastError("Can't create route", "Pick two different airports."); return; }
  if (plane.status !== "idle") {
    toastError("Can't create route", `${plane.name} must be parked and ready before it can get a new route.`);
    return;
  }

  // The route may exist already (in either direction)
  const existing = findRoute(fromId, toId);
  const route = existing || makeRoute(fromId, toId);
  const reason = whyCannotFly(plane, route);
  if (reason) { toastError("Can't fly this route", reason); return; }

  if (!existing) {
    state.routes.push(route);
    addLog(`Opened route ${route.a} ⇄ ${route.b} (${route.distanceKm} km)`);
  }
  plane.routeId = route.id;   // the plane stays where it is. If it is away from the route, it ferries first.
  toastSuccess(existing ? "Route assigned" : "Route opened",
               `${plane.name} · ${route.a} ⇄ ${route.b} (${route.distanceKm} km)`);
  closeNewRouteDialog();
  render();
}

// ---------- The route details dialog (click a row) ----------
function openRouteDialog(plane) {
  const route = getRoute(plane);
  if (!route) return;
  routeDialogRouteId = route.id;

  const A = AIRPORT_BY_ID[route.aId];
  const B = AIRPORT_BY_ID[route.bId];
  const box = document.getElementById("route-dialog-box");
  box.innerHTML = `
    <div class="picker-head"><strong class="rd-title"></strong><button class="rd-x">✕</button></div>
    <p class="rd-places"></p>
    <p class="rd-facts"></p>
    <p class="rd-etops"></p>
    <h3 class="info-heading">Ticket prices</h3>
    <table class="demand-table rd-prices"><tr><th>Class</th><th>Your price</th><th>Normal</th><th></th></tr></table>
    <div class="card-buttons"><button class="rd-normal">Set all to normal prices</button></div>
    <p class="hint">Each class has its own price. Higher prices bring fewer passengers right away, and if they stay high for weeks, even fewer. Business and first class care less about price than economy.</p>
    <p class="rd-live"></p>
    <p class="rd-planes"></p>
    <div class="rd-buttons">
      <button class="rd-remove"></button>
      <button class="rd-close-route">Close route</button>
    </div>`;

  box.querySelector(".rd-title").textContent = `${airportCode(A)} ⇄ ${airportCode(B)}`;
  box.querySelector(".rd-places").textContent = `${airportLabel(A)} ⇄ ${airportLabel(B)}`;
  box.querySelector(".rd-facts").textContent =
    `${route.distanceKm} km · ${formatDemand(demandPerDay(route))} passengers per day each way today · ` +
    `normal economy price $${route.basePrice}`;
  box.querySelector(".rd-etops").textContent = etopsRouteText(plane, route);

  // One row per class: your price (you can change it), the normal price and how far from normal it is
  const table = box.querySelector(".rd-prices");
  const pctCells = {};
  const inputs = {};
  const showPct = id => {
    const pct = Math.round(routePrice(route, id) / normalClassPrice(route, id) * 100);
    pctCells[id].textContent = `${pct}%`;
    pctCells[id].className = pct > 100 ? "row-bad" : pct < 100 ? "row-good" : "";
  };
  DEMAND_CLASSES.forEach(c => {
    const tr = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = c.name;
    const cell = document.createElement("td");
    cell.append("$");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "1";
    input.className = "rd-price";
    input.value = routePrice(route, c.id);
    input.addEventListener("change", () => {
      const value = Math.round(Number(input.value));
      setRoutePrice(route, c.id, value >= 1 ? value : normalClassPrice(route, c.id));
      input.value = routePrice(route, c.id);
      showPct(c.id);
      toastSuccess("Ticket price updated", `${route.a} ⇄ ${route.b}, ${c.name.toLowerCase()}: $${routePrice(route, c.id).toLocaleString()}`);
      render();
    });
    cell.appendChild(input);
    inputs[c.id] = input;
    const normal = document.createElement("td");
    normal.textContent = `$${normalClassPrice(route, c.id).toLocaleString()}`;
    pctCells[c.id] = document.createElement("td");
    tr.append(name, cell, normal, pctCells[c.id]);
    table.appendChild(tr);
    showPct(c.id);
  });
  box.querySelector(".rd-normal").addEventListener("click", () => {
    CLASS_IDS.forEach(id => {
      setRoutePrice(route, id, normalClassPrice(route, id));
      inputs[id].value = routePrice(route, id);
      showPct(id);
    });
    toastSuccess("Normal prices", `${route.a} ⇄ ${route.b}: ${classPriceText(route)}`);
    render();
  });

  box.querySelector(".rd-x").addEventListener("click", closeRouteDialog);
  const remove = box.querySelector(".rd-remove");
  remove.textContent = `Remove ${plane.name} from this route`;
  remove.addEventListener("click", () => {
    if (plane.status !== "idle") {
      toastError("Can't remove", "An aircraft can only be removed from a route while it is parked and ready.");
      return;
    }
    plane.routeId = null;
    toastSuccess("Removed from route", `${plane.name} no longer flies ${route.a} ⇄ ${route.b}`);
    closeRouteDialog();
    render();
  });
  box.querySelector(".rd-close-route").addEventListener("click", () => closeRoute(route));

  document.getElementById("route-dialog").classList.remove("hidden");
  renderRouteDialog();
}

function closeRouteDialog() {
  document.getElementById("route-dialog").classList.add("hidden");
  routeDialogRouteId = null;
}

// Keeps the numbers in the open dialog up to date
function renderRouteDialog() {
  if (routeDialogRouteId === null) return;
  const route = state.routes.find(r => r.id === routeDialogRouteId);
  if (!route) {
    closeRouteDialog();
    return;
  }
  const box = document.getElementById("route-dialog-box");
  const classNames = DEMAND_CLASSES.map(c => c.name).join(" - ");
  box.querySelector(".rd-live").textContent =
    `Demand at this price: ${formatDemand(demandPerDay(route))} passengers per day each way ` +
    `(${classNames}: ${demandByClass(route)}). ` +
    `Waiting now, ${route.a}: ${waitingByClass(route.waiting.a)}, ${route.b}: ${waitingByClass(route.waiting.b)}. ` +
    connectingWaitingText(route) +
    `Ticket prices: ${classPriceText(route)}.`;
  const names = state.planes.filter(p => p.routeId === route.id).map(p => p.name);
  box.querySelector(".rd-planes").textContent =
    `Aircraft on this route: ${names.length > 0 ? names.join(", ") : "none"}`;
}
