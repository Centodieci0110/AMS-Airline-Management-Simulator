// ---------- Maintenance ----------

// Turns a 1 to 10 rating into a multiplier: 5 gives 1, and every 3 steps up doubles it
// (1 gives 0.4, 10 gives 3.2).
function ratingFactor(rating) {
  return Math.pow(2, ((rating || 5) - 5) / 3);
}

function newMaintenance() {
  return {
    cycles: 0,   // pressurization cycles (one per flight), over the whole life of the plane
    hours: 0,    // flight hours, over the whole life of the plane
    wear: 0,     // 0 (like new) to 100 (worn out)
    job: null,   // the check or repair in progress
    since: {     // use since the last check of each kind
      a: { hours: 0, flights: 0 },
      c: { hours: 0, flights: 0 },
      d: { hours: 0, flights: 0 },
    },
  };
}

function ensureMaint(plane) {
  if (!plane.maint) plane.maint = newMaintenance();
}

// How much maintenance costs for this model compared with an A320, from its real size
function maintSizeFactor(model) {
  const a320 = AIRCRAFT_SIZE_M["A320"];
  const own = AIRCRAFT_SIZE_M[model.id] || a320;
  return Math.pow((own.wingspanM * own.lengthM) / (a320.wingspanM * a320.lengthM), MAINTENANCE_COSTS.sizeExponent);
}

// A bill with the price of the parts changed by how hard they are to find
function withPartsPrice(cost, partsShare, parts) {
  return cost * (1 - partsShare + partsShare * parts.costFactor);
}

// The maintenance numbers of a plane's model, with defaults for anything not filled in
function maintSpec(plane) {
  const model = modelOf(plane) || {};
  const defaults = MAINTENANCE_DEFAULTS[model.category] || MAINTENANCE_DEFAULTS["Narrowbody"];
  const sizeFactor = maintSizeFactor(model);
  const parts = partsSpec(model);

  const spec = {
    cycleLimit: model.pressurizationCycleLimit || defaults.cycleLimit,
    maintRating: model.maintenanceRating || 5,
    repairRating: model.repairCostRating || 5,
    sizeFactor: sizeFactor,
    parts: parts,
    checks: {},
  };

  ["a", "c", "d"].forEach(key => {
    const hours = model[`${key}CheckIntervalHours`];
    const flights = model[`${key}CheckIntervalFlights`];
    const own = Boolean(hours || flights);   // if either interval is given, the defaults are not used
    spec.checks[key] = {
      intervalHours: own ? (hours || 0) : defaults[key].hours,
      intervalFlights: own ? (flights || 0) : defaults[key].flights,
      cost: withPartsPrice(model[`${key}CheckCost`] || MAINTENANCE_COSTS[key].cost * sizeFactor,
                           MAINTENANCE_COSTS[key].partsShare, parts),
      downtimeHours: (model[`${key}CheckDowntimeHours`] || defaults[key].downtime) * parts.checkTime,
    };
  });
  return spec;
}

// How much of its pressurization life the plane has used (1 = at the limit)
function lifeFraction(plane) {
  return plane.maint.cycles / maintSpec(plane).cycleLimit;
}

// Older planes cost more: up to x2 at the cycle limit
function ageFactor(plane) {
  return 1 + CONFIG.ageCostFactor * Math.min(lifeFraction(plane), 1.5);
}

// How much of a check's interval is used (1 = due, 1.1 = grounded)
function checkProgress(plane, key) {
  const spec = maintSpec(plane).checks[key];
  const since = plane.maint.since[key];
  const parts = [];
  if (spec.intervalHours) parts.push(since.hours / spec.intervalHours);
  if (spec.intervalFlights) parts.push(since.flights / spec.intervalFlights);
  return parts.length > 0 ? Math.max(...parts) : 0;
}

function checkCost(plane, key) {
  return Math.round(maintSpec(plane).checks[key].cost * ageFactor(plane) * hubMaintFactor(plane) *
                    engineMaintFactor(plane));
}

