// ---------- The schedule window: a week from Monday to Sunday ----------
// What a schedule is made of, and how it is flown, is in schedule.js.
// Dragging, copying and pasting in the calendar is in schedule-edit.js.
let schedulePlane = null;
let scheduleDraft = null;      // a copy of the schedule, changed until you press Save
let scheduleForm = null;       // the flight being added: { from, to, time, days, back } or null
let scheduleAddBack = true;    // "also add the flight back", remembered while you add flights

const CAL_HOUR_PX = 40;        // height of one hour in the calendar

function schEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function minutesToTime(minutes) {
  const h = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
  const m = String(Math.round(minutes) % 60).padStart(2, "0");
  return `${h}:${m}`;
}

// A clock time for a minute count from midnight. "+1d" if it is on a later day.
function clockText(minutes) {
  const total = Math.round(minutes);
  const day = Math.floor(total / 1440);
  return minutesToTime(((total % 1440) + 1440) % 1440) + (day > 0 ? ` +${day}d` : "");
}

// A small chart of how busy the day is for passengers leaving on this flight, in your computer's time,
// with a line at the departure time, and a word for how busy that time is
function departureDemandCell(fromId, toId, departMinute) {
  const route = findRoute(fromId, toId) || tripRoute(fromId, toId);
  const from = AIRPORT_BY_ID[fromId];
  const shift = clockDifferenceMinutes(from) / 60;   // airport time = your time + shift
  const values = [];
  for (let h = 0; h < 24; h++) values.push(hourBusy(route, h + 0.5 + shift));
  const max = Math.max(...values);
  const here = hourBusy(route, departMinute / 60 + shift);
  const level = here >= 1.2 ? ["busy", "Busy time"] : here >= 0.75 ? ["normal", "Normal time"] : ["quiet", "Quiet time"];

  const cell = schEl("span", `sch-cell demand ${level[0]}`);
  const bars = values.map((v, h) => {
    const height = Math.max(1, v / max * 22);
    return `<rect x="${h * 4}" y="${24 - height}" width="3" height="${height}"></rect>`;
  }).join("");
  const x = (departMinute % 1440) / 1440 * 96;
  cell.innerHTML = `<svg viewBox="0 0 96 24" width="96" height="24" aria-hidden="true">${bars}` +
                   `<line x1="${x}" y1="0" x2="${x}" y2="24"></line></svg>`;
  cell.appendChild(schEl("small", "", `${level[1]} (${Math.round(here * 100)}%) · ${formatDemand(demandPerDay(route))}/day`));
  const localTime = minutesToTime(((departMinute + shift * 60) % 1440 + 1440) % 1440);
  cell.title = `Passengers for ${airportCode(from)} → ${airportCode(AIRPORT_BY_ID[toId])} turn up at the airport like this over the day ` +
               `(shown in your computer's time). Departing at ${minutesToTime(departMinute)} ` +
               `(${localTime} local time in ${from.city}) is ${Math.round(here * 100)}% of an average hour. ` +
               `Passengers who wait too long give up, so busy times fill the plane best.`;
  return cell;
}

