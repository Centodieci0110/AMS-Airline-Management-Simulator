// ---------- Schedules: planes that fly a repeating rotation on their own ----------
// plane.schedule = {
//   base: "ENGM",                 where the rotation starts and ends
//   startMinute: 420,             first departure, in minutes after midnight (420 = 07:00)
//   days: [true x 7],             operating days, index 0 = Sunday (like JavaScript's getDay)
//   legs: [{ to: "ENZV", turnaround: 45 }, ...]   each flight starts where the one before ended
//   enabled, index (the next leg), cycleStartMs (when the current rotation starts), problem
// }
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];   // Monday first
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function legFrom(schedule, i) {
  return i === 0 ? schedule.base : schedule.legs[i - 1].to;
}

// ---------- Timetable times: whole 5 minutes, like airline timetables ----------
const SCHEDULE_STEP = 5;

function roundToStep(minutes) { return Math.round(minutes / SCHEDULE_STEP) * SCHEDULE_STEP; }
function roundUpToStep(minutes) { return Math.ceil(minutes / SCHEDULE_STEP) * SCHEDULE_STEP; }

// The flight time as printed in a timetable: the nearest 5 minutes,
// but never more than a minute shorter than the real flight time
function scheduledBlock(block) {
  let minutes = roundToStep(block);
  if (minutes < block - 1) minutes += SCHEDULE_STEP;
  return minutes;
}

// Schedules saved before there were departure times: work the times out from the old turnarounds
function upgradeSchedule(plane, schedule) {
  if (schedule.legs.every(leg => leg.time !== undefined)) return;
  let clock = schedule.startMinute;
  schedule.legs.forEach((leg, i) => {
    const from = legFrom(schedule, i);
    const km = Math.round(haversineKm(AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to]));
    const block = flightProfile(plane, AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to], km).block;
    const start = roundToStep(clock);
    leg.time = ((start % 1440) + 1440) % 1440;
    clock = start + scheduledBlock(block) + (leg.turnaround || CONFIG.scheduleTurnaroundMinutes);
  });
  schedule.startMinute = schedule.legs[0].time;
}

// The flights of a schedule with their times, for this plane.
// depart / arrive: minutes after midnight of the day the rotation starts (1440 and up = the next day).
// depOffset / arrOffset: minutes after the first departure. turnaround: ground time before the next departure.
function scheduleTimes(plane, schedule) {
  if (schedule.legs.length > 0) upgradeSchedule(plane, schedule);
  const rows = [];
  let previousArrival = 0;
  schedule.legs.forEach((leg, i) => {
    const from = legFrom(schedule, i);
    const km = Math.round(haversineKm(AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to]));
    const block = flightProfile(plane, AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to], km).block;
    const printed = scheduledBlock(block);
    // The first flight leaves at its time. The others at the first time of day after the previous landing.
    const depart = i === 0
      ? leg.time
      : leg.time + Math.ceil((previousArrival - leg.time) / 1440) * 1440;
    rows.push({
      from: from, to: leg.to, distanceKm: km,
      realMinutes: block, flightMinutes: printed,
      depart: depart, arrive: depart + printed,
    });
    previousArrival = depart + printed;
  });

  const first = rows.length > 0 ? rows[0].depart : 0;
  rows.forEach((row, i) => {
    row.depOffset = row.depart - first;
    row.arrOffset = row.arrive - first;
    // The last turnaround lasts until the first flight of the next day
    const nextDeparture = i + 1 < rows.length ? rows[i + 1].depart : first + 1440;
    row.turnaround = nextDeparture - row.arrive;
  });
  return rows;
}

