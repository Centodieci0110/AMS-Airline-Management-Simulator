// ---------- Leasing and loans ----------
// Two ways to get a plane without paying the full price up front:
//   Lease: you rent the plane from a leasing company. You pay a security deposit
//          and rent, and give the plane back when the lease ends. You never own it.
//   Loan:  you buy the plane with a down payment, the bank pays the rest, and you
//          pay the bank back with interest. The plane is yours.
// The player chooses how often to pay: every day, week or month.
// Payments are forced: they are taken even if the balance goes below zero.
// If the balance stays below zero for CONFIG.paymentGraceDays after a payment,
// the plane is repossessed.
//
// All contracts are kept in state.contracts. A contract starts when its plane
// is delivered (orders carry its contractId until then).

const YEAR_MS = 365.25 * DAY_MS;
const MONTH_MS = YEAR_MS / 12;
const PAY_SCHEDULES = {
  daily:   { label: "Daily",   ms: DAY_MS,     per: "day" },
  weekly:  { label: "Weekly",  ms: 7 * DAY_MS, per: "week" },
  monthly: { label: "Monthly", ms: MONTH_MS,   per: "month" },
};

// "3 years 6 months", "2 months", "1 year"
function formatTerm(months) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years > 0) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (rest > 0) parts.push(`${rest} month${rest === 1 ? "" : "s"}`);
  return parts.join(" ") || "0 months";
}

function money(amount) {
  return `$${Math.round(amount).toLocaleString()}`;
}

// How old a plane is, in years
function planeAgeYears(plane) {
  return Math.max(0, (state.clockMs - plane.deliveredAt) / YEAR_MS);
}

// ---------- Prices ----------
// Lease rent per month for a plane worth `value` that is `ageYears` old
function leaseMonthlyRent(value, ageYears, months) {
  const L = CONFIG.lease;
  const old = Math.min(1, ageYears / L.oldAgeYears);
  const rate = L.rateNew + (L.rateOld - L.rateNew) * old;
  const shortness = Math.max(0, (36 - months) / (36 - L.minMonths));   // 1 at 2 months, 0 from 3 years
  return value * rate * (1 + L.shortTermExtra * shortness);
}

// Down payment share and interest depend on the plane and on your credit rating (credit.js)
function loanDownFraction(kind, ageYears) {
  const L = CONFIG.loan;
  const base = kind === "new" ? L.downNew : L.downUsed + L.downPerYearOver10 * Math.max(0, ageYears - 10);
  return Math.min(0.8, Math.max(0.05, base + creditTerms().downExtra));
}

function loanRate(kind) {
  const base = kind === "new" ? CONFIG.loan.rateNew : CONFIG.loan.rateUsed;
  return Math.max(0.01, base + creditTerms().rateExtra);
}

function leaseDepositMonths(kind) {
  return creditTerms().depositMonths + (kind === "new" ? 0 : 1);
}

// The longest loan for this plane, in months
function loanMaxMonths(kind, ageYears) {
  const L = CONFIG.loan;
  if (kind === "new") return L.maxMonths;
  const left = Math.floor((L.maxPlaneAgeAtEnd - ageYears) * 12);
  return Math.max(0, Math.min(L.maxMonths, left));
}

// The fixed payment that pays back `principal` with interest in `count` payments
function annuityPayment(principal, ratePerPayment, count) {
  if (count <= 0) return principal;
  if (ratePerPayment <= 0) return principal / count;
  return principal * ratePerPayment / (1 - Math.pow(1 + ratePerPayment, -count));
}

// The longest lease for this plane, in months. Old planes only get short leases:
// the lease should end before the plane is CONFIG.lease.maxPlaneAgeAtEnd years old,
// but a short lease (CONFIG.lease.oldPlaneMonths) is always possible.
function leaseMaxMonths(kind, ageYears) {
  const L = CONFIG.lease;
  if (kind === "new") return L.maxMonths;
  const left = Math.floor((L.maxPlaneAgeAtEnd - ageYears) * 12);
  return Math.max(L.oldPlaneMonths, Math.min(L.maxMonths, left));
}

function paymentsInTerm(months, schedule) {
  return Math.max(1, Math.ceil(months * MONTH_MS / PAY_SCHEDULES[schedule].ms - 1e-9));
}

// ---------- Net worth and the borrowing limit ----------
function loanBalanceTotal() {
  return state.contracts.filter(c => c.type === "loan").reduce((sum, c) => sum + c.balance, 0);
}

function contractOf(plane) {
  return plane.contractId ? state.contracts.find(c => c.id === plane.contractId) || null : null;
}

// What the airline is worth: cash + planes it owns - what it owes the bank
function netWorth() {
  let worth = state.money - loanBalanceTotal() - bankState().drawn;
  state.planes.forEach(plane => {
    const contract = contractOf(plane);
    if (!contract || contract.type === "loan") worth += sellValue(plane);
  });
  // Financed planes still on order are worth something too
  state.contracts.forEach(c => {
    if (c.type === "loan" && !c.planeId) worth += c.value * CONFIG.resaleFraction;
  });
  return worth;
}

