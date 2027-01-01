// ---------- Display ----------
// The page elements for each plane are created once and then only updated.
// (Rebuilding them every tick would make buttons miss clicks.)
const shopButtons = {}; // model id -> its Buy button

const shopItems = {};   // model id -> its card

// The shop is split into one collapsible section per manufacturer.
// They start closed. While searching, sections with a match open by themselves.
const shopGroups = {};          // manufacturer -> { box, header, body }
let shopOpen = {};              // manufacturer -> true while the player has it open
let shopSearchClosed = {};      // while searching: sections the player closed again

function buildShop() {
  const shop = document.getElementById("shop");

  // One section per manufacturer, A to Z
  [...new Set(PLANE_MODELS.map(m => m.manufacturer))]
    .sort((a, b) => a.localeCompare(b))
    .forEach(manufacturer => {
      const box = document.createElement("div");
      box.className = "shop-group";
      const header = document.createElement("button");
      header.className = "shop-group-header";
      header.addEventListener("click", () => {
        if (shopSearchText()) shopSearchClosed[manufacturer] = isShopGroupOpen(manufacturer);
        else shopOpen[manufacturer] = !shopOpen[manufacturer];
        updateShop(false);
      });
      const body = document.createElement("div");
      body.className = "shop-group-body";
      box.appendChild(header);
      box.appendChild(body);
      shop.appendChild(box);
      shopGroups[manufacturer] = { box: box, header: header, body: body };
    });

  PLANE_MODELS.forEach(model => {
    const item = document.createElement("div");
    item.className = "shop-item";
    item.innerHTML = `
      <div class="shop-photo">
        <span class="shop-photo-fallback">✈️</span>
        <img loading="lazy" src="${aircraftPhoto(model.id)}" alt="${model.name}" onerror="this.style.display='none'">
      </div>
      <h3>${model.name}</h3>
      <p class="shop-sub">${model.manufacturer} · ${model.category}</p>
      <div class="specs">
        <span>Seats (all economy)</span><span>${model.seats}</span>
        <span>Cruise speed</span><span>${model.speedKmh} km/h</span>
        <span>Range</span><span>${model.rangeKm.toLocaleString()} km</span>
        <span>Min. runway</span><span>${model.minRunwayM.toLocaleString()} m</span>
        <span>ETOPS</span><span>${etopsLabel(model.id)}</span>
        <span>Engines</span><span>${engineChoiceText(model.id)}</span>
        <span>Fuel burn</span><span>${model.fuelBurnKgPerHour.toLocaleString()} kg/h</span>
        <span>Parts availability</span><span title="${partsEffectText(model)}">${partsBadge(model)}</span>
      </div>
      <div class="shop-buttons"></div>`;

    const info = marketInfo(model);
    const buttonBox = item.querySelector(".shop-buttons");
    shopButtons[model.id] = {};

    if (info.priceUsed !== null) {
      const usedButton = document.createElement("button");
      usedButton.addEventListener("click", () => openUsedListings(model.id));
      buttonBox.appendChild(usedButton);
      shopButtons[model.id].used = usedButton;
    }
    if (info.priceNew !== null) {
      const newButton = document.createElement("button");
      newButton.addEventListener("click", () => openOrderCabin(model.id));
      buttonBox.appendChild(newButton);
      shopButtons[model.id].new = newButton;
    }
    shopItems[model.id] = item;
    shopGroups[model.manufacturer].body.appendChild(item);
  });

  // Fill the category dropdown from the data
  const categorySelect = document.getElementById("shop-category");
  [...new Set(PLANE_MODELS.map(m => m.category))].forEach(category => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    categorySelect.appendChild(option);
  });

  // Search and filters update the list as you type
  ["shop-search", "shop-min-range", "shop-affordable", "shop-category"].forEach(id => {
    document.getElementById(id).addEventListener("input", () => updateShop(false));
  });
  // A new search shows every section with a match open again
  document.getElementById("shop-search").addEventListener("input", () => {
    shopSearchClosed = {};
    updateShop(false);
  });
  document.getElementById("shop-sort").addEventListener("change", () => updateShop(true));

  updateShop(true);
}

function shopSearchText() {
  return document.getElementById("shop-search").value.trim().toLowerCase();
}

function isShopGroupOpen(manufacturer) {
  return shopSearchText() ? !shopSearchClosed[manufacturer] : Boolean(shopOpen[manufacturer]);
}