function buildScheduleDialog() {
  if (document.getElementById("schedule-dialog")) return;
  const box = document.createElement("div");
  box.id = "schedule-dialog";
  box.className = "picker hidden";
  box.innerHTML = `
    <div class="picker-box schedule-box">
      <div class="picker-head"><strong id="sch-title"></strong><button id="sch-x">✕</button></div>
      <p class="shop-sub">Plan one week, and the plane repeats it by itself. Click an empty spot to add a flight there. Click a flight to change it.
        <span class="for-mouse">Drag a flight to move it (with Shift: on all its days). Ctrl + C copies and Ctrl + V pastes at the mouse. Hold Ctrl and click to pick several flights.</span>
        <span class="for-touch">Press and hold a flight, then drag it to move it.</span></p>
      <div class="card-buttons">
        <button id="sch-add">+ Add flight</button>
        <button id="sch-add-check">🔧 Add maintenance</button>
        <span class="sch-tools">
          <button id="sch-copy" title="Copy the selected flights (Ctrl + C)">Copy</button>
          <button id="sch-paste" title="Paste (Ctrl + V)">Paste</button>
          <button id="sch-delete" title="Delete what is selected (Delete)">Delete</button>
          <button id="sch-undo" title="Undo (Ctrl + Z)">Undo</button>
        </span>
      </div>
      <div id="sch-form" class="sch-form hidden"></div>
      <div id="sch-cal" class="sch-cal"></div>
      <p class="sch-legend"><span class="key flight"></span>Flight <span class="key turn"></span>Turnaround (at least ${CONFIG.minTurnaroundMinutes} min) <span class="key check"></span>Maintenance <span id="sch-status" class="sch-status"></span></p>
      <ul id="sch-problems" class="sch-problems"></ul>
      <div id="sch-detail"></div>
      <p id="sch-summary"></p>
      <details><summary id="sch-all"></summary><div id="sch-legs"></div></details>
      <div class="rd-buttons">
        <button id="sch-save" class="big-btn">Save schedule</button>
        <button id="sch-toggle"></button>
        <button id="sch-remove">Remove schedule</button>
        <button id="sch-close">Close</button>
      </div>
    </div>`;
  document.body.appendChild(box);

  box.addEventListener("click", event => { if (event.target === box) closeScheduleDialog(); });
  document.getElementById("sch-x").addEventListener("click", closeScheduleDialog);
  document.getElementById("sch-close").addEventListener("click", closeScheduleDialog);
  document.getElementById("sch-add").addEventListener("click", () => openFlightForm());
  document.getElementById("sch-add-check").addEventListener("click", addScheduleCheck);
  document.getElementById("sch-save").addEventListener("click", saveSchedule);
  document.getElementById("sch-toggle").addEventListener("click", toggleSchedule);
  document.getElementById("sch-remove").addEventListener("click", removeSchedule);
  setupScheduleEditing();
}

function openScheduleDialog(plane) {
  buildScheduleDialog();
  schedulePlane = plane;
  scheduleDraft = plane.schedule
    ? JSON.parse(JSON.stringify(plane.schedule))
    : { flights: [], checks: [] };
  scheduleForm = null;
  scheduleSelection = new Set();
  resetScheduleHistory();
  scheduleStatus("");
  document.getElementById("schedule-dialog").classList.remove("hidden");
  renderScheduleDialog();
  if (scheduleDraft.flights.length === 0 && scheduleDraft.checks.length === 0) openFlightForm();

  // Start on Monday, a bit before the first departure of the day
  const first = Math.min(7 * 60, ...scheduleDraft.flights.map(f => f.time));
  const cal = document.getElementById("sch-cal");
  cal.scrollLeft = 0;
  cal.scrollTop = Math.max(0, first / 60 - 0.75) * CAL_HOUR_PX;
}

function closeScheduleDialog() {
  endDrag(false);
  const box = document.getElementById("schedule-dialog");
  if (box) box.classList.add("hidden");
  schedulePlane = null;
  scheduleDraft = null;
  scheduleForm = null;
}

function nextDraftId() {
  return 1 + Math.max(0, ...[...scheduleDraft.flights, ...scheduleDraft.checks].map(item => item.id));
}

// ---------- Small building blocks ----------
function weekdayButtons(isOn, onClick) {
  const box = schEl("span", "sch-days");
  WEEKDAY_ORDER.forEach(wd => {
    const button = schEl("button", "sch-day" + (isOn(wd) ? " active" : ""), WEEKDAY_NAMES[wd]);
    button.addEventListener("click", () => onClick(wd));
    box.appendChild(button);
  });
  return box;
}

function everyDayButton(onClick) {
  const button = schEl("button", "sch-day sch-every", "Every day");
  button.addEventListener("click", onClick);
  return button;
}

