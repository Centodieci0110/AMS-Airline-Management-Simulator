// ---------- Seating: cabin classes, the cabin editor, and changing a plane's seats ----------
// The classes come from DEMAND_CLASSES in config.js.
const CLASS_IDS = DEMAND_CLASSES.map(c => c.id);
const UPGRADE_IDS = CLASS_IDS.filter(id => id !== "economy");   // these take space from economy

function classDef(id) { return DEMAND_CLASSES.find(c => c.id === id); }
function spaceOf(id) { return classDef(id).seatSpace; }

// ---------- Seat configs: { economy: 120, premium: 24, business: 12, first: 4 } ----------
function defaultSeatConfig(capacity) {
  const config = {};
  CLASS_IDS.forEach(id => { config[id] = 0; });
  config.economy = capacity;
  return config;
}

// Cabin space used by the premium classes
function premiumSpace(config) {
  return UPGRADE_IDS.reduce((sum, id) => sum + (config[id] || 0) * spaceOf(id), 0);
}

function totalSeats(config) {
  return CLASS_IDS.reduce((sum, id) => sum + (config[id] || 0), 0);
}

// Makes a config valid: whole numbers, fits in the cabin, economy fills what is left
function fitSeatConfig(capacity, config) {
  const out = {};
  UPGRADE_IDS.forEach(id => { out[id] = Math.max(0, Math.floor(config[id] || 0)); });
  // Too much for the cabin? Take seats away from first class, then business, then premium
  [...UPGRADE_IDS].reverse().forEach(id => {
    while (out[id] > 0 && premiumSpace(out) > capacity + 1e-9) out[id]--;
  });
  out.economy = Math.max(0, Math.floor(capacity - premiumSpace(out) + 1e-9));
  return out;
}

function sameSeatConfig(a, b) {
  return CLASS_IDS.every(id => (a[id] || 0) === (b[id] || 0));
}

function setSeatConfig(plane, config) {
  plane.seatConfig = fitSeatConfig(plane.seatCapacity, config);
  plane.seats = totalSeats(plane.seatConfig);
}

// Planes from older saves: all economy
function ensureSeating(plane) {
  if (plane.seatConfig) return;
  plane.seatCapacity = plane.seatCapacity || plane.seats;
  plane.seatConfig = defaultSeatConfig(plane.seatCapacity);
  plane.seats = totalSeats(plane.seatConfig);
}

// "180 economy" or "163: 120 economy · 24 premium economy · 12 business · 4 first"
function seatText(plane) {
  const parts = DEMAND_CLASSES
    .filter(c => plane.seatConfig[c.id] > 0)
    .map(c => `${plane.seatConfig[c.id]} ${c.name.toLowerCase()}`);
  return parts.length === 1 ? parts[0] : `${plane.seats}: ${parts.join(" · ")}`;
}

// ---------- Prices and passengers ----------
function classTicketPrice(economyPrice, id) {
  return Math.round(economyPrice * classDef(id).priceFactor);
}

// The normal price in a class: the route's normal (economy) price times the class's price factor
function normalClassPrice(route, id) {
  return classTicketPrice(route.basePrice, id);
}

// The price you charge in a class. Each class has its own price (route.prices).
// Routes without one (old saves) use the economy price times the class's price factor.
function routePrice(route, id) {
  const own = route.prices && route.prices[id];
  return own >= 1 ? own : classTicketPrice(route.ticketPrice || route.basePrice, id);
}

// { economy: 120, premium: 192, business: 360, first: 600 }
function routePrices(route) {
  const prices = {};
  CLASS_IDS.forEach(id => { prices[id] = routePrice(route, id); });
  return prices;
}

// Sets the price of one class. route.ticketPrice always equals the economy price.
function setRoutePrice(route, id, price) {
  if (!route.prices) route.prices = routePrices(route);
  route.prices[id] = Math.max(1, Math.round(price));
  route.ticketPrice = route.prices.economy;
}

