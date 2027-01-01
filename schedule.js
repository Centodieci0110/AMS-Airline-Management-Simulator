// ---------- Schedules: planes that fly a weekly timetable on their own ----------
// plane.schedule = {
//   flights: [{ id, from: "ENGM", to: "ENZV", time: 420, days: [7 x true/false] }, ...]
//       time = departure in minutes after midnight (420 = 07:00),
//       days = the weekdays it is flown, index 0 = Sunday (like JavaScript's getDay)
//   checks: [{ id, key: "a", time, day, at: 0.9 }           every week, when 90% of the interval is used
//            { id, key: "c", time, date: "2027-01-14" }]    once, on this date
//       nextMs = the next moment to look at this check
//   enabled, problem
//   nextId, nextMs: the next flight, and when it is planned to leave
// }
// The window where the player edits all this is in schedule-ui.js.
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];   // Monday first
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_MIN = 1440;
const WEEK_MIN = 7 * DAY_MIN;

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

// Moves the chosen weekdays n days later (a flight after midnight belongs to the next day)
function shiftDays(days, n) {
  return days.map((_, i) => days[(((i - n) % 7) + 7) % 7]);
}

// Flight time between two airports for this plane: { km, block, printed, airborne } (minutes)
function legTimes(plane, fromId, toId) {
  const A = AIRPORT_BY_ID[fromId], B = AIRPORT_BY_ID[toId];
  const km = Math.round(haversineKm(A, B));
  const profile = flightProfile(plane, A, B, km);
  return { km: km, block: profile.block, printed: scheduledBlock(profile.block), airborne: profile.airborne };
}

// Does this plane fly by itself? (A schedule can also hold only maintenance.)
function scheduleFlies(plane) {
  const sched = plane.schedule;
  return Boolean(sched && sched.enabled && sched.flights.length > 0);
}

// ---------- Schedules from older saves ----------
// They were one rotation that was the same on every operating day:
// { base, startMinute, days, legs: [{ to, time }], index, cycleStartMs }. Called when a save is loaded.
function upgradeSchedule(plane) {
  const old = plane.schedule;
  if (!old || old.flights) return;
  const legs = old.legs || [];
  const known = [old.base, ...legs.map(leg => leg.to)].every(id => AIRPORT_BY_ID[id]);
  if (legs.length === 0 || !known) {
    plane.schedule = null;
    return;
  }

  const flights = [];
  const departs = [];   // minutes after midnight of the day the rotation starts
  let clock = old.startMinute;
  legs.forEach((leg, i) => {
    const from = i === 0 ? old.base : legs[i - 1].to;
    const printed = legTimes(plane, from, leg.to).printed;
    let depart;
    if (leg.time === undefined) depart = roundToStep(clock);   // even older: only turnarounds were saved
    else depart = i === 0 ? leg.time : leg.time + Math.ceil((clock - leg.time) / DAY_MIN) * DAY_MIN;
    departs.push(depart);
    flights.push({
      id: i + 1, from: from, to: leg.to,
      time: depart % DAY_MIN,
      days: shiftDays(old.days, Math.floor(depart / DAY_MIN)),
    });
    clock = depart + printed + (leg.time === undefined ? (leg.turnaround || CONFIG.scheduleTurnaroundMinutes) : 0);
  });

  const sched = { flights: flights, checks: [], enabled: old.enabled, problem: old.problem || "" };
  const index = Math.min(old.index || 0, legs.length - 1);
  let nextMs = (old.cycleStartMs || state.clockMs) + (departs[index] - departs[0]) * 60000;
  // The flight it is flying right now has already left: go on with the one after it
  if (plane.status === "flying" && !plane.ferryToId) nextMs += 60000;
  plane.schedule = sched;
  setNextFlight(sched, nextFlight(sched, nextMs));
}

