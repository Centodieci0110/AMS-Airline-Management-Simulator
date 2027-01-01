// ---------- Fuel panel: today's price, a price chart and your own fuel use ----------
const fuelView = { days: 90, unit: "kg", key: "", points: [], geom: null };

function fuelUnitFactor() { return fuelView.unit === "l" ? CONFIG.fuelDensityKgPerLiter : 1; }
function fuelUnitLabel() { return fuelView.unit === "l" ? "liter" : "kg"; }
function formatFuelPrice(pricePerKg) { return `$${(pricePerKg * fuelUnitFactor()).toFixed(3)}`; }
function formatFuelDate(day, withYear) {
  return new Date(fuelDayStartMs(day)).toLocaleDateString("en-GB",
    withYear ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });
}
function formatPct(value) {
  const arrow = value > 0.005 ? "▲" : value < -0.005 ? "▼" : "▬";
  return `${arrow} ${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}
function pctClass(value) { return value > 0.005 ? "fuel-up" : value < -0.005 ? "fuel-down" : ""; }

// "Nice" round numbers for the price axis, like 1.40, 1.45, 1.50
function niceTicks(min, max, count) {
  const raw = (max - min) / count || 0.01;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(v);
  return { ticks, step };
}

function setupFuelPanel() {
  const pick = (groupId, attr, apply) => {
    document.getElementById(groupId).addEventListener("click", event => {
      const btn = event.target.closest("button");
      if (!btn) return;
      document.querySelectorAll(`#${groupId} button`).forEach(b => b.classList.toggle("active", b === btn));
      apply(btn.dataset[attr]);
      fuelView.key = "";
      renderFuelPanel();
    });
  };
  pick("fuel-range", "days", v => { fuelView.days = Number(v); });
  pick("fuel-unit", "unit", v => { fuelView.unit = v; });

  const svg = document.getElementById("fuel-chart");
  svg.addEventListener("pointermove", showFuelTip);
  svg.addEventListener("pointerdown", showFuelTip);
  svg.addEventListener("pointerleave", hideFuelTip);
  window.addEventListener("resize", () => { fuelView.key = ""; renderFuelPanel(); });
}

function drawFuelChart(points) {
  const svg = document.getElementById("fuel-chart");
  const W = Math.max(280, Math.round(svg.clientWidth || 600));
  const H = 240;
  const pad = { left: 52, right: 14, top: 14, bottom: 28 };
  const f = fuelUnitFactor();
  const values = points.map(pt => pt.p * f);
  const normal = CONFIG.fuelBasePricePerKg * f;

  let lo = Math.min(...values), hi = Math.max(...values);
  const margin = (hi - lo) * 0.12 || hi * 0.02;
  lo -= margin; hi += margin;
  const { ticks } = niceTicks(lo, hi, 4);

  const x = i => pad.left + (points.length === 1 ? 0 : (i / (points.length - 1)) * (W - pad.left - pad.right));
  const y = v => pad.top + (1 - (v - lo) / (hi - lo)) * (H - pad.top - pad.bottom);
  const bottom = H - pad.bottom;
  const decimals = ticks.length > 1 && ticks[1] - ticks[0] < 0.01 ? 3 : 2;

  let out = "";
  // Price grid lines and labels
  for (const t of ticks) {
    out += `<line class="fc-grid" x1="${pad.left}" x2="${W - pad.right}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/>`;
    out += `<text class="fc-label" x="${pad.left - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">$${t.toFixed(decimals)}</text>`;
  }
  // Date labels: about 5, spread evenly
  const labelCount = Math.min(5, points.length);
  for (let k = 0; k < labelCount; k++) {
    const i = Math.round((k / (labelCount - 1 || 1)) * (points.length - 1));
    const anchor = k === 0 ? "start" : k === labelCount - 1 ? "end" : "middle";
    out += `<line class="fc-tick" x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${bottom}" y2="${bottom + 4}"/>`;
    out += `<text class="fc-label" x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${formatFuelDate(points[i].d, fuelView.days > 90)}</text>`;
  }
  out += `<line class="fc-axis" x1="${pad.left}" x2="${W - pad.right}" y1="${bottom}" y2="${bottom}"/>`;

  // The normal price, as a dashed line (only if it is inside the view)
  if (normal > lo && normal < hi) {
    out += `<line class="fc-normal" x1="${pad.left}" x2="${W - pad.right}" y1="${y(normal).toFixed(1)}" y2="${y(normal).toFixed(1)}"/>`;
    out += `<text class="fc-label fc-normal-label" x="${pad.left + 4}" y="${(y(normal) - 4).toFixed(1)}">normal</text>`;
  }

  // The price line with a soft area under it
  const line = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  out += `<polygon class="fc-area" points="${x(0).toFixed(1)},${bottom} ${line} ${x(values.length - 1).toFixed(1)},${bottom}"/>`;
  out += `<polyline class="fc-line" points="${line}"/>`;
  const last = values.length - 1;
  out += `<circle class="fc-dot" cx="${x(last).toFixed(1)}" cy="${y(values[last]).toFixed(1)}" r="4"/>`;

  // Hover layer
  out += `<line id="fc-cross" class="fc-cross" y1="${pad.top}" y2="${bottom}" visibility="hidden"/>`;
  out += `<circle id="fc-hover" class="fc-dot" r="5" visibility="hidden"/>`;

  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = out;
  fuelView.geom = { x, y, W, pad, values };
}

