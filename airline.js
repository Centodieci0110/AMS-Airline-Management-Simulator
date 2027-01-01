// ---------- The Airline page: a quick overview of your airline ----------
// airlineProfile() collects everything into one plain object, and renderAirlinePage()
// only draws that object. Later, when other players' airlines can be looked at, their
// profile can be loaded from the cloud and drawn with the same function.

const AIRLINE_NAME_MAX = 40;

// Old saves have no airline name or start date: fill them in
function loadAirlineProfile(saved) {
  const a = saved.airline || {};
  state.airline.name = typeof a.name === "string" ? a.name.slice(0, AIRLINE_NAME_MAX) : "";
  if (Number.isFinite(a.foundedMs)) {
    state.airline.foundedMs = a.foundedMs;
  } else {
    // Best guess: when the oldest aircraft joined the fleet
    const first = Math.min(...(saved.planes || []).map(p => p.deliveredAt || Infinity));
    state.airline.foundedMs = Number.isFinite(first) ? first : (saved.clockMs || Date.now());
  }

  const st = saved.stats || {};
  // Flights before this page existed are still in the finance numbers; passengers were not counted
  const pastFlights = Object.values((saved.finance && saved.finance.byRoute) || {})
    .reduce((sum, r) => sum + (r.flights || 0), 0);
  state.stats = {
    flights: Number.isFinite(st.flights) ? st.flights : pastFlights,
    ferryFlights: Number.isFinite(st.ferryFlights) ? st.ferryFlights : 0,
    passengers: Number.isFinite(st.passengers) ? st.passengers : 0,
    arrivals: Number.isFinite(st.arrivals) ? st.arrivals : 0,   // passenger flights counted for on-time (delays.js)
    onTime: Number.isFinite(st.onTime) ? st.onTime : 0,
  };
}

function airlineDisplayName() {
  return state.airline.name.trim() || "My airline";
}

// Makes text safe to put into HTML (airline names will come from other players later)
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---------- Collecting the numbers ----------
function airlineProfile() {
  const pairs = Object.values(routePairsOnMap());
  const destinations = new Set();
  pairs.forEach(([a, b]) => { destinations.add(a); destinations.add(b); });
  const countries = new Set([...destinations].map(id => AIRPORT_BY_ID[id] && AIRPORT_BY_ID[id].country).filter(Boolean));

  // Bases and hubs, the oldest first. The first one is the home base.
  const bases = Object.entries(state.hubs).map(([id, entry]) => {
    const routes = pairs.filter(([a, b]) => a === id || b === id).length;
    const aircraft = state.planes.filter(p => p.locationId === id && p.status === "idle").length;
    return { id, level: entry.level, routes, aircraft };
  });

  // Fleet, grouped by model
  const byModel = {};
  let ageSum = 0, leased = 0, financed = 0;
  state.planes.forEach(plane => {
    byModel[plane.modelName] = (byModel[plane.modelName] || 0) + 1;
    ageSum += planeAgeYears(plane);
    const contract = plane.contractId ? state.contracts.find(c => c.id === plane.contractId) : null;
    if (contract && contract.type === "lease") leased += 1;
    else if (contract && contract.type === "loan") financed += 1;
  });
  const models = Object.entries(byModel)
    .map(([name, count]) => ({ name, count }))
    .sort((x, y) => x.name.localeCompare(y.name, "en", { numeric: true }));   // A to Z

  const f = state.finance;
  const costs = f.fuel + f.fees + f.checks + f.repairs + f.hubs + f.leaseRent + f.interest + f.leaseFees + (f.compensation || 0) +
                (f.bankInterest || 0) + (f.wages || 0) + (f.staffCosts || 0) + (f.crewTravel || 0);

  return {
    name: airlineDisplayName(),
    foundedMs: state.airline.foundedMs,
    homeBaseId: bases.length > 0 ? bases[0].id : null,
    bases,
    fleet: {
      total: state.planes.length,
      onOrder: state.orders.length,
      flying: state.planes.filter(p => p.status === "flying").length,
      averageAge: state.planes.length ? ageSum / state.planes.length : 0,
      owned: state.planes.length - leased - financed,
      leased,
      financed,
      models,
    },
    network: {
      routes: pairs.length,
      destinations: destinations.size,
      countries: countries.size,
    },
    traffic: { ...state.stats },
    awareness: awarenessSummary(),
    punctuality: { month: punctualitySummary(30), week: punctualitySummary(7),
                   allTime: { flights: state.stats.arrivals || 0, onTime: state.stats.onTime || 0 } },
    results: { revenue: f.income, costs, profit: f.income - costs },
    employees: staffCount(),
    // Coming in later updates
    subsidiaries: null,
    isPublic: false,
  };
}