// How much more the bank will lend right now
let knownBorrowingRoom = null;   // set while many prices are worked out in one go
function borrowingRoom() {
  if (knownBorrowingRoom !== null) return knownBorrowingRoom;
  return Math.max(0, Math.floor(creditTerms().borrowFactor * netWorth() - loanBalanceTotal()));
}

// Runs work that asks for borrowingRoom() many times, and counts up the airline's worth only once.
// The work must not change any money or planes.
function withBorrowingRoom(work) {
  knownBorrowingRoom = null;
  knownBorrowingRoom = borrowingRoom();
  try { work(); } finally { knownBorrowingRoom = null; }
}

// ---------- Quotes: what a lease or loan would cost ----------
// deal: { kind: "new" | "used", value, ageYears }
// choice: { method: "cash" | "loan" | "lease", months, schedule }
function quoteDeal(deal, choice) {
  const schedule = PAY_SCHEDULES[choice.schedule] ? choice.schedule : "monthly";
  const periodMs = PAY_SCHEDULES[schedule].ms;
  const months = Math.round(choice.months);

  if (choice.method === "lease") {
    const L = CONFIG.lease;
    const monthly = leaseMonthlyRent(deal.value, deal.ageYears, months);
    const payment = monthly * periodMs / MONTH_MS;
    const deposit = monthly * leaseDepositMonths(deal.kind);
    const first = Math.min(payment, monthly * months);
    let problem = "";
    const maxMonths = leaseMaxMonths(deal.kind, deal.ageYears);
    if (creditTerms().borrowFactor <= 0) {
      problem = `With a credit rating of ${creditTerms().rating}/10, no leasing company will sign with you.`;
    } else if (months < L.minMonths || months > maxMonths) {
      problem = `A lease for this plane can be ${formatTerm(L.minMonths)} to ${formatTerm(maxMonths)}.`;
    }
    return {
      method: "lease", schedule, months, monthly,
      payment: Math.round(payment),
      deposit: Math.round(deposit),
      upfront: Math.round(deposit + first),
      total: Math.round(monthly * months),
      problem,
    };
  }

  if (choice.method === "loan") {
    const L = CONFIG.loan;
    const down = Math.round(deal.value * loanDownFraction(deal.kind, deal.ageYears));
    const principal = deal.value - down;
    const annual = loanRate(deal.kind);
    const count = paymentsInTerm(months, schedule);
    const ratePer = annual * periodMs / YEAR_MS;
    const payment = annuityPayment(principal, ratePer, count);
    const maxMonths = loanMaxMonths(deal.kind, deal.ageYears);
    let problem = "";
    if (creditTerms().borrowFactor <= 0) {
      problem = `With a credit rating of ${creditTerms().rating}/10, no bank will lend to you.`;
    } else if (maxMonths < L.minMonths) problem = "This plane is too old for a bank loan.";
    else if (months < L.minMonths || months > maxMonths) {
      problem = `A loan for this plane can be ${formatTerm(L.minMonths)} to ${formatTerm(maxMonths)}.`;
    } else if (principal > borrowingRoom()) {
      problem = `The bank will lend you at most ${money(borrowingRoom())} right now ` +
                `(${creditTerms().borrowFactor}x your airline's net worth with a credit rating of ` +
                `${creditTerms().rating}/10, minus your loans).`;
    }
    return {
      method: "loan", schedule, months, annual, down, principal, count,
      payment: Math.round(payment),
      upfront: down,
      interest: Math.max(0, Math.round(payment * count - principal)),
      total: Math.round(down + payment * count),
      problem,
    };
  }

  return { method: "cash", upfront: Math.round(deal.value), total: Math.round(deal.value), problem: "" };
}

// The least money you need to get this plane in any way (for the shop buttons and filter)
function cheapestUpfront(deal) {
  const options = [
    quoteDeal(deal, { method: "cash" }),
    quoteDeal(deal, { method: "lease", months: leaseMaxMonths(deal.kind, deal.ageYears), schedule: "daily" }),
  ];
  const loanMonths = loanMaxMonths(deal.kind, deal.ageYears);
  if (loanMonths >= CONFIG.loan.minMonths) {
    options.push(quoteDeal(deal, { method: "loan", months: loanMonths, schedule: "monthly" }));
  }
  return Math.min(...options.filter(q => !q.problem).map(q => q.upfront));
}

// ---------- Signing a contract (from buyAircraft) ----------
// Takes the up-front money and returns the new contract's id, or null for a cash buy.
// The caller has already checked that quote.upfront is affordable.
function signContract(deal, quote, modelId) {
  if (quote.method === "cash") return null;
  if (!state.nextContractId) state.nextContractId = 1;
  const contract = {
    id: state.nextContractId++,
    type: quote.method,
    modelId: modelId,
    kind: deal.kind,
    value: deal.value,
    months: quote.months,
    schedule: quote.schedule,
    payment: quote.payment,
    planeId: null,          // set when the plane is delivered
    startMs: null,
    endMs: null,
    nextDueMs: null,
    overdueSinceMs: null,
    signedMs: state.clockMs,
  };
  if (quote.method === "lease") {
    contract.monthly = quote.monthly;
    contract.deposit = quote.deposit;
    const firstRent = quote.upfront - quote.deposit;
    changeMoney(-quote.upfront);
    state.finance.leaseRent += firstRent;
    book("deposits", quote.deposit);
    contract.prepaidMs = PAY_SCHEDULES[quote.schedule].ms;   // the first rent covers the first period
  } else {
    contract.annual = quote.annual;
    contract.balance = quote.principal;
    contract.paymentsLeft = quote.count;
    changeMoney(-quote.down);
    book("aircraftBought", quote.down);
  }
  state.contracts.push(contract);
  return contract.id;
}