function showFuelTip(event) {
  const g = fuelView.geom;
  if (!g) return;
  const svg = document.getElementById("fuel-chart");
  const rect = svg.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / rect.width) * g.W;
  const n = fuelView.points.length;
  const span = g.W - g.pad.left - g.pad.right;
  const i = Math.max(0, Math.min(n - 1, Math.round(((px - g.pad.left) / span) * (n - 1))));
  const pt = fuelView.points[i];
  const cx = g.x(i), cy = g.y(g.values[i]);

  const cross = document.getElementById("fc-cross");
  cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
  const dot = document.getElementById("fc-hover");
  dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); dot.setAttribute("visibility", "visible");

  const prev = i > 0 ? fuelView.points[i - 1].p : pt.p;
  const change = ((pt.p - prev) / prev) * 100;
  const tip = document.getElementById("fuel-tip");
  tip.innerHTML = `<div>${formatFuelDate(pt.d, true)}</div>
    <strong>${formatFuelPrice(pt.p)} / ${fuelUnitLabel()}</strong>
    <div class="${pctClass(change)}">${formatPct(change)} that day</div>`;
  tip.hidden = false;
  const left = (cx / g.W) * rect.width;
  const tipW = tip.offsetWidth;
  tip.style.left = `${Math.min(rect.width - tipW, Math.max(0, left - tipW / 2))}px`;
  tip.style.top = `${Math.max(0, (cy / 240) * rect.height - tip.offsetHeight - 12)}px`;
}

function hideFuelTip() {
  document.getElementById("fuel-tip").hidden = true;
  const cross = document.getElementById("fc-cross");
  const dot = document.getElementById("fc-hover");
  if (cross) cross.setAttribute("visibility", "hidden");
  if (dot) dot.setAttribute("visibility", "hidden");
}

function fuelTile(label, value, extraClass) {
  return `<div class="fuel-tile"><span>${label}</span><strong class="${extraClass || ""}">${value}</strong></div>`;
}