// ---------- The week ----------
// Every flight of the week, in order. start and arrive are minutes after Monday 00:00
// (arrive can be past the end of the week). ground = minutes until the next departure.
function weekFlights(plane, schedule) {
  const rows = [];
  schedule.flights.forEach(flight => {
    const t = legTimes(plane, flight.from, flight.to);
    WEEKDAY_ORDER.forEach((weekday, i) => {
      if (!flight.days[weekday]) return;
      const start = i * DAY_MIN + flight.time;
      rows.push({
        flight: flight, from: flight.from, to: flight.to, weekday: weekday,
        start: start, arrive: start + t.printed, flightMinutes: t.printed, airborne: t.airborne,
      });
    });
  });
  rows.sort((x, y) => x.start - y.start);
  rows.forEach((row, i) => {   // after the last flight of the week comes the first one again
    row.next = rows[(i + 1) % rows.length];
    row.ground = row.next.start + (i + 1 < rows.length ? 0 : WEEK_MIN) - row.arrive;
  });
  return rows;
}

// The flight before a moment of the week (the last one of the week if there is none earlier)
function flightBefore(rows, minute) {
  return [...rows].reverse().find(row => row.start <= minute) || rows[rows.length - 1] || null;
}

// Everything that is wrong with a schedule: [{ text, keys: [blocks in the calendar it is about] }].
// An empty list means it can be saved.
function scheduleProblems(plane, schedule) {
  if (schedule.flights.length + schedule.checks.length === 0) {
    return [{ text: "Add at least one flight or maintenance check.", keys: [] }];
  }
  const problems = [];
  const code = id => airportCode(AIRPORT_BY_ID[id]);

  schedule.flights.forEach(flight => {
    const name = `${minutesToTime(flight.time)} ${code(flight.from)} → ${code(flight.to)}`;
    const km = legTimes(plane, flight.from, flight.to).km;
    const reason = whyCannotFly(plane, { distanceKm: km, aId: flight.from, bId: flight.to });
    if (reason) problems.push({ text: `${name}: ${reason}`, keys: itemKeys(flight) });
    if (!flight.days.some(Boolean)) problems.push({ text: `${name}: choose at least one day.`, keys: itemKeys(flight) });
  });

  // Each flight and the one after it. The same problem on several days is shown once.
  const pairs = new Map();
  weekFlights(plane, schedule).forEach(row => {
    const wrongPlace = row.to !== row.next.from;
    if (!wrongPlace && row.ground >= CONFIG.minTurnaroundMinutes) return;
    const key = `${row.flight.id}>${row.next.flight.id}>${wrongPlace}`;
    if (!pairs.has(key)) pairs.set(key, { row: row, wrongPlace: wrongPlace, days: [], keys: [] });
    pairs.get(key).days.push(row.next.weekday);
    pairs.get(key).keys.push(flightKey(row.flight, row.weekday), flightKey(row.next.flight, row.next.weekday));
  });
  pairs.forEach(({ row, wrongPlace, days, keys }) => {
    const next = row.next;
    const name = `${daysText(days)} ${minutesToTime(next.flight.time)} ${code(next.from)} → ${code(next.to)}`;
    if (wrongPlace) {
      problems.push({ keys: keys, text: `${name}: the plane is in ${code(row.to)} then, not in ${code(next.from)}. ` +
                                      `Add a flight from ${code(row.to)} to ${code(next.from)} before it, or change the days.` });
    } else {
      const earliest = minutesToTime(roundUpToStep(row.arrive + CONFIG.minTurnaroundMinutes) % DAY_MIN);
      problems.push({ keys: keys, text: `${name} leaves too early: the plane lands in ${code(row.to)} at ` +
                                      `${minutesToTime(row.arrive % DAY_MIN)} and needs at least ` +
                                      `${CONFIG.minTurnaroundMinutes} min there (earliest ${earliest}).` });
    }
  });

  schedule.checks.forEach(check => {
    if (check.date === undefined || check.nextMs) return;   // nextMs: already planned, waiting for the plane
    const ms = checkDateMs(check);
    if (!Number.isFinite(ms)) problems.push({ text: `${checkName(check)}: choose a date.`, keys: [checkKey(check)] });
    else if (ms < state.clockMs) problems.push({ text: `${checkName(check)}: this date and time have passed.`, keys: [checkKey(check)] });
  });
  return problems;
}