// Called by processDeliveries when the plane arrives
function startContract(contractId, plane) {
  const contract = state.contracts.find(c => c.id === contractId);
  if (!contract) return;
  contract.planeId = plane.id;
  contract.startMs = state.clockMs;
  contract.endMs = state.clockMs + contract.months * MONTH_MS;
  contract.nextDueMs = state.clockMs + PAY_SCHEDULES[contract.schedule].ms;
  plane.contractId = contract.id;
}

// ---------- Payments, run every game step ----------
function processContracts() {
  if (!state.contracts || state.contracts.length === 0) return;

  state.contracts.slice().forEach(contract => {
    if (!contract.planeId) return;   // still on order
    const periodMs = PAY_SCHEDULES[contract.schedule].ms;

    if (contract.type === "lease") {
      // Rent is paid in advance, at the start of each period, until the lease ends
      while (contract.nextDueMs <= state.clockMs && contract.nextDueMs < contract.endMs) {
        const share = Math.min(1, (contract.endMs - contract.nextDueMs) / periodMs);
        chargeContract(contract, Math.round(contract.payment * share), 0);
        contract.nextDueMs += periodMs;
      }
      if (state.clockMs >= contract.endMs) endLease(contract, false);
    } else {
      while (contract.balance > 0 && contract.nextDueMs <= state.clockMs) {
        const ratePer = contract.annual * periodMs / YEAR_MS;
        const interest = Math.round(contract.balance * ratePer);
        const principal = contract.paymentsLeft <= 1
          ? contract.balance
          : Math.min(contract.balance, Math.max(0, contract.payment - interest));
        chargeContract(contract, principal, interest);
        contract.balance -= principal;
        contract.paymentsLeft--;
        contract.nextDueMs += periodMs;
      }
      if (contract.balance <= 0) finishLoan(contract);
    }
  });

  checkOverdue();
}

// rent or principal (not a cost on the Finance panel) + interest (a cost)
function chargeContract(contract, amount, interest) {
  changeMoney(-(amount + interest));
  if (contract.type === "lease") state.finance.leaseRent += amount;
  else book("loanPrincipal", amount);
  state.finance.interest += interest;
  if (state.money >= -overdraftLimit()) creditPaidOnTime();
  if (state.money < -overdraftLimit() && contract.overdueSinceMs === null) {
    contract.overdueSinceMs = state.clockMs;
    creditEvent(-CONFIG.credit.missedPaymentPoints, `Missed a ${contract.type} payment`);
    const plane = planeById(contract.planeId);
    const deadline = state.clockMs + CONFIG.paymentGraceDays * DAY_MS;
    const name = plane ? plane.name : "a plane";
    addLog(`Missed a ${contract.type} payment for ${name}. It will be repossessed on ` +
           `${formatStamp(deadline)} unless your balance is back within your overdraft by then.`);
    toastError("Payment missed",
      `Your balance is past your overdraft. Get it back within the overdraft before ${formatStamp(deadline)} or ${name} will be repossessed.`);
  }
}

function checkOverdue() {
  if (state.money >= -overdraftLimit()) {
    state.contracts.forEach(c => { c.overdueSinceMs = null; });
    return;
  }
  // One plane at a time: the money from a repossessed plane may be enough to save the others
  const due = state.contracts
    .filter(c => c.overdueSinceMs !== null && state.clockMs - c.overdueSinceMs >= CONFIG.paymentGraceDays * DAY_MS)
    .sort((a, b) => a.overdueSinceMs - b.overdueSinceMs);
  for (const contract of due) {
    if (repossess(contract)) return;
  }
}

// ---------- Ending a contract ----------
// Takes a plane out of the game (leased plane returned, or repossessed)
function removePlaneFromGame(plane) {
  state.planes = state.planes.filter(p => p.id !== plane.id);
  removeMapPlane(plane.id);
  removePlaneUI(plane.id);
}

function removeContract(contract) {
  state.contracts = state.contracts.filter(c => c.id !== contract.id);
  const plane = planeById(contract.planeId);
  if (plane) delete plane.contractId;
}

// What the leasing company charges if the plane comes back worn or with checks due
function returnConditionCost(plane, contract) {
  const L = CONFIG.lease;
  let cost = Math.max(0, plane.maint.wear - L.returnWearLimit) * L.returnFixPerWearPoint * contract.value;
  ["a", "c", "d"].forEach(key => {
    if (checkProgress(plane, key) >= 1) cost += checkCost(plane, key);
  });
  return Math.round(cost);
}

