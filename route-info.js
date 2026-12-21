// ---------- Route info: demand and facts about the route between two airports ----------
// Used by the Route info page and by the preview in the New Route dialog.

// Twin-engine jets fly at about this speed (km/h) on one engine. Used only for the
// "how far from an airport" hint on the Route info page.
const ROUTE_INFO_TWIN_SPEED_KMH = 830 * ETOPS_SINGLE_ENGINE_SPEED;

// The route between two airports if you already fly it (in either direction), otherwise null
function findRoute(idA, idB) {
  return state.routes.find(r => r.id === `${idA}-${idB}` || r.id === `${idB}-${idA}`) || null;
}

// Everything worth knowing about the demand between two airports.
// Uses your own route if you already fly it, so your ticket price counts.
function demandSummary(fromId, toId) {
  const existing = findRoute(fromId, toId);
  const route = existing || makeRoute(fromId, toId);
  const demand = routeDemand(route, { explain: true });   // today's demand and the factors behind it (demand.js)
  const now = demand.total;
  const split = demandSplit(route, now);          // whole passengers per class
  return {
    route: route,
    existing: Boolean(existing),
    from: AIRPORT_BY_ID[fromId],
    to: AIRPORT_BY_ID[toId],
    base: demand.base,                            // from the airport sizes alone
    factors: demand.factors,
    connecting: existing ? connectingPerDay(route) : { total: 0, places: 0 },
    now: now,
    perClass: DEMAND_CLASSES.map(c => ({ name: c.name, pax: split[c.id],
                                         price: classTicketPrice(route.ticketPrice, c.id) })),
  };
}

// A small helper to build the info box
function infoWriter(box) {
  return {
    line(text, className) {
      const p = document.createElement("p");
      if (className) p.className = className;
      p.textContent = text;
      box.appendChild(p);
      return p;
    },
    heading(text) {
      const h = document.createElement("h3");
      h.className = "info-heading";
      h.textContent = text;
      box.appendChild(h);
    },
    table(head, rows) {
      const table = document.createElement("table");
      table.className = "demand-table";
      [head, ...rows].forEach((cells, i) => {
        const tr = document.createElement("tr");
        cells.forEach(text => {
          const cell = document.createElement(i === 0 ? "th" : "td");
          cell.textContent = text;
          tr.appendChild(cell);
        });
        table.appendChild(tr);
      });
      box.appendChild(table);
    },
  };
}

function hubText(airportId) {
  const tier = hubTier(airportId);
  return tier ? tier.name : "–";
}