function modelMatches(model) {
  const text = shopSearchText();
  const category = document.getElementById("shop-category").value;
  const minRange = Number(document.getElementById("shop-min-range").value) || 0;
  const affordableOnly = document.getElementById("shop-affordable").checked;

  const haystack = `${model.name} ${model.id} ${model.manufacturer} ${model.category}`.toLowerCase();
  if (text && !haystack.includes(text)) return false;
  if (category !== "all" && model.category !== category) return false;
  if (model.rangeKm < minRange) return false;
  if (affordableOnly && state.money < cheapestPrice(model, true)) return false;
  return true;
}

// Shows or hides the cards. With reorder = true it also re-sorts them.
function updateShop(reorder) {
  const sorters = {
    price: (a, b) => sortPrice(a) - sortPrice(b),
    seats: (a, b) => b.seats - a.seats,
    range: (a, b) => b.rangeKm - a.rangeKm,
    name:  (a, b) => a.name.localeCompare(b.name),
  };

  if (reorder) {
    const sortBy = document.getElementById("shop-sort").value;
    [...PLANE_MODELS].sort(sorters[sortBy]).forEach(model => {
      shopGroups[model.manufacturer].body.appendChild(shopItems[model.id]);
    });
  }

  let shown = 0;
  const shownPer = {};   // manufacturer -> how many of its models pass the filters
  const totalPer = {};
  PLANE_MODELS.forEach(model => {
    const visible = modelMatches(model);
    shopItems[model.id].classList.toggle("hidden", !visible);
    totalPer[model.manufacturer] = (totalPer[model.manufacturer] || 0) + 1;
    if (visible) {
      shown++;
      shownPer[model.manufacturer] = (shownPer[model.manufacturer] || 0) + 1;
    }
  });

  // Section headers: hide empty ones, show the count and an open/closed arrow
  const filtered = shown < PLANE_MODELS.length;
  Object.keys(shopGroups).forEach(manufacturer => {
    const group = shopGroups[manufacturer];
    const count = shownPer[manufacturer] || 0;
    const open = isShopGroupOpen(manufacturer);
    group.box.classList.toggle("hidden", count === 0);
    group.body.classList.toggle("hidden", !open);
    setTextIfChanged(group.header, `${open ? "▾" : "▸"} ${manufacturer} (${
      filtered ? `${count} of ${totalPer[manufacturer]}` : count})`);
  });
  document.getElementById("shop-count").textContent =
    `${shown} of ${PLANE_MODELS.length} aircraft`;
}

// ---------- Airport picker (country, then airport) ----------
let pickerCallback = null;  // what to do with the airport that gets chosen
let pickerLabel = "";       // "From", "To" or "Ferry to"
let pickerCountry = null;   // country code once a country has been chosen
let pickerDescribe = null;  // optional: text shown after each airport in the list

const countryNames = (typeof Intl !== "undefined" && Intl.DisplayNames)
  ? new Intl.DisplayNames(["en"], { type: "region" })
  : null;

function countryName(code) {
  try { return countryNames ? countryNames.of(code) : code; }
  catch (error) { return code; }
}

function addPickerItem(text, onClick) {
  const button = document.createElement("button");
  button.className = "picker-item";
  button.textContent = text;
  button.addEventListener("click", onClick);
  document.getElementById("picker-list").appendChild(button);
}

function chooseAirport(airport) {
  closePicker();
  if (pickerCallback) pickerCallback(airport);
}

function openPicker(onChoose, label, describe) {
  pickerCallback = onChoose;
  pickerLabel = label;
  pickerDescribe = describe || null;
  pickerCountry = null;
  document.getElementById("picker-filter").value = "";
  pickerOpen = {};
  pickerSearchClosed = {};
  document.getElementById("airport-picker").classList.remove("hidden");
  renderPicker();
  // On a computer the search box is ready to type in. Not on phones: it would open the keyboard.
  if (window.matchMedia("(pointer: fine)").matches) document.getElementById("picker-filter").focus();
}

function closePicker() {
  document.getElementById("airport-picker").classList.add("hidden");
}

// ---------- Airport picker: countries that expand, plus a search ----------
let pickerOpen = {};            // country code -> true while its airports are shown
let pickerSearchClosed = {};    // while searching: countries the player closed again
const pickerNameCache = {};

function pickerCountryName(code) {
  return pickerNameCache[code] || (pickerNameCache[code] = countryName(code));
}