// How well known the airline is: airline-wide and at its best-known airports
function awarenessSummary() {
  const list = Object.keys(state.awareness || {})
    .map(id => ({ id, value: airportAwareness(id) }))
    .sort((x, y) => y.value - x.value);
  return {
    brand: brandAwareness() * DEMAND_SETTINGS.brandShare,
    wellKnown: list.filter(x => x.value >= 0.5).length,
    top: list.slice(0, 5),
  };
}

// "87% (104 of 120 flights)" rows for the last 7 days, 30 days and all time
function punctualityRows(p) {
  const pct = (onTime, flights) => flights ? `${Math.round(onTime / flights * 100)}% (${onTime.toLocaleString()} of ${flights.toLocaleString()} flights)` : "–";
  return `<span>Last 7 days</span><span>${pct(p.week.onTime, p.week.flights)}</span>` +
         `<span>Last 30 days</span><span>${pct(p.month.onTime, p.month.flights)}</span>` +
         `<span>Average delay, last 30 days</span><span>${p.month.flights ? Math.round(p.month.averageLate) + " min" : "–"}</span>` +
         `<span>All time</span><span>${pct(p.allTime.onTime, p.allTime.flights)}</span>`;
}

// ---------- Drawing ----------
function airlineTile(value, label) {
  return `<div class="al-tile"><strong>${value}</strong><span>${label}</span></div>`;
}

function airportShortName(id) {
  const a = AIRPORT_BY_ID[id];
  return a ? `${a.city} (${a.iata || a.id})` : id;
}

function airlineAirportLine(id) {
  const a = AIRPORT_BY_ID[id];
  return a ? `${escapeHtml(a.name || a.city)} · ${countryName(a.country)}` : "";
}