// Fills `box` with info about the route between two airports. `plane` is optional:
// if given (New Route dialog), it also shows whether that plane can fly it and what a flight costs.
function showRouteInfo(box, fromId, toId, plane) {
  box.innerHTML = "";
  if (!fromId || !toId) {
    box.textContent = "Choose both airports to see the route info.";
    return;
  }
  if (fromId === toId) {
    box.textContent = "Pick two different airports.";
    return;
  }

  const s = demandSummary(fromId, toId);
  const r = s.route;
  const w = infoWriter(box);

  // ----- Demand -----
  w.line(`${r.distanceKm.toLocaleString()} km · ticket price $${r.ticketPrice}` +
         (s.existing ? " (your route)" : " (base price)"));
  if (s.now < 1) {
    w.line("Demand: almost no passengers (less than 1 a day each way).", "demand-total demand-none");
  } else {
    w.line(`Demand: ${formatDemand(s.now)} passengers per day each way`, "demand-total");
  }
  w.table(["Class", "Passengers / day", "Ticket"],
          s.perClass.map(c => [c.name, formatDemand(c.pax), `$${c.price.toLocaleString()}`]));

  demandBreakdown(w, s);
  hourlyChart(box, s);

  // ----- With the chosen plane (New Route dialog) -----
  if (plane) {
    w.heading(plane.name);
    const reason = whyCannotFly(plane, r);
    if (reason) {
      w.line(`⚠️ ${reason}`, "demand-warning");
    } else {
      w.line(`✅ ${plane.name} can fly this route.`, "demand-ok");
      planeFlightInfo(w, plane, s);
    }
  }

  // ----- The airports -----
  w.heading("Airports");
  w.table(["", airportCode(s.from), airportCode(s.to)], [
    ["City", s.from.city, s.to.city],
    ["Country", countryName(s.from.country), countryName(s.to.country)],
    ["Size (1-10)", String(s.from.size), String(s.to.size)],
    ["Longest runway", `${s.from.runwayM.toLocaleString()} m`, `${s.to.runwayM.toLocaleString()} m`],
    ["Elevation", `${(s.from.elevM || 0).toLocaleString()} m`, `${(s.to.elevM || 0).toLocaleString()} m`],
    ["Your base/hub", hubText(s.from.id), hubText(s.to.id)],
  ]);

  const short = s.from.runwayM <= s.to.runwayM ? s.from : s.to;
  w.line(`Shortest runway: ${short.runwayM.toLocaleString()} m at ${short.city}. ` +
         `Aircraft that need a longer runway can't fly this route.`);
  w.line(s.from.country === s.to.country ? "Domestic route." : "International route.");

  // ----- How far from airports (ETOPS) -----
  const farKm = worstDiversionKm(s.from.id, s.to.id, 0);
  const minutes = Math.ceil(farKm / ROUTE_INFO_TWIN_SPEED_KMH * 60);
  if (minutes > ETOPS_BASE_MINUTES) {
    w.line(`The direct path goes up to ${Math.round(farKm).toLocaleString()} km from the nearest airport ` +
           `(about ${minutes} min for a twin-engine jet on one engine). Twin-engine planes without ` +
           `enough ETOPS take a detour or can't fly it. Planes with 3-4 engines have no limit.`);
  } else {
    w.line(`The direct path stays within ${Math.round(farKm).toLocaleString()} km of an airport, ` +
           `so ETOPS is not a problem.`);
  }

  // ----- Aircraft -----
  w.heading("Aircraft");
  const models = PLANE_MODELS.filter(m => m.rangeKm >= r.distanceKm && m.minRunwayM <= short.runwayM);
  w.line(`${models.length} of ${PLANE_MODELS.length} aircraft models have the range ` +
         `(${r.distanceKm.toLocaleString()} km) and can use the runways. ETOPS detours not counted.`);

  if (state.planes.length > 0) {
    const able = state.planes.filter(p => !whyCannotFly(p, r));
    w.line(`Your fleet: ${able.length} of ${state.planes.length} aircraft can fly it` +
           (able.length > 0 && able.length <= 6 ? ` (${able.map(p => p.name).join(", ")}).` : "."));
  }
  if (s.existing) {
    const on = state.planes.filter(p => p.routeId === r.id);
    w.line(`You already fly this route with ${on.length} aircraft` +
           (on.length > 0 ? ` (${on.map(p => p.name).join(", ")}).` : "."));
  }
}

// Time, costs and income of one flight with a given plane
function planeFlightInfo(w, plane, s) {
  const r = s.route;
  const profile = flightProfile(plane, s.from, s.to, r.distanceKm);
  const flown = flownKm(plane, s.from, s.to, r.distanceKm);
  const hours = profile.airborne / 60 + ((profile.taxiOut + profile.taxiIn) / 60) * TAXI_FUEL_FACTOR;
  const fuelKg = Math.ceil(hours * fuelBurnOf(plane));
  const fuelCost = Math.round(fuelKg * state.fuel.price);
  const fee = landingFee(plane, s.to);
  const fullIncome = paxIncome(plane.seatConfig || {}, r.ticketPrice);

  w.line(`Flight time: ${formatHM(profile.block)} gate to gate` +
         (flown > r.distanceKm ? ` (${flown.toLocaleString()} km with the ETOPS detour)` : ""));
  w.line(`One flight: fuel ${fuelKg.toLocaleString()} kg ($${fuelCost.toLocaleString()}), ` +
         `landing fee $${fee.toLocaleString()}.`);
  w.line(`A full flight (${plane.seats} seats) earns $${fullIncome.toLocaleString()}, ` +
         `about ${formatMoney(fullIncome - fuelCost - fee)} after fuel and landing fee.`);
  if (s.now >= 1) {
    w.line(`Daily demand fills about ${(s.now / plane.seats).toFixed(1)} full flights each way with this plane.`);
  }
}

