// ---------- Fuel hedging ----------
// Airlines protect themselves against fuel price jumps with fuel swaps: a deal with a
// bank that fixes the price of part of their fuel for the next months. If the market
// price goes up, the bank pays the airline the difference; if it goes down, the airline
// pays the bank. Either way, the hedged part of the fuel costs the fixed price.
//
// In the game: choose how much of your fuel to hedge (a share of every flight's fuel)
// and for how long. The fixed price is what the market expects fuel to cost over that
// time (it drifts back toward the normal price, like the real market here does), plus a
// small bank margin. It settles on every landing, in the "Fuel hedging result" line.
// A hedge can't be cancelled: that is the point of it.

function hedgesActive() {
  if (!Array.isArray(state.hedges)) state.hedges = [];
  return state.hedges.filter(h => !h.done);
}

function hedgedShare() {
  return hedgesActive().reduce((sum, h) => sum + h.share, 0);
}

// The price the market expects on average over the next `months`
function hedgeFixedPrice(months) {
  const spot = state.fuel.price;
  const base = CONFIG.fuelBasePricePerKg;
  const days = Math.round(months * 30.44);
  let total = 0;
  for (let d = 1; d <= days; d++) {
    total += base + (spot - base) * Math.pow(1 - CONFIG.hedging.revertPerDay, d);
  }
  const expected = total / days;
  return Math.round(expected * (1 + CONFIG.hedging.bankMargin) * 10000) / 10000;
}

function hedgeProblem(share, months) {
  if (creditTerms().borrowFactor <= 0) {
    return `With a credit rating of ${creditTerms().rating}/10, no bank will sign a fuel hedge with you.`;
  }
  if (!(share > 0)) return "Choose how much of your fuel to hedge.";
  if (hedgedShare() + share > CONFIG.hedging.maxShare + 1e-9) {
    return `You can hedge at most ${Math.round(CONFIG.hedging.maxShare * 100)}% of your fuel in total ` +
           `(${Math.round(hedgedShare() * 100)}% is hedged now).`;
  }
  if (!CONFIG.hedging.months.includes(months)) return "Choose a length.";
  return "";
}

function startHedge(share, months) {
  const problem = hedgeProblem(share, months);
  if (problem) { toastError("Can't hedge", problem); return false; }
  if (!state.nextHedgeId) state.nextHedgeId = 1;
  const fixed = hedgeFixedPrice(months);
  state.hedges.push({
    id: state.nextHedgeId++,
    share: share,
    fixed: fixed,
    months: months,
    startMs: state.clockMs,
    endMs: state.clockMs + months * 30.44 * DAY_MS,
    kg: 0,        // fuel covered so far
    result: 0,    // money gained (+) or lost (-) so far
    done: false,
  });
  addLog(`Fuel hedge: ${Math.round(share * 100)}% of your fuel fixed at $${fixed.toFixed(3)}/kg for ${months} month${months === 1 ? "" : "s"}`);
  toastSuccess("Fuel hedged", `${Math.round(share * 100)}% of your fuel costs $${fixed.toFixed(3)}/kg until ` +
    `${new Date(state.hedges[state.hedges.length - 1].endMs).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.`);
  render();
  return true;
}

// Called when a flight lands, with the fuel it used and what that fuel cost at the market price
function settleFuelHedges(kg, cost) {
  if (!Array.isArray(state.hedges) || state.hedges.length === 0 || !(kg > 0)) return;
  let extra = 0;   // what the hedges add to the fuel bill (negative = money back)
  state.hedges.forEach(h => {
    if (h.done) return;
    if (state.clockMs >= h.endMs) { finishHedge(h); return; }
    const part = h.share * (kg * h.fixed - cost);
    h.kg += h.share * kg;
    h.result -= part;
    extra += part;
  });
  extra = Math.round(extra);
  if (extra !== 0) {
    changeMoney(-extra);   // forced either way: it's a contract
    state.finance.hedging = (state.finance.hedging || 0) + extra;
  }
}

function finishHedge(h) {
  h.done = true;
  h.result = Math.round(h.result);
  addLog(`Fuel hedge ended (${Math.round(h.share * 100)}% at $${h.fixed.toFixed(3)}/kg): ` +
         `${h.result >= 0 ? "saved" : "cost"} $${Math.abs(h.result).toLocaleString()} compared with the market price`);
  // keep only the last few finished hedges
  const finished = state.hedges.filter(x => x.done);
  if (finished.length > 5) {
    const drop = new Set(finished.slice(0, finished.length - 5).map(x => x.id));
    state.hedges = state.hedges.filter(x => !drop.has(x.id));
  }
}

