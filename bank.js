// ---------- Bank: overdraft and credit line ----------
// Overdraft: forced payments (rent, loan payments, repairs, hub costs...) may take your
//   balance below zero down to your overdraft limit before a lease or loan payment counts
//   as missed. You pay interest on a negative balance. It does NOT let you buy things:
//   voluntary purchases still need money.
// Credit line: the bank lends you cash whenever you want, up to a limit. You pay interest
//   on what you have drawn and pay it back whenever you like.
// Both limits are a share of your airline's net worth and depend on your credit rating
// (CONFIG.creditRatings). Interest is charged once a game day.

function bankState() {
  if (!state.bank) state.bank = { drawn: 0, day: null, overdraftLimit: null, creditLimit: null, reviewDay: null };
  const b = state.bank;
  if (!Number.isFinite(b.drawn) || b.drawn < 0) b.drawn = 0;
  return b;
}

function overdraftRate() { return Math.max(0.01, CONFIG.bank.overdraftRate + creditTerms().rateExtra); }
function creditLineRate() { return Math.max(0.01, CONFIG.bank.creditLineRate + creditTerms().rateExtra); }

// Like a real bank facility, the limits are agreed for a while: a higher limit applies
// at once, but the bank only cuts them at its review every CONFIG.bank.reviewDays.
// (Without this, one bad day could cut the overdraft right when you need it.)
// They are worked out once a day, not every game step, because counting up the
// airline's net worth is slow with a big fleet.
function refreshBankLimits() {
  const b = bankState();
  const terms = creditTerms();
  // net worth without the credit line, so drawing from it does not change the limit
  const worth = Math.max(0, netWorth() + b.drawn);
  const od = Math.floor(worth * terms.overdraft);
  const cl = Math.floor(worth * terms.creditLine);
  const day = Math.floor(state.clockMs / DAY_MS);
  const review = b.reviewDay === undefined || b.reviewDay === null || day - b.reviewDay >= CONFIG.bank.reviewDays || day < b.reviewDay;
  if (review) b.reviewDay = day;
  b.overdraftLimit = review || b.overdraftLimit === null ? od : Math.max(b.overdraftLimit, od);
  b.creditLimit = review || b.creditLimit === null ? cl : Math.max(b.creditLimit, cl);
}

function overdraftLimit() {
  const b = bankState();
  if (b.overdraftLimit === null || b.overdraftLimit === undefined) refreshBankLimits();
  return b.overdraftLimit;
}

function creditLineLimit() {
  const b = bankState();
  if (b.creditLimit === null || b.creditLimit === undefined) refreshBankLimits();
  return b.creditLimit;
}

function creditLineAvailable() {
  return Math.max(0, creditLineLimit() - bankState().drawn);
}

// Interest per month at today's balances (for the credit score's cash part).
// Uses the base rates: the credit score can't ask for the rating it is working out.
function bankMonthlyInterest() {
  const b = bankState();
  return (b.drawn * CONFIG.bank.creditLineRate + Math.max(0, -state.money) * CONFIG.bank.overdraftRate) / 12;
}

// Called every game step: once a game day it charges interest and updates the limits
function processBank() {
  const b = bankState();
  const day = Math.floor(state.clockMs / DAY_MS);
  if (b.day === null || day < b.day) { b.day = day; refreshBankLimits(); return; }
  if (day === b.day) return;
  const days = day - b.day;
  b.day = day;

  const interest = Math.round(
    (Math.max(0, -state.money) * overdraftRate() + b.drawn * creditLineRate()) * days / 365.25);
  if (interest > 0) {
    changeMoney(-interest);   // forced, like all interest
    state.finance.bankInterest = (state.finance.bankInterest || 0) + interest;
  }

  refreshBankLimits();

  // If the limit fell below what you owe (a worse rating, or the airline is worth less),
  // the bank takes the extra back a little every day
  const excess = b.drawn - b.creditLimit;
  if (excess > 0) {
    const part = Math.min(excess, Math.ceil(excess / CONFIG.bank.excessRepayDays * days));
    changeMoney(-part);
    book("creditLine", -part);
    b.drawn -= part;
    addLog(`The bank took back $${part.toLocaleString()} of your credit line: it is over your limit.`);
  }
}

// ---------- Player actions ----------
function drawCreditLine(amount) {
  amount = Math.floor(amount);
  const b = bankState();
  refreshBankLimits();
  if (!(amount >= CONFIG.bank.creditLineMin)) {
    return `The smallest amount is $${CONFIG.bank.creditLineMin.toLocaleString()}.`;
  }
  if (amount > creditLineAvailable()) {
    return `You can draw at most $${creditLineAvailable().toLocaleString()} right now.`;
  }
  changeMoney(amount);
  book("creditLine", amount);
  b.drawn += amount;
  addLog(`Drew $${amount.toLocaleString()} from the credit line`);
  toastSuccess("Money borrowed", `$${amount.toLocaleString()} from your credit line at ${(creditLineRate() * 100).toFixed(1)}% a year.`);
  render();
  return "";
}