// Why the route has the demand it has: every factor and what it does
function demandBreakdown(w, s) {
  w.heading("Why this demand");
  const rows = [[`Airport sizes (${s.from.size} and ${s.to.size})`, formatDemand(s.base)]];
  s.factors.forEach(f => rows.push([f.label, percentText(f.factor)]));
  rows.push(["Demand today, each way", formatDemand(s.now)]);
  w.table(["", "Passengers / day"], rows);
  if (s.connecting.total >= 0.5) {
    w.line(`+ about ${formatDemand(s.connecting.total)} connecting passengers per day each way, ` +
           `flying on to or coming from ${s.connecting.places} other place${s.connecting.places === 1 ? "" : "s"} via your hubs.`, "demand-ok");
  } else if (!s.existing && (hubTier(s.from.id) === HUB_TIERS.hub || hubTier(s.to.id) === HUB_TIERS.hub)) {
    w.line("This route touches one of your hubs, so passengers can also change planes there to and from your other routes.", "hint");
  }
}

// "same as your clock", "your clock +1 h", "your clock −6 h 30 min"
function clockDifferenceText(airport) {
  const diff = airportOffsetMinutes(airport, state.clockMs) + new Date(state.clockMs).getTimezoneOffset();
  if (diff === 0) return "same as your clock";
  const sign = diff > 0 ? "+" : "−";
  const m = Math.abs(diff);
  return `your clock ${sign}${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}`;
}

// A small bar chart: when passengers turn up at the airport, in local time
function hourlyChart(box, s) {
  const values = hourlyProfile(s.route);
  const max = Math.max(...values);
  const W = 24 * 12, H = 60;
  const bars = values.map((v, h) => {
    const height = Math.max(1, (v / max) * (H - 14));
    return `<rect x="${h * 12 + 1}" y="${H - 12 - height}" width="10" height="${height}" class="hc-bar${v >= 1.25 ? " hc-peak" : ""}"><title>${String(h).padStart(2, "0")}:00 - ${Math.round(v * 100)}% of an average hour</title></rect>`;
  }).join("");
  const labels = [0, 6, 12, 18].map(h => `<text x="${h * 12 + 1}" y="${H - 1}" class="hc-label">${String(h).padStart(2, "0")}:00</text>`).join("");
  const heading = document.createElement("h3");
  heading.className = "info-heading";
  heading.textContent = "Best departure times";
  box.appendChild(heading);
  const wrap = document.createElement("div");
  wrap.className = "hourly-chart";
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Passengers per hour of the day">${bars}${labels}</svg>`;
  box.appendChild(wrap);
  const p = document.createElement("p");
  p.className = "hint";
  const zoneText = ap => {
    const t = airportLocalTime(ap, state.clockMs);
    return `${airportCode(ap)} ${utcOffsetText(t.offset)} (${clockDifferenceText(ap)})`;
  };
  p.textContent = `Passengers turn up at the airport following this pattern, in local time at each end: ` +
    `${zoneText(s.from)}, ${zoneText(s.to)}. Passengers who wait too long give up, so flights at busy hours fill up best.`;
  box.appendChild(p);
}

// ---------- The Route info page ----------
function setRouteInfoAirport(inputId, airport) {
  setNewRouteAirport(inputId, airport);
  renderRouteInfoPage();
}

function renderRouteInfoPage() {
  showRouteInfo(document.getElementById("dc-result"),
                document.getElementById("dc-from").dataset.airportId,
                document.getElementById("dc-to").dataset.airportId);
}

function buildRouteInfoPage() {
  [["dc-from", "From"], ["dc-to", "To"]].forEach(([id, label]) => {
    document.getElementById(id).addEventListener("click", () => {
      openPicker(airport => setRouteInfoAirport(id, airport), label);
    });
  });
  // Hubs, ticket prices or your fleet may have changed since last time
  document.querySelector('.icon-btn[data-panel="route-info"]').addEventListener("click", renderRouteInfoPage);
  renderRouteInfoPage();
}

// ---------- The preview in the New Route dialog ----------
function renderNewRouteDemand() {
  showRouteInfo(document.getElementById("nr-demand"),
                document.getElementById("nr-from").dataset.airportId,
                document.getElementById("nr-to").dataset.airportId,
                planeById(document.getElementById("nr-plane").value));
}