// A time box in steps of 5 minutes
function timeInput(minutes, onChange) {
  const input = document.createElement("input");
  input.type = "time";
  input.step = 300;
  input.value = minutesToTime(minutes);
  input.addEventListener("change", () => {
    const [h, m] = input.value.split(":").map(Number);
    if (!Number.isNaN(h)) onChange(roundToStep(h * 60 + (m || 0)) % DAY_MIN);
    renderScheduleDialog();
  });
  return input;
}

function choiceBox(options, value, onChange) {
  const select = document.createElement("select");
  options.forEach(([optionValue, text]) => {
    const option = schEl("option", "", text);
    option.value = optionValue;
    select.appendChild(option);
  });
  select.value = value;
  select.addEventListener("change", () => { onChange(select.value); renderScheduleDialog(); });
  return select;
}

// ---------- Adding a flight ----------
// slot: { weekday, time } if an empty spot in the calendar was clicked. Otherwise the new
// flight goes after the one that was added last.
function openFlightForm(slot) {
  const draft = scheduleDraft;
  const last = draft.flights[draft.flights.length - 1];
  const form = { from: schedulePlane.locationId, to: null, time: 7 * 60, days: Array(7).fill(true) };
  if (slot) {
    const before = flightBefore(weekFlights(schedulePlane, draft),
                                WEEKDAY_ORDER.indexOf(slot.weekday) * DAY_MIN + slot.time);
    if (before) form.from = before.to;
    form.time = slot.time;
    form.days = WEEKDAY_NAMES.map((_, wd) => wd === slot.weekday);
  } else if (last) {
    const after = afterFlight(last);
    form.from = last.to;
    form.time = after.time;
    form.days = after.days;
  }
  scheduleForm = form;
  renderScheduleDialog();
  document.getElementById("sch-form").scrollIntoView({ block: "nearest" });
}

// The normal departure after this flight: { time, days }
function afterFlight(flight) {
  const arrive = flight.time + legTimes(schedulePlane, flight.from, flight.to).printed;
  const depart = roundUpToStep(arrive + CONFIG.scheduleTurnaroundMinutes);
  return { time: depart % DAY_MIN, days: shiftDays(flight.days, Math.floor(depart / DAY_MIN)) };
}

function renderFlightForm() {
  const box = document.getElementById("sch-form");
  const form = scheduleForm;
  box.classList.toggle("hidden", !form);
  box.innerHTML = "";
  if (!form) return;

  const airportButton = (key, label) => {
    const wrap = schEl("label", "", label + " ");
    const button = schEl("button", "", form[key] ? airportLabel(AIRPORT_BY_ID[form[key]]) : "Choose airport…");
    button.addEventListener("click", () => {
      openPicker(airport => { form[key] = airport.id; renderScheduleDialog(); }, key === "from" ? "Fly from" : "Fly to");
    });
    wrap.appendChild(button);
    return wrap;
  };
  const line1 = schEl("div", "sch-form-line");
  const time = schEl("label", "", "Departs ");
  time.appendChild(timeInput(form.time, minutes => { form.time = minutes; }));
  line1.append(airportButton("from", "From"), airportButton("to", "To"), time);

  const line2 = schEl("div", "sch-form-line");
  line2.append(
    weekdayButtons(wd => form.days[wd], wd => { form.days[wd] = !form.days[wd]; renderScheduleDialog(); }),
    everyDayButton(() => { form.days = Array(7).fill(true); renderScheduleDialog(); }));

  const line3 = schEl("div", "sch-form-line");
  const backLabel = schEl("label");
  const back = document.createElement("input");
  back.type = "checkbox";
  back.checked = scheduleAddBack;
  back.addEventListener("change", () => { scheduleAddBack = back.checked; });
  backLabel.append(back, " Also add the flight back");
  const add = schEl("button", "big-btn", "Add");
  add.disabled = !form.to;
  add.addEventListener("click", addScheduleFlight);
  const cancel = schEl("button", "", "Cancel");
  cancel.addEventListener("click", () => { scheduleForm = null; renderScheduleDialog(); });
  line3.append(backLabel, add, cancel);
  box.append(line1, line2, line3);
}