function repayCreditLine(amount) {
  const b = bankState();
  amount = Math.min(Math.floor(amount), b.drawn);
  if (!(amount > 0)) return "Nothing to repay.";
  if (amount < Math.min(CONFIG.bank.creditLineMin, b.drawn)) {
    return `The smallest amount is $${Math.min(CONFIG.bank.creditLineMin, b.drawn).toLocaleString()}.`;
  }
  if (state.money < amount) return "You don't have that much money.";
  changeMoney(-amount);
  book("creditLine", -amount);
  b.drawn -= amount;
  refreshBankLimits();
  addLog(`Repaid $${amount.toLocaleString()} of the credit line`);
  toastSuccess("Credit line repaid", `$${amount.toLocaleString()} paid back.` +
    (b.drawn > 0 ? ` $${b.drawn.toLocaleString()} still drawn.` : ""));
  render();
  return "";
}

// ---------- Finance panel (built once, then only updated, so the buttons keep working) ----------
let bankUI = null;

function buildBankPanel() {
  const box = document.getElementById("finance-bank");
  if (!box || bankUI) return;
  box.innerHTML = `
    <div class="specs">
      <span>Overdraft limit</span><span class="bank-od"></span>
      <span>Overdraft used</span><span class="bank-od-used"></span>
      <span>Credit line</span><span class="bank-cl"></span>
      <span>Drawn</span><span class="bank-drawn"></span>
    </div>
    <div class="bank-row">
      <input type="number" class="bank-amount" min="0" step="100000" placeholder="Amount in $">
      <button class="bank-draw">Borrow</button>
      <button class="bank-repay">Repay</button>
      <button class="bank-repay-all">Repay all</button>
    </div>
    <p class="hint bank-review"></p>
    <p class="hint">The overdraft only covers forced payments like rent, loan payments and repairs. It doesn't pay for purchases. A lease or loan payment only counts as missed when your balance goes past the overdraft. The credit line gives you cash now, and you pay it back whenever you like. Interest on both is charged daily.</p>`;
  bankUI = {
    od: box.querySelector(".bank-od"),
    odUsed: box.querySelector(".bank-od-used"),
    cl: box.querySelector(".bank-cl"),
    drawn: box.querySelector(".bank-drawn"),
    review: box.querySelector(".bank-review"),
    amount: box.querySelector(".bank-amount"),
    draw: box.querySelector(".bank-draw"),
    repay: box.querySelector(".bank-repay"),
    repayAll: box.querySelector(".bank-repay-all"),
  };
  const amount = () => Number(bankUI.amount.value);
  bankUI.draw.addEventListener("click", () => {
    const problem = drawCreditLine(amount());
    if (problem) toastError("Can't borrow", problem); else bankUI.amount.value = "";
  });
  bankUI.repay.addEventListener("click", () => {
    const problem = repayCreditLine(amount());
    if (problem) toastError("Can't repay", problem); else bankUI.amount.value = "";
  });
  bankUI.repayAll.addEventListener("click", () => {
    const problem = repayCreditLine(bankState().drawn);
    if (problem) toastError("Can't repay", problem);
  });
}

function renderBankPanel() {
  buildBankPanel();
  if (!bankUI) return;
  const b = bankState();
  const used = Math.max(0, -state.money);
  setTextIfChanged(bankUI.od, overdraftLimit() > 0
    ? `$${overdraftLimit().toLocaleString()} at ${(overdraftRate() * 100).toFixed(1)}% a year`
    : "None with your credit rating");
  setTextIfChanged(bankUI.odUsed, `$${used.toLocaleString()}` + (used > overdraftLimit() ? " (past the limit!)" : ""));
  setTextIfChanged(bankUI.cl, creditLineLimit() > 0
    ? `$${creditLineLimit().toLocaleString()} at ${(creditLineRate() * 100).toFixed(1)}% a year`
    : "None with your credit rating");
  setTextIfChanged(bankUI.drawn, `$${b.drawn.toLocaleString()} · $${creditLineAvailable().toLocaleString()} more available`);
  if (b.reviewDay !== null && b.reviewDay !== undefined) {
    setTextIfChanged(bankUI.review, `Higher limits apply at once. The bank can lower them at its next review on ` +
      `${formatDate((b.reviewDay + CONFIG.bank.reviewDays) * DAY_MS)}.`);
  }
  bankUI.draw.disabled = creditLineAvailable() < CONFIG.bank.creditLineMin;
  bankUI.repay.disabled = b.drawn <= 0;
  bankUI.repayAll.disabled = b.drawn <= 0 || state.money < b.drawn;
}