// Everything that is wrong with a schedule. An empty list means it can be saved.
function scheduleProblems(plane, schedule) {
  if (schedule.legs.length === 0) return ["Add at least one flight."];
  const problems = [];
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const times = scheduleTimes(plane, schedule);

  times.forEach((row, i) => {
    const reason = whyCannotFly(plane, { distanceKm: row.distanceKm, aId: row.from, bId: row.to });
    if (reason) problems.push(`${code(row.from)} - ${code(row.to)}: ${reason}`);

    if (row.turnaround < CONFIG.minTurnaroundMinutes) {
      const earliest = clockText(roundUpToStep(row.arrive + CONFIG.minTurnaroundMinutes));
      const last = i === times.length - 1;
      problems.push(last
        ? `The last flight lands too late: the first flight of the next day needs at least ${CONFIG.minTurnaroundMinutes} min on the ground (earliest ${earliest}).`
        : `Flight ${i + 2} leaves too early: at least ${CONFIG.minTurnaroundMinutes} min are needed in ${code(row.to)} after landing (earliest ${earliest}).`);
    }
  });

  if (schedule.legs[schedule.legs.length - 1].to !== schedule.base) {
    problems.push("The last flight must return to the base, so the rotation can repeat.");
  }
  if (!schedule.days.some(Boolean)) problems.push("Choose at least one day.");
  return problems;
}

// The first moment on or after "ms" where a rotation can start (an operating day, at the start time)
function startOnOrAfter(schedule, ms) {
  const d = new Date(ms);
  for (let i = 0; i < 15; i++) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 0, 0, 0, 0);
    if (!schedule.days[day.getDay()]) continue;
    day.setHours(Math.floor(schedule.startMinute / 60), schedule.startMinute % 60, 0, 0);
    if (day.getTime() >= ms) return day.getTime();
  }
  return ms;
}

// The route between two airports. It is opened if it does not exist yet.
function ensureRoute(aId, bId) {
  let route = state.routes.find(r => r.id === `${aId}-${bId}` || r.id === `${bId}-${aId}`);
  if (!route) {
    route = makeRoute(aId, bId);
    state.routes.push(route);
    addLog(`Opened route ${route.a} ⇄ ${route.b} (${route.distanceKm} km)`);
  }
  return route;
}

// ---------- Flying the schedule ----------
function scheduleProblem(plane, fromId, toId) {
  const grounded = groundedReason(plane);
  if (grounded) return grounded;
  const km = Math.round(haversineKm(AIRPORT_BY_ID[fromId], AIRPORT_BY_ID[toId]));
  return whyCannotFly(plane, { distanceKm: km, aId: fromId, bId: toId }) || "";
}

// A problem is announced once, when it first appears
function setScheduleProblem(plane, text) {
  const sched = plane.schedule;
  if ((sched.problem || "") === text) return;
  sched.problem = text;
  if (text) toastError("Schedule stopped", `${plane.name}: ${text}`);
}

// Runs every game step: sends planes off at their scheduled times
function runSchedules() {
  state.planes.forEach(plane => {
    const sched = plane.schedule;
    if (!sched || !sched.enabled || plane.status !== "idle") return;

    const leg = scheduleTimes(plane, sched)[sched.index];
    if (!leg) return;

    const needsFerry = plane.locationId !== leg.from;   // not where the next flight starts
    if (!needsFerry && state.clockMs < sched.cycleStartMs + leg.depOffset * 60000) {
      setScheduleProblem(plane, "");
      return;   // not time yet
    }

    const problem = needsFerry
      ? scheduleProblem(plane, plane.locationId, leg.from)
      : scheduleProblem(plane, leg.from, leg.to);
    setScheduleProblem(plane, problem);
    if (problem) return;

    if (needsFerry) {
      startFlight(plane, leg.from);   // an empty positioning flight first
      return;
    }
    plane.routeId = ensureRoute(leg.from, leg.to).id;
    startFlight(plane, null);
    if (plane.status === "flying") {
      // The times printed in the timetable, shown on the flight info card (flight-info.js)
      plane.flightSched = {
        depMs: sched.cycleStartMs + leg.depOffset * 60000,
        arrMs: sched.cycleStartMs + leg.arrOffset * 60000,
      };
    }
  });
}

