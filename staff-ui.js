// ---------- The Staff page, and the window to manage one job at one base ----------
const staffView = { base: null };
let staffDialog = null;   // { base, job, type, pay } while the window is open

function pct(x) { return `${Math.round(x * 100)}%`; }
function usd(x) { return `$${Math.round(x).toLocaleString()}`; }

function satisfactionWord(value) {
  return value >= 80 ? "Very happy" : value >= 62 ? "Satisfied" : value >= 45 ? "Unhappy" : value >= STAFF.disputeBelow ? "Very unhappy" : "Angry";
}
function satisfactionClass(value) { return value >= 62 ? "good" : value >= 45 ? "fair" : "bad"; }

function satisfactionBar(value) {
  return `<div class="st-sat"><span class="st-bar"><i class="st-${satisfactionClass(value)}" style="width:${Math.round(value)}%"></i></span>
    <span>${satisfactionWord(value)} (${Math.round(value)})</span></div>`;
}

function buildStaffPage() {
  // All buttons on the page have a data-act. One listener handles them, because the lists are drawn again when something changes.
  document.getElementById("staff-page").addEventListener("click", event => {
    const button = event.target.closest("[data-act]");
    if (!button || button.disabled) return;
    const d = button.dataset;
    const fail = text => { if (text) toastError("Not possible", text); return Boolean(text); };
    if (d.act === "base") staffView.base = d.id;
    if (d.act === "manage") openStaffDialog(staffView.base, d.id);
    if (d.act === "auto") state.staff.auto = d.id;
    if (d.act === "hire-all") {
      const done = hireAllNeeded();
      if (done.people) toastSuccess("People hired", `${done.people.toLocaleString()} people are in recruitment and training. Cost: ${usd(done.cost)}.`);
      else toastError("Nobody hired", "You don't have enough money for recruitment and training.");
    }
    if (d.act === "bonus" && !fail(payBonus())) toastSuccess("Bonus paid", "Everybody is a bit happier.");
    if (d.act === "exec-hire" && !fail(hireExec(d.id))) toastSuccess("Recruitment started", `The new ${STAFF_EXECS.find(e => e.id === d.id).title} starts in about ${formatDuration(STAFF.execHireHours * 60)}.`);
    if (d.act === "exec-fire") fireExec(d.id);
    if (d.act === "exec-pay") setExecPay(d.id, Number(d.change));
    if (d.act === "agree") {
      setStaffPay(d.base, d.job, staffGroup(d.base, d.job).dispute.pay);
      toastSuccess("Agreement with the union", "They got the pay they asked for.");
    }
    render();
  });

  const select = document.getElementById("staff-country-job");
  STAFF_JOBS.forEach(job => select.add(new Option(job.name + (job.pilot ? " (A320 size)" : ""), job.id)));
  const draw = () => {
    if (!document.getElementById("staff-countries").open) return;
    const codes = [...new Set(AIRPORTS.map(a => a.country))];
    const rows = codes.map(code => {
      const pay = normalPay(select.value, code);
      return { name: pickerCountryName(code), pay, total: pay * (1 + employerCost(code)), months: severanceMonths(code) };
    }).sort((x, y) => y.total - x.total);
    document.getElementById("staff-country-list").innerHTML = `
      <table class="demand-table"><tr><th>Country</th><th>Normal pay</th><th>Cost for you</th><th>Severance</th></tr>
      ${rows.map(r => `<tr><td>${escapeHtml(r.name)}</td><td>${usd(r.pay)}</td><td>${usd(r.total)}</td><td>${r.months} mo.</td></tr>`).join("")}</table>
      <p class="hint">Per year. The cost for you includes what an employer pays on top of the wage. Severance is the months of pay a person gets when you let them go.</p>`;
  };
  select.addEventListener("change", draw);
  document.getElementById("staff-countries").addEventListener("toggle", draw);
}

