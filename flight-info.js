// ---------- Flight info card ----------
// Click a flying plane on the map to open a card with live information about its flight,
// a bit like FlightRadar24: the flight stage, times, altitude, climb or descent rate, speed,
// the airports and the aircraft. The card updates live until it is closed.

let flightInfoPlaneId = null;   // the plane shown on the card, or null when the card is closed
let flightInfoLastDraw = 0;

const FLIGHT_PHASE_NAMES = {
  "taxi-out": "On ground (taxiing out)",
  "takeoff":  "Takeoff",
  "climb":    "Climbing",
  "cruise":   "Cruising",
  "descent":  "Descending",
  "landing":  "Landing",
  "taxi-in":  "On ground (taxiing in)",
};

function buildFlightInfoCard() {
  const card = document.createElement("div");
  card.id = "flight-info";
  card.className = "hidden";
  card.innerHTML = `
    <div class="fi-head">
      <div>
        <div id="fi-reg" class="fi-reg"></div>
        <div id="fi-type" class="fi-type"></div>
      </div>
      <button id="fi-close" title="Close">✕</button>
    </div>
    <div class="fi-route">
      <div class="fi-end"><div id="fi-from-code" class="fi-code"></div><div id="fi-from-city" class="fi-city"></div></div>
      <div class="fi-arrow">✈</div>
      <div class="fi-end fi-right"><div id="fi-to-code" class="fi-code"></div><div id="fi-to-city" class="fi-city"></div></div>
    </div>
    <div class="fi-bar"><div id="fi-bar-fill"></div></div>
    <div id="fi-phase" class="fi-phase"></div>
    <div id="fi-rows" class="fi-rows"></div>`;
  document.body.appendChild(card);
  // Clicks on the card must not reach the map (a map click closes panels)
  L.DomEvent.disableClickPropagation(card);
  L.DomEvent.disableScrollPropagation(card);
  card.querySelector("#fi-close").addEventListener("click", closeFlightInfo);
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeFlightInfo(); });
}

function openFlightInfo(planeId) {
  if (!document.getElementById("flight-info")) buildFlightInfoCard();
  flightInfoPlaneId = planeId;
  document.getElementById("flight-info").classList.remove("hidden");
  flightInfoLastDraw = 0;
  updateFlightInfo(0, true);
  moveMapAboveCard(planeId);
}

// On a phone the card covers the lower part of the map. If the plane is under it, the map slides
// so the plane is in the middle of the part you can still see, with its route line around it.
function moveMapAboveCard(planeId) {
  const item = mapPlanes[planeId];
  if (!isPhone() || !item) return;
  const card = document.getElementById("flight-info").getBoundingClientRect();
  const plane = item.marker.getElement().getBoundingClientRect();
  const x = (plane.left + plane.right) / 2, y = (plane.top + plane.bottom) / 2;
  if (x < card.left || x > card.right || plane.bottom < card.top || plane.top > card.bottom) return;
  const top = document.getElementById("map").getBoundingClientRect().top;
  map.panBy([0, y - (top + card.top) / 2]);
}

function closeFlightInfo() {
  flightInfoPlaneId = null;
  const card = document.getElementById("flight-info");
  if (card) card.classList.add("hidden");
}

// Makes a plane's map icon clickable (called from map.js whenever the icon is made)
function hookPlaneClick(item, planeId) {
  const el = item.marker.getElement();
  if (!el || el.dataset.clickHooked) return;   // Leaflet reuses the element when the icon changes
  el.dataset.clickHooked = "1";
  // Only the click is kept from the map. A finger that lands on a plane can still zoom or move the map.
  L.DomEvent.on(el, "click", event => {
    L.DomEvent.stopPropagation(event);
    if (map.dragging.moved()) return;   // the map was moved, this was not a click on the plane
    const plane = state.planes.find(p => p.id === planeId);
    if (plane && plane.status === "flying") openFlightInfo(planeId);
  });
}

// ---------- Numbers shown on the card ----------
function formatFeet(ft) {
  return `${Math.max(0, Math.round(ft / 25) * 25).toLocaleString("en-GB")} ft`;   // in steps of 25 ft, like real transponders
}