// Game minutes the plane is out of service for a check
function checkMinutes(plane, key) {
  const spec = maintSpec(plane);
  return spec.checks[key].downtimeHours * 60 * Math.sqrt(ratingFactor(spec.maintRating)) * hubMaintFactor(plane) *
         staffCheckTimeFactor(plane);   // too few mechanics: it takes longer (staff.js)
}

// The condition of the airframe: "100.0%" is like new, "0.0%" is worn out (the opposite of wear)
function conditionText(plane) { return `${(100 - plane.maint.wear).toFixed(1)}%`; }

// Returns "" if the plane may fly, otherwise the reason it is grounded
function groundedReason(plane) {
  if (plane.grounded) return "parked by you";
  if (plane.maint.cycles >= maintSpec(plane).cycleLimit) {
    return "It has reached its pressurization cycle limit";
  }
  for (const key of ["d", "c", "a"]) {
    if (checkProgress(plane, key) >= 1 + CONFIG.checkTolerance) {
      return `${key.toUpperCase()} check overdue`;
    }
  }
  return "";
}

// A short line for the plane card
function maintenanceSummary(plane) {
  const m = plane.maint;
  const spec = maintSpec(plane);
  const due = ["a", "c", "d"].filter(key => checkProgress(plane, key) >= 1).map(key => key.toUpperCase());
  let text = `Airframe condition ${conditionText(plane)} · ${m.cycles.toLocaleString()} of ${spec.cycleLimit.toLocaleString()} cycles`;
  if (lifeFraction(plane) >= 0.9) text += " · near end of life";
  if (due.length > 0) text += ` · ${due.join(", ")} check due`;
  return text;
}

// "A check: 62% (310 / 500 h, 210 / 600 flights)"
function checkText(plane, key) {
  const spec = maintSpec(plane).checks[key];
  const since = plane.maint.since[key];
  const parts = [];
  if (spec.intervalHours) {
    parts.push(`${Math.floor(since.hours).toLocaleString()} / ${spec.intervalHours.toLocaleString()} h`);
  }
  if (spec.intervalFlights) {
    parts.push(`${Math.floor(since.flights).toLocaleString()} / ${spec.intervalFlights.toLocaleString()} flights`);
  }
  const progress = checkProgress(plane, key);
  let flag = "";
  if (progress >= 1 + CONFIG.checkTolerance) flag = " - OVERDUE, out of service";
  else if (progress >= 1) flag = " - DUE";
  return `${key.toUpperCase()} check: ${Math.round(progress * 100)}% (${parts.join(", ")})${flag}`;
}

// ---------- Doing the work ----------
// Returns a message to show the player
function startCheck(plane, key) {
  if (plane.status !== "idle") {
    return "The plane must be parked and ready: not flying, turning around or already in maintenance.";
  }
  const cost = checkCost(plane, key);
  if (state.money < cost) return "Not enough money.";

  const minutes = checkMinutes(plane, key);
  changeMoney(-cost);
  state.finance.checks += cost;
  plane.status = "maintenance";
  plane.maint.job = {
    label: `${key.toUpperCase()} check`,
    key: key,
    totalMinutes: minutes,
    minutesLeft: minutes,
  };
  addLog(`${plane.name} started its ${key.toUpperCase()} check ($${cost.toLocaleString()}, ${formatDuration(minutes)})`);
  render();
  return `${key.toUpperCase()} check started.`;
}