function renderStaffPage() {
  const s = state.staff;
  if (!s) return;
  if (!state.hubs[staffView.base]) staffView.base = staffHq();
  staffInfo();
  renderStaffTop(s);

  const bases = Object.keys(state.hubs);
  setHtmlIfChanged(document.getElementById("staff-bases"), bases.length < 2 ? `<h3>${escapeHtml(airportLabel(AIRPORT_BY_ID[bases[0]]))}</h3>` : `
    <h3>Your bases</h3>
    <div class="st-tabs">${bases.map(id =>
      `<button data-act="base" data-id="${id}" class="${id === staffView.base ? "active" : ""}">${escapeHtml(AIRPORT_BY_ID[id].city)} · ${baseStaffCount(id).toLocaleString()}</button>`).join("")}</div>`);

  setHtmlIfChanged(document.getElementById("staff-jobs"), STAFF_JOBS
    .filter(job => job.where === "base" || staffView.base === staffHq())
    .map(job => staffJobCard(staffView.base, job)).join(""));

  renderStaffExecs(s);
  setHtmlIfChanged(document.getElementById("staff-events"), `<h3>What happened</h3>` +
    (s.events.map(e => `<div class="al-row"><span class="${e.bad ? "row-bad" : ""}">${escapeHtml(e.text)}</span><span class="hint">${formatStamp(e.ms)}</span></div>`).join("") ||
     `<p class="hint">Nothing yet.</p>`));
}

function renderStaffTop(s) {
  let people = 0, satisfaction = 0, quits = 0;
  const disputes = [];
  eachGroup((group, baseId, jobId) => {
    const n = groupCount(group);
    people += n;
    satisfaction += n * group.sat;
    quits += n * quitRate(group.sat) / 12;
    if (group.dispute || group.strikeUntil) disputes.push({ group, baseId, jobId });
  });
  const shortages = staffShortages();
  const missing = shortages.reduce((sum, x) => sum + x.n, 0);
  const cost = shortages.reduce((sum, x) => sum + hireCost(x.n, x.job, x.type), 0);
  const coming = s.coming.reduce((sum, c) => sum + c.n, 0);
  const average = people ? satisfaction / people : STAFF.satNormal;
  const daily = staffDailyCost();
  const wait = bonusWaitDays();
  const bonus = daily * 7 * STAFF.bonusWeeks;
  const autoText = {
    off: "Nobody is hired unless you do it.",
    replace: "HR hires a new person for everyone who quits. You hire the people for new aircraft.",
    full: "HR checks every day and hires everybody you need, also for aircraft on order.",
  };

  setHtmlIfChanged(document.getElementById("staff-top"), `
    <div class="al-tiles">
      ${airlineTile(staffCount().toLocaleString(), "Employees")}
      ${airlineTile(money(daily), "Wages per day")}
      ${airlineTile(Math.round(average), `Satisfaction: ${satisfactionWord(average).toLowerCase()}`)}
      ${airlineTile(missing.toLocaleString(), "People missing")}
      ${airlineTile(coming.toLocaleString(), "Starting soon")}
      ${airlineTile(`~${quits < 10 ? quits.toFixed(1) : Math.round(quits)}`, "Quit per month")}
    </div>
    ${disputes.map(({ group, baseId, jobId }) => `
      <div class="st-alert"><span><strong>${STAFF_JOB[jobId].name} at ${baseCode(baseId)}</strong> ${group.strikeUntil
        ? `are on strike until ${formatStamp(group.strikeUntil)}.`
        : `go on strike on ${formatStamp(group.dispute.deadlineMs)}.`} They want ${pct(group.dispute.pay)} of normal pay.</span>
        <button data-act="agree" data-base="${baseId}" data-job="${jobId}">Agree</button></div>`).join("")}
    ${missing ? `<p class="center"><button class="big-btn" data-act="hire-all">Hire everyone needed</button></p>
      <p class="hint">${missing.toLocaleString()} people · ${usd(cost)} for recruitment and training</p>` : ""}
    <h3>Automatic hiring</h3>
    <p class="center"><span class="seg">${[["off", "Off"], ["replace", "Replace people who quit"], ["full", "Hire all"]].map(([id, label]) =>
      `<button data-act="auto" data-id="${id}" class="${s.auto === id ? "active" : ""}">${label}</button>`).join("")}</span></p>
    <p class="hint">${autoText[s.auto]}</p>
    <p class="center"><button data-act="bonus" ${wait || state.money < bonus ? "disabled" : ""}>Pay everybody a bonus (${money(Math.round(bonus))})</button></p>
    <p class="hint">${wait ? `The next bonus is possible in ${wait} days.` : "One week of extra pay. It makes everybody happier for a while."}</p>`);
}