function formatRate(fpm) {
  const rounded = Math.round(fpm / 64) * 64;   // real transponders report in steps of 64 ft/min
  if (rounded === 0) return "0 ft/min";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toLocaleString("en-GB")} ft/min`;
}

function formatSpeed(kmh) {
  const kt = Math.round(kmh / 1.852);
  return `${Math.round(kmh).toLocaleString("en-GB")} km/h (${kt} kt)`;
}

// All the information for one flying plane, as plain numbers and text
function flightInfo(plane, minutes) {
  const leg = currentLeg(plane);
  if (!leg) return null;
  const profile = flightProfile(plane, leg.from, leg.to, leg.distanceKm);
  const delay = plane.flightDelay || 0;            // minutes held at the gate first (delays.js)
  const sinceOffBlock = minutes - delay;            // below 0 = still at the gate
  const t = clamp(sinceOffBlock, 0, profile.block);
  const now = state.clockMs + (minutes - plane.minutesFlown) * 60000;
  const actualDepMs = now - sinceOffBlock * 60000;  // when it leaves (or left) the gate
  const estArrMs = actualDepMs + profile.block * 60000;
  const sched = plane.flightSched;
  const model = modelOf(plane) || {};
  return {
    from: leg.from, to: leg.to,
    ferry: !!plane.ferryToId,
    state: flightStateAt(plane, profile, t),
    atGate: sinceOffBlock < 0,
    delayReason: plane.flightDelayReason || "",
    // A flight flown by hand is planned to leave when you sent it off
    schedDepMs: sched ? sched.depMs : (plane.flightStartMs || actualDepMs),
    schedArrMs: sched ? sched.arrMs : (plane.flightStartMs || actualDepMs) + profile.block * 60000,
    actualDepMs, estArrMs,
    blockMinutes: profile.block,
    leftMinutes: Math.max(0, profile.block - sinceOffBlock),   // the time still at the gate counts too
    kmFlown: distanceAt(profile, t),
    kmTotal: profile.km,
    modelName: model.name || plane.modelId,
    ageYears: planeAgeYears(plane),
    passengers: plane.flightPassengers || 0,
  };
}

// Runs from the map animation; redraws the card a few times per second
function updateFlightInfo(extraMinutes, force) {
  if (flightInfoPlaneId === null) return;
  const nowMs = performance.now();
  if (!force && nowMs - flightInfoLastDraw < 250) return;
  flightInfoLastDraw = nowMs;

  const card = document.getElementById("flight-info");
  const plane = state.planes.find(p => p.id === flightInfoPlaneId);
  if (!plane) { closeFlightInfo(); return; }

  const $ = id => card.querySelector(id);
  $("#fi-reg").textContent = plane.name;
  const model = modelOf(plane) || {};
  $("#fi-type").textContent = model.name || plane.modelId;

  if (plane.status !== "flying") {
    // It has landed: the card stays until it is closed, showing where the plane is now
    const here = AIRPORT_BY_ID[plane.locationId];
    $("#fi-from-code").textContent = airportCode(here);
    $("#fi-from-city").textContent = here.city;
    $("#fi-to-code").textContent = "";
    $("#fi-to-city").textContent = "";
    $("#fi-bar-fill").style.width = "100%";
    $("#fi-phase").textContent = `On ground at ${airportCode(here)}`;
    flightInfoRows(card, [
      ["Status", plane.status === "turnaround" ? "Turnaround" : plane.status === "maintenance" ? "In maintenance" : "Parked"],
      ["Aircraft", model.name || plane.modelId],
      ["Age", `${planeAgeYears(plane).toFixed(1)} years`],
    ]);
    return;
  }

  const minutes = plane.minutesFlown + (plane.minutesFlown === 0 ? 0 : extraMinutes);
  const f = flightInfo(plane, minutes);
  if (!f) { closeFlightInfo(); return; }

  $("#fi-from-code").textContent = airportCode(f.from);
  $("#fi-from-city").textContent = f.from.city;
  $("#fi-to-code").textContent = airportCode(f.to);
  $("#fi-to-city").textContent = f.to.city;
  $("#fi-bar-fill").style.width = `${f.kmTotal > 0 ? Math.min(100, (f.kmFlown / f.kmTotal) * 100) : 100}%`;
  $("#fi-phase").textContent = (f.atGate ? `Delayed at the gate (${f.delayReason})` : FLIGHT_PHASE_NAMES[f.state.phase]) +
                               (f.ferry ? " · ferry flight" : "");

  const late = Math.round((f.actualDepMs - f.schedDepMs) / 60000);
  const lateText = late >= 5 ? ` (${formatHM(late)} late)` : "";
  flightInfoRows(card, [
    ["Scheduled departure", formatTimeOnly(f.schedDepMs)],
    [f.atGate ? "Expected departure" : "Actual departure", formatTimeOnly(f.actualDepMs) + lateText],
    ["Scheduled arrival", formatTimeOnly(f.schedArrMs)],
    ["Estimated arrival", formatTimeOnly(f.estArrMs)],
    ["Flight time", formatDuration(f.blockMinutes)],
    ["Time left", formatDuration(f.leftMinutes)],
    ["Altitude", formatFeet(f.state.altFt)],
    ["Vertical speed", formatRate(f.state.vsFpm)],
    ["Ground speed", formatSpeed(f.atGate ? 0 : f.state.speedKmh)],
    ["Distance", `${Math.round(f.kmFlown).toLocaleString("en-GB")} of ${Math.round(f.kmTotal).toLocaleString("en-GB")} km`],
    ["Passengers", f.ferry ? "None (ferry flight)" : `${f.passengers} / ${plane.seats}`],
    ["Aircraft", f.modelName],
    ["Age", `${f.ageYears.toFixed(1)} years`],
  ]);
}

function flightInfoRows(card, rows) {
  const box = card.querySelector("#fi-rows");
  // Build the rows once, then only change their text (so nothing flickers)
  if (box.children.length !== rows.length) {
    box.innerHTML = "";
    rows.forEach(() => {
      const row = document.createElement("div");
      row.className = "fi-row";
      row.appendChild(document.createElement("span"));
      row.appendChild(document.createElement("strong"));
      box.appendChild(row);
    });
  }
  rows.forEach(([label, value], i) => {
    const row = box.children[i];
    if (row.children[0].textContent !== label) row.children[0].textContent = label;
    if (row.children[1].textContent !== value) row.children[1].textContent = value;
  });
}
