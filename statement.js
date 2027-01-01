// ---------- Income statement ----------
// state.finance holds running totals since the airline started (ticket revenue, fuel,
// wages...). Once a game day this file saves a snapshot of those totals. What you earned
// or spent in any period is then: the totals now minus the snapshot at the period's start.
// Periods follow your own calendar (local time): today, this week (from Monday), this
// month, this year, and the ones before them.
//
// Every money change goes through changeMoney (state.js). Running costs and revenue are
// counted in their own state.finance lines; purchases, sales, deposits and loans are
// counted with book() below. Anything not counted anywhere shows up as "Other", so the
// statement always adds up to exactly how much your money changed.

// Adds to a state.finance line (for money that is not a running cost)
function book(key, amount) {
  state.finance[key] = (state.finance[key] || 0) + amount;
}

// The lines of the statement. sign: +1 money in, -1 money out.
const STATEMENT_LINES = {
  revenue: [
    { key: "income", label: "Ticket revenue", sign: 1 },
  ],
  operating: [
    { key: "fuel", label: "Fuel", sign: -1 },
    { key: "hedging", label: "Fuel hedging result", sign: -1 },
    { key: "fees", label: "Landing fees", sign: -1 },
    { key: "checks", label: "Maintenance checks and refits", sign: -1 },
    { key: "repairs", label: "Repairs", sign: -1 },
    { key: "wages", label: "Wages", sign: -1 },
    { key: "staffCosts", label: "Hiring, training and severance", sign: -1 },
    { key: "crewTravel", label: "Crew hotels and travel", sign: -1 },
    { key: "hubs", label: "Hub running costs", sign: -1 },
    { key: "compensation", label: "Delay compensation", sign: -1 },
    { key: "leaseRent", label: "Lease rent", sign: -1 },
  ],
  financing: [
    { key: "interest", label: "Loan interest", sign: -1 },
    { key: "bankInterest", label: "Overdraft and credit line interest", sign: -1 },
    { key: "leaseFees", label: "Lease and loan fees and losses", sign: -1 },
  ],
  // Not costs, but money in or out: buying and selling things, borrowing and paying back
  capital: [
    { key: "aircraftBought", label: "Aircraft bought (and down payments)", sign: -1 },
    { key: "aircraftSold", label: "Aircraft sold", sign: 1 },
    { key: "deposits", label: "Lease deposits paid (minus returned)", sign: -1 },
    { key: "hubInvest", label: "Hubs opened, upgraded or closed", sign: -1 },
    { key: "loanPrincipal", label: "Loans paid back", sign: -1 },
    { key: "creditLine", label: "Credit line borrowed (minus repaid)", sign: 1 },
  ],
};

const STATEMENT_KEYS = [].concat(...Object.values(STATEMENT_LINES)).map(line => line.key).concat(["ledgerNet"]);

// Everything that is a cost (for the operating profit elsewhere in the game)
function totalCosts(f) {
  return STATEMENT_LINES.operating.concat(STATEMENT_LINES.financing)
    .reduce((sum, line) => sum + (f[line.key] || 0), 0);
}

function currentTotals() {
  const f = state.finance;
  const totals = {};
  STATEMENT_KEYS.forEach(key => { totals[key] = key === "ledgerNet" ? state.ledger.net : (f[key] || 0); });
  return totals;
}

// ---------- Calendar (the player's own time zone) ----------
function pad2(n) { return String(n).padStart(2, "0"); }
function dayKey(date) { return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d; }
function addDays(date, n) { const d = new Date(date); d.setDate(d.getDate() + n); return d; }
function startOfWeek(ms) { const d = startOfDay(ms); return addDays(d, -((d.getDay() + 6) % 7)); }   // Monday
function startOfMonth(ms) { const d = startOfDay(ms); d.setDate(1); return d; }
function startOfYear(ms) { const d = startOfMonth(ms); d.setMonth(0); return d; }

// ---------- Snapshots ----------
// state.statement = { keys: [...], days: { "2027-01-05": [values in keys order] }, firstDay: "2027-01-01" }
// Days are kept for STATEMENT_KEEP_DAYS; after that only the first day of each month
// and of each week is kept, so the save stays small.
const STATEMENT_KEEP_DAYS = 62;

function statementState() {
  if (!state.statement || !state.statement.days) state.statement = { keys: STATEMENT_KEYS.slice(), days: {}, firstDay: null };
  const s = state.statement;
  // New lines added to the game: old snapshots get 0 for them
  if (s.keys.join() !== STATEMENT_KEYS.join()) {
    Object.keys(s.days).forEach(day => {
      const old = {};
      s.keys.forEach((key, i) => { old[key] = s.days[day][i]; });
      s.days[day] = STATEMENT_KEYS.map(key => old[key] || 0);
    });
    s.keys = STATEMENT_KEYS.slice();
  }
  return s;
}