// The normal pay, or the range if the pilots fly different sizes of aircraft
function payText(baseId, job) {
  const group = staffGroup(baseId, job.id);
  const country = AIRPORT_BY_ID[baseId].country;
  const types = job.pilot ? Object.keys(group.n) : [];
  const pays = (types.length ? types : [undefined]).map(type => normalPay(job.id, country, type) * group.pay);
  const low = Math.min(...pays), high = Math.max(...pays);
  return `${usd(low)}${high > low ? ` to ${usd(high)}` : ""} a year (${pct(group.pay)})`;
}

function staffJobCard(baseId, job) {
  const group = staffGroup(baseId, job.id);
  const have = groupCount(group), need = needCount(baseId, job.id), coming = comingCount(baseId, job.id);
  const short = have + coming < need;
  const types = job.pilot ? staffTypes(baseId, job.id) : [];
  return `<div class="aircraft-card st-card">
    <h3>${job.name} <span class="${have < need ? "row-bad" : ""}">${have.toLocaleString()}<small> / ${need.toLocaleString()} needed</small></span></h3>
    ${types.map(type => {
      const n = group.n[type] || 0, wanted = needCount(baseId, job.id, type), c = comingCount(baseId, job.id, type);
      const hours = n ? (group.h[type] || 0) / n : 0;
      return `<div class="al-row"><span>${type}</span><span><span class="${n < wanted ? "row-bad" : ""}">${n} / ${wanted}</span>${c ? ` · ${c} coming` : ""}${n && hours < 3 ? " · tired" : ""}</span></div>`;
    }).join("")}
    ${have ? satisfactionBar(group.sat) : ""}
    <div class="specs">
      <span>Pay</span><span>${payText(baseId, job)}</span>
      ${have ? `<span>Cost for you</span><span>${usd(groupDailyCost(baseId, job.id))} a day</span>` : ""}
      ${coming ? `<span>Starting soon</span><span>${coming.toLocaleString()} ${comingTimeText(baseId, job.id)}</span>` : ""}
    </div>
    <div class="card-buttons"><button data-act="manage" data-id="${job.id}" class="${short ? "st-short" : ""}">${short ? "Hire, pay and more" : "Manage"}</button></div>
  </div>`;
}

function comingTimeText(baseId, jobId) {
  const first = state.staff.coming.find(c => c.base === baseId && c.job === jobId);
  return first ? `(first on ${formatStamp(first.atMs)})` : "";
}

// Aircraft types that pilots at this base fly, are needed for or are on their way for
function staffTypes(baseId, jobId) {
  const needs = (staffInfo().needs[baseId] || {})[jobId] || {};
  const coming = state.staff.coming.filter(c => c.base === baseId && c.job === jobId).map(c => c.type);
  return [...new Set([...Object.keys(needs), ...Object.keys(staffGroup(baseId, jobId).n), ...coming])].sort();
}