function addScheduleFlight() {
  const { from, to, time, days } = scheduleForm;
  if (to === from) {
    toastError("Pick another airport", "A flight has to go to a different airport than it starts from.");
    return;
  }
  if (!days.some(Boolean)) {
    toastError("Choose a day", "Pick at least one day of the week for this flight.");
    return;
  }
  const reason = whyCannotFly(schedulePlane, { distanceKm: legTimes(schedulePlane, from, to).km, aId: from, bId: to });
  if (reason) {
    toastError("Can't add this flight", reason);
    return;
  }
  const flight = { id: nextDraftId(), from: from, to: to, time: time, days: days.slice() };
  scheduleDraft.flights.push(flight);
  if (scheduleAddBack) {
    scheduleDraft.flights.push(Object.assign({ id: nextDraftId(), from: to, to: from }, afterFlight(flight)));
  }
  selectItem(flight);
  scheduleForm = null;
  renderScheduleDialog();
}

// ---------- Adding maintenance ----------
// A new check starts as a weekly A check, in the longest time on the ground
function addScheduleCheck() {
  const rows = weekFlights(schedulePlane, scheduleDraft);
  let minute = 22 * 60;   // no flights: Monday 22:00
  if (rows.length > 0) {
    const longest = rows.reduce((best, row) => (row.ground > best.ground ? row : best));
    minute = roundUpToStep(longest.arrive + CONFIG.minTurnaroundMinutes) % WEEK_MIN;
  }
  const check = {
    id: nextDraftId(), key: "a", at: 0.9,
    day: WEEKDAY_ORDER[Math.floor(minute / DAY_MIN)], time: minute % DAY_MIN,
  };
  scheduleDraft.checks.push(check);
  selectItem(check);
  renderScheduleDialog();
  const block = document.querySelector("#sch-cal .sch-block.check.selected");   // show it in the calendar too
  const cal = document.getElementById("sch-cal");
  cal.scrollTop = block.offsetTop - CAL_HOUR_PX;
  cal.scrollLeft = block.parentElement.offsetLeft - 60;
}

// ---------- Drawing the window ----------
function renderScheduleDialog() {
  const plane = schedulePlane;
  const draft = scheduleDraft;
  if (!plane || !draft) return;
  joinSameFlights();
  rememberSchedule();
  const { rows, problems } = drawScheduleWeek();

  document.getElementById("sch-title").textContent = `Schedule: ${plane.name} (${plane.modelName})`;
  renderFlightForm();
  renderScheduleSummary(plane, draft, rows);

  // Everything about the flight or check you clicked
  const detail = document.getElementById("sch-detail");
  const item = detailItem();
  const picked = scheduleSelection.size;
  detail.innerHTML = "";
  if (item) detail.appendChild(item.key ? checkRow(plane, draft, item, rows) : flightRow(plane, draft, item, rows));
  else if (picked > 0) detail.appendChild(schEl("p", "", `${picked} selected. Drag one of them to move them all together.`));
  document.getElementById("sch-copy").disabled = selectedFlights().length === 0;
  document.getElementById("sch-paste").disabled = scheduleClipboard.length === 0;
  document.getElementById("sch-delete").disabled = picked === 0;
  document.getElementById("sch-undo").disabled = scheduleHistory.length === 0;

  document.getElementById("sch-all").textContent = `Show as a list (${draft.flights.length + draft.checks.length})`;
  const legsBox = document.getElementById("sch-legs");
  legsBox.innerHTML = "";
  [...draft.flights].sort((x, y) => x.time - y.time)
    .forEach(flight => legsBox.appendChild(flightRow(plane, draft, flight, rows)));
  draft.checks.forEach(check => legsBox.appendChild(checkRow(plane, draft, check, rows)));

  const saved = plane.schedule;
  document.getElementById("sch-save").disabled = problems.length > 0;
  document.getElementById("sch-toggle").classList.toggle("hidden", !saved);
  document.getElementById("sch-toggle").textContent = saved && saved.enabled ? "Pause schedule" : "Resume schedule";
  document.getElementById("sch-remove").classList.toggle("hidden", !saved);
}

