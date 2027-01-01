// ---------- Credit rating ----------
// Like the real rating agencies, the game gives your airline a credit score (0 to 100)
// and a credit rating from 1 to 10 (10 is the best, 1 is close to bankrupt). It is worked out again once
// a game day from five parts:
//   Payments: paying leases and loans on time. Missed payments and repossessions cost
//             points that slowly fade (half after CONFIG.credit.penaltyHalfLifeDays).
//   Debt:     loans plus the rent still owed on leases, compared to what you own.
//   Profit:   operating profit over the last 30 days, as a share of revenue.
//   Cash:     how many months of lease, loan, hub and wage payments your cash covers.
//   History:  how long the airline has existed and how many flights it has flown.
// The rating changes the interest, down payment, lease deposit and how much you can
// borrow for NEW contracts (see CONFIG.creditRatings). Signed contracts keep their terms.

function creditState() {
  if (!state.credit) {
    state.credit = { score: null, rating: null, day: null, parts: null, events: [], onTime: 0, history: [] };
  }
  const c = state.credit;
  if (!Array.isArray(c.events)) c.events = [];
  if (!Array.isArray(c.history)) c.history = [];
  if (!Number.isFinite(c.onTime)) c.onTime = 0;
  return c;
}

function ratingForScore(score) {
  return CONFIG.creditRatings.find(r => score >= r.minScore) || CONFIG.creditRatings[CONFIG.creditRatings.length - 1];
}

// The terms for your current rating (a row of CONFIG.creditRatings)
function creditTerms() {
  const c = creditState();
  if (c.score === null) computeCredit();
  return ratingForScore(c.score);
}

// "+1.0% interest" / "-0.5% interest" / "normal interest"
function creditRateText() {
  const extra = creditTerms().rateExtra;
  if (Math.abs(extra) < 1e-9) return "normal interest";
  return `${extra > 0 ? "+" : "-"}${(Math.abs(extra) * 100).toFixed(1)}% interest`;
}

// ---------- Things that change the score ----------
// points < 0 is a penalty (a missed payment or a repossession)
function creditEvent(points, reason) {
  const c = creditState();
  c.events.unshift({ ms: state.clockMs, points: points, reason: reason });
  c.events = c.events.slice(0, 30);
  computeCredit(true);   // a missed payment hurts right away, not only at the next daily review
}

function creditPaidOnTime() {
  creditState().onTime += 1;
}

// ---------- Working out the score ----------
const clamp01 = x => Math.max(0, Math.min(1, x));

// Operating profit and revenue so far (the same lines as the Finance panel)
function operatingTotals() {
  const f = state.finance;
  const costs = f.fuel + f.fees + f.checks + f.repairs + f.hubs + f.leaseRent + f.interest + f.leaseFees + (f.compensation || 0) + (f.bankInterest || 0) +
                (f.wages || 0) + (f.staffCosts || 0) + (f.crewTravel || 0);
  return { revenue: f.income, profit: f.income - costs };
}

// Rent still to pay on all leases (accountants count this as debt too)
function leaseLiability() {
  return state.contracts.filter(c => c.type === "lease").reduce((sum, c) => {
    return sum + (c.planeId ? remainingRent(c) : c.monthly * c.months);
  }, 0);
}

// What leases, loans, hubs and wages cost per month right now
function monthlyObligations() {
  let total = (totalHubDailyCost() + staffDailyCost()) * 30.44 + bankMonthlyInterest();
  state.contracts.forEach(c => {
    total += c.payment * MONTH_MS / PAY_SCHEDULES[c.schedule].ms;
  });
  return total;
}