function renderStaffExecs(s) {
  const country = countryName(AIRPORT_BY_ID[staffHq()].country);
  setHtmlIfChanged(document.getElementById("staff-execs"), `
    <h3>Top managers</h3>
    <p class="hint">One person for each role, at your head office. ${execsNeeded()
      ? "While a role is empty, the teams it leads are less satisfied."
      : `You lead a small airline yourself. From ${STAFF.execFromPlanes} aircraft your teams expect these roles to be filled.`}</p>
    <div class="card-list">${STAFF_EXECS.map(job => {
      const exec = s.execs[job.id], starts = s.execsComing[job.id], normal = execNormalPay(job.id);
      const status = exec ? "Employed" : starts ? `Starts ${formatStamp(starts)}` : "Empty";
      return `<div class="aircraft-card st-card">
        <h3>${job.title} <small class="${!exec && !starts && execsNeeded() ? "row-bad" : ""}">${status}</small></h3>
        <p class="ac-status">Leads: ${job.leads.map(id => STAFF_JOB[id].name.toLowerCase()).join(", ")}</p>
        ${exec ? satisfactionBar(exec.sat) : ""}
        <div class="specs"><span>${exec ? "Pay" : `Normal pay in ${escapeHtml(country)}`}</span><span>${exec ? `${usd(normal * exec.pay)} a year (${pct(exec.pay)})` : `${usd(normal)} a year`}</span></div>
        ${exec ? `<div class="card-buttons">
          <button data-act="exec-pay" data-id="${job.id}" data-change="-0.05" ${exec.pay <= STAFF.payMin ? "disabled" : ""}>Pay -5%</button>
          <button data-act="exec-pay" data-id="${job.id}" data-change="0.05" ${exec.pay >= STAFF.payMax ? "disabled" : ""}>Pay +5%</button>
          <button data-act="exec-fire" data-id="${job.id}">Let go (${usd(execSeverance(job.id))})</button></div>`
        : starts ? "" : `<div class="card-buttons"><button data-act="exec-hire" data-id="${job.id}" ${state.money < STAFF.execHireCost ? "disabled" : ""}>Hire (${usd(STAFF.execHireCost)})</button></div>`}
      </div>`;
    }).join("")}</div>`);
}