// The calendar and the problems under it. While dragging, only this part is drawn again.
function drawScheduleWeek() {
  const rows = weekFlights(schedulePlane, scheduleDraft);
  const problems = scheduleProblems(schedulePlane, scheduleDraft);
  const badKeys = new Set(problems.flatMap(problem => problem.keys));
  // Things that are no longer there can't be selected
  const known = new Set([...scheduleDraft.flights, ...scheduleDraft.checks].flatMap(itemKeys));
  scheduleSelection = new Set([...scheduleSelection].filter(key => known.has(key)));
  renderScheduleCalendar(schedulePlane, scheduleDraft, rows, badKeys);
  // While dragging the red blocks are enough: text coming and going would move the window
  if (scheduleDrag) return { rows, problems };
  const list = document.getElementById("sch-problems");
  list.innerHTML = "";
  problems.forEach(problem => list.appendChild(schEl("li", "", problem.text)));
  return { rows, problems };
}

function renderScheduleSummary(plane, draft, rows) {
  const summary = document.getElementById("sch-summary");
  if (rows.length === 0) {
    summary.textContent = draft.checks.length > 0
      ? "Only maintenance is planned. You can still fly this plane by hand."
      : "No flights yet.";
    return;
  }
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const next = firstPossibleFlight(plane, draft);
  const flying = plane.status === "flying" ? currentLeg(plane).to.id : plane.locationId;
  const away = flying === next.flight.from ? ""
    : ` The plane first flies empty from ${code(flying)} to ${code(next.flight.from)}.`;
  const hours = rows.reduce((sum, row) => sum + row.flightMinutes, 0);
  summary.textContent = `${rows.length} flights and ${Math.round(hours / 60)} flight hours a week. ` +
    `Next departure: ${code(next.flight.from)} → ${code(next.flight.to)}, ` +
    `${WEEKDAY_NAMES[new Date(next.ms).getDay()]} ${formatStamp(next.ms)}.${away}`;
}