// Rent you still owe until the lease ends
function remainingRent(contract) {
  // rent is paid in advance, so everything up to nextDueMs is already paid
  const left = Math.max(0, contract.endMs - contract.nextDueMs);
  return Math.round(contract.monthly * left / MONTH_MS);
}

function earlyReturnPenalty(contract) {
  return Math.min(Math.round(contract.monthly * CONFIG.lease.earlyReturnMonths), remainingRent(contract));
}

// What you pay (positive) or get back (negative) to return a leased plane now
function leaseReturnNet(plane, contract, early) {
  return (early ? earlyReturnPenalty(contract) : 0) + returnConditionCost(plane, contract) - contract.deposit;
}

// Gives the plane back. early = the player chose to end the lease before its end date.
// Returns a message if it can't be done.
function endLease(contract, early) {
  const plane = planeById(contract.planeId);
  if (!plane) { removeContract(contract); return ""; }
  if (plane.status === "flying") return "The plane is in the air. Return it after it has landed.";
  if (plane.status === "maintenance") {
    if (early) return "The plane is in maintenance. Return it when the work is done.";
    return "";   // the lease has ended: it goes back as soon as the work is done
  }

  const fix = returnConditionCost(plane, contract);
  const penalty = early ? earlyReturnPenalty(contract) : 0;
  const net = penalty + fix - contract.deposit;
  if (early && net > 0 && state.money < net) {
    return `Returning it now costs ${money(net)} after your deposit is paid back.`;
  }

  changeMoney(-net);
  state.finance.leaseFees += penalty + fix;
  book("deposits", -contract.deposit);   // the deposit came back
  removeContract(contract);
  removePlaneFromGame(plane);

  const parts = [`deposit ${money(contract.deposit)} back`];
  if (penalty > 0) parts.push(`early return penalty ${money(penalty)}`);
  if (fix > 0) parts.push(`return conditions (airframe condition and due checks) ${money(fix)}`);
  addLog(`Returned leased ${plane.name} to the leasing company: ${parts.join(", ")}`);
  toastSuccess("Lease ended", `${plane.name} was returned: ${parts.join(", ")}.`);
  return "";
}

function finishLoan(contract) {
  const plane = planeById(contract.planeId);
  removeContract(contract);
  if (plane) {
    addLog(`The loan for ${plane.name} is paid off. The plane is all yours.`);
    toastSuccess("Loan paid off", `${plane.name} is now fully yours.`);
  }
}

// Returns true if the plane was taken
function repossess(contract) {
  const plane = planeById(contract.planeId);
  if (!plane) { removeContract(contract); return false; }
  if (plane.status === "flying") return false;   // taken as soon as it lands
  creditEvent(-CONFIG.credit.repossessionPoints, `${plane.name} was repossessed`);

  if (contract.type === "lease") {
    // The deposit is kept by the leasing company
    state.finance.leaseFees += contract.deposit;
    book("deposits", -contract.deposit);   // not held any more: it became a loss
    removeContract(contract);
    removePlaneFromGame(plane);
    addLog(`${plane.name} was repossessed by the leasing company. Your deposit of ${money(contract.deposit)} is lost.`);
    toastError("Aircraft repossessed", `The leasing company took back ${plane.name}. Your deposit is lost.`);
  } else {
    // The bank sells the plane cheaply and keeps what it is owed
    const sale = Math.round(sellValue(plane) * (1 - CONFIG.repossessionLoss));
    const left = sale - contract.balance;
    changeMoney(left);
    book("aircraftSold", sale);
    book("loanPrincipal", contract.balance);
    removeContract(contract);
    removePlaneFromGame(plane);
    addLog(`${plane.name} was repossessed by the bank and sold for ${money(sale)}. ` +
           (left >= 0 ? `You got ${money(left)} after the loan was paid.` : `You still had to pay ${money(-left)}.`));
    toastError("Aircraft repossessed", `The bank took ${plane.name} and sold it for ${money(sale)}.`);
  }
  render();
  return true;
}

// ---------- Player actions (Fleet page buttons) ----------
function returnLeasedPlane(plane) {
  const contract = contractOf(plane);
  if (!contract || contract.type !== "lease") return;
  const problem = endLease(contract, true);
  if (problem) toastError("Can't return it yet", problem);
  render();
}

// Buying a leased plane: today's market value, plus the early return penalty if
// more than a month is left. The deposit is paid back.
function leaseBuyoutPrice(plane, contract) {
  const model = modelOf(plane);
  const value = model ? marketValue(model, plane.maint.cycles) : contract.value;
  const early = contract.endMs - state.clockMs > MONTH_MS ? earlyReturnPenalty(contract) : 0;
  return Math.round(value + early);
}

function buyLeasedPlane(plane) {
  const contract = contractOf(plane);
  if (!contract || contract.type !== "lease") return;
  const price = leaseBuyoutPrice(plane, contract);
  const net = price - contract.deposit;
  if (state.money < net) {
    toastError("Not enough money", `Buying it costs ${money(net)} after your deposit is paid back.`);
    return;
  }
  changeMoney(-net);
  book("aircraftBought", price);
  book("deposits", -contract.deposit);
  removeContract(contract);
  plane.price = price;
  addLog(`Bought leased ${plane.name} from the leasing company for ${money(price)}`);
  toastSuccess("Aircraft bought", `${plane.name} is now yours (${money(price)}, deposit paid back).`);
  render();
}