// ---------- The window for one job at one base ----------
function openStaffDialog(baseId, jobId) {
  let box = document.getElementById("staff-dialog");
  if (!box) {
    box = document.createElement("div");
    box.id = "staff-dialog";
    box.className = "picker hidden";
    box.innerHTML = `<div class="picker-box cabin-box"><div class="picker-head"><strong id="sd-title"></strong><button id="sd-x">✕</button></div><div id="sd-body"></div></div>`;
    document.body.appendChild(box);
    document.getElementById("sd-x").addEventListener("click", closeStaffDialog);
    box.addEventListener("click", event => { if (event.target === box) closeStaffDialog(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape") closeStaffDialog(); });
  }
  const job = STAFF_JOB[jobId];
  const airport = AIRPORT_BY_ID[baseId];
  const types = job.pilot ? staffTypes(baseId, jobId) : [STAFF_ALL];
  // A pilot can also be hired for a type you don't have yet, before you order the aircraft
  const others = job.pilot ? Object.keys(familyCategory).filter(f => !types.includes(f)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })) : [];
  const shortType = types.find(t => needCount(baseId, jobId, t) > (staffGroup(baseId, jobId).n[t] || 0) + comingCount(baseId, jobId, t));
  staffDialog = { base: baseId, job: jobId, type: shortType || types[0] || others[0] };
  const option = text => `<option value="${text}">${text}</option>`;
  const otherBases = Object.keys(state.hubs).filter(id => id !== baseId);

  document.getElementById("sd-title").textContent = `${job.name} · ${airportLabel(airport)}`;
  document.getElementById("sd-body").innerHTML = `
    <p class="shop-sub">${job.info}</p>
    <div id="sd-info" class="specs"></div>
    <div id="sd-sat"></div>
    <h3>Pay</h3>
    <div class="st-pay"><button id="sd-less">-5%</button>
      <input id="sd-pay" type="range" min="${STAFF.payMin * 100}" max="${STAFF.payMax * 100}" step="1" aria-label="Pay, in percent of normal pay">
      <button id="sd-more">+5%</button></div>
    <div id="sd-pay-info" class="specs"></div>
    ${job.where === "base" && otherBases.length ? `<label class="st-check"><input id="sd-everywhere" type="checkbox"> Also change it at my other bases</label>` : ""}
    <div class="card-buttons"><button id="sd-pay-ok">Change pay</button></div>
    ${job.pilot ? `<h3>Aircraft type</h3><select id="sd-type">${types.map(option).join("")}${others.length ? `<optgroup label="Types you don't fly">${others.map(option).join("")}</optgroup>` : ""}</select>` : ""}
    <h3>Number of people</h3>
    <div class="st-row"><input id="sd-n" type="number" min="1" step="1" inputmode="numeric" aria-label="Number of people"><button id="sd-hire">Hire</button><button id="sd-fire">Let go</button></div>
    <p id="sd-hire-info" class="maint-line"></p>
    <p id="sd-fire-info" class="maint-line"></p>
    ${jobId === "fo" ? `<div class="st-row"><button id="sd-promote">Promote to captain</button><span class="maint-line">${usd(STAFF.promoteCost)} each, ${STAFF.promoteHours} hours of training</span></div>` : ""}
    ${job.pilot ? `<div class="st-row"><select id="sd-retrain-to">${[...types, ...others].map(option).join("")}</select><button id="sd-retrain">Retrain</button><span class="maint-line">${usd(STAFF.retrainCost)} each, ${STAFF.retrainHours} hours</span></div>` : ""}
    ${job.where === "base" && otherBases.length ? `<div class="st-row"><select id="sd-move-to">${otherBases.map(id => `<option value="${id}">${escapeHtml(airportLabel(AIRPORT_BY_ID[id]))}</option>`).join("")}</select><button id="sd-move">Move there</button><span class="maint-line">${usd(STAFF.transferCost)} each, ${STAFF.transferHours} hours</span></div>` : ""}`;
  box.classList.remove("hidden");

  const $ = id => document.getElementById(id);
  const count = () => Number($("sd-n").value);
  const done = (problem, title, text) => {
    if (problem) toastError("Not possible", problem);
    else { toastSuccess(title, text); render(); }
  };
  const suggest = () => {
    const d = staffDialog;
    const missing = needCount(d.base, d.job, d.type) - (staffGroup(d.base, d.job).n[d.type] || 0) - comingCount(d.base, d.job, d.type);
    $("sd-n").value = Math.max(1, missing);
  };
  const slider = $("sd-pay");
  slider.value = Math.round(staffGroup(baseId, jobId).pay * 100);
  const nudge = change => { slider.value = Number(slider.value) + change; renderStaffDialog(); };
  slider.addEventListener("input", renderStaffDialog);
  $("sd-less").addEventListener("click", () => nudge(-5));
  $("sd-more").addEventListener("click", () => nudge(5));
  $("sd-pay-ok").addEventListener("click", () => {
    const everywhere = $("sd-everywhere") && $("sd-everywhere").checked;
    (everywhere ? Object.keys(state.hubs) : [baseId]).forEach(id => setStaffPay(id, jobId, slider.value / 100));
    done("", "Pay changed", `${job.name} now get ${slider.value}% of normal pay${everywhere ? " at all your bases" : ` at ${baseCode(baseId)}`}.`);
  });
  $("sd-n").addEventListener("input", renderStaffDialog);
  if ($("sd-type")) {
    $("sd-type").value = staffDialog.type;
    $("sd-type").addEventListener("change", () => { staffDialog.type = $("sd-type").value; suggest(); renderStaffDialog(); });
  }
  $("sd-hire").addEventListener("click", () => {
    const n = count(), hours = hireHours(baseId, jobId, n || 1);
    done(hireStaff(baseId, jobId, staffDialog.type, n), "People hired", `${plural(job, n)} start in about ${formatDuration(hours * 60)}.`);
    suggest();
    renderStaffDialog();
  });
  $("sd-fire").addEventListener("click", () =>
    done(fireStaff(baseId, jobId, staffDialog.type, count()), "People let go", `${plural(job, count())} left ${baseCode(baseId)}.`));
  const move = (button, kind, to, title) => {
    if (!$(button)) return;
    $(button).addEventListener("click", () => {
      if (kind === "retrain" && to() === staffDialog.type) { toastError("Not possible", "They already fly this type."); return; }
      done(moveStaff(kind, baseId, jobId, staffDialog.type, count(), to()), title, `${plural(job, count())}: ready in ${STAFF[kind + "Hours"]} hours.`);
    });
  };
  move("sd-promote", "promote", () => null, "Captain training started");
  move("sd-retrain", "retrain", () => $("sd-retrain-to").value, "Training started");
  move("sd-move", "transfer", () => $("sd-move-to").value, "People are moving");
  suggest();
  renderStaffDialog();
}

function closeStaffDialog() {
  const box = document.getElementById("staff-dialog");
  if (box) box.classList.add("hidden");
  staffDialog = null;
}

// Only the numbers are drawn again, so the slider and the boxes keep what you typed
function renderStaffDialog() {
  if (!staffDialog) return;
  const { base, job: jobId, type } = staffDialog;
  if (!state.hubs[base]) { closeStaffDialog(); return; }
  const $ = id => document.getElementById(id);
  const job = STAFF_JOB[jobId];
  const group = staffGroup(base, jobId);
  const country = AIRPORT_BY_ID[base].country;
  const have = groupCount(group);
  staffInfo();

  const people = group.n[type] || 0;
  const hours = people ? (group.h[type] || 0) / people : 0;
  const target = satisfactionTarget(base, jobId);
  setHtmlIfChanged($("sd-info"), `
    <span>${job.pilot ? `For the ${type}` : "You have"}</span><span>${people.toLocaleString()} of ${needCount(base, jobId, type).toLocaleString()} needed</span>
    ${comingCount(base, jobId, type) ? `<span>Starting soon</span><span>${comingCount(base, jobId, type).toLocaleString()} ${comingTimeText(base, jobId)}</span>` : ""}
    ${job.crew && people ? `<span>On a flight now</span><span>${onDutyCount(base, jobId, type).toLocaleString()}</span>
      <span>Flying hours left</span><span>${hours.toFixed(1)} h each (they get ${(STAFF.crewHoursPerYear / 365).toFixed(1)} h back a day)</span>` : ""}`);
  setHtmlIfChanged($("sd-sat"), have ? satisfactionBar(group.sat) +
    `<p class="maint-line">Going towards ${Math.round(target.target)}: ${target.parts.map(([text, points], i) =>
      `${text.toLowerCase()} ${i && points > 0 ? "+" : ""}${Math.round(points)}`).join(", ")}</p>` : "");

  const pay = $("sd-pay").value / 100;
  const wage = normalPay(jobId, country, job.pilot ? type : undefined);
  const then = satisfactionTarget(base, jobId, pay).target;
  setHtmlIfChanged($("sd-pay-info"), `
    <span>Pay for each person</span><span>${usd(wage * pay)} a year (${pct(pay)})</span>
    <span>Normal pay in ${escapeHtml(countryName(country))}</span><span>${usd(wage)} a year</span>
    <span>Cost for you, all together</span><span>${usd(groupDailyCost(base, jobId, pay))} a day</span>
    <span>Satisfaction goes towards</span><span class="${then < 45 ? "row-bad" : ""}">${Math.round(then)} (${satisfactionWord(then).toLowerCase()})</span>
    <span>People who quit then</span><span>about ${Math.round(100 * (1 - Math.exp(-quitRate(then))))}% a year</span>`);
  $("sd-pay-ok").disabled = Math.abs(pay - group.pay) < 0.001;

  const n = Math.max(0, Math.floor(Number($("sd-n").value) || 0));
  setTextIfChanged($("sd-hire-info"), n ? `Hire ${n.toLocaleString()}: ${usd(hireCost(n, jobId, type))} for recruitment and training. They start in about ${formatDuration(hireHours(base, jobId, n) * 60)}.` : "");
  setTextIfChanged($("sd-fire-info"), n && people ? `Let go ${Math.min(n, people).toLocaleString()}: ${usd(severanceCost(base, jobId, type, Math.min(n, people)))} severance pay (${severanceMonths(country)} months). The others get less satisfied.` : "");
  $("sd-hire").disabled = !n || state.money < hireCost(n, jobId, type);
  $("sd-fire").disabled = !n || n > people;
}