// "Every day", "Mon, Wed, Fri"
function daysText(weekdays) {
  if (new Set(weekdays).size === 7) return "Every day";
  return WEEKDAY_ORDER.filter(wd => weekdays.includes(wd)).map(wd => WEEKDAY_NAMES[wd]).join(", ");
}

// ---------- From weekdays to real dates (in your computer's time zone, so summer time is right) ----------
function timeOnDay(ms, daysLater, minutes) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysLater, 0, minutes).getTime();
}

// The first flight planned at or after "ms": { flight, ms } or null.
// "accept" can turn flights down, so the search goes on (for up to two weeks).
function nextFlight(schedule, ms, accept) {
  const byTime = [...schedule.flights].sort((x, y) => x.time - y.time);
  for (let i = 0; i < 15; i++) {
    const weekday = new Date(timeOnDay(ms, i, 0)).getDay();
    for (const flight of byTime) {
      if (!flight.days[weekday]) continue;
      const at = timeOnDay(ms, i, flight.time);
      if (at >= ms && (!accept || accept(flight, at))) return { flight: flight, ms: at };
    }
  }
  return null;
}

function setNextFlight(schedule, next) {
  schedule.nextId = next ? next.flight.id : null;
  schedule.nextMs = next ? next.ms : null;
}

