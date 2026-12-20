function drawFuelChart(history) {
  const svg = document.getElementById("fuel-chart");
  const min = Math.min(...history);
  const max = Math.max(...history);
  const range = max - min || 1;
  const points = history.map((value, i) => {
    const x = history.length === 1 ? 0 : (i / (history.length - 1)) * 300;
    const y = 70 - ((value - min) / range) * 60;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  svg.innerHTML =
    `<polyline points="${points}" fill="none" stroke="#2b7de9" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
}

function renderFuelPanel() {
  const fuel = state.fuel;

  document.getElementById("fuel-price").textContent =
    `$${fuel.price.toFixed(3)} per kg · $${(fuel.price * CONFIG.fuelDensityKgPerLiter).toFixed(3)} per liter`;

  const h = fuel.history;
  const previous = h.length > 1 ? h[h.length - 2] : fuel.price;
  const change = ((fuel.price - previous) / previous) * 100;
  const arrow = change > 0 ? "▲" : change < 0 ? "▼" : "▬";
  document.getElementById("fuel-trend").textContent =
    `${arrow} ${change.toFixed(1)}% since the last change · low $${Math.min(...h).toFixed(3)}, ` +
    `high $${Math.max(...h).toFixed(3)} (last ${h.length} days)`;
  drawFuelChart(h);
}

function renderFinancePanel() {
  const f = state.finance;
  const operating = f.income - f.fuel - f.fees - f.checks - f.repairs - f.hubs - f.leaseRent - f.interest - f.leaseFees;

  document.getElementById("finance-summary").innerHTML = `
    <span>Money</span><span>${formatBalance(state.money)}</span>
    <span>Ticket revenue</span><span>$${f.income.toLocaleString()}</span>
    <span>Landing fees</span><span>-$${f.fees.toLocaleString()}</span>
    <span>Fuel used</span><span>-$${f.fuel.toLocaleString()}</span>
    <span>Maintenance checks</span><span>-$${f.checks.toLocaleString()}</span>
    <span>Repairs</span><span>-$${f.repairs.toLocaleString()}</span>
    <span>Hub costs</span><span>-$${f.hubs.toLocaleString()}</span>
    <span>Lease rent</span><span>-$${f.leaseRent.toLocaleString()}</span>
    <span>Loan interest</span><span>-$${f.interest.toLocaleString()}</span>
    <span>Lease and loan fees</span><span>-$${f.leaseFees.toLocaleString()}</span>
    <span>Operating profit</span><span class="${operating < 0 ? "row-bad" : "row-good"}">${formatMoney(operating)}</span>`;

  renderContractsPanel();

  const rows = Object.entries(f.byRoute)
    .map(([id, stats]) => ({ route: state.routes.find(r => r.id === id), stats }))
    .filter(row => row.route)
    .sort((x, y) => (y.stats.income - y.stats.costs) - (x.stats.income - x.stats.costs));

  document.getElementById("finance-routes").innerHTML = rows.length === 0
    ? "<p>No flights completed yet.</p>"
    : rows.map(({ route, stats }) => {
        const profit = stats.income - stats.costs;
        return `<div class="finance-route">
          <strong>${route.a} ⇄ ${route.b}</strong><br>
          ${stats.flights} flights · revenue $${stats.income.toLocaleString()} ·
          costs $${stats.costs.toLocaleString()} ·
          <span class="${profit < 0 ? "row-bad" : "row-good"}">${formatMoney(profit)}</span>
          (${formatMoney(Math.round(profit / stats.flights))} per flight)
        </div>`;
      }).join("");
}

// ---------- Settings panel ----------
const PLANE_SIZE_NAMES = ["Very small", "Small", "Medium", "Large", "Very large"];

function currentPlaneSizePx() {
  return MAP_STYLE.planeSizesPx[state.settings.planeSize] ?? MAP_STYLE.planeSizesPx[2];
}

function buildSettings() {
  const darkToggle = document.getElementById("dark-mode");
  darkToggle.checked = state.settings.theme !== "light";
  darkToggle.addEventListener("change", () => {
    state.settings.theme = darkToggle.checked ? "dark" : "light";
    applyTheme();
  });
  applyTheme();

  const slider = document.getElementById("plane-size");
  const label = document.getElementById("plane-size-label");
  slider.value = state.settings.planeSize;
  label.textContent = PLANE_SIZE_NAMES[state.settings.planeSize];

  slider.addEventListener("input", () => {
    state.settings.planeSize = Number(slider.value);
    label.textContent = PLANE_SIZE_NAMES[state.settings.planeSize];
    applyPlaneSize();
  });
}

// Switches the page and the map between dark and light
function applyTheme() {
  document.body.classList.toggle("dark", state.settings.theme !== "light");
}

// The Reset button asks "Are you sure?" on the first click
function buildResetButton() {
  const button = document.getElementById("reset");
  let armed = false;
  let timer = null;

  function disarm() {
    armed = false;
    clearTimeout(timer);
    button.textContent = "Reset game";
    button.classList.remove("danger");
  }

  button.addEventListener("click", () => {
    if (armed) {
      resetGame();
      return;
    }
    armed = true;
    button.textContent = "Are you sure? Click again to delete your save";
    button.classList.add("danger");
    timer = setTimeout(disarm, CONFIG.resetConfirmMs);
  });
}