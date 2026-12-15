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

// The flights of a schedule with their times, for this plane. Offsets are minutes after the rotation starts.
function scheduleTimes(plane, schedule) {
  let offset = 0;
  return schedule.legs.map((leg, i) => {
    const from = legFrom(schedule, i);
    const km = Math.round(haversineKm(AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to]));
    const flight = flightProfile(plane, AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to], km).block;
    const row = {
      from: from,
      to: leg.to,
      distanceKm: km,
      flightMinutes: flight,
      turnaround: leg.turnaround,
      depOffset: offset,
      arrOffset: offset + flight,
    };
    offset += flight + leg.turnaround;
    return row;
  });
}

function rotationMinutes(times) {
  const last = times[times.length - 1];
  return last ? last.arrOffset + last.turnaround : 0;
}

// Everything that is wrong with a schedule. An empty list means it can be saved.
function scheduleProblems(plane, schedule) {
  const problems = [];
  if (schedule.legs.length === 0) return ["Add at least one flight."];

  schedule.legs.forEach((leg, i) => {
    const from = legFrom(schedule, i);
    const km = Math.round(haversineKm(AIRPORT_BY_ID[from], AIRPORT_BY_ID[leg.to]));
    const reason = whyCannotFly(plane, { distanceKm: km, aId: from, bId: leg.to });
    if (reason) {
      problems.push(`${airportCode(AIRPORT_BY_ID[from])} - ${airportCode(AIRPORT_BY_ID[leg.to])}: ${reason}`);
    }
  });
  if (schedule.legs[schedule.legs.length - 1].to !== schedule.base) {
    problems.push("The last flight must return to the base, so the rotation can repeat.");
  }
  const total = rotationMinutes(scheduleTimes(plane, schedule));
  if (total > 24 * 60) {
    problems.push(`The rotation takes ${formatHM(total)}. It has to fit in one day.`);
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
  });
}

// Called from land(): moves to the next flight and uses the scheduled turnaround time
function scheduleLanded(plane, landedLeg) {
  const sched = plane.schedule;
  if (!sched || !sched.enabled) return;
  const times = scheduleTimes(plane, sched);
  const current = times[sched.index];
  if (!current || current.from !== landedLeg.from.id || current.to !== landedLeg.to.id) return;

  plane.turnaroundLeft = current.turnaround;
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

function buildScheduleDialog() {
  if (document.getElementById("schedule-dialog")) return;
  const box = document.createElement("div");
  box.id = "schedule-dialog";
  box.className = "picker hidden";
  box.innerHTML = `
    <div class="picker-box schedule-box">
      <div class="picker-head"><strong id="sch-title"></strong><button id="sch-x">✕</button></div>
      <p class="shop-sub">The plane flies this rotation by itself on the chosen days. Times are in your computer's time, like the clock at the top.</p>
      <div class="sch-top">
        <label>Base airport <button id="sch-base"></button></label>
        <label>First departure <input id="sch-start" type="time"></label>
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
  document.getElementById("sch-start").addEventListener("change", event => {
    const [h, m] = event.target.value.split(":").map(Number);
    if (!Number.isNaN(h)) scheduleDraft.startMinute = h * 60 + (m || 0);
    renderScheduleDialog();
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
  draft.legs.push({ to: toId, turnaround: CONFIG.scheduleTurnaroundMinutes });
  renderScheduleDialog();
}

function renderScheduleDialog() {
  const plane = schedulePlane;
  const draft = scheduleDraft;
  if (!plane || !draft) return;
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const times = scheduleTimes(plane, draft);

  document.getElementById("sch-title").textContent = `Schedule: ${plane.name} (${plane.modelName})`;
  document.getElementById("sch-base").textContent = airportLabel(AIRPORT_BY_ID[draft.base]);
  document.getElementById("sch-start").value = minutesToTime(draft.startMinute);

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
      addSegment(draft.startMinute + t.depOffset, t.flightMinutes, "seg-flight", name,
                 `${name}, flight ${formatHM(t.flightMinutes)}`);
      addSegment(draft.startMinute + t.arrOffset, t.turnaround, "seg-turn", "",
                 `Turnaround in ${code(t.to)}: ${t.turnaround} min`);
    });
    const axis = schEl("div", "sch-axis");
    for (let h = 0; h <= 24; h += 3) {
      const tick = schEl("span", "", String(h % 24).padStart(2, "0"));
      tick.style.left = (h / 24 * 100) + "%";
      axis.appendChild(tick);
    }
    timelineBox.append(bar, axis);
  }

  // The flights, each with a flight box and a turnaround box
  const legsBox = document.getElementById("sch-legs");
  legsBox.innerHTML = "";
  times.forEach((t, i) => {
    const row = schEl("div", "sch-leg");
    row.appendChild(schEl("span", "sch-num", String(i + 1)));
    row.appendChild(schEl("span", "sch-route", `${code(t.from)} → ${code(t.to)}`));

    const flightBox = schEl("span", "sch-cell flight");
    flightBox.appendChild(schEl("span", "", `Flight ${formatHM(t.flightMinutes)}`));
    flightBox.appendChild(schEl("small", "",
      `${clockText(draft.startMinute + t.depOffset)} → ${clockText(draft.startMinute + t.arrOffset)}`));
    row.appendChild(flightBox);

    const turnBox = schEl("span", "sch-cell turn");
    turnBox.appendChild(schEl("span", "", "Turnaround (min)"));
    const input = document.createElement("input");
    input.type = "number";
    input.min = CONFIG.minTurnaroundMinutes;
    input.max = 24 * 60;
    input.step = 5;
    input.value = draft.legs[i].turnaround;
    input.addEventListener("change", () => {
      const wanted = Math.round(Number(input.value)) || CONFIG.minTurnaroundMinutes;
      draft.legs[i].turnaround = Math.min(24 * 60, Math.max(CONFIG.minTurnaroundMinutes, wanted));
      renderScheduleDialog();
    });
    turnBox.appendChild(input);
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
      `${times.length} flights, the rotation takes ${formatHM(rotationMinutes(times))}, operating ${dayNames}. ` +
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

  draft.legs.forEach((leg, i) => ensureRoute(legFrom(draft, i), leg.to));
  plane.schedule = {
    base: draft.base,
    startMinute: draft.startMinute,
    days: draft.days.slice(),
    legs: draft.legs.map(leg => ({ to: leg.to, turnaround: leg.turnaround })),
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