// How well an airport matches the search: 0 = exact code, 1 = starts with, 2 = contains, -1 = no match
function airportMatchScore(a, query) {
  const id = a.id.toLowerCase();
  const iata = (a.iata || "").toLowerCase();
  const city = a.city.toLowerCase();
  if (id === query || iata === query) return 0;
  if (id.startsWith(query) || iata.startsWith(query) || city.startsWith(query)) return 1;
  if (city.includes(query) || a.name.toLowerCase().includes(query) ||
      id.includes(query) || iata.includes(query)) return 2;
  return -1;
}

function renderPicker() {
  const list = document.getElementById("picker-list");
  const query = document.getElementById("picker-filter").value.trim().toLowerCase();
  document.getElementById("picker-title").textContent = `${pickerLabel}: choose an airport`;
  document.getElementById("picker-back").classList.add("hidden");
  const scroll = list.scrollTop;
  list.innerHTML = "";

  // Group the airports by country (only the ones that match the search)
  const groups = {};
  AIRPORTS.forEach(a => {
    let score = 0;
    if (query) {
      score = airportMatchScore(a, query);
      if (score < 0 && pickerCountryName(a.country).toLowerCase().includes(query)) score = 3;
      if (score < 0) return;
    }
    (groups[a.country] = groups[a.country] || []).push({ airport: a, score: score });
  });

  const entries = Object.keys(groups).map(code => {
    const items = groups[code].sort((x, y) =>
      x.score - y.score || x.airport.city.localeCompare(y.airport.city));
    return { code: code, name: pickerCountryName(code), items: items, best: items[0].score };
  }).sort((x, y) => (query ? x.best - y.best : 0) || x.name.localeCompare(y.name));

  const LIMIT = 300;
  let shown = 0;
  entries.forEach(entry => {
    const expanded = query ? !pickerSearchClosed[entry.code] : Boolean(pickerOpen[entry.code]);

    const header = document.createElement("button");
    header.className = "picker-item picker-country";
    header.textContent = `${expanded ? "▾" : "▸"} ${entry.name} (${entry.items.length})`;
    header.addEventListener("click", () => {
      if (query) pickerSearchClosed[entry.code] = expanded;
      else pickerOpen[entry.code] = !expanded;
      renderPicker();
    });
    list.appendChild(header);
    if (!expanded) return;

    entry.items.forEach(item => {
      if (shown >= LIMIT) return;
      shown++;
      const a = item.airport;
      const codes = a.iata ? `${a.iata} / ${a.id}` : a.id;
      const extra = pickerDescribe ? " · " + pickerDescribe(a) : "";
      const button = document.createElement("button");
      button.className = "picker-item picker-airport";
      button.textContent = `${a.city} (${codes}) – ${a.name}${extra}`;
      button.addEventListener("click", () => chooseAirport(a));
      list.appendChild(button);
    });
  });

  const note = text => {
    const el = document.createElement("div");
    el.className = "picker-note";
    el.textContent = text;
    list.appendChild(el);
  };
  if (entries.length === 0) note("No airports found.");
  else if (shown >= LIMIT) note(`Showing the first ${LIMIT} airports. Type more of the name or code to narrow it down.`);

  list.scrollTop = scroll;   // keeps your place when a country opens or closes
}

function buildRouteForm() {
  document.getElementById("picker-close").addEventListener("click", closePicker);
  document.getElementById("picker-back").addEventListener("click", () => {
    pickerCountry = null;
    document.getElementById("picker-filter").value = "";
    renderPicker();
  });
  document.getElementById("picker-filter").addEventListener("input", () => {
    pickerSearchClosed = {};   // a new search shows all matching countries open
    renderPicker();
  });

  // Clicking the dark background or pressing Escape closes the picker
  document.getElementById("airport-picker").addEventListener("click", event => {
    if (event.target.id === "airport-picker") closePicker();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closePicker();
  });
}

function render() {
  if (advancing) return;   // the screen is drawn once, after the game has moved forward (logic.js)
  updateUsedMarket();
  setTextIfChanged(document.getElementById("money"), formatBalance(state.money));
  document.getElementById("clock").textContent =
    isPhone() ? formatClockPhone(state.clockMs) : formatClock(state.clockMs);

  updateRouteLines();
  renderOpenPage();
  renderRouteDialog();     // these two are windows, which can be open without a page
  renderUsedListings();
  renderStaffDialog();
}