// What passengers pay. pax = seats taken per class. prices = { economy: 120, ... },
// or one number (an economy price, as flights from older saves have)
function paxIncome(pax, prices) {
  return CLASS_IDS.reduce((sum, id) => {
    const price = typeof prices === "number" ? classTicketPrice(prices, id) : (prices[id] || 0);
    return sum + (pax[id] || 0) * price;
  }, 0);
}

function classPriceText(route) {
  return DEMAND_CLASSES.map(c => `$${routePrice(route, c.id).toLocaleString()}`).join(" - ");
}

function waitingByClass(waiting) {
  return DEMAND_CLASSES.map(c => Math.floor(waiting[c.id] || 0)).join(" - ");
}

// Who gets a seat. Everyone first tries their own class. Passengers who found no seat
// there take a free seat in a lower class and pay that class's price.
// Returns { pax: seated per class, left: still waiting per class }
function seatPassengers(seatConfig, waiting) {
  const pax = {};
  const left = {};
  CLASS_IDS.forEach(id => {
    const n = Math.min(seatConfig[id] || 0, Math.floor(waiting[id] || 0));
    pax[id] = n;
    left[id] = (waiting[id] || 0) - n;
  });
  for (let from = CLASS_IDS.length - 1; from >= 1; from--) {
    for (let to = from - 1; to >= 0; to--) {
      const free = (seatConfig[CLASS_IDS[to]] || 0) - pax[CLASS_IDS[to]];
      const take = Math.min(free, Math.floor(left[CLASS_IDS[from]]));
      if (take > 0) {
        pax[CLASS_IDS[to]] += take;
        left[CLASS_IDS[from]] -= take;
      }
    }
  }
  return { pax: pax, left: left };
}

// ---------- Refit: changing the seating of a plane you own ----------
// How much of the cabin changes, from 0 to 1
function cabinChange(plane, config) {
  let moved = 0;
  CLASS_IDS.forEach(id => {
    moved += Math.abs((config[id] || 0) - (plane.seatConfig[id] || 0)) * spaceOf(id);
  });
  return Math.min(1, moved / 2 / plane.seatCapacity);
}

function refitCost(plane, config) {
  const model = modelOf(plane);
  const value = (model ? referencePrice(model) : 0) || plane.price || 100000;
  return Math.round(value * CONFIG.refitCostFraction * cabinChange(plane, config));
}

function refitMinutes(plane, config) {
  return Math.max(CONFIG.refitMinHours, CONFIG.refitDowntimeHours * cabinChange(plane, config)) * 60;
}

// Returns true if the refit started
function startRefit(plane, config) {
  config = fitSeatConfig(plane.seatCapacity, config);
  if (plane.status !== "idle") {
    toastError("Can't change seating", `${plane.name} must be parked and ready first.`);
    return false;
  }
  if (sameSeatConfig(config, plane.seatConfig)) {
    toastError("Nothing to change", "The seating is the same as before.");
    return false;
  }
  const cost = refitCost(plane, config);
  if (state.money < cost) {
    toastError("Not enough money", `The refit costs $${cost.toLocaleString()}.`);
    return false;
  }

  const minutes = refitMinutes(plane, config);
  changeMoney(-cost);
  state.finance.checks += cost;   // counted with the maintenance costs
  plane.status = "maintenance";
  plane.maint.job = { label: "Cabin refit", totalMinutes: minutes, minutesLeft: minutes, refit: config };
  addLog(`${plane.name} started a cabin refit ($${cost.toLocaleString()}, ${formatDuration(minutes)})`);
  toastSuccess("Cabin refit started",
    `${plane.name}: ${totalSeats(config)} seats, back in service in ${formatDuration(minutes)}`);
  render();
  return true;
}