// An unscheduled repair after a fault
function startRepair(plane, spec) {
  let roll = Math.random();
  let kind = REPAIR_KINDS[REPAIR_KINDS.length - 1];
  for (const k of REPAIR_KINDS) {
    if (roll < k.chance) {
      kind = k;
      break;
    }
    roll -= k.chance;
  }

  const cost = Math.round(withPartsPrice(kind.cost * spec.sizeFactor, MAINTENANCE_COSTS.repairPartsShare, spec.parts) *
                          ratingFactor(spec.repairRating) * ageFactor(plane) * engineMaintFactor(plane));
  // First the plane waits for the parts, then the work starts
  const waitMinutes = randomBetween(...spec.parts.repairWaitH) * 60 * kind.partsWait;
  const minutes = waitMinutes + kind.downtimeHours * 60 * (0.8 + Math.random() * 0.4);

  changeMoney(-cost);   // a repair has to be paid, even if the money runs out
  state.finance.repairs += cost;
  plane.status = "maintenance";
  plane.maint.job = {
    label: `${kind.name} repair`,
    totalMinutes: minutes,
    minutesLeft: minutes,
    waitMinutes: waitMinutes,
  };
  addLog(`Fault found on ${plane.name}: ${kind.name} repair, $${cost.toLocaleString()}, ` +
         `out of service for ${formatDuration(minutes)}` +
         (waitMinutes >= 60 ? ` (${formatDuration(waitMinutes)} of it waiting for parts)` : ""));
}

// Called after every landing: counts the flight, adds wear, and may find a fault
function recordLanding(plane, hours) {
  const m = plane.maint;
  const spec = maintSpec(plane);
  const factor = ratingFactor(spec.maintRating) * ageFactor(plane);

  m.hours += hours;
  m.cycles += 1;
  m.wear = Math.min(100, m.wear + (CONFIG.wearPerFlightHour * hours + CONFIG.wearPerCycle) * factor);
  ["a", "c", "d"].forEach(key => {
    m.since[key].hours += hours;
    m.since[key].flights += 1;
  });

  const overdue = ["a", "c", "d"].some(key => checkProgress(plane, key) >= 1);
  const chance = CONFIG.failurePerFlight * factor * engineMaintFactor(plane) * (0.5 + m.wear / 25) * staffFaultFactor(plane) *
                 (overdue ? CONFIG.overdueFailureFactor : 1);
  if (Math.random() < Math.min(chance, 0.5)) startRepair(plane, spec);
}

// Called every game step for a plane in maintenance
function tickMaintenance(plane, minutes) {
  const job = plane.maint.job;
  if (!job) {
    plane.status = "idle";
    return;
  }
  job.minutesLeft -= minutes;
  if (job.minutesLeft <= 0) finishJob(plane);
}

function finishJob(plane) {
  const m = plane.maint;
  const job = m.job;

  if (job.key) {   // a scheduled check
    const includes = { a: ["a"], c: ["a", "c"], d: ["a", "c", "d"] }[job.key];
    includes.forEach(key => { m.since[key] = { hours: 0, flights: 0 }; });
    const reduction = { a: 10, c: 40, d: 100 }[job.key];
    const floor = 25 * Math.min(1, lifeFraction(plane));   // an old plane never gets fully like new
    m.wear = Math.max(floor, m.wear - reduction);
  }

  if (job.refit) setSeatConfig(plane, job.refit);   // a cabin refit: the new seating takes effect now
  m.job = null;
  plane.status = "idle";
  addLog(`${plane.name} is back in service after its ${job.label}`);
}

// ---------- The Maintenance panel ----------
const maintEls = {};   // plane id -> its row on the panel