// Called from land(): moves to the next flight and uses the scheduled turnaround time
function scheduleLanded(plane, landedLeg) {
  const sched = plane.schedule;
  if (!sched || !sched.enabled) return;
  const times = scheduleTimes(plane, sched);
  const current = times[sched.index];
  if (!current || current.from !== landedLeg.from.id || current.to !== landedLeg.to.id) return;

  plane.turnaroundLeft = Math.min(current.turnaround, CONFIG.minTurnaroundMinutes);   // then it waits for the departure time
  sched.index += 1;
  if (sched.index >= times.length) {   // the rotation is finished: wait for the next operating day
    sched.index = 0;
    sched.cycleStartMs = startOnOrAfter(sched, sched.cycleStartMs + 60000);
  }
}

// A short line for the aircraft card, or "" if the plane has no schedule
function scheduleStatusText(plane) {
  const sched = plane.schedule;
  if (!sched) return "";
  if (!sched.enabled) return "Schedule paused";
  if (sched.problem) return `Schedule stopped: ${sched.problem}`;
  const next = scheduleTimes(plane, sched)[sched.index];
  if (!next) return "";
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const when = formatStamp(sched.cycleStartMs + next.depOffset * 60000);
  const first = plane.locationId === next.from ? "" : ` (first it flies to ${code(next.from)})`;
  return `Scheduled: ${code(next.from)} - ${code(next.to)} departs ${when}${first}`;
}