// Hedges also end when no plane is landing
function updateHedges() {
  if (!Array.isArray(state.hedges)) return;
  state.hedges.forEach(h => { if (!h.done && state.clockMs >= h.endMs) finishHedge(h); });
}

// ---------- Fuel page ----------
let hedgeUI = null;

function buildHedgePanel() {
  const box = document.getElementById("fuel-hedging");
  if (!box || hedgeUI) return;
  box.innerHTML = `
    <p class="hint">Fix the price of part of your fuel for the next months, like real airlines do with fuel swaps.
      If the market price goes up, you save. If it goes down, you pay more than the market.
      The hedge settles on every landing and can't be cancelled.</p>
    <div class="bank-row">
      <label>Hedge <select class="hedge-share"></select> of my fuel</label>
      <label>for <select class="hedge-months"></select></label>
    </div>
    <div class="specs hedge-quote"></div>
    <div class="bank-row"><button class="hedge-go big-btn">Lock in price</button></div>
    <div class="hedge-list"></div>`;
  hedgeUI = {
    share: box.querySelector(".hedge-share"),
    months: box.querySelector(".hedge-months"),
    quote: box.querySelector(".hedge-quote"),
    go: box.querySelector(".hedge-go"),
    list: box.querySelector(".hedge-list"),
  };
  for (let pct = 10; pct <= Math.round(CONFIG.hedging.maxShare * 100); pct += 10) {
    hedgeUI.share.add(new Option(`${pct}%`, pct / 100));
  }
  hedgeUI.share.value = 0.5;
  CONFIG.hedging.months.forEach(m => hedgeUI.months.add(new Option(`${m} month${m === 1 ? "" : "s"}`, m)));
  hedgeUI.months.value = 3;
  [hedgeUI.share, hedgeUI.months].forEach(el => el.addEventListener("change", renderHedgePanel));
  hedgeUI.go.addEventListener("click", () => startHedge(Number(hedgeUI.share.value), Number(hedgeUI.months.value)));
}

function renderHedgePanel() {
  buildHedgePanel();
  if (!hedgeUI) return;
  const share = Number(hedgeUI.share.value);
  const months = Number(hedgeUI.months.value);
  const fixed = hedgeFixedPrice(months);
  const spot = state.fuel.price;
  const problem = hedgeProblem(share, months);
  // What your fuel cost per day lately, to show what the hedge covers
  const days = Object.values(state.fuel.daily || {});
  const kgPerDay = days.length ? days.reduce((s, d) => s + d[0], 0) / Math.max(1, Math.min(days.length, 30)) : 0;
  setHtmlIfChanged(hedgeUI.quote, `
    <span>Fixed price</span><span>$${fixed.toFixed(3)}/kg (today's market: $${spot.toFixed(3)}/kg)</span>
    <span>Covers</span><span>${kgPerDay > 0 ? `about ${Math.round(kgPerDay * share).toLocaleString()} kg a day at your current flying` : "a share of every flight's fuel"}</span>
    <span>Hedged now</span><span>${Math.round(hedgedShare() * 100)}% of max ${Math.round(CONFIG.hedging.maxShare * 100)}%</span>` +
    (problem ? `<span class="row-bad">Not possible</span><span class="row-bad">${problem}</span>` : ""));
  hedgeUI.go.disabled = Boolean(problem);

  const fmtDate = ms => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const rows = state.hedges.slice().reverse().map(h => {
    const r = Math.round(h.result);
    return `<div class="finance-route">
      <strong>${Math.round(h.share * 100)}% at $${h.fixed.toFixed(3)}/kg</strong> · ${h.done ? "ended" : "until"} ${fmtDate(h.endMs)}<br>
      ${Math.round(h.kg).toLocaleString()} kg covered ·
      <span class="${r < 0 ? "row-bad" : "row-good"}">${r >= 0 ? "saved" : "cost"} $${Math.abs(r).toLocaleString()}</span> compared with the market
    </div>`;
  }).join("");
  setHtmlIfChanged(hedgeUI.list, rows || "<p class='hint'>No fuel hedges yet.</p>");
}