// Draws only the page that is open. With many aircraft, drawing the hidden pages every second
// too made the map stutter on phones. showPanel() draws a page when it is opened.
function renderOpenPage() {
  if (openPanel === "fleet") {
    state.planes.forEach(plane => { if (planeUI[plane.id]) renderFleetCard(plane, planeUI[plane.id].card); });
    renderFleetModels();
    renderOrders();
  }
  if (openPanel === "routes") {
    state.planes.forEach(plane => { if (planeUI[plane.id]) renderRouteRow(plane, planeUI[plane.id].row); });
    document.getElementById("routes-empty").classList.toggle("hidden", state.planes.some(p => getRoute(p)));
  }
  if (openPanel === "shop") {
    withBorrowingRoom(() => {
      updateShopButtons();
      updateShop(false);
    });
    renderDelivery();
  }
  if (openPanel === "hubs") renderHubs();
  if (openPanel === "fuel") renderFuelPanel();
  if (openPanel === "finance") renderFinancePanel();
  if (openPanel === "maintenance") renderMaintenance();
  if (openPanel === "staff") renderStaffPage();
  if (openPanel === "airline") renderAirlinePage();
  if (openPanel === "log") {
    setHtmlIfChanged(document.getElementById("log"), state.log.map(line => `<li>${line}</li>`).join(""));
  }
}

// ---------- Icon bar and panels ----------
let openPanel = null;   // name of the panel that is open, or null if none

function showPanel(name) {
  openPanel = (openPanel === name) ? null : name;   // clicking the open icon closes it

  document.getElementById("panel").classList.toggle("hidden", openPanel === null);
  document.querySelectorAll(".panel-section").forEach(section => {
    section.classList.toggle("hidden", section.id !== `panel-${openPanel}`);
  });
  document.querySelectorAll(".icon-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.panel === openPanel);
  });
  updatePhonePanel();   // phone.js
  renderOpenPage();
  if (typeof onSupportPanelOpened === "function") onSupportPanelOpened(openPanel);
  if (typeof onNewsPanelOpened === "function") onNewsPanelOpened(openPanel);
}

// Closes the open page, so the whole map is visible
function closePanel() {
  if (openPanel) showPanel(openPanel);
}

function buildSidebar() {
  document.querySelectorAll(".icon-btn[data-panel]").forEach(button => {
    button.addEventListener("click", () => showPanel(button.dataset.panel));
  });
  document.getElementById("panel-close").addEventListener("click", closePanel);
}

// ---------- Shop buttons ----------
// Only touches the button when its text changes, so clicks are not lost
function setShopButton(button, label, sub, disabled) {
  const html = `${label}<br><small>${sub}</small>`;
  if (button.dataset.html !== html) {
    button.innerHTML = html;
    button.dataset.html = html;
  }
  button.disabled = disabled;
}

function updateShopButtons() {
  PLANE_MODELS.forEach(model => {
    const buttons = shopButtons[model.id];
    const info = marketInfo(model);

    if (buttons.used) {
      const listings = usedListingsFor(model.id);
      setShopButton(buttons.used, "Buy or lease used",
        listings.length > 0
          ? `${listings.length} for sale · from $${listings[0].price.toLocaleString()}`
          : "None for sale right now",
        listings.length === 0);
    }
    if (buttons.new) {
      const range = CONFIG.deliveryHours[info.status === "uncertified" ? "uncertified" : "new"];
      const newDeal = { kind: "new", value: info.priceNew, ageYears: 0 };
      setShopButton(buttons.new, "Buy or lease new",
        `$${info.priceNew.toLocaleString()} · delivery ${formatDeliveryRange(range)}`,
        state.money < cheapestUpfront(newDeal));
    }
  });
}

// ---------- Used aircraft listings window ----------
let usedListingsModelId = null;   // which model's listings are open, or null

