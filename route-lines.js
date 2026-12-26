// ---------- All your routes on the map ----------
// Every route you fly (opened routes and the flights in your schedules) is drawn as a thin
// gray dashed line. Clicking a line opens a small window with the aircraft that fly it,
// how often, and the demand. Settings can switch the lines off: then only the plane whose
// flight info card is open shows its flight line (map.js).

let routeLineLayer = null;      // all the route lines, in a group so they can be hidden at once
const routeLinesDrawn = {};     // route key -> its lines on the map, so only new or closed routes are redrawn

// The key for the route between two airports, the same in both directions
function routePairKey(idA, idB) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

// Every pair of airports you fly between: { key: [idA, idB] }
function routePairsOnMap() {
  const pairs = {};
  state.routes.forEach(r => { pairs[routePairKey(r.aId, r.bId)] = [r.aId, r.bId]; });
  state.planes.forEach(plane => {
    const sched = plane.schedule;
    if (!sched) return;
    sched.flights.forEach(f => { pairs[routePairKey(f.from, f.to)] = [f.from, f.to]; });
  });
  return pairs;
}

// Draws the lines again when routes or schedules have changed. Called from render().
function updateRouteLines() {
  if (!map) return;
  if (!routeLineLayer) {
    map.createPane("routeLines");
    map.getPane("routeLines").style.zIndex = 350;   // under the flight lines and the planes
    routeLineLayer = L.layerGroup();
  }

  const show = state.settings.showRoutes !== false;
  if (show && !map.hasLayer(routeLineLayer)) routeLineLayer.addTo(map);
  if (!show && map.hasLayer(routeLineLayer)) map.removeLayer(routeLineLayer);
  if (!show) return;

  const pairs = routePairsOnMap();
  Object.keys(routeLinesDrawn).forEach(key => {   // routes that are gone
    if (pairs[key]) return;
    routeLinesDrawn[key].forEach(line => routeLineLayer.removeLayer(line));
    delete routeLinesDrawn[key];
  });
  Object.entries(pairs).forEach(([key, [idA, idB]]) => {   // new routes
    if (routeLinesDrawn[key]) return;
    const A = AIRPORT_BY_ID[idA], B = AIRPORT_BY_ID[idB];
    if (!A || !B) return;
    const points = greatCircleLine([A, B]).points;
    const line = L.polyline(points, { ...MAP_STYLE.routeLine, pane: "routeLines", interactive: false });
    // A wide see-through line on top, so the thin line is easy to click (also on a phone)
    const hit = L.polyline(points, { pane: "routeLines", color: "#000", opacity: 0,
                                     weight: MAP_STYLE.routeLineClickPx, bubblingMouseEvents: false });
    hit.on("click", () => openMapRouteDialog(idA, idB));
    hit.on("mouseover", () => line.setStyle(MAP_STYLE.routeLineHover));
    hit.on("mouseout", () => line.setStyle(MAP_STYLE.routeLine));
    routeLineLayer.addLayer(line);
    routeLineLayer.addLayer(hit);
    routeLinesDrawn[key] = [line, hit];
  });
}

// ---------- Who flies the route, and how often ----------
// One entry per aircraft:
// { plane, scheduled, enabled, perDay: { ab, ba }, days, times: [...], maxPerDay }
// perDay = average flights per day in each direction (a to b, b to a) over a week.
function routeOperations(idA, idB) {
  const route = findRoute(idA, idB);
  const out = [];
  state.planes.forEach(plane => {
    const sched = plane.schedule;
    const flights = (sched ? sched.flights : [])
      .filter(f => routePairKey(f.from, f.to) === routePairKey(idA, idB))
      .sort((x, y) => x.time - y.time);

    if (flights.length > 0) {
      const perDay = { ab: 0, ba: 0 };
      flights.forEach(f => { perDay[f.from === idA ? "ab" : "ba"] += f.days.filter(Boolean).length / 7; });
      const daysOf = f => WEEKDAY_ORDER.filter(d => f.days[d]);
      const allDays = WEEKDAY_ORDER.filter(d => flights.some(f => f.days[d]));
      const sameDays = flights.every(f => daysOf(f).length === allDays.length);
      out.push({
        plane, scheduled: true, enabled: sched.enabled && !sched.problem, perDay,
        days: allDays.map(d => WEEKDAY_NAMES[d]),
        times: flights.map(f => `${airportCode(AIRPORT_BY_ID[f.from])} ${minutesToTime(f.time)} → ` +
          `${airportCode(AIRPORT_BY_ID[f.to])} ${clockText(f.time + legTimes(plane, f.from, f.to).printed)}` +
          (sameDays ? "" : ` (${daysText(daysOf(f))})`)),
      });
    } else if (route && plane.routeId === route.id && !(sched && sched.flights.length > 0)) {
      // Flown by hand: how many round trips would fit in a day at most
      const A = AIRPORT_BY_ID[idA], B = AIRPORT_BY_ID[idB];
      const block = flightProfile(plane, A, B, route.distanceKm).block;
      out.push({ plane, scheduled: false, maxPerDay: 1440 / (block + CONFIG.turnaroundMinutes) / 2 });
    }
  });
  return out;
}

// ---------- The window that opens when you click a line ----------
function buildMapRouteDialog() {
  const dialog = document.createElement("div");
  dialog.id = "map-route-dialog";
  dialog.className = "picker hidden";
  dialog.innerHTML = `<div class="picker-box">
      <div class="picker-head"><strong id="mr-title"></strong><button id="mr-close">✕</button></div>
      <div id="mr-body" class="demand-box"></div>
      <button id="mr-more" class="big-btn">Full route info</button>
    </div>`;
  document.body.appendChild(dialog);
  const close = () => dialog.classList.add("hidden");
  dialog.querySelector("#mr-close").addEventListener("click", close);
  dialog.addEventListener("click", event => { if (event.target === dialog) close(); });
}