// ----- The calendar: a column for each day, midnight at the top -----
function renderScheduleCalendar(plane, draft, rows, badKeys) {
  const cal = document.getElementById("sch-cal");
  const scroll = [cal.scrollLeft, cal.scrollTop];
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const px = minutes => minutes / 60 * CAL_HOUR_PX;
  cal.innerHTML = "";

  const today = new Date(state.clockMs).getDay();
  const head = schEl("div", "sch-cal-head");
  head.appendChild(schEl("span", "sch-cal-corner"));
  WEEKDAY_ORDER.forEach(wd => {
    const count = rows.filter(row => row.weekday === wd).length;
    const cell = schEl("span", wd === today ? "today" : "", WEEKDAY_NAMES[wd]);
    cell.appendChild(schEl("small", "", count === 1 ? "1 flight" : `${count} flights`));
    head.appendChild(cell);
  });

  const body = schEl("div", "sch-cal-body");
  body.style.setProperty("--hour", CAL_HOUR_PX + "px");
  const hours = schEl("div", "sch-cal-hours");
  for (let h = 0; h < 24; h++) hours.appendChild(schEl("span", "", minutesToTime(h * 60)));
  body.appendChild(hours);
  const columns = WEEKDAY_ORDER.map(wd => {
    const column = schEl("div", "sch-cal-day" + (wd === today ? " today" : ""));
    column.addEventListener("click", event => {
      if (event.target !== column || event.ctrlKey || event.metaKey || scheduleCopying) return;
      const minute = (event.clientY - column.getBoundingClientRect().top) / CAL_HOUR_PX * 60;
      openFlightForm({ weekday: wd, time: Math.max(0, Math.min(DAY_MIN - 30, Math.floor(minute / 30) * 30)) });
    });
    body.appendChild(column);
    return column;
  });

  // Draws a block. After midnight it goes on in the next column.
  const addBlock = (start, duration, cls, key, bad, title, lines) => {
    let at = ((start % WEEK_MIN) + WEEK_MIN) % WEEK_MIN;
    let left = duration;
    let first = true;
    while (left > 0) {
      const top = at % DAY_MIN;
      const part = Math.min(left, DAY_MIN - top);
      const block = schEl("div", `sch-block ${cls}`);
      if (scheduleSelection.has(key)) block.classList.add("selected");
      if (bad) block.classList.add("bad");
      block.style.top = px(top) + "px";
      block.style.height = px(part) + "px";
      block.title = title;
      if (first) lines.slice(0, px(part) >= 28 ? 2 : 1).forEach(text => block.appendChild(schEl("span", "", text)));
      block.addEventListener("pointerdown", event => pressBlock(key, event, block));
      block.addEventListener("click", event => clickBlock(key, event));
      columns[Math.floor(at / DAY_MIN)].appendChild(block);
      at = (at + part) % WEEK_MIN;
      left -= part;
      first = false;
    }
  };

  draft.checks.forEach(check => {
    const minutes = checkMinutes(plane, check.key);
    const weekday = check.date === undefined ? check.day : new Date(checkDateMs(check)).getDay();
    if (Number.isNaN(weekday)) return;
    const start = WEEKDAY_ORDER.indexOf(weekday) * DAY_MIN + check.time;
    // Checks that take days or weeks are only drawn on the day they start
    const drawn = minutes > 2 * DAY_MIN ? DAY_MIN - check.time : minutes;
    const when = check.date === undefined ? `at ${Math.round(check.at * 100)}%` : formatStamp(checkDateMs(check));
    addBlock(start, drawn, "check", checkKey(check), badKeys.has(checkKey(check)), `${checkName(check)}, takes ${formatDuration(minutes)}`,
             [`🔧 ${checkName(check)}`, `${when} · ${formatDuration(minutes)}`]);
  });
  rows.forEach(row => {
    const turn = Math.min(CONFIG.minTurnaroundMinutes, Math.max(0, row.ground));
    addBlock(row.arrive, turn, "turn", flightKey(row.flight, row.weekday), false,
             `On the ground in ${code(row.to)} for ${formatDuration(Math.max(0, row.ground))}`, []);
  });
  rows.forEach(row => {
    const name = `${code(row.from)} → ${code(row.to)}`;
    const times = `${minutesToTime(row.start % DAY_MIN)} - ${minutesToTime(row.arrive % DAY_MIN)}`;
    addBlock(row.start, row.flightMinutes, "flight", flightKey(row.flight, row.weekday), badKeys.has(flightKey(row.flight, row.weekday)),
             `${name}, ${times}`, [name, times]);
  });

  cal.append(head, body);
  [cal.scrollLeft, cal.scrollTop] = scroll;
}