function creditParts() {
  const C = CONFIG.credit;
  const c = creditState();
  const now = state.clockMs;

  // Payments: a clean record gives more points the longer it is (half for a brand new airline)
  const record = 0.5 + 0.5 * clamp01(c.onTime / C.paymentsForFullHistory);
  const penalty = c.events.reduce((sum, e) => {
    const ageDays = Math.max(0, (now - e.ms) / DAY_MS);
    return sum + Math.max(0, -e.points) * Math.pow(0.5, ageDays / C.penaltyHalfLifeDays);
  }, 0);
  const overdue = state.contracts.some(x => x.overdueSinceMs !== null && x.overdueSinceMs !== undefined);
  const payments = overdue ? 0 : Math.max(0, C.maxPayments * record - penalty);

  // Debt compared to what the airline owns. Leased planes count on both sides.
  const debt = loanBalanceTotal() + leaseLiability() + bankState().drawn + Math.max(0, -state.money);
  let assets = Math.max(0, state.money);
  state.planes.forEach(plane => { assets += sellValue(plane); });
  state.contracts.forEach(x => { if (!x.planeId) assets += x.value * CONFIG.resaleFraction; });
  const debtRatio = assets > 0 ? debt / assets : (debt > 0 ? 1 : 0);
  // Airlines with leases usually owe 50-80% of what they own: all points up to goodDebtRatio, none at badDebtRatio
  const debtPoints = C.maxDebt * clamp01((C.badDebtRatio - debtRatio) / (C.badDebtRatio - C.goodDebtRatio));

  // Profit over the last 30 days (from the daily snapshots)
  const totals = operatingTotals();
  const old = c.history.find(h => h.day <= Math.floor(now / DAY_MS) - 30) || c.history[c.history.length - 1];
  const revenue = old ? totals.revenue - old.revenue : 0;
  const profit = old ? totals.profit - old.profit : 0;
  let margin = null;
  let profitPoints = C.maxProfit * 0.25;   // no revenue yet: a new airline gets a little benefit of the doubt
  if (revenue > 0) {
    margin = profit / revenue * 100;
    profitPoints = C.maxProfit * clamp01((margin - C.badMarginPct) / (C.goodMarginPct - C.badMarginPct));
  }

  // Cash buffer. Like real analysts, count what the bank would still give you (unused
  // overdraft and credit line) as cash too. Uses the limits the bank set last time.
  const bank = bankState();
  const unusedOverdraft = Math.max(0, (bank.overdraftLimit || 0) - Math.max(0, -state.money));
  const unusedLine = Math.max(0, (bank.creditLimit || 0) - bank.drawn);
  const liquid = Math.max(0, state.money) + unusedOverdraft + unusedLine;
  const perMonth = monthlyObligations();
  const cashMonths = perMonth > 0 ? liquid / perMonth : (liquid > 0 ? Infinity : 0);
  const cashPoints = C.maxCash * clamp01(cashMonths / C.goodCashMonths);

  // History: airline age and flights flown, half each
  const ageDays = Math.max(0, (now - (state.airline && state.airline.foundedMs || now)) / DAY_MS);
  const flights = (state.stats && state.stats.flights) || 0;
  const historyPoints = C.maxHistory * (0.5 * clamp01(ageDays / C.fullHistoryDays) + 0.5 * clamp01(flights / C.fullHistoryFlights));

  return {
    payments: { points: payments, max: C.maxPayments, onTime: c.onTime, penalty, overdue },
    debt: { points: debtPoints, max: C.maxDebt, debt, assets, ratio: debtRatio },
    profit: { points: profitPoints, max: C.maxProfit, margin, revenue, profit },
    cash: { points: cashPoints, max: C.maxCash, months: cashMonths, perMonth },
    history: { points: historyPoints, max: C.maxHistory, ageDays, flights },
  };
}