function airlinePageHtml(p) {
  const n = (x) => Math.round(x).toLocaleString();
  const founded = new Date(p.foundedMs).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const hubCount = p.bases.filter(b => b.level === "hub").length;
  const baseCount = p.bases.length - hubCount;

  const home = p.homeBaseId
    ? `<div class="al-card al-home">
         <span class="al-kicker">Home base</span>
         <strong>${escapeHtml(airportShortName(p.homeBaseId))}</strong>
         <span class="hint">${airlineAirportLine(p.homeBaseId)}</span>
       </div>`
    : "";

  const baseRows = p.bases.map(b => `
    <div class="al-row">
      <span><strong>${escapeHtml(airportShortName(b.id))}</strong> <span class="al-badge al-${b.level}">${b.level === "hub" ? "Hub" : "Base"}</span></span>
      <span>${b.routes} route${b.routes === 1 ? "" : "s"} · ${b.aircraft} parked</span>
    </div>`).join("");

  const modelRows = p.fleet.models.length === 0
    ? `<p class="hint">No aircraft yet.</p>`
    : p.fleet.models.map(m => `<div class="al-row"><span>${escapeHtml(m.name)}</span><strong>${m.count}</strong></div>`).join("");

  const r = p.results;
  const margin = r.revenue > 0 ? ` (${((r.profit / r.revenue) * 100).toFixed(1)}% margin)` : "";

  return `
    <p class="center al-founded">Founded ${founded}</p>
    ${home}

    <div class="al-tiles">
      ${airlineTile(p.fleet.total, "Aircraft")}
      ${airlineTile(p.network.routes, "Routes")}
      ${airlineTile(p.network.destinations, "Destinations")}
      ${airlineTile(p.network.countries, "Countries")}
      ${airlineTile(p.bases.length, hubCount ? `Bases and hubs` : "Bases")}
      ${airlineTile(n(p.employees), "Employees")}
    </div>

    <h3>Bases and hubs</h3>
    <p class="hint">${baseCount} base${baseCount === 1 ? "" : "s"} and ${hubCount} hub${hubCount === 1 ? "" : "s"}</p>
    ${baseRows}

    <h3>Fleet</h3>
    <div class="specs">
      <span>In the fleet</span><span>${p.fleet.total}</span>
      <span>Flying right now</span><span>${p.fleet.flying}</span>
      <span>On order</span><span>${p.fleet.onOrder}</span>
      <span>Average age</span><span>${p.fleet.total ? p.fleet.averageAge.toFixed(1) + " years" : "–"}</span>
      <span>Owned / with a loan / leased</span><span>${p.fleet.owned} / ${p.fleet.financed} / ${p.fleet.leased}</span>
    </div>
    ${modelRows}

    <h3>Traffic</h3>
    <div class="specs">
      <span>Passengers carried</span><span>${n(p.traffic.passengers)}</span>
      <span>Passenger flights</span><span>${n(p.traffic.flights)}</span>
      <span>Ferry flights</span><span>${n(p.traffic.ferryFlights)}</span>
    </div>

    <h3>On time</h3>
    <div class="specs">
      ${punctualityRows(p.punctuality)}
    </div>
    <p class="hint">A flight is on time if it lands no more than ${DELAY_SETTINGS.onTimeMinutes} minutes after its scheduled time. Flights that land 3 hours late or more pay passengers compensation.</p>

    <h3>How well known you are</h3>
    <div class="specs">
      <span>Everywhere (from passengers carried)</span><span>${Math.round(p.awareness.brand * 100)}%</span>
      <span>Airports where most people know you</span><span>${n(p.awareness.wellKnown)}</span>
      ${p.awareness.top.map(x => `<span>${escapeHtml(airportShortName(x.id))}</span><span>${Math.round(x.value * 100)}%</span>`).join("")}
    </div>
    <p class="hint">Every flight makes you better known at both ends, and people slowly forget airlines they don't see. Better known = more passengers.</p>

    <h3>Financial results (all time)</h3>
    <div class="specs">
      <span>Revenue</span><span>${money(r.revenue)}</span>
      <span>Operating costs</span><span>${money(r.costs)}</span>
      <span>Operating profit</span><span class="${r.profit < 0 ? "row-bad" : "row-good"}">${formatMoney(Math.round(r.profit))}${margin}</span>
    </div>
    <p class="hint">Only you can see this for now. Later, public airlines will show their results to other players.</p>

    <h3>Coming later</h3>
    <div class="al-soon">
      <div class="al-row"><span>Subsidiaries</span><span class="hint">None yet</span></div>
      <div class="al-row"><span>Public profile</span><span class="hint">Private</span></div>
    </div>`;
}

let airlinePageHtmlLast = "";

function renderAirlinePage() {
  document.getElementById("airline-title").textContent = airlineDisplayName();
  const html = airlinePageHtml(airlineProfile());
  if (html === airlinePageHtmlLast) return;   // only redraw after a change
  airlinePageHtmlLast = html;
  document.getElementById("airline-overview").innerHTML = html;
}

function buildAirlinePage() {
  const input = document.getElementById("airline-name");
  input.maxLength = AIRLINE_NAME_MAX;
  input.value = state.airline.name;
  input.addEventListener("input", () => {
    state.airline.name = input.value.slice(0, AIRLINE_NAME_MAX);
    document.getElementById("airline-title").textContent = airlineDisplayName();
  });
  input.addEventListener("change", () => {
    state.airline.name = input.value.trim().slice(0, AIRLINE_NAME_MAX);
    input.value = state.airline.name;
    saveGame();
  });
}