// ----- One flight in the list: time, route, flight time, demand, turnaround and its days -----
function flightRow(plane, draft, flight, rows) {
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const t = legTimes(plane, flight.from, flight.to);
  const row = schEl("div", "sch-leg");

  const departBox = schEl("span", "sch-cell depart");
  departBox.appendChild(schEl("span", "", "Departs"));
  departBox.appendChild(timeInput(flight.time, minutes => { flight.time = minutes; selectItem(flight); }));
  row.appendChild(departBox);
  row.appendChild(schEl("span", "sch-route", `${code(flight.from)} → ${code(flight.to)}`));

  const flightBox = schEl("span", "sch-cell flight");
  flightBox.appendChild(schEl("span", "", `Flight ${formatHM(t.printed)}`));
  flightBox.appendChild(schEl("small", "", `lands ${clockText(flight.time + t.printed)}`));
  row.appendChild(flightBox);
  row.appendChild(departureDemandCell(flight.from, flight.to, flight.time));

  // The time on the ground can be different from day to day
  const grounds = rows.filter(r => r.flight === flight).map(r => r.ground);
  if (grounds.length > 0) {
    const min = Math.min(...grounds), max = Math.max(...grounds);
    const text = minutes => minutes >= DAY_MIN ? formatDuration(minutes) : formatHM(minutes);
    const turnBox = schEl("span", "sch-cell turn" + (min < CONFIG.minTurnaroundMinutes ? " bad" : ""));
    turnBox.appendChild(schEl("span", "", "Turnaround"));
    turnBox.appendChild(schEl("small", "", min < 0 ? "too short" : min === max ? text(min) : `${text(min)} to ${text(max)}`));
    row.appendChild(turnBox);
  }

  const remove = schEl("button", "sch-remove-row", "✕");
  remove.title = "Remove this flight";
  remove.addEventListener("click", () => {
    draft.flights = draft.flights.filter(f => f !== flight);
    renderScheduleDialog();
  });
  row.appendChild(remove);

  const daysLine = schEl("div", "sch-days-line");
  const count = flight.days.filter(Boolean).length;
  daysLine.append(
    weekdayButtons(wd => flight.days[wd], wd => {
      flight.days[wd] = !flight.days[wd];
      if (!flight.days.some(Boolean)) flight.days[wd] = true;   // the last day stays: use the cross to remove the flight
      selectItem(flight);
      renderScheduleDialog();
    }),
    everyDayButton(() => { flight.days = Array(7).fill(true); selectItem(flight); renderScheduleDialog(); }),
    schEl("small", "", count === 7 ? "daily" : `${count}× a week`));
  row.appendChild(daysLine);
  return row;
}

// ----- One maintenance check in the list -----
function checkRow(plane, draft, check, rows) {
  const once = check.date !== undefined;
  const row = schEl("div", "sch-leg check");
  row.appendChild(schEl("span", "sch-num", "🔧"));
  const moved = () => { delete check.nextMs; };   // planned again when you save

  row.appendChild(choiceBox([["a", "A check"], ["c", "C check"], ["d", "D check"]], check.key,
                            value => { check.key = value; moved(); }));
  const levels = [0.5, 0.75, 0.9, 1].map(at => [String(at), `Weekly, once ${at * 100}% is used`]);
  row.appendChild(choiceBox([...levels, ["once", "Once, on a date"]], once ? "once" : String(check.at), value => {
    moved();
    if (value === "once") {
      check.date = dateText(nextCheckMs({ day: check.day, time: check.time }, state.clockMs));
    } else {
      if (once && check.date) check.day = new Date(checkDateMs(check)).getDay();
      delete check.date;
      check.at = Number(value);
    }
  }));
  if (once) {
    const date = document.createElement("input");
    date.type = "date";
    date.min = dateText(state.clockMs);
    date.value = check.date;
    date.addEventListener("change", () => { check.date = date.value; moved(); renderScheduleDialog(); });
    row.appendChild(date);
  }
  row.appendChild(timeInput(check.time, minutes => { check.time = minutes; moved(); }));

  const remove = schEl("button", "sch-remove-row", "✕");
  remove.title = "Remove this maintenance";
  remove.addEventListener("click", () => {
    draft.checks = draft.checks.filter(c => c !== check);
    renderScheduleDialog();
  });
  row.appendChild(remove);

  if (!once) {
    const daysLine = schEl("div", "sch-days-line");
    daysLine.appendChild(weekdayButtons(wd => wd === check.day, wd => { check.day = wd; moved(); renderScheduleDialog(); }));
    row.appendChild(daysLine);
  }
  row.appendChild(schEl("p", "sch-check-info", checkInfoText(plane, draft, check, rows)));
  return row;
}