function openUsedListings(modelId) {
  usedListingsModelId = modelId;
  let box = document.getElementById("used-listings");
  if (!box) {
    box = document.createElement("div");
    box.id = "used-listings";
    box.className = "picker hidden";
    box.innerHTML = `
      <div class="picker-box">
        <div class="picker-head">
          <h3 id="used-title"></h3>
          <button id="used-close" class="back-btn">Close</button>
        </div>
        <p id="used-note" class="shop-sub"></p>
        <label class="shop-sub">Sort by
          <select id="used-sort">
            <option value="price">Price: low to high</option>
            <option value="age">Age: newest first</option>
            <option value="cycles">Cycles: fewest first</option>
          </select>
        </label>
        <div id="used-list"></div>
      </div>`;
    document.body.appendChild(box);
    document.getElementById("used-close").addEventListener("click", closeUsedListings);
    document.getElementById("used-sort").addEventListener("change", () => {
      document.getElementById("used-list").dataset.signature = "";
      renderUsedListings();
    });
    box.addEventListener("click", event => { if (event.target === box) closeUsedListings(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape") closeUsedListings(); });
  }
  box.classList.remove("hidden");
  document.getElementById("used-list").dataset.signature = "";
  renderUsedListings();
}

// "Buy or lease" on a used listing: choose how to pay
function openUsedDeal(model, listing) {
  const deal = { kind: "used", value: listing.price, ageYears: listing.ageYears };
  openDealDialog(`Used ${model.name}`,
    `${listing.ageYears} years old · ${listing.cycles.toLocaleString()} cycles · ` +
    `${findEngine(model.id, listing.engineId).name} engines · ` +
    `delivery ${formatDeliveryRange(CONFIG.deliveryHours.used)}. It keeps its current seating.`,
    deal,
    choice => {
      if (buyAircraft(model.id, "used", listing.id, null, choice) === false) return false;
    });
}

function closeUsedListings() {
  usedListingsModelId = null;
  const box = document.getElementById("used-listings");
  if (box) box.classList.add("hidden");
}

function renderUsedListings() {
  if (usedListingsModelId === null) return;
  const model = PLANE_MODELS.find(m => m.id === usedListingsModelId);
  const list = document.getElementById("used-list");
  const listings = usedListingsFor(model.id);
  const sortBy = document.getElementById("used-sort").value;
  if (sortBy === "age") listings.sort((a, b) => a.ageYears - b.ageYears);
  if (sortBy === "cycles") listings.sort((a, b) => a.cycles - b.cycles);

  document.getElementById("used-title").textContent = `Used ${model.name} (${listings.length} for sale)`;
  document.getElementById("used-note").textContent =
    `Delivery ${formatDeliveryRange(CONFIG.deliveryHours.used)} after purchase`;

  // Rebuild the rows only when something changed, so clicks are not lost
  const canGet = l => state.money >= cheapestUpfront({ kind: "used", value: l.price, ageYears: l.ageYears });
  const signature = listings.map(l => `${l.id}:${canGet(l)}`).join(",");
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;

  if (listings.length === 0) {
    list.innerHTML = "<p class='hint'>No used aircraft for sale right now.</p>";
    return;
  }

  list.innerHTML = "";
  listings.forEach(listing => {
    const worn = Math.round((listing.cycles / cycleLimitOf(model)) * 100);
    const row = document.createElement("div");
    row.className = "used-row";
    row.innerHTML = `
      <div>
        <strong>$${listing.price.toLocaleString()}</strong>
        <div class="shop-sub">${listing.ageYears} years · ${listing.cycles.toLocaleString()} cycles (${worn}% of life)</div>
        <div class="shop-sub">Engines: ${findEngine(model.id, listing.engineId).name}</div>
      </div>
      <button>Buy or lease</button>`;
    const button = row.querySelector("button");
    button.disabled = !canGet(listing);
    button.addEventListener("click", () => openUsedDeal(model, listing));
    list.appendChild(row);
  });
}

// ---------- Aircraft on order (top of the Fleet page) ----------
function renderOrders() {
  const box = document.getElementById("fleet-orders");
  if (!box) return;
  const orders = [...state.orders].sort((a, b) => a.deliverAtMs - b.deliverAtMs);
  box.classList.toggle("hidden", orders.length === 0);
  if (orders.length === 0) { setHtmlIfChanged(box, ""); return; }

  setHtmlIfChanged(box, "<h3>On order</h3>" + orders.map(order => {
    const model = PLANE_MODELS.find(m => m.id === order.modelId);
    const minutesLeft = Math.max(0, (order.deliverAtMs - state.clockMs) / 60000);
    return `<div class="order-row">
      <strong>${model.name}</strong> (${order.kind}) to ${airportLabel(AIRPORT_BY_ID[order.airportId])}<br>
      Arrives ${formatStamp(order.deliverAtMs)} (in ${formatDuration(minutesLeft)}${realTimeNote(minutesLeft)})
    </div>`;
  }).join(""));
}

// The balance: "$1,234" or "-$1,234"
function formatBalance(amount) {
  return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString()}`;
}