// A longer lease at today's rent (an older plane is worth less, so the rent is usually lower)
function extendLease(plane, months) {
  const contract = contractOf(plane);
  if (!contract || contract.type !== "lease") return "";
  const leftMonths = Math.max(0, (contract.endMs - state.clockMs) / MONTH_MS);
  const maxMonths = leaseMaxMonths("used", planeAgeYears(plane));
  if (leftMonths + months > maxMonths) {
    return `This plane can't be leased for more than ${formatTerm(maxMonths)} from today.`;
  }
  const model = modelOf(plane);
  const value = model ? marketValue(model, plane.maint.cycles) : contract.value;
  contract.value = value;
  contract.monthly = leaseMonthlyRent(value, planeAgeYears(plane), Math.round(leftMonths + months));
  contract.payment = Math.round(contract.monthly * PAY_SCHEDULES[contract.schedule].ms / MONTH_MS);
  contract.endMs += months * MONTH_MS;
  contract.months += months;
  addLog(`Extended the lease of ${plane.name} by ${formatTerm(months)}: ${money(contract.monthly)} a month`);
  toastSuccess("Lease extended", `${plane.name} until ${formatDate(contract.endMs)}, ${money(contract.monthly)} a month.`);
  render();
  return "";
}

function loanPayoffAmount(contract) {
  return Math.round(contract.balance * (1 + CONFIG.loan.earlyPayoffFee));
}

function payOffLoan(plane) {
  const contract = contractOf(plane);
  if (!contract || contract.type !== "loan") return;
  const amount = loanPayoffAmount(contract);
  if (state.money < amount) {
    toastError("Not enough money", `Paying off the loan costs ${money(amount)}.`);
    return;
  }
  changeMoney(-amount);
  state.finance.interest += amount - contract.balance;   // the early payoff fee
  book("loanPrincipal", contract.balance);
  contract.balance = 0;
  finishLoan(contract);
  render();
}

// Selling a financed plane: the bank is paid first
function sellProceeds(plane) {
  const contract = contractOf(plane);
  const value = sellValue(plane);
  return contract && contract.type === "loan" ? value - contract.balance : value;
}

