// ---------- Bases and hubs ----------
// state.hubs = { ENGM: { level: "base" or "hub", paid: money spent on opening and upgrading } }

// ----- Costs -----
function hubSizeFactor(airport) {
  return Math.pow(HUB_SIZE_GROWTH, (airport.size || 1) - 1);
}
function hubOpenCost(level, airport) {
  return Math.round(HUB_TIERS[level].openCost * hubSizeFactor(airport));
}
function hubUpgradeCost(airport) {
  return hubOpenCost("hub", airport) - hubOpenCost("base", airport);
}
function hubDailyCost(level, airport) {
  return Math.round(HUB_TIERS[level].dailyCost * hubSizeFactor(airport));
}
function hubCloseCost(entry) {
  return Math.round(entry.paid * HUB_CLOSE_FRACTION);
}
function totalHubDailyCost() {
  return Object.keys(state.hubs).reduce(
    (sum, id) => sum + hubDailyCost(state.hubs[id].level, AIRPORT_BY_ID[id]), 0);
}

// ----- Benefits -----
function hubTier(airportId) {
  const entry = state.hubs[airportId];
  return entry ? HUB_TIERS[entry.level] : null;
}
function hubFeeFactor(airportId) {
  const tier = hubTier(airportId);
  return tier ? tier.feeFactor : 1;
}
function hubDemandFactor(route) {
  const a = hubTier(route.aId);
  const b = hubTier(route.bId);
  return 1 + (a ? a.demandBonus : 0) + (b ? b.demandBonus : 0);
}
function hubMaintFactor(plane) {
  const tier = hubTier(plane.locationId);
  return tier ? tier.maintFactor : 1;
}

// ----- Running costs: charged once per game day, they can push the balance below zero -----
function chargeHubCosts() {
  const day = Math.floor(state.clockMs / DAY_MS);
  if (state.hubDay === null || state.hubDay === undefined || day < state.hubDay) {
    state.hubDay = day;   // first run, or the clock was set back
    return;
  }
  if (day === state.hubDay) return;
  const days = day - state.hubDay;
  state.hubDay = day;
  const cost = totalHubDailyCost() * days;
  changeMoney(-cost);
  state.finance.hubs += cost;
}

// ----- Actions -----
function setDeliveryAirport(airportId) {
  state.deliveryAirportId = airportId;
  toastSuccess("Delivery airport changed",
    `New aircraft are delivered to ${airportLabel(AIRPORT_BY_ID[airportId])}`);
  render();
}

function openHub(airportId) {
  const airport = AIRPORT_BY_ID[airportId];
  if (!airport) return false;
  if (state.hubs[airportId]) {
    toastError("Already yours", `You already have a base at ${airportLabel(airport)}.`);
    return false;
  }
  const cost = hubOpenCost("base", airport);
  if (state.money < cost) {
    toastError("Not enough money", `A base at ${airportLabel(airport)} costs $${cost.toLocaleString()}.`);
    return false;
  }
  changeMoney(-cost);
  book("hubInvest", cost);
  state.hubs[airportId] = { level: "base", paid: cost, openedAt: state.clockMs };
  addLog(`Opened a base at ${airportLabel(airport)} for $${cost.toLocaleString()}`);
  toastSuccess("Base opened",
    `${airportLabel(airport)}: running cost $${hubDailyCost("base", airport).toLocaleString()} per day`);
  render();
  return true;
}

function upgradeHub(airportId) {
  const airport = AIRPORT_BY_ID[airportId];
  const entry = state.hubs[airportId];
  if (!entry || entry.level === "hub") return;
  const cost = hubUpgradeCost(airport);
  if (state.money < cost) {
    toastError("Not enough money", `Upgrading to a hub costs $${cost.toLocaleString()}.`);
    return;
  }
  changeMoney(-cost);
  book("hubInvest", cost);
  entry.paid += cost;
  entry.level = "hub";
  addLog(`${airportLabel(airport)} is now a hub ($${cost.toLocaleString()})`);
  toastSuccess("Hub opened",
    `${airportLabel(airport)}: running cost $${hubDailyCost("hub", airport).toLocaleString()} per day`);
  render();
}

function closeHub(airportId) {
  const airport = AIRPORT_BY_ID[airportId];
  const entry = state.hubs[airportId];
  if (!entry) return;
  if (Object.keys(state.hubs).length <= 1) {
    toastError("Can't close", "You need at least one base or hub to receive new aircraft.");
    return;
  }
  const cost = hubCloseCost(entry);   // a penalty: it can push the balance below zero
  changeMoney(-cost);
  book("hubInvest", cost);
  payStaffCost(baseMoveCost(airportId));   // the staff move to another base (staff.js)
  delete state.hubs[airportId];
  const moved = moveBaseStaff(airportId);

  // Deliveries go to another hub instead
  if (state.deliveryAirportId === airportId) state.deliveryAirportId = Object.keys(state.hubs)[0];
  state.orders.forEach(order => {
    if (order.airportId === airportId) order.airportId = state.deliveryAirportId;
  });

  addLog(`Closed the ${HUB_TIERS[entry.level].name.toLowerCase()} at ${airportLabel(airport)} ($${cost.toLocaleString()})`);
  toastSuccess(`${HUB_TIERS[entry.level].name} closed`,
    `${airportLabel(airport)}: closing cost $${cost.toLocaleString()}` +
    (moved ? `. ${moved.toLocaleString()} employees are moving to ${airportLabel(AIRPORT_BY_ID[staffHq()])}.` : ""));
  render();
}