function renderFuelPanel() {
  if (openPanel !== "fuel") return;   // showPanel draws it when it is opened
  ensureFuelHistory();
  const fuel = state.fuel;
  const h = fuel.history;
  const today = fuelDayOf(state.clockMs);
  const unit = fuelUnitLabel();

  const nextMs = fuelDayStartMs(today + 1) - state.clockMs;
  const hrs = Math.floor(nextMs / 3600000), mins = Math.floor((nextMs % 3600000) / 60000);
  document.getElementById("fuel-next").textContent =
    `Next price change in ${hrs} h ${mins} min. All-time fuel cost: $${state.finance.fuel.toLocaleString()}.`;

  // Nothing changes between price updates, so only redraw when something did
  // (a new day, a new range or unit, a resize, or a new flight landing)
  const spendKey = JSON.stringify(fuel.daily[today] || 0);
  const key = [h[h.length - 1].d, fuel.price, fuelView.days, fuelView.unit, spendKey].join("|");
  if (key === fuelView.key) return;
  fuelView.key = key;

  // Today's price
  const prev = h.length > 1 ? h[h.length - 2].p : fuel.price;
  const dayChange = ((fuel.price - prev) / prev) * 100;
  document.getElementById("fuel-price").textContent = `${formatFuelPrice(fuel.price)} / ${unit}`;
  document.getElementById("fuel-price-alt").textContent = fuelView.unit === "l"
    ? `$${fuel.price.toFixed(3)} / kg`
    : `$${(fuel.price * CONFIG.fuelDensityKgPerLiter).toFixed(3)} / liter`;
  const changeEl = document.getElementById("fuel-change");
  changeEl.textContent = `${formatPct(dayChange)} since yesterday`;
  changeEl.className = `fuel-change ${pctClass(dayChange)}`;

  // The chart and the numbers for the chosen period
  const points = h.slice(-fuelView.days);
  fuelView.points = points;
  drawFuelChart(points);

  const prices = points.map(pt => pt.p);
  const low = Math.min(...prices), high = Math.max(...prices);
  const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
  const periodChange = ((fuel.price - prices[0]) / prices[0]) * 100;
  const vsNormal = ((fuel.price - CONFIG.fuelBasePricePerKg) / CONFIG.fuelBasePricePerKg) * 100;
  const label = fuelView.days === 365 ? "1 year" : `${fuelView.days} days`;
  document.getElementById("fuel-stats").innerHTML =
    fuelTile(`Change, ${label}`, formatPct(periodChange), pctClass(periodChange)) +
    fuelTile(`Average, ${label}`, formatFuelPrice(avg)) +
    fuelTile("vs normal price", formatPct(vsNormal), pctClass(vsNormal)) +
    fuelTile(`Lowest, ${label}`, formatFuelPrice(low)) +
    fuelTile(`Highest, ${label}`, formatFuelPrice(high)) +
    fuelTile("Normal price", formatFuelPrice(CONFIG.fuelBasePricePerKg));

  // Your own fuel use
  const sumDays = days => {
    let kg = 0, cost = 0;
    for (const [d, [k, c]] of Object.entries(fuel.daily)) {
      if (Number(d) > today - days) { kg += k; cost += c; }
    }
    return { kg, cost };
  };
  const day = sumDays(1), week = sumDays(7), month = sumDays(30);
  const amount = kg => fuelView.unit === "l"
    ? `${Math.round(kgToLiters(kg)).toLocaleString()} L`
    : `${Math.round(kg).toLocaleString()} kg`;
  const paid = month.kg > 0 ? formatFuelPrice(month.cost / month.kg) : "–";
  document.getElementById("fuel-use").innerHTML =
    fuelTile("Used today", amount(day.kg)) +
    fuelTile("Used, 7 days", amount(week.kg)) +
    fuelTile("Used, 30 days", amount(month.kg)) +
    fuelTile("Cost today", `$${Math.round(day.cost).toLocaleString()}`) +
    fuelTile("Cost, 30 days", `$${Math.round(month.cost).toLocaleString()}`) +
    fuelTile(`Avg. paid / ${unit}, 30 d`, paid);

}

function renderFinancePanel() {
  const f = state.finance;
  const operating = f.income - f.fuel - f.fees - f.checks - f.repairs - f.hubs - f.leaseRent - f.interest - f.leaseFees - (f.compensation || 0) - (f.bankInterest || 0) -
                    (f.wages || 0) - (f.staffCosts || 0) - (f.crewTravel || 0);

  setHtmlIfChanged(document.getElementById("finance-summary"), `
    <span>Money</span><span>${formatBalance(state.money)}</span>
    <span>Ticket revenue</span><span>$${f.income.toLocaleString()}</span>
    <span>Landing fees</span><span>-$${f.fees.toLocaleString()}</span>
    <span>Fuel used</span><span>-$${f.fuel.toLocaleString()}</span>
    <span>Maintenance checks</span><span>-$${f.checks.toLocaleString()}</span>
    <span>Repairs</span><span>-$${f.repairs.toLocaleString()}</span>
    <span>Hub costs</span><span>-$${f.hubs.toLocaleString()}</span>
    <span>Wages</span><span>-$${(f.wages || 0).toLocaleString()}</span>
    <span>Hiring, training and severance</span><span>-$${(f.staffCosts || 0).toLocaleString()}</span>
    <span>Crew hotels and travel</span><span>-$${(f.crewTravel || 0).toLocaleString()}</span>
    <span>Lease rent</span><span>-$${f.leaseRent.toLocaleString()}</span>
    <span>Loan interest</span><span>-$${f.interest.toLocaleString()}</span>
    <span>Lease and loan fees</span><span>-$${f.leaseFees.toLocaleString()}</span>
    <span>Overdraft and credit line interest</span><span>-$${(f.bankInterest || 0).toLocaleString()}</span>
    <span>Delay compensation</span><span>-$${(f.compensation || 0).toLocaleString()}</span>
    <span>Operating profit</span><span class="${operating < 0 ? "row-bad" : "row-good"}">${formatMoney(operating)}</span>`);

  renderCreditPanel();
  renderBankPanel();
  renderContractsPanel();

  const rows = Object.entries(f.byRoute)
    .map(([id, stats]) => ({ route: state.routes.find(r => r.id === id), stats }))
    .filter(row => row.route)
    .sort((x, y) => (y.stats.income - y.stats.costs) - (x.stats.income - x.stats.costs));

  setHtmlIfChanged(document.getElementById("finance-routes"), rows.length === 0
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
      }).join(""));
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