// ---------- The cabin editor: a bar with 3 handles, and fine-tuning buttons ----------
// Handle positions are in cabin space: 0 to capacity.
// handle 0 = economy | premium, handle 1 = premium | business, handle 2 = business | first
function boundsFromConfig(config, capacity) {
  const premium = (config.premium || 0) * spaceOf("premium");
  const business = (config.business || 0) * spaceOf("business");
  const first = (config.first || 0) * spaceOf("first");
  const b0 = capacity - (premium + business + first);
  return [b0, b0 + premium, b0 + premium + business];
}

function configFromBounds(bounds, capacity) {
  const spaces = [bounds[1] - bounds[0], bounds[2] - bounds[1], capacity - bounds[2]];
  const config = {};
  UPGRADE_IDS.forEach((id, k) => {
    config[id] = Math.max(0, Math.round(spaces[k] / spaceOf(id)));
  });
  return fitSeatConfig(capacity, config);
}

// Builds the editor inside "container". onChange(config) is called on every change.
function buildCabinEditor(container, capacity, startConfig, onChange) {
  let config = fitSeatConfig(capacity, startConfig);
  let bounds = boundsFromConfig(config, capacity);

  container.innerHTML = `
    <div class="cabin-bar">
      <div class="cabin-segments"></div>
      <div class="cabin-handles"></div>
    </div>
    <div class="cabin-rows"></div>
    <p class="cabin-total"></p>`;
  const bar = container.querySelector(".cabin-bar");
  const rowsBox = container.querySelector(".cabin-rows");
  const totalText = container.querySelector(".cabin-total");

  const segments = CLASS_IDS.map(id => {
    const el = document.createElement("div");
    el.className = `cabin-seg seg-${id}`;
    el.innerHTML = "<span></span>";
    container.querySelector(".cabin-segments").appendChild(el);
    return el;
  });
  const handles = [0, 1, 2].map(() => {
    const el = document.createElement("div");
    el.className = "cabin-handle";
    container.querySelector(".cabin-handles").appendChild(el);
    return el;
  });

  const counts = {};
  CLASS_IDS.forEach(id => {
    const row = document.createElement("div");
    row.className = "cabin-row";
    row.innerHTML = `<span class="cabin-swatch seg-${id}"></span>
      <span class="cabin-name">${classDef(id).name}</span>
      <span class="cabin-count"></span>
      <span class="cabin-btns"></span>`;
    counts[id] = row.querySelector(".cabin-count");
    const buttons = row.querySelector(".cabin-btns");
    if (id === "economy") {
      buttons.textContent = "the rest of the cabin";
    } else {
      [-5, -1, 1, 5].forEach(delta => {
        const button = document.createElement("button");
        button.textContent = delta > 0 ? `+${delta}` : `−${-delta}`;
        button.addEventListener("click", () => nudge(id, delta));
        buttons.appendChild(button);
      });
    }
    rowsBox.appendChild(row);
  });

  function draw() {
    const edges = [0, bounds[0], bounds[1], bounds[2], capacity];
    segments.forEach((el, k) => {
      const width = (edges[k + 1] - edges[k]) / capacity * 100;
      const seats = config[CLASS_IDS[k]];
      el.style.left = (edges[k] / capacity * 100) + "%";
      el.style.width = width + "%";
      el.firstChild.textContent = width >= 9 && seats > 0 ? seats : "";
    });
    handles.forEach((el, i) => { el.style.left = (bounds[i] / capacity * 100) + "%"; });
    CLASS_IDS.forEach(id => { counts[id].textContent = config[id]; });
    totalText.textContent = `Total: ${totalSeats(config)} seats (the cabin has room for ${capacity} economy seats)`;
  }

  // Moves a handle. The handles beside it are pushed along, so they never cross.
  function moveHandle(i, value) {
    bounds[i] = Math.min(capacity, Math.max(0, value));
    for (let j = i + 1; j < 3; j++) bounds[j] = Math.max(bounds[j], bounds[i]);
    for (let j = i - 1; j >= 0; j--) bounds[j] = Math.min(bounds[j], bounds[i]);
    config = configFromBounds(bounds, capacity);
    draw();
    onChange(config);
  }

  // The fine-tuning buttons: change one class, economy takes or gives the space
  function nudge(id, delta) {
    const others = UPGRADE_IDS.filter(o => o !== id)
      .reduce((sum, o) => sum + config[o] * spaceOf(o), 0);
    const most = Math.floor((capacity - others + 1e-9) / spaceOf(id));
    const next = Math.max(0, Math.min(most, config[id] + delta));
    config = fitSeatConfig(capacity, Object.assign({}, config, { [id]: next }));
    bounds = boundsFromConfig(config, capacity);
    draw();
    onChange(config);
  }

  // Dragging: press near a handle (or anywhere on the bar) and drag.
  // If several handles sit on the same spot, the direction you drag decides which one moves.
  let drag = null;
  function positionOf(event) {
    const rect = bar.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width * capacity, width: rect.width };
  }

  bar.addEventListener("pointerdown", event => {
    const { x, width } = positionOf(event);
    let nearest = 0;
    bounds.forEach((b, i) => { if (Math.abs(b - x) < Math.abs(bounds[nearest] - x)) nearest = i; });
    const group = [0, 1, 2].filter(i => Math.abs(bounds[i] - bounds[nearest]) < 1e-6);
    const onHandle = Math.abs(bounds[nearest] - x) / capacity * width < 14;
    drag = {
      group: group,
      chosen: group.length === 1 ? group[0] : null,
      startClientX: event.clientX,
      offset: onHandle ? bounds[nearest] - x : 0,
    };
    bar.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (drag.chosen !== null && !onHandle) moveHandle(drag.chosen, x);   // clicking the bar jumps the nearest handle
  });

  bar.addEventListener("pointermove", event => {
    if (!drag) return;
    if (drag.chosen === null) {
      const dx = event.clientX - drag.startClientX;
      if (Math.abs(dx) < 3) return;
      drag.chosen = dx < 0 ? drag.group[0] : drag.group[drag.group.length - 1];
    }
    moveHandle(drag.chosen, positionOf(event).x + drag.offset);
  });

  function endDrag() {
    if (!drag) return;
    drag = null;
    bounds = boundsFromConfig(config, capacity);   // snap the handles to whole seats
    draw();
    onChange(config);
  }
  bar.addEventListener("pointerup", endDrag);
  bar.addEventListener("pointercancel", endDrag);

  draw();
  return { getConfig: () => Object.assign({}, config) };
}