function buildMaintenanceRow(plane) {
  const root = document.createElement("div");
  root.className = "maint-row";
  root.innerHTML = `
    <h3></h3>
    <p class="m-parts">Parts availability: ${partsBadge(modelOf(plane) || {})}
      (${partsEffectText(modelOf(plane) || {})})</p>
    <p class="m-state"></p>
    <progress class="m-job" max="100" value="0"></progress>
    <div class="m-checks"></div>
    <p class="m-info"></p>
    <div class="m-buttons"></div>
    <p class="m-message"></p>`;

  const els = {
    root: root,
    name: root.querySelector("h3"),
    state: root.querySelector(".m-state"),
    job: root.querySelector(".m-job"),
    info: root.querySelector(".m-info"),
    message: root.querySelector(".m-message"),
    checks: {},
    buttons: {},
  };

  ["a", "c", "d"].forEach(key => {
    const line = document.createElement("p");
    const bar = document.createElement("progress");
    bar.max = 120;
    bar.value = 0;
    root.querySelector(".m-checks").append(line, bar);
    els.checks[key] = { line: line, bar: bar };

    const button = document.createElement("button");
    button.addEventListener("click", () => {
      els.message.textContent = startCheck(plane, key);
    });
    root.querySelector(".m-buttons").appendChild(button);
    els.buttons[key] = button;
  });

  const seatButton = document.createElement("button");
  seatButton.textContent = "Change seating";
  seatButton.addEventListener("click", () => openRefitDialog(plane));
  root.querySelector(".m-buttons").appendChild(seatButton);
  els.seatButton = seatButton;

  const planButton = document.createElement("button");
  planButton.textContent = "Plan in schedule";
  planButton.addEventListener("click", () => openScheduleDialog(plane));
  root.querySelector(".m-buttons").appendChild(planButton);

  document.getElementById("maintenance").appendChild(root);
  maintEls[plane.id] = els;
  watchCard(root, () => renderMaintenanceRow(plane, els));   // pages.js
}

function removeMaintenanceRow(planeId) {
  if (!maintEls[planeId]) return;
  unwatchCard(maintEls[planeId].root);
  maintEls[planeId].root.remove();
  delete maintEls[planeId];
}

function renderMaintenance() {
  if (openPanel !== "maintenance") return;   // showPanel draws it when it is opened
  state.planes.forEach(plane => {
    const els = maintEls[plane.id];
    if (els && showCard(els.root, true)) renderMaintenanceRow(plane, els);
  });
}

function renderMaintenanceRow(plane, els) {
  const m = plane.maint;
  const spec = maintSpec(plane);
  setTextIfChanged(els.name, `${plane.name} · ${plane.modelName}`);

  if (plane.status === "maintenance" && m.job) {
    const remaining = Math.max(0, m.job.minutesLeft);
    const partsLeft = (m.job.waitMinutes || 0) - (m.job.totalMinutes - m.job.minutesLeft);
    const waiting = partsLeft > 0 ? ` (waiting ${formatDuration(partsLeft)} for parts)` : "";
    setTextIfChanged(els.state, `${m.job.label}${waiting}: back in service at ` +
      `${formatStamp(state.clockMs + remaining * 60000)} (in ${formatDuration(remaining)}${realTimeNote(remaining)})`);
    els.job.value = 100 - (m.job.minutesLeft / m.job.totalMinutes) * 100;
  } else {
    const grounded = groundedReason(plane);
    setTextIfChanged(els.state, grounded ? `Out of service: ${grounded}` : "In service");
    els.job.value = 0;
  }

  ["a", "c", "d"].forEach(key => {
    const progress = checkProgress(plane, key);
    setTextIfChanged(els.checks[key].line, checkText(plane, key));
    els.checks[key].line.className = progress >= 1 ? "due" : "";
    els.checks[key].bar.value = Math.min(120, progress * 100);
    setTextIfChanged(els.buttons[key], `${key.toUpperCase()} check ($${checkCost(plane, key).toLocaleString()}, ${formatDuration(checkMinutes(plane, key))})`);
    els.buttons[key].disabled = plane.status !== "idle";
  });

  els.seatButton.disabled = plane.status !== "idle";

  setTextIfChanged(els.info,
    `Airframe condition ${conditionText(plane)} · cycles ${m.cycles.toLocaleString()} / ${spec.cycleLimit.toLocaleString()} ` +
    `(${Math.round(lifeFraction(plane) * 100)}% of life) · maintenance rating ${spec.maintRating}/10 · ` +
    `repair cost rating ${spec.repairRating}/10 · age cost factor ×${ageFactor(plane).toFixed(2)}`);
}