// The first flight the plane can make: it leaves from where the plane is,
// or there is time to fly there empty first.
function firstPossibleFlight(plane, schedule) {
  let place = plane.locationId;
  let free = state.clockMs;   // when the plane is ready again
  if (plane.status === "flying") {
    place = currentLeg(plane).to.id;
    free += (flightDurationMinutes(plane) - plane.minutesFlown + CONFIG.minTurnaroundMinutes) * 60000;
  } else if (plane.status === "turnaround") {
    free += plane.turnaroundLeft * 60000;
  } else if (plane.status === "maintenance" && plane.maint.job) {
    free += plane.maint.job.minutesLeft * 60000;
  }
  const possible = (flight, at) => flight.from === place ||
    at >= free + (legTimes(plane, place, flight.from).block + CONFIG.minTurnaroundMinutes) * 60000;
  return nextFlight(schedule, free, possible) || nextFlight(schedule, free);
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
function scheduleProblem(plane, fromId, toId, ferry) {
  const grounded = groundedReason(plane);
  if (grounded) return grounded;
  const km = Math.round(haversineKm(AIRPORT_BY_ID[fromId], AIRPORT_BY_ID[toId]));
  return whyCannotFly(plane, { distanceKm: km, aId: fromId, bId: toId }) ||
         crewProblemFor(plane, fromId, toId, km, ferry);   // staff.js
}

// A problem is announced once, when it first appears
function setScheduleProblem(plane, text) {
  const sched = plane.schedule;
  if ((sched.problem || "") === text) return;
  sched.problem = text;
  if (text) toastError("Schedule stopped", `${plane.name}: ${text}`);
}

// Runs every game step: starts planned maintenance and sends planes off at their planned times
function runSchedules() {
  state.planes.forEach(plane => {
    const sched = plane.schedule;
    if (!sched || !sched.enabled || plane.status !== "idle") return;
    if (startPlannedCheck(plane)) return;
    if (sched.flights.length === 0) return;

    // Hours behind (after a repair or a check): cancel the missed flights and pick up the timetable again
    if (!sched.nextMs || state.clockMs > sched.nextMs + CONFIG.scheduleCancelHours * 3600000) {
      if (sched.nextMs && !sched.problem) {
        addLog(`${plane.name} was too late for its timetable: the flights it missed are cancelled`);
      }
      setNextFlight(sched, firstPossibleFlight(plane, sched));
    }
    const flight = sched.flights.find(f => f.id === sched.nextId);
    if (!flight) return;

    const needsFerry = plane.locationId !== flight.from;   // not where the next flight starts
    const waiting = !needsFerry && state.clockMs < sched.nextMs;
    if (waiting && !sched.problem) return;

    const problem = needsFerry
      ? scheduleProblem(plane, plane.locationId, flight.from, true)
      : scheduleProblem(plane, flight.from, flight.to);
    setScheduleProblem(plane, problem);
    if (problem || waiting) return;

    if (needsFerry) {
      startFlight(plane, flight.from);   // an empty positioning flight first
      return;
    }
    plane.routeId = ensureRoute(flight.from, flight.to).id;
    startFlight(plane, null);
    if (plane.status === "flying") {
      // The times printed in the timetable, shown on the flight info card (flight-info.js)
      plane.flightSched = {
        depMs: sched.nextMs,
        arrMs: sched.nextMs + legTimes(plane, flight.from, flight.to).printed * 60000,
      };
      setNextFlight(sched, nextFlight(sched, sched.nextMs + 60000));
    }
  });
}

// ---------- Planned maintenance ----------
function checkName(check) { return `${check.key.toUpperCase()} check`; }

function checkDateMs(check) {
  return check.date ? new Date(`${check.date}T${minutesToTime(check.time)}:00`).getTime() : NaN;
}

// "2027-01-14", as date boxes use it
function dateText(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The first time on or after "ms" that this check is planned
function nextCheckMs(check, ms) {
  if (check.date !== undefined) return checkDateMs(check);
  for (let i = 0; i < 8; i++) {
    const at = timeOnDay(ms, i, check.time);
    if (new Date(at).getDay() === check.day && at >= ms) return at;
  }
  return ms;
}

// Starts a planned check if it is time for one. Returns true if the plane went into maintenance.
// The biggest check goes first, because it includes the smaller ones.
function startPlannedCheck(plane) {
  const sched = plane.schedule;
  const now = state.clockMs;
  if (!sched.checks.some(check => check.nextMs <= now)) return false;
  for (const key of ["d", "c", "a"]) {
    for (const check of sched.checks.filter(c => c.key === key && c.nextMs <= now)) {
      const once = check.date !== undefined;
      if (!once && checkProgress(plane, key) < check.at) {
        check.nextMs = nextCheckMs(check, now + 1);   // not needed yet: look again next week
        continue;
      }
      if (state.money < checkCost(plane, key)) {
        check.nextMs = now + 24 * 3600000;
        toastError("Planned maintenance not started",
          `${plane.name}: not enough money for its ${checkName(check)}. It tries again in 24 hours.`);
        continue;
      }
      if (once) sched.checks = sched.checks.filter(c => c !== check);
      else check.nextMs = nextCheckMs(check, now + 1);
      startCheck(plane, key);
      return true;
    }
  }
  return false;
}

// When a weekly check will probably be done: the first planned time after enough of the interval is used.
// Returns a time, or null if the plane has no flights to count with.
function expectedCheckMs(plane, schedule, check) {
  const spec = maintSpec(plane).checks[check.key];
  const since = plane.maint.since[check.key];
  const rows = weekFlights(plane, schedule);
  const hoursPerWeek = rows.reduce((sum, row) => sum + row.airborne, 0) / 60;
  const weeks = [];
  if (spec.intervalHours && hoursPerWeek) weeks.push((check.at * spec.intervalHours - since.hours) / hoursPerWeek);
  if (spec.intervalFlights && rows.length) weeks.push((check.at * spec.intervalFlights - since.flights) / rows.length);
  if (weeks.length === 0) return checkProgress(plane, check.key) >= check.at ? nextCheckMs(check, state.clockMs) : null;
  return nextCheckMs(check, state.clockMs + Math.max(0, Math.min(...weeks)) * WEEK_MIN * 60000);
}

// A short line for the aircraft card, or "" if the plane has no schedule
function scheduleStatusText(plane) {
  const sched = plane.schedule;
  if (!sched) return "";
  if (sched.flights.length === 0) return "";   // only maintenance is planned
  if (!sched.enabled) return "Schedule paused";
  if (sched.problem) return `Schedule stopped: ${sched.problem}`;
  const next = sched.flights.find(f => f.id === sched.nextId);
  if (!next) return "";
  const code = id => airportCode(AIRPORT_BY_ID[id]);
  const first = plane.locationId === next.from ? "" : ` (first it flies to ${code(next.from)})`;
  return `Scheduled: ${code(next.from)} - ${code(next.to)} departs ${formatStamp(sched.nextMs)}${first}`;
}