// ---------- The seating dialog (used for ordering and for refits) ----------
let cabinDialogOptions = null;
let cabinEditor = null;

// options: title, note, capacity, config, summary(config), confirmLabel(config),
//          canConfirm(config), onConfirm(config) (return false to keep the dialog open)
function openCabinDialog(options) {
  let box = document.getElementById("cabin-dialog");
  if (!box) {
    box = document.createElement("div");
    box.id = "cabin-dialog";
    box.className = "picker hidden";
    box.innerHTML = `
      <div class="picker-box cabin-box">
        <div class="picker-head"><strong id="cabin-title"></strong><button id="cabin-x">✕</button></div>
        <p id="cabin-note" class="shop-sub"></p>
        <div id="cabin-editor"></div>
        <p id="cabin-summary"></p>
        <div id="cabin-extra"></div>
        <div class="rd-buttons">
          <button id="cabin-confirm" class="big-btn"></button>
          <button id="cabin-cancel">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(box);
    document.getElementById("cabin-x").addEventListener("click", closeCabinDialog);
    document.getElementById("cabin-cancel").addEventListener("click", closeCabinDialog);
    box.addEventListener("click", event => { if (event.target === box) closeCabinDialog(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape") closeCabinDialog(); });
    document.getElementById("cabin-confirm").addEventListener("click", () => {
      if (!cabinDialogOptions) return;
      const current = cabinDialogOptions;
      if (current.onConfirm(cabinEditor.getConfig()) !== false) closeCabinDialog();
    });
  }

  cabinDialogOptions = options;
  document.getElementById("cabin-title").textContent = options.title;
  document.getElementById("cabin-note").textContent = options.note || "";
  cabinEditor = buildCabinEditor(document.getElementById("cabin-editor"),
                                 options.capacity, options.config, refreshCabinDialog);
  // Optional extra part under the seating (the payment chooser when ordering)
  const extra = document.getElementById("cabin-extra");
  extra.innerHTML = "";
  if (options.buildExtra) {
    options.buildExtra(extra, () => { if (cabinEditor) refreshCabinDialog(cabinEditor.getConfig()); });
  }
  box.classList.remove("hidden");
  refreshCabinDialog(cabinEditor.getConfig());
}

function refreshCabinDialog(config) {
  const options = cabinDialogOptions;
  if (!options) return;
  document.getElementById("cabin-summary").textContent = options.summary(config);
  const confirm = document.getElementById("cabin-confirm");
  confirm.textContent = options.confirmLabel(config);
  confirm.disabled = !options.canConfirm(config);
}

function closeCabinDialog() {
  const box = document.getElementById("cabin-dialog");
  if (box) box.classList.add("hidden");
  cabinDialogOptions = null;
}

// Shop: "Buy New" opens this
function openOrderCabin(modelId) {
  const model = PLANE_MODELS.find(m => m.id === modelId);
  const info = marketInfo(model);
  const range = CONFIG.deliveryHours[info.status === "uncertified" ? "uncertified" : "new"];
  let engineId = engineOptions(model.id)[0].id;
  const deal = { kind: "new", value: enginePrice(info.priceNew, model.id, engineId), ageYears: 0 };
  let chooser = null;
  openCabinDialog({
    title: `Order a new ${model.name}`,
    note: "Choose the seating, the engines and how to pay. Premium seats take more space than economy seats, so the plane gets fewer seats in total.",
    capacity: model.seats,
    config: defaultSeatConfig(model.seats),
    summary: config => `${totalSeats(config)} seats · delivery ${formatDeliveryRange(range)}`,
    buildExtra: (container, refresh) => {
      const engineBox = document.createElement("div");
      const payBox = document.createElement("div");
      container.appendChild(engineBox);
      container.appendChild(payBox);
      const engines = buildEngineChooser(engineBox, model, id => {
        engineId = id;
        deal.value = enginePrice(info.priceNew, model.id, engineId);   // the engine changes the price
        engines.showSpecs(id);
        chooser.refresh();
      });
      chooser = buildPaymentChooser(payBox, deal, refresh);
    },
    confirmLabel: () => chooser ? quoteButtonLabel(chooser.quote()) : `Order for $${deal.value.toLocaleString()}`,
    canConfirm: () => chooser ? !quoteProblem(chooser.quote()) : state.money >= deal.value,
    onConfirm: config => {
      if (buyAircraft(model.id, "new", null, config, chooser ? chooser.choice() : null, engineId) === false) return false;
    },
  });
}

// Maintenance panel: "Change seating" opens this
function openRefitDialog(plane) {
  openCabinDialog({
    title: `Change seating: ${plane.name}`,
    note: "The plane is out of service while the cabin is rebuilt. The cost and time depend on how much of the cabin changes.",
    capacity: plane.seatCapacity,
    config: plane.seatConfig,
    summary: config => sameSeatConfig(config, plane.seatConfig)
      ? "No changes yet."
      : `${totalSeats(config)} seats · refit $${refitCost(plane, config).toLocaleString()}, ` +
        `out of service for ${formatDuration(refitMinutes(plane, config))}`,
    confirmLabel: config => sameSeatConfig(config, plane.seatConfig)
      ? "Start refit"
      : `Start refit ($${refitCost(plane, config).toLocaleString()})`,
    canConfirm: config => plane.status === "idle" && !sameSeatConfig(config, plane.seatConfig) &&
                          state.money >= refitCost(plane, config),
    onConfirm: config => startRefit(plane, config),
  });
}