// Where the check is done, what it costs, when it is expected and which flights it gets in the way of
function checkInfoText(plane, draft, check, rows) {
  const once = check.date !== undefined;
  const ms = once ? checkDateMs(check) : nextCheckMs(check, state.clockMs);
  if (!Number.isFinite(ms)) return "";
  const minute = WEEKDAY_ORDER.indexOf(new Date(ms).getDay()) * DAY_MIN + check.time;
  const minutes = checkMinutes(plane, check.key);
  const before = flightBefore(rows, minute);
  const place = before ? before.to : plane.locationId;
  const cost = checkCost(Object.assign({}, plane, { locationId: place }), check.key);
  const parts = [`${Math.round(checkProgress(plane, check.key) * 100)}% used now. ` +
                 `Takes ${formatDuration(minutes)} in ${airportCode(AIRPORT_BY_ID[place])} and costs about $${cost.toLocaleString()}.`];

  if (!once) {
    const expected = expectedCheckMs(plane, draft, check);
    if (expected) {
      parts.push(`Expected around ${new Date(expected).toLocaleDateString("en-GB",
        { weekday: "short", day: "numeric", month: "short", year: "numeric" })}.`);
    }
  }
  if (before) {
    // It waits until the plane has landed
    const wait = Math.max(0, before.arrive - (minute < before.start ? minute + WEEK_MIN : minute));
    if (wait > 0) parts.push(`The plane is in the air at this time, so it starts after landing at ${minutesToTime(before.arrive % DAY_MIN)}.`);
    const total = wait + minutes;
    const missed = Math.floor(total / WEEK_MIN) * rows.length +
      rows.filter(r => ((r.start - minute + WEEK_MIN) % WEEK_MIN) < total % WEEK_MIN).length;
    parts.push(missed === 0
      ? "It fits between the flights."
      : `About ${missed} ${missed === 1 ? "flight leaves" : "flights leave"} late or ${missed === 1 ? "is" : "are"} cancelled while it is done.`);
  }
  return parts.join(" ");
}

// ---------- Saving ----------
function planChecks(schedule) {
  schedule.checks.forEach(check => {
    if (!check.nextMs) check.nextMs = nextCheckMs(check, state.clockMs);
  });
}

function saveSchedule() {
  const plane = schedulePlane;
  const draft = scheduleDraft;
  if (!plane || scheduleProblems(plane, draft).length > 0) return;

  draft.flights.forEach(flight => ensureRoute(flight.from, flight.to));
  const sched = { flights: draft.flights, checks: draft.checks, enabled: true, problem: "" };
  setNextFlight(sched, firstPossibleFlight(plane, sched));
  planChecks(sched);
  plane.schedule = sched;
  toastSuccess("Schedule saved", sched.nextMs
    ? `${plane.name}: ${weekFlights(plane, sched).length} flights a week, next departure ${formatStamp(sched.nextMs)}`
    : `${plane.name}: maintenance planned`);
  closeScheduleDialog();
  render();
}

function toggleSchedule() {
  const plane = schedulePlane;
  const sched = plane && plane.schedule;
  if (!sched) return;
  sched.enabled = !sched.enabled;
  if (sched.enabled) {   // picks up the timetable at the next flight it can make
    sched.problem = "";
    setNextFlight(sched, firstPossibleFlight(plane, sched));
    planChecks(sched);
  }
  toastSuccess(sched.enabled ? "Schedule resumed" : "Schedule paused", plane.name);
  closeScheduleDialog();
  render();
}

function removeSchedule() {
  const plane = schedulePlane;
  if (!plane || !plane.schedule) return;
  plane.schedule = null;
  toastSuccess("Schedule removed", `${plane.name} is under your control again`);
  closeScheduleDialog();
  render();
}