// Called every game step. On the first step of a new day it saves the totals as they
// were when the day began.
function updateStatement() {
  const s = statementState();
  const key = dayKey(new Date(state.clockMs));
  if (s.days[key]) return;
  const totals = currentTotals();
  s.days[key] = STATEMENT_KEYS.map(k => Math.round(totals[k]));
  if (!s.firstDay || key < s.firstDay) s.firstDay = key;

  // Thin out old days: keep recent days, and the first day of every week and month
  const cutoff = dayKey(addDays(startOfDay(state.clockMs), -STATEMENT_KEEP_DAYS));
  Object.keys(s.days).forEach(day => {
    if (day >= cutoff || day === s.firstDay) return;
    const d = new Date(day + "T00:00:00");
    if (d.getDate() === 1 || d.getDay() === 1) return;
    delete s.days[day];
  });
}

// The totals at the start of this calendar day, or null if there is no snapshot for it
function totalsAt(date) {
  const s = statementState();
  const key = dayKey(date);
  const row = s.days[key];
  if (row) {
    const totals = {};
    STATEMENT_KEYS.forEach((k, i) => { totals[k] = row[i]; });
    return totals;
  }
  // Before the game (or this statement) started: everything since then counts
  if (s.firstDay && key < s.firstDay) return firstTotals();
  return null;
}

// The earliest snapshot
function firstTotals() {
  const s = statementState();
  return totalsAt(new Date(s.firstDay + "T00:00:00"));
}

// The statement for a period: { lines: {key: amount in the player's favour}, ... }
function periodFigures(fromDate, toDate) {
  const start = totalsAt(fromDate);
  const end = toDate ? totalsAt(toDate) : currentTotals();
  if (!start || !end) return null;
  const v = {};
  STATEMENT_KEYS.forEach(k => { v[k] = (end[k] || 0) - (start[k] || 0); });
  return v;
}

function statementPeriods() {
  const now = state.clockMs;
  const today = startOfDay(now);
  const week = startOfWeek(now);
  const month = startOfMonth(now);
  const year = startOfYear(now);
  const lastMonth = new Date(month); lastMonth.setMonth(lastMonth.getMonth() - 1);
  const s = statementState();
  return [
    { id: "today", label: "Today", from: today, to: null },
    { id: "yesterday", label: "Yesterday", from: addDays(today, -1), to: today },
    { id: "week", label: "This week", from: week, to: null },
    { id: "lastweek", label: "Last week", from: addDays(week, -7), to: week },
    { id: "month", label: "This month", from: month, to: null },
    { id: "lastmonth", label: "Last month", from: lastMonth, to: month },
    { id: "year", label: "This year", from: year, to: null },
    { id: "total", label: "All time", from: null, to: null },
  ].map(p => {
    if (p.id === "total") return Object.assign(p, { figures: currentTotals() });
    // a period that ended before the statement existed has nothing to show
    const figures = (p.to && s.firstDay && dayKey(p.to) <= s.firstDay) ? null : periodFigures(p.from, p.to);
    return Object.assign(p, { figures });
  });
}

// ---------- Finance panel ----------
let statementPeriod = "month";
let statementUI = null;

function buildStatement() {
  const box = document.getElementById("finance-statement");
  if (!box || statementUI) return;
  box.innerHTML = `
    <div class="statement-money"><span>Money</span><strong class="st-money"></strong></div>
    <div class="seg statement-tabs"></div>
    <p class="hint st-range"></p>
    <div class="statement-tiles"></div>
    <div class="specs statement-table"></div>
    <h3>Profit per day (last 30 days)</h3>
    <svg class="statement-chart" viewBox="0 0 300 90" preserveAspectRatio="none" role="img" aria-label="Profit per day"></svg>
    <div class="statement-tip hint"></div>`;
  statementUI = {
    money: box.querySelector(".st-money"),
    tabs: box.querySelector(".statement-tabs"),
    range: box.querySelector(".st-range"),
    tiles: box.querySelector(".statement-tiles"),
    table: box.querySelector(".statement-table"),
    chart: box.querySelector(".statement-chart"),
    tip: box.querySelector(".statement-tip"),
  };
  statementPeriods().forEach(p => {
    const button = document.createElement("button");
    button.textContent = p.label;
    button.dataset.period = p.id;
    button.addEventListener("click", () => { statementPeriod = p.id; renderStatement(); });
    statementUI.tabs.appendChild(button);
  });
  statementUI.chart.addEventListener("mousemove", event => showChartTip(event));
  statementUI.chart.addEventListener("mouseleave", () => { statementUI.tip.textContent = ""; });
}

function money0(amount) {
  const rounded = Math.round(amount);
  return `${rounded < 0 ? "-" : ""}$${Math.abs(rounded).toLocaleString()}`;
}

function signedRow(label, amount, cls) {
  const shown = Math.round(amount);
  const css = shown < 0 ? "row-bad" : shown > 0 ? "row-good" : "";
  return `<span${cls ? ` class="${cls}"` : ""}>${label}</span><span class="${css}">${shown > 0 ? "+" : ""}${money0(shown)}</span>`;
}