// ---------- The schedule dialog ----------
let schedulePlane = null;
let scheduleDraft = null;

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
      <p class="shop-sub">Choose when each flight departs. Times use steps of 5 minutes, like an airline timetable, and the ground time between flights is worked out from them (at least 40 minutes). A departure earlier than the landing means the next day. The plane flies this by itself on the chosen days. Times are in your computer's time, like the clock at the top. The small chart on each flight shows when its passengers turn up at the airport: departing at a busy time fills the plane best.</p>
      <div class="sch-top">
        <label>Base airport <button id="sch-base"></button></label>
      </div>
      <div id="sch-days" class="sch-days"></div>
      <div id="sch-timeline"></div>
      <div id="sch-legs"></div>
      <div class="card-buttons">
        <button id="sch-add">+ Add flight</button>
        <button id="sch-return">Return to base</button>
      </div>
      <p id="sch-summary"></p>
      <ul id="sch-problems" class="sch-problems"></ul>
      <div class="rd-buttons">
        <button id="sch-save" class="big-btn">Save schedule</button>
        <button id="sch-toggle"></button>
        <button id="sch-remove">Remove schedule</button>
        <button id="sch-close">Close</button>
      </div>
    </div>`;
  document.body.appendChild(box);

  box.addEventListener("click", event => { if (event.target === box) closeScheduleDialog(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeScheduleDialog(); });
  document.getElementById("sch-x").addEventListener("click", closeScheduleDialog);
  document.getElementById("sch-close").addEventListener("click", closeScheduleDialog);

  document.getElementById("sch-base").addEventListener("click", () => {
    openPicker(airport => { scheduleDraft.base = airport.id; renderScheduleDialog(); }, "Base airport");
  });
  document.getElementById("sch-add").addEventListener("click", () => {
    openPicker(airport => addScheduleLeg(airport.id), "Fly to");
  });
  document.getElementById("sch-return").addEventListener("click", () => addScheduleLeg(scheduleDraft.base));
  document.getElementById("sch-save").addEventListener("click", saveSchedule);
  document.getElementById("sch-toggle").addEventListener("click", toggleSchedule);
  document.getElementById("sch-remove").addEventListener("click", removeSchedule);
}

function openScheduleDialog(plane) {
  buildScheduleDialog();
  schedulePlane = plane;
  scheduleDraft = plane.schedule
    ? JSON.parse(JSON.stringify(plane.schedule))
    : { base: plane.locationId, startMinute: 7 * 60, days: [true, true, true, true, true, true, true], legs: [] };
  document.getElementById("schedule-dialog").classList.remove("hidden");
  renderScheduleDialog();
}

function closeScheduleDialog() {
  const box = document.getElementById("schedule-dialog");
  if (box) box.classList.add("hidden");
  schedulePlane = null;
  scheduleDraft = null;
}

function addScheduleLeg(toId) {
  const draft = scheduleDraft;
  const from = draft.legs.length ? draft.legs[draft.legs.length - 1].to : draft.base;
  if (toId === from) {
    toastError("Pick another airport", "A flight has to go to a different airport than it starts from.");
    return;
  }
  const km = Math.round(haversineKm(AIRPORT_BY_ID[from], AIRPORT_BY_ID[toId]));
  const reason = whyCannotFly(schedulePlane, { distanceKm: km, aId: from, bId: toId });
  if (reason) {
    toastError("Can't add this flight", reason);
    return;
  }

  // The first flight starts at 07:00. A later flight starts 45 minutes after the previous landing.
  let time = 7 * 60;
  if (draft.legs.length > 0) {
    const times = scheduleTimes(schedulePlane, draft);
    const arrival = times[times.length - 1].arrive;
    time = roundUpToStep(arrival + CONFIG.scheduleTurnaroundMinutes) % 1440;
  }
  draft.legs.push({ to: toId, time: time });
  renderScheduleDialog();
}

function renderScheduleDialog() {
  const plane = schedulePlane;
  const draft = scheduleDraft;
  if (!plane || !draft) return;
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  if (draft.legs.length > 0) draft.startMinute = draft.legs[0].time;   // the first flight's time is the start time
  const times = scheduleTimes(plane, draft);

  document.getElementById("sch-title").textContent = `Schedule: ${plane.name} (${plane.modelName})`;
  document.getElementById("sch-base").textContent = airportLabel(AIRPORT_BY_ID[draft.base]);

  // Days
  const daysBox = document.getElementById("sch-days");
  daysBox.innerHTML = "";
  WEEKDAY_ORDER.forEach(wd => {
    const button = schEl("button", "sch-day" + (draft.days[wd] ? " active" : ""), WEEKDAY_NAMES[wd]);
    button.addEventListener("click", () => { draft.days[wd] = !draft.days[wd]; renderScheduleDialog(); });
    daysBox.appendChild(button);
  });
  const every = schEl("button", "sch-day", "Every day");
  every.addEventListener("click", () => { draft.days = [true, true, true, true, true, true, true]; renderScheduleDialog(); });
  daysBox.appendChild(every);

  // The 24 hour timeline: flights in blue, turnarounds in orange
  const timelineBox = document.getElementById("sch-timeline");
  timelineBox.innerHTML = "";
  if (times.length > 0) {
    const bar = schEl("div", "sch-timeline");
    const addSegment = (startAbs, duration, cls, label, title) => {
      let start = startAbs;
      let left = duration;
      while (left > 0.01) {
        const s = start % 1440;
        const part = Math.min(left, 1440 - s);
        const seg = schEl("div", `sch-seg ${cls}`);
        seg.style.left = (s / 1440 * 100) + "%";
        seg.style.width = (part / 1440 * 100) + "%";
        seg.title = title;
        if (part / 1440 > 0.07) seg.textContent = label;
        bar.appendChild(seg);
        start += part;
        left -= part;
      }
    };
    times.forEach(t => {
      const name = `${code(t.from)} → ${code(t.to)}`;
      addSegment(t.depart, t.flightMinutes, "seg-flight", name,
                 `${name}, ${clockText(t.depart)} - ${clockText(t.arrive)}`);
      addSegment(t.arrive, t.turnaround, "seg-turn", "",
                 `On the ground in ${code(t.to)}: ${formatHM(t.turnaround)}`);
    });
    const axis = schEl("div", "sch-axis");
    for (let h = 0; h <= 24; h += 3) {
      const tick = schEl("span", "", String(h % 24).padStart(2, "0"));
      tick.style.left = (h / 24 * 100) + "%";
      axis.appendChild(tick);
    }
    timelineBox.append(bar, axis);
  }

  // The flights: departure time (you choose), flight box, turnaround box (worked out)
  const legsBox = document.getElementById("sch-legs");
  legsBox.innerHTML = "";
  times.forEach((t, i) => {
    const row = schEl("div", "sch-leg");
    row.appendChild(schEl("span", "sch-num", String(i + 1)));

    const departBox = schEl("span", "sch-cell depart");
    departBox.appendChild(schEl("span", "", "Departs"));
    const input = document.createElement("input");
    input.type = "time";
    input.step = 300;   // 5 minutes
    input.value = minutesToTime(draft.legs[i].time);
    input.addEventListener("change", () => {
      const [h, m] = input.value.split(":").map(Number);
      if (!Number.isNaN(h)) draft.legs[i].time = roundToStep(h * 60 + (m || 0)) % 1440;
      renderScheduleDialog();
    });
    departBox.appendChild(input);
    row.appendChild(departBox);

    row.appendChild(schEl("span", "sch-route", `${code(t.from)} → ${code(t.to)}`));

    const flightBox = schEl("span", "sch-cell flight");
    flightBox.appendChild(schEl("span", "", `Flight ${formatHM(t.flightMinutes)}`));
    flightBox.appendChild(schEl("small", "", `lands ${clockText(t.arrive)}`));
    row.appendChild(flightBox);

    row.appendChild(departureDemandCell(t.from, t.to, draft.legs[i].time));

    const tooShort = t.turnaround < CONFIG.minTurnaroundMinutes;
    const turnBox = schEl("span", "sch-cell turn" + (tooShort ? " bad" : ""));
    turnBox.appendChild(schEl("span", "", "Turnaround"));
    turnBox.appendChild(schEl("small", "", t.turnaround >= 0 ? formatHM(t.turnaround) : "too short"));
    row.appendChild(turnBox);

    const remove = schEl("button", "", "✕");
    remove.title = "Remove this flight";
    remove.addEventListener("click", () => { draft.legs.splice(i, 1); renderScheduleDialog(); });
    row.appendChild(remove);
    legsBox.appendChild(row);
  });

  // Summary and problems
  const problems = scheduleProblems(plane, draft);
  const summary = document.getElementById("sch-summary");
  if (times.length === 0) {
    summary.textContent = "Add flights below, starting from the base airport.";
  } else {
    const dayNames = draft.days.every(Boolean)
      ? "every day"
      : WEEKDAY_ORDER.filter(wd => draft.days[wd]).map(wd => WEEKDAY_NAMES[wd]).join(", ");
    const away = plane.locationId === draft.base ? ""
      : ` The plane is at ${code(plane.locationId)}, so it first flies to the base.`;
    summary.textContent =
      `${times.length} flights, operating ${dayNames}. ` +
      `First departure ${formatStamp(startOnOrAfter(draft, state.clockMs))}.${away}`;
  }
  const list = document.getElementById("sch-problems");
  list.innerHTML = "";
  problems.forEach(text => list.appendChild(schEl("li", "", text)));

  const saved = plane.schedule;
  document.getElementById("sch-save").disabled = problems.length > 0;
  document.getElementById("sch-toggle").classList.toggle("hidden", !saved);
  document.getElementById("sch-toggle").textContent = saved && saved.enabled ? "Pause schedule" : "Resume schedule";
  document.getElementById("sch-remove").classList.toggle("hidden", !saved);
}

function saveSchedule() {
  const plane = schedulePlane;
  const draft = scheduleDraft;
  if (!plane || scheduleProblems(plane, draft).length > 0) return;

  draft.startMinute = draft.legs[0].time;
  draft.legs.forEach((leg, i) => ensureRoute(legFrom(draft, i), leg.to));
  plane.schedule = {
    base: draft.base,
    startMinute: draft.legs[0].time,
    days: draft.days.slice(),
    legs: draft.legs.map(leg => ({ to: leg.to, time: leg.time })),
    enabled: true,
    index: 0,
    problem: "",
    cycleStartMs: startOnOrAfter(draft, state.clockMs),
  };
  toastSuccess("Schedule saved",
    `${plane.name}: ${draft.legs.length} flights, first departure ${formatStamp(plane.schedule.cycleStartMs)}`);
  closeScheduleDialog();
  render();
}

function toggleSchedule() {
  const plane = schedulePlane;
  const sched = plane && plane.schedule;
  if (!sched) return;
  sched.enabled = !sched.enabled;
  if (sched.enabled) {   // starts again from the beginning of the rotation
    sched.index = 0;
    sched.problem = "";
    sched.cycleStartMs = startOnOrAfter(sched, state.clockMs);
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