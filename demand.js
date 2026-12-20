// ---------- Checking the demand between two airports ----------
// Used by the Demand Checker page and by the preview in the New Route dialog.

// The route between two airports if you already fly it (in either direction), otherwise null
function findRoute(idA, idB) {
  return state.routes.find(r => r.id === `${idA}-${idB}` || r.id === `${idB}-${idA}`) || null;
}

// Everything worth knowing about the demand between two airports.
// Uses your own route if you already fly it, so your ticket price counts.
function demandSummary(fromId, toId) {
  const existing = findRoute(fromId, toId);
  const route = existing || makeRoute(fromId, toId);
  const base = route.demand;                      // at the base price, without hubs
  const hubFactor = hubDemandFactor(route);
  const now = demandPerDay(route);                // with hubs, at the ticket price
  return {
    route: route,
    existing: Boolean(existing),
    from: AIRPORT_BY_ID[fromId],
    to: AIRPORT_BY_ID[toId],
    base: base,
    hubFactor: hubFactor,
    now: now,
    perClass: DEMAND_CLASSES.map(c => ({ name: c.name, pax: now * c.share,
                                         price: classTicketPrice(route.ticketPrice, c.id) })),
  };
}

// Fills `box` with the demand between two airports. `plane` is optional:
// if given, it also says whether that plane can fly the route.
function showDemand(box, fromId, toId, plane) {
  box.innerHTML = "";
  if (!fromId || !toId) {
    box.textContent = "Choose both airports to see the demand.";
    return;
  }
  if (fromId === toId) {
    box.textContent = "Pick two different airports.";
    return;
  }

  const s = demandSummary(fromId, toId);
  const line = (text, className) => {
    const p = document.createElement("p");
    if (className) p.className = className;
    p.textContent = text;
    box.appendChild(p);
  };

  line(`${airportLabel(s.from)} (size ${s.from.size}) ⇄ ${airportLabel(s.to)} (size ${s.to.size})`);
  line(`${s.route.distanceKm.toLocaleString()} km · ticket price $${s.route.ticketPrice}` +
       (s.existing ? " (your route)" : " (base price)"));

  if (s.now < 1) {
    line("Demand: almost no passengers (less than 1 a day each way).", "demand-total demand-none");
  } else {
    line(`Demand: ${formatDemand(s.now)} passengers per day each way`, "demand-total");
  }

  // One row per cabin class
  const table = document.createElement("table");
  table.className = "demand-table";
  table.innerHTML = "<tr><th>Class</th><th>Passengers / day</th><th>Ticket</th></tr>";
  s.perClass.forEach(c => {
    const row = document.createElement("tr");
    [c.name, formatDemand(c.pax), `$${c.price.toLocaleString()}`].forEach(text => {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.appendChild(cell);
    });
    table.appendChild(row);
  });
  box.appendChild(table);

  // What changes the number
  const notes = [];
  if (s.hubFactor > 1) notes.push(`includes +${Math.round((s.hubFactor - 1) * 100)}% from your bases/hubs`);
  if (s.route.ticketPrice !== s.route.basePrice) {
    notes.push(`${formatDemand(s.base * s.hubFactor)} at the base price of $${s.route.basePrice}`);
  }
  if (notes.length > 0) line(`(${notes.join(", ")})`, "hint");

  if (plane) {
    const reason = whyCannotFly(plane, s.route);
    if (reason) line(`⚠️ ${reason}`, "demand-warning");
    else line(`✅ ${plane.name} can fly this route.`, "demand-ok");
  }
}

// ---------- The Demand Checker page ----------
function setCheckerAirport(inputId, airport) {
  setNewRouteAirport(inputId, airport);
  // Hubs or ticket prices may have changed since last time
  document.querySelector('.icon-btn[data-panel="demand"]').addEventListener("click", renderDemandChecker);
  renderDemandChecker();
}

function renderDemandChecker() {
  showDemand(document.getElementById("dc-result"),
             document.getElementById("dc-from").dataset.airportId,
             document.getElementById("dc-to").dataset.airportId);
}

function buildDemandChecker() {
  [["dc-from", "From"], ["dc-to", "To"]].forEach(([id, label]) => {
    document.getElementById(id).addEventListener("click", () => {
      openPicker(airport => setCheckerAirport(id, airport), label);
    });
  });
  renderDemandChecker();
}

// ---------- The preview in the New Route dialog ----------
function renderNewRouteDemand() {
  showDemand(document.getElementById("nr-demand"),
             document.getElementById("nr-from").dataset.airportId,
             document.getElementById("nr-to").dataset.airportId,
             planeById(document.getElementById("nr-plane").value));
}