function formatDate(ms) {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// One line for the Fleet card
function contractText(plane) {
  const contract = contractOf(plane);
  if (!contract) return "Owned";
  const per = PAY_SCHEDULES[contract.schedule].per;
  if (contract.type === "lease") {
    return `Leased until ${formatDate(contract.endMs)} · ${money(contract.payment)} per ${per}`;
  }
  return `Financed · ${money(contract.balance)} owed · ${money(contract.payment)} per ${per}`;
}

// ---------- The payment chooser (in the order dialogs) ----------
// Shows "Pay in full / Bank loan / Lease", the term and how often to pay.
// deal: { kind, value, ageYears }. onChange() is called whenever something changes.
let paymentChooserCount = 0;   // gives each chooser's radio buttons their own group name

// options.only = "lease": no Pay in full / Bank loan (used for sale and leaseback)
function buildPaymentChooser(container, deal, onChange, chooserOptions) {
  const only = (chooserOptions && chooserOptions.only) || null;
  const L = CONFIG.lease;
  const group = `pay-method-${++paymentChooserCount}`;
  const loanMax = loanMaxMonths(deal.kind, deal.ageYears);
  const loanOk = loanMax >= CONFIG.loan.minMonths;

  container.innerHTML = `
    <div class="pay-methods ${only ? "hidden" : ""}">
      <label><input type="radio" name="${group}" value="cash" checked> Pay in full</label>
      <label><input type="radio" name="${group}" value="loan" ${loanOk ? "" : "disabled"}> Bank loan</label>
      <label><input type="radio" name="${group}" value="lease"> Lease</label>
    </div>
    <div class="pay-options hidden">
      <label>Term
        <select class="pay-years"></select>
        <select class="pay-months"></select>
      </label>
      <label>Pay
        <select class="pay-schedule">
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly" selected>Monthly</option>
        </select>
      </label>
    </div>
    <div class="specs pay-summary"></div>`;

  const years = container.querySelector(".pay-years");
  const monthsSelect = container.querySelector(".pay-months");
  for (let y = 0; y <= 12; y++) years.add(new Option(`${y} year${y === 1 ? "" : "s"}`, y));
  for (let m = 0; m <= 11; m++) monthsSelect.add(new Option(`${m} month${m === 1 ? "" : "s"}`, m));
  const schedule = container.querySelector(".pay-schedule");
  const options = container.querySelector(".pay-options");
  const summary = container.querySelector(".pay-summary");
  let method = "cash";
  // Starting term: 8 years for a lease, 10 for a loan, or the longest allowed if shorter
  const defaultMonths = {
    lease: Math.min(96, leaseMaxMonths(deal.kind, deal.ageYears)),
    loan: Math.min(120, loanMax),
  };

  function choice() {
    return { method, months: Number(years.value) * 12 + Number(monthsSelect.value), schedule: schedule.value };
  }

  function refresh() {
    options.classList.toggle("hidden", method === "cash");
    const quote = quoteDeal(deal, choice());
    const per = method === "cash" ? "" : PAY_SCHEDULES[quote.schedule].per;
    let rows = "";
    if (method === "cash") {
      rows = `<span>Price</span><span>${money(quote.upfront)}</span>`;
    } else if (method === "lease") {
      rows = `
        <span>Rent</span><span>${money(quote.payment)} per ${per}${per === "month" ? "" : ` (${money(quote.monthly)} a month)`}</span>
        <span>Security deposit</span><span>${money(quote.deposit)} (paid back when returned)</span>
        <span>Pay now</span><span>${money(quote.upfront)} (deposit + first rent)</span>
        <span>Total rent</span><span>${money(quote.total)} over ${formatTerm(quote.months)}</span>
        <span>Early return</span><span>${L.earlyReturnMonths} months' rent penalty</span>
        <span>Credit rating</span><span>${creditTerms().rating}/10: deposit of ${leaseDepositMonths(deal.kind)} months' rent</span>`;
    } else {
      rows = `
        <span>Down payment</span><span>${money(quote.down)} (${Math.round(quote.down / deal.value * 100)}%)</span>
        <span>Loan</span><span>${money(quote.principal)} at ${(quote.annual * 100).toFixed(1)}% a year</span>
        <span>Payment</span><span>${money(quote.payment)} per ${per} (${quote.count.toLocaleString()} payments)</span>
        <span>Total interest</span><span>${money(quote.interest)}</span>
        <span>Bank will lend</span><span>up to ${money(borrowingRoom())}</span>
        <span>Credit rating</span><span>${creditTerms().rating}/10: ${creditRateText()}</span>`;
    }
    if (quote.problem) rows += `<span class="row-bad">Not possible</span><span class="row-bad">${quote.problem}</span>`;
    summary.innerHTML = rows;
    onChange();
  }

  container.querySelectorAll(`input[name=${group}]`).forEach(radio => {
    radio.addEventListener("change", () => {
      method = radio.value;
      if (method !== "cash") {
        years.value = Math.floor(defaultMonths[method] / 12);
        monthsSelect.value = defaultMonths[method] % 12;
      }
      refresh();
    });
  });
  [years, monthsSelect, schedule].forEach(el => el.addEventListener("change", refresh));
  if (only) {
    method = only;
    container.querySelector(`input[value=${only}]`).checked = true;
    years.value = Math.floor(defaultMonths[method] / 12);
    monthsSelect.value = defaultMonths[method] % 12;
  }
  refresh();

  return {
    choice,
    quote: () => quoteDeal(deal, choice()),
    refresh,
  };
}

// Can this quote be signed now? Returns "" or the reason it can't
function quoteProblem(quote) {
  if (quote.problem) return quote.problem;
  if (state.money < quote.upfront) return `You need ${money(quote.upfront)} to pay now.`;
  return "";
}

// Button text in the order dialogs
function quoteButtonLabel(quote) {
  if (quote.method === "lease") return `Lease (pay ${money(quote.upfront)} now)`;
  if (quote.method === "loan") return `Buy with loan (pay ${money(quote.upfront)} now)`;
  return `Buy for ${money(quote.upfront)}`;
}

// ---------- A small dialog for used planes (they keep their seating) ----------
let dealDialog = null;

// extra (optional): { only: "lease", label: quote => button text, rows: quote => extra summary html }
function openDealDialog(title, note, deal, onConfirm, extra) {
  extra = extra || {};
  let box = document.getElementById("deal-dialog");
  if (!box) {
    box = document.createElement("div");
    box.id = "deal-dialog";
    box.className = "picker hidden";
    box.innerHTML = `
      <div class="picker-box cabin-box">
        <div class="picker-head"><strong id="deal-title"></strong><button id="deal-x">✕</button></div>
        <p id="deal-note" class="shop-sub"></p>
        <div id="deal-chooser"></div>
        <div id="deal-extra" class="specs"></div>
        <div class="rd-buttons">
          <button id="deal-confirm" class="big-btn"></button>
          <button id="deal-cancel">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(box);
    document.getElementById("deal-x").addEventListener("click", closeDealDialog);
    document.getElementById("deal-cancel").addEventListener("click", closeDealDialog);
    box.addEventListener("click", event => { if (event.target === box) closeDealDialog(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape") closeDealDialog(); });
    document.getElementById("deal-confirm").addEventListener("click", () => {
      if (!dealDialog) return;
      if (dealDialog.onConfirm(dealDialog.chooser.choice()) !== false) closeDealDialog();
    });
  }
  document.getElementById("deal-title").textContent = title;
  document.getElementById("deal-note").textContent = note;
  dealDialog = { onConfirm, extra };
  dealDialog.chooser = buildPaymentChooser(document.getElementById("deal-chooser"), deal, refreshDealButton, extra);
  box.classList.remove("hidden");
  refreshDealButton();
}

function refreshDealButton() {
  if (!dealDialog || !dealDialog.chooser) return;
  const quote = dealDialog.chooser.quote();
  const extra = dealDialog.extra;
  const button = document.getElementById("deal-confirm");
  button.textContent = extra.label ? extra.label(quote) : quoteButtonLabel(quote);
  button.disabled = Boolean(extra.problem ? extra.problem(quote) : quoteProblem(quote));
  document.getElementById("deal-extra").innerHTML = extra.rows ? extra.rows(quote) : "";
}

function closeDealDialog() {
  const box = document.getElementById("deal-dialog");
  if (box) box.classList.add("hidden");
  dealDialog = null;
}

// ---------- Extending a lease (Fleet page) ----------
function openExtendLeaseDialog(plane) {
  const contract = contractOf(plane);
  if (!contract || contract.type !== "lease") return;
  let box = document.getElementById("extend-dialog");
  if (!box) {
    box = document.createElement("div");
    box.id = "extend-dialog";
    box.className = "picker hidden";
    box.innerHTML = `
      <div class="picker-box cabin-box">
        <div class="picker-head"><strong id="extend-title"></strong><button id="extend-x">✕</button></div>
        <p class="shop-sub">The rent is worked out again from what the plane is worth today.</p>
        <label>Extend by
          <select id="extend-years"></select>
          <select id="extend-months"></select>
        </label>
        <p id="extend-summary"></p>
        <div class="rd-buttons">
          <button id="extend-confirm" class="big-btn">Extend lease</button>
          <button id="extend-cancel">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(box);
    const years = document.getElementById("extend-years");
    const months = document.getElementById("extend-months");
    for (let y = 0; y <= 12; y++) years.add(new Option(`${y} year${y === 1 ? "" : "s"}`, y));
    for (let m = 0; m <= 11; m++) months.add(new Option(`${m} month${m === 1 ? "" : "s"}`, m));
    const close = () => { box.classList.add("hidden"); box.planeId = null; };
    document.getElementById("extend-x").addEventListener("click", close);
    document.getElementById("extend-cancel").addEventListener("click", close);
    box.addEventListener("click", event => { if (event.target === box) close(); });
    [years, months].forEach(el => el.addEventListener("change", () => refreshExtendDialog()));
    document.getElementById("extend-confirm").addEventListener("click", () => {
      const p = planeById(box.planeId);
      if (!p) return close();
      const problem = extendLease(p, extendMonthsChosen());
      if (problem) toastError("Can't extend", problem);
      else close();
    });
  }
  box.planeId = plane.id;
  document.getElementById("extend-title").textContent = `Extend the lease of ${plane.name}`;
  document.getElementById("extend-years").value = 1;
  document.getElementById("extend-months").value = 0;
  box.classList.remove("hidden");
  refreshExtendDialog();
}

function extendMonthsChosen() {
  return Number(document.getElementById("extend-years").value) * 12 +
         Number(document.getElementById("extend-months").value);
}

function refreshExtendDialog() {
  const box = document.getElementById("extend-dialog");
  const plane = box && planeById(box.planeId);
  const contract = plane && contractOf(plane);
  if (!contract) return;
  const add = extendMonthsChosen();
  const leftMonths = Math.max(0, (contract.endMs - state.clockMs) / MONTH_MS);
  const model = modelOf(plane);
  const value = model ? marketValue(model, plane.maint.cycles) : contract.value;
  const monthly = leaseMonthlyRent(value, planeAgeYears(plane), Math.round(leftMonths + add));
  const maxMonths = leaseMaxMonths("used", planeAgeYears(plane));
  const tooLong = leftMonths + add > maxMonths;
  document.getElementById("extend-summary").textContent = add < 1
    ? "Choose how long to extend."
    : tooLong
      ? `Too long: this plane can't be leased for more than ${formatTerm(maxMonths)} from today.`
      : `New end: ${formatDate(contract.endMs + add * MONTH_MS)}. New rent: ${money(monthly)} a month ` +
        `(now ${money(contract.monthly)}).`;
  document.getElementById("extend-confirm").disabled = add < 1 || tooLong;
}

// ---------- Sale and leaseback ----------
// Sell a plane you own to a leasing company and lease it straight back: you get cash
// now and keep flying the plane, but pay rent from now on. Airlines do this a lot.
function saleLeasebackPrice(plane) {
  const model = modelOf(plane);
  const value = model ? marketValue(model, plane.maint.cycles) : (plane.price || 0);
  const condition = 1 - 0.3 * plane.maint.wear / 100;
  return Math.round(value * condition * CONFIG.saleLeaseback.priceShare);
}

// What you get in cash: the price, minus any loan on the plane, minus the deposit and first rent
function saleLeasebackNet(plane, quote) {
  const contract = contractOf(plane);
  const loan = contract && contract.type === "loan" ? contract.balance : 0;
  return saleLeasebackPrice(plane) - loan - quote.upfront;
}

function saleLeasebackProblem(plane, quote) {
  if (!planeById(plane.id)) return "The plane is gone.";
  const contract = contractOf(plane);
  if (contract && contract.type === "lease") return "This plane is already leased.";
  if (quote.problem) return quote.problem;
  const net = saleLeasebackNet(plane, quote);
  if (net < 0 && state.money + net < 0) return `The sale doesn't cover your loan on it: you'd need ${money(-net)} more.`;
  return "";
}

function openSaleLeaseback(plane) {
  const price = saleLeasebackPrice(plane);
  const deal = { kind: "used", value: price, ageYears: planeAgeYears(plane) };
  const contract = contractOf(plane);
  const loan = contract && contract.type === "loan" ? contract.balance : 0;
  openDealDialog(`Sale and leaseback: ${plane.name}`,
    `A leasing company buys ${plane.name} for ${money(price)} (${Math.round(CONFIG.saleLeaseback.priceShare * 100)}% of its value) ` +
    `and leases it straight back to you. It stays in your fleet, but you pay rent and give it back when the lease ends.`,
    deal,
    choice => saleLeaseback(plane, choice) ? undefined : false,
    {
      only: "lease",
      label: quote => `Sell and lease back (get ${money(saleLeasebackNet(plane, quote))})`,
      problem: quote => saleLeasebackProblem(plane, quote),
      rows: quote => `
        <span>Sale price</span><span>${money(price)}</span>` +
        (loan > 0 ? `<span>Loan paid off</span><span>-${money(loan)}</span>` : "") + `
        <span>Deposit and first rent</span><span>-${money(quote.upfront)}</span>
        <span>You get now</span><span>${formatMoney(saleLeasebackNet(plane, quote))}</span>`,
    });
}

// Returns true if it was done
function saleLeaseback(plane, choice) {
  const price = saleLeasebackPrice(plane);
  const deal = { kind: "used", value: price, ageYears: planeAgeYears(plane) };
  const quote = quoteDeal(deal, choice);
  const problem = saleLeasebackProblem(plane, quote);
  if (problem) { toastError("Can't do that", problem); return false; }

  // 1. The leasing company pays for the plane; any loan on it is paid off first
  const old = contractOf(plane);
  const loan = old && old.type === "loan" ? old.balance : 0;
  changeMoney(price - loan);
  book("aircraftSold", price);
  book("loanPrincipal", loan);
  if (old) removeContract(old);
  // 2. The lease starts right away (signContract takes the deposit and first rent)
  const id = signContract(deal, quote, plane.modelId);
  startContract(id, plane);
  plane.price = price;

  const net = price - loan - quote.upfront;
  addLog(`Sale and leaseback of ${plane.name}: sold for ${money(price)}` +
         (loan > 0 ? `, loan of ${money(loan)} paid off` : "") +
         `, leased back for ${formatTerm(quote.months)} at ${money(quote.monthly)} a month`);
  toastSuccess("Sale and leaseback done", `${plane.name}: you got ${formatMoney(net)} and now lease it for ${money(quote.payment)} per ${PAY_SCHEDULES[quote.schedule].per}.`);
  render();
  return true;
}

// ---------- Finance panel ----------
function renderContractsPanel() {
  const box = document.getElementById("finance-contracts");
  if (!box) return;
  const contracts = state.contracts.slice().sort((a, b) => (a.nextDueMs || Infinity) - (b.nextDueMs || Infinity));
  const deposits = state.contracts.filter(c => c.type === "lease").reduce((s, c) => s + c.deposit, 0);
  let html = `<div class="specs">
    <span>Owed to banks</span><span>${money(loanBalanceTotal())}</span>
    <span>The bank will lend</span><span>up to ${money(borrowingRoom())} more</span>
    <span>Lease deposits held</span><span>${money(deposits)}</span>
  </div>`;
  if (contracts.length === 0) {
    html += "<p class='hint'>No leases or loans. Choose Lease or Bank loan when you buy a plane in the shop.</p>";
  }
  html += contracts.map(c => {
    const plane = planeById(c.planeId);
    const model = PLANE_MODELS.find(m => m.id === c.modelId);
    const name = plane ? `${plane.name} (${model ? model.name : ""})` : `${model ? model.name : "Plane"} (on order)`;
    const per = PAY_SCHEDULES[c.schedule].per;
    let line = c.type === "lease"
      ? `Lease · ${money(c.payment)} per ${per}` + (c.endMs ? ` · ends ${formatDate(c.endMs)}` : "")
      : `Loan · ${money(c.payment)} per ${per} · ${money(c.balance)} owed at ${(c.annual * 100).toFixed(1)}%`;
    if (c.nextDueMs) line += ` · next payment ${formatStamp(c.nextDueMs)}`;
    let warning = "";
    if (c.overdueSinceMs !== null && c.overdueSinceMs !== undefined) {
      warning = `<br><span class="row-bad">Unpaid! Repossessed on ${formatStamp(c.overdueSinceMs + CONFIG.paymentGraceDays * DAY_MS)} ` +
                `unless your balance is back within your overdraft.</span>`;
    }
    return `<div class="finance-route"><strong>${name}</strong><br>${line}${warning}</div>`;
  }).join("");
  setHtmlIfChanged(box, html);
}