// ----- The Hubs panel -----
const hubEls = {};   // airport id -> its card

function buildHubs() {
  // The picker shows the price next to every airport
  document.getElementById("new-hub").addEventListener("click", () => {
    openPicker(airport => openHub(airport.id), "Open a base in", airport => {
      if (state.hubs[airport.id]) return "already yours";
      return `$${hubOpenCost("base", airport).toLocaleString()} to open, ` +
             `$${hubDailyCost("base", airport).toLocaleString()} per day`;
    });
  });
}

function setTextIfChanged(element, text) {
  if (element.textContent !== text) element.textContent = text;   // keeps buttons clickable
}

function setHtmlIfChanged(element, html) {
  if (element.lastHtml === html) return;
  element.lastHtml = html;
  element.innerHTML = html;
}

function buildHubCard(id) {
  const root = document.createElement("div");
  root.className = "aircraft-card";
  root.innerHTML = `
    <h3><span class="hub-name"></span> <span class="hub-tier"></span></h3>
    <p class="hub-info"></p>
    <div class="card-buttons"></div>`;
  const buttons = root.querySelector(".card-buttons");
  const makeButton = handler => {
    const button = document.createElement("button");
    button.addEventListener("click", handler);
    buttons.appendChild(button);
    return button;
  };
  hubEls[id] = {
    root: root,
    name: root.querySelector(".hub-name"),
    tier: root.querySelector(".hub-tier"),
    info: root.querySelector(".hub-info"),
    upgrade: makeButton(() => upgradeHub(id)),
    deliver: makeButton(() => setDeliveryAirport(id)),
    close: makeButton(() => closeHub(id)),
  };
  document.getElementById("hub-list").appendChild(root);
}

function percentChange(factor) {
  const percent = Math.round(Math.abs(1 - factor) * 100);
  return `${factor < 1 ? "-" : "+"}${percent}%`;
}

function updateHubCard(id) {
  const airport = AIRPORT_BY_ID[id];
  const entry = state.hubs[id];
  const tier = HUB_TIERS[entry.level];
  const els = hubEls[id];
  const parked = state.planes.filter(p => p.locationId === id && p.status !== "flying").length;

  setTextIfChanged(els.name, airportLabel(airport));
  setTextIfChanged(els.tier, tier.name);
  setTextIfChanged(els.info,
    `Running cost $${hubDailyCost(entry.level, airport).toLocaleString()} per day · ` +
    `landing fees here ${percentChange(tier.feeFactor)} · ` +
    `maintenance checks here ${percentChange(tier.maintFactor)} (cost and time) · ` +
    `${percentChange(1 + tier.demandBonus)} passengers on routes from here · ` +
    `${parked} aircraft parked here · ${baseStaffCount(id).toLocaleString()} employees`);

  const upgradeCost = hubUpgradeCost(airport);
  els.upgrade.classList.toggle("hidden", entry.level === "hub");
  setTextIfChanged(els.upgrade,
    `Upgrade to hub ($${upgradeCost.toLocaleString()}, $${hubDailyCost("hub", airport).toLocaleString()} per day)`);
  els.upgrade.disabled = state.money < upgradeCost;

  const isDelivery = state.deliveryAirportId === id;
  setTextIfChanged(els.deliver, isDelivery ? "New aircraft are delivered here" : "Deliver new aircraft here");
  els.deliver.disabled = isDelivery;

  const closeCost = hubCloseCost(entry) + baseMoveCost(id);   // with moving the staff
  setTextIfChanged(els.close, closeCost > 0 ? `Close ($${closeCost.toLocaleString()})` : "Close (free)");
  els.close.disabled = Object.keys(state.hubs).length <= 1;
}

function renderHubs() {
  if (!document.getElementById("hub-list")) return;
  Object.keys(hubEls).forEach(id => {
    if (!state.hubs[id]) {
      hubEls[id].root.remove();
      delete hubEls[id];
    }
  });
  Object.keys(state.hubs).forEach(id => {
    if (!hubEls[id]) buildHubCard(id);
    updateHubCard(id);
  });
  setTextIfChanged(document.getElementById("hub-summary"),
    `Running costs of all bases and hubs: $${totalHubDailyCost().toLocaleString()} per day`);
}