function openMapRouteDialog(idA, idB) {
  if (!document.getElementById("map-route-dialog")) buildMapRouteDialog();
  const own = findRoute(idA, idB);
  if (own) { idA = own.aId; idB = own.bId; }   // the same order as on your Routes page
  const dialog = document.getElementById("map-route-dialog");
  const A = AIRPORT_BY_ID[idA], B = AIRPORT_BY_ID[idB];
  const codeA = airportCode(A), codeB = airportCode(B);

  dialog.querySelector("#mr-title").textContent = `${codeA} ⇄ ${codeB}`;
  const box = dialog.querySelector("#mr-body");
  box.innerHTML = "";
  const w = infoWriter(box);
  const s = demandSummary(idA, idB);
  const r = s.route;

  w.line(`${airportLabel(A)} ⇄ ${airportLabel(B)}`);
  w.line(`${r.distanceKm.toLocaleString()} km · ticket prices ${classPriceText(r)}`);

  // ----- Flights -----
  const ops = routeOperations(idA, idB);
  w.heading("Flights");
  if (ops.length === 0) {
    w.line("No aircraft fly this route at the moment.", "hint");
  } else {
    const fmt = n => (Math.round(n * 10) / 10).toLocaleString();
    const rows = ops.map(op => {
      const name = `${op.plane.name} (${modelOf(op.plane).name})`;
      if (!op.scheduled) return [name, "by hand", `up to ${fmt(op.maxPerDay)} each way`, "–"];
      const each = `${codeA}→${codeB} ${fmt(op.perDay.ab)}\n${codeB}→${codeA} ${fmt(op.perDay.ba)}`;
      const days = op.days.length === 7 ? "daily" : op.days.join(" ");
      return [name + (op.enabled ? "" : " ⏸"), days, each, op.times.join("\n")];
    });
    w.table(["Aircraft", "Days", "Flights / day", "Times"], rows);

    // Seats offered compared with the demand, per direction
    const seats = { ab: 0, ba: 0 };
    ops.filter(op => op.scheduled && op.enabled).forEach(op => {
      seats.ab += op.perDay.ab * op.plane.seats;
      seats.ba += op.perDay.ba * op.plane.seats;
    });
    const scheduled = ops.filter(op => op.scheduled);
    const total = scheduled.reduce((n, op) => n + op.perDay.ab + op.perDay.ba, 0);
    if (scheduled.length > 0) {
      w.line(`Scheduled: about ${fmt(total)} flights per day in total.`);
      w.line(`Seats per day: ${codeA}→${codeB} ${Math.round(seats.ab).toLocaleString()}, ` +
           `${codeB}→${codeA} ${Math.round(seats.ba).toLocaleString()} ` +
           `(demand ${formatDemand(s.now)} each way).`);
    }
    if (scheduled.length > 0 && scheduled.length < ops.length) {
      w.line("Aircraft flown by hand are not counted in the seats, because they have no timetable.", "hint");
    }
    if (ops.some(op => op.scheduled && !op.enabled)) w.line("⏸ = schedule paused or stopped.", "hint");
  }

  // ----- Demand -----
  w.heading("Demand");
  if (s.now < 1) {
    w.line("Almost no passengers (less than 1 a day each way).", "demand-total demand-none");
  } else {
    w.line(`${formatDemand(s.now)} passengers per day each way`, "demand-total");
  }
  w.table(["Class", "Passengers / day", "Ticket"],
          s.perClass.map(c => [c.name, formatDemand(c.pax), `$${c.price.toLocaleString()}`]));
  if (s.existing && r.waiting) {
    w.line(`Waiting now: ${codeA} ${waitingByClass(r.waiting.a)}, ${codeB} ${waitingByClass(r.waiting.b)}. ` +
           connectingWaitingText(r), "hint");
  }

  // ----- Money made so far -----
  const stats = s.existing && state.finance.byRoute[r.id];
  if (stats && stats.flights > 0) {
    const profit = stats.income - stats.costs;
    w.heading("Results so far");
    w.line(`${stats.flights} flights · revenue $${stats.income.toLocaleString()} · ` +
           `costs $${stats.costs.toLocaleString()} · ${formatMoney(profit)} ` +
           `(${formatMoney(Math.round(profit / stats.flights))} per flight)`);
    if (stats.arrivals > 0) {
      w.line(`On time: ${Math.round((stats.onTime || 0) / stats.arrivals * 100)}% of ${stats.arrivals} flights ` +
             `(landed at most ${DELAY_SETTINGS.onTimeMinutes} min late).`, "hint");
    }
  }

  dialog.querySelector("#mr-more").onclick = () => {
    dialog.classList.add("hidden");
    setNewRouteAirport("dc-from", A);
    setNewRouteAirport("dc-to", B);
    if (openPanel !== "route-info") showPanel("route-info");
    renderRouteInfoPage();
  };
  dialog.classList.remove("hidden");
}

// ---------- The switch in Settings ----------
function buildRouteLinesSetting() {
  const toggle = document.getElementById("show-routes");
  toggle.checked = state.settings.showRoutes !== false;
  toggle.addEventListener("change", () => {
    state.settings.showRoutes = toggle.checked;
    updateRouteLines();
  });
}