function renderStatement() {
  buildStatement();
  if (!statementUI) return;
  statementUI.money.textContent = formatBalance(state.money);
  statementUI.tabs.querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.period === statementPeriod));

  const period = statementPeriods().find(p => p.id === statementPeriod);
  const v = period.figures;
  const fmt = d => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  let rangeText = "Since your airline started";
  if (period.from) {
    const end = period.to ? addDays(period.to, -1) : new Date(state.clockMs);
    rangeText = dayKey(period.from) === dayKey(end) ? fmt(period.from) : `${fmt(period.from)} to ${fmt(end)}`;
  }
  setTextIfChanged(statementUI.range, rangeText);

  if (!v) {
    setHtmlIfChanged(statementUI.tiles, "");
    setHtmlIfChanged(statementUI.table, "<span>No figures</span><span>This period is from before the income statement started.</span>");
    drawStatementChart();
    return;
  }

  const sum = lines => lines.reduce((s, line) => s + line.sign * (v[line.key] || 0), 0);
  const revenue = sum(STATEMENT_LINES.revenue);
  const operating = sum(STATEMENT_LINES.operating);
  const financing = sum(STATEMENT_LINES.financing);
  const profit = revenue + operating + financing;
  const capital = sum(STATEMENT_LINES.capital);
  const change = v.ledgerNet || 0;
  const other = change - profit - capital;

  setHtmlIfChanged(statementUI.tiles, `
    <div class="st-tile"><span>Revenue</span><strong>${money0(revenue)}</strong></div>
    <div class="st-tile"><span>Costs</span><strong>${money0(-(operating + financing))}</strong></div>
    <div class="st-tile"><span>Profit</span><strong class="${profit < 0 ? "row-bad" : "row-good"}">${profit > 0 ? "+" : ""}${money0(profit)}</strong></div>
    <div class="st-tile"><span>Margin</span><strong>${revenue > 0 ? `${(profit / revenue * 100).toFixed(1)}%` : "–"}</strong></div>`);

  const rows = lines => lines
    .filter(line => Math.round(v[line.key] || 0) !== 0)
    .map(line => signedRow(line.label, line.sign * v[line.key])).join("");
  const none = "<span class='shop-sub'>Nothing in this period</span><span></span>";
  const html =
    `<span class="st-head">Revenue</span><span></span>` + (rows(STATEMENT_LINES.revenue) || none) +
    `<span class="st-head">Operating costs</span><span></span>` + (rows(STATEMENT_LINES.operating) || none) +
    signedRow("Operating profit", revenue + operating, "st-total") +
    `<span class="st-head">Financing costs</span><span></span>` + (rows(STATEMENT_LINES.financing) || none) +
    signedRow("Net profit", profit, "st-total") +
    `<span class="st-head">Bought, sold and borrowed</span><span></span>` + (rows(STATEMENT_LINES.capital) || none) +
    (Math.abs(other) >= 1 ? signedRow("Other", other) : "") +
    signedRow("Change in money", change, "st-total");
  setHtmlIfChanged(statementUI.table, html);
  drawStatementChart();
}

// Net profit for each of the last 30 days (needs a snapshot at the start of the day and of the next)
function dailyProfits() {
  const out = [];
  const today = startOfDay(state.clockMs);
  for (let i = 29; i >= 0; i--) {
    const from = addDays(today, -i);
    const to = i === 0 ? null : addDays(today, -i + 1);
    const s = statementState();
    const v = (s.firstDay && dayKey(from) < s.firstDay) ? null : periodFigures(from, to);
    const profit = v ? STATEMENT_LINES.revenue.concat(STATEMENT_LINES.operating, STATEMENT_LINES.financing)
      .reduce((sum, line) => sum + line.sign * (v[line.key] || 0), 0) : null;
    out.push({ date: from, profit });
  }
  return out;
}

function drawStatementChart() {
  const svg = statementUI.chart;
  const days = dailyProfits();
  const values = days.map(d => d.profit).filter(p => p !== null);
  const max = Math.max(1, ...values.map(Math.abs));
  const w = 300 / days.length;
  const mid = 45;
  const bars = days.map((d, i) => {
    if (d.profit === null) return "";
    const h = Math.abs(d.profit) / max * 42;
    const y = d.profit >= 0 ? mid - h : mid;
    return `<rect x="${(i * w + w * 0.15).toFixed(2)}" y="${y.toFixed(2)}" width="${(w * 0.7).toFixed(2)}" height="${Math.max(0.5, h).toFixed(2)}" class="${d.profit >= 0 ? "bar-good" : "bar-bad"}"></rect>`;
  }).join("");
  const html = `<line x1="0" y1="${mid}" x2="300" y2="${mid}" class="bar-axis"></line>${bars}`;
  if (svg.dataset.html !== html) { svg.innerHTML = html; svg.dataset.html = html; }
  statementUI.days = days;
}

function showChartTip(event) {
  const days = statementUI.days;
  if (!days) return;
  const rect = statementUI.chart.getBoundingClientRect();
  const i = Math.min(days.length - 1, Math.max(0, Math.floor((event.clientX - rect.left) / rect.width * days.length)));
  const d = days[i];
  statementUI.tip.textContent = `${d.date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}: ` +
    (d.profit === null ? "no figures" : `${d.profit > 0 ? "+" : ""}${money0(d.profit)} net profit`);
}