// Works the score out again. announce = tell the player if the rating changed.
function computeCredit(announce) {
  const c = creditState();
  const parts = creditParts();
  const score = Math.round(Object.values(parts).reduce((sum, p) => sum + p.points, 0));
  const before = c.rating;
  c.score = score;
  c.parts = parts;
  c.rating = ratingForScore(score).rating;
  if (announce && typeof before === "number" && before !== c.rating) {
    const up = c.rating > before;
    addLog(`Credit rating ${up ? "up" : "down"} from ${before}/10 to ${c.rating}/10 (score ${score})`);
    (up ? toastSuccess : toastError)(`Credit rating ${up ? "up" : "down"}: ${c.rating}/10`,
      `It was ${before}/10. ${up ? "New loans and leases get better terms." : "New loans and leases get worse terms."}`);
  }
}

// Called every game step: once a game day it saves a snapshot and reviews the rating
function updateCredit() {
  const c = creditState();
  const day = Math.floor(state.clockMs / DAY_MS);
  if (c.day === day && c.score !== null) return;
  if (c.day !== null && day < c.day) c.history = c.history.filter(h => h.day <= day);   // the clock was set back
  const totals = operatingTotals();
  c.history.unshift({ day: day, revenue: totals.revenue, profit: totals.profit });
  c.history = c.history.filter(h => h.day > day - 40).slice(0, 40);
  const first = c.day === null;
  c.day = day;
  computeCredit(!first);
}

// ---------- Finance panel ----------
function renderCreditPanel() {
  const box = document.getElementById("finance-credit");
  if (!box) return;
  const c = creditState();
  if (c.score === null || !c.parts) computeCredit();
  const p = c.parts;
  const terms = creditTerms();
  const row = (label, part, detail) =>
    `<span>${label}</span><span>${part.points.toFixed(1)} / ${part.max} · ${detail}</span>`;

  const margin = p.profit.margin === null ? "no revenue in the last 30 days" : `${p.profit.margin.toFixed(1)}% margin (30 days)`;
  const cash = !Number.isFinite(p.cash.months) ? "no payments due" : `cash and unused bank limits cover ${p.cash.months.toFixed(1)} months of payments`;
  const payments = p.payments.overdue
    ? "a payment is unpaid right now"
    : `${p.payments.onTime} paid on time` + (p.payments.penalty > 0.05 ? ` · -${p.payments.penalty.toFixed(1)} for missed payments` : "");

  const events = c.events.slice(0, 5).map(e =>
    `<div class="finance-route">${formatDate(e.ms)}: ${e.reason} (${e.points} points, fading over time)</div>`).join("");

  box.innerHTML = `
    <div class="credit-head">
      <span class="credit-letter credit-r${terms.rating}">${terms.rating}<small>/10</small></span>
      <span>Score ${c.score} / 100<br><small class="shop-sub">Reviewed once a day</small></span>
    </div>
    <div class="specs">
      ${row("Payments", p.payments, payments)}
      ${row("Debt", p.debt, `${Math.round(p.debt.ratio * 100)}% of what you own (leases count)`)}
      ${row("Profit", p.profit, margin)}
      ${row("Cash", p.cash, cash)}
      ${row("History", p.history, `${Math.floor(p.history.ageDays)} days · ${p.history.flights.toLocaleString()} flights`)}
    </div>
    <div class="specs">
      <span>Loan interest</span><span>${creditRateText()}</span>
      <span>Down payment</span><span>${terms.downExtra === 0 ? "normal" : `${terms.downExtra > 0 ? "+" : "-"}${Math.round(Math.abs(terms.downExtra) * 100)}%`}</span>
      <span>Lease deposit</span><span>${terms.depositMonths} months' rent (used planes +1)</span>
      <span>Borrowing limit</span><span>${terms.borrowFactor > 0 ? `${terms.borrowFactor}x net worth` : "no new loans or leases"}</span>
      <span>Overdraft</span><span>${terms.overdraft > 0 ? `${Math.round(terms.overdraft * 1000) / 10}% of net worth` : "none"}</span>
      <span>Credit line</span><span>${terms.creditLine > 0 ? `${Math.round(terms.creditLine * 100)}% of net worth` : "none"}</span>
    </div>
    ${events}`;
}
