// ---------- Delays and on-time performance ----------
// When a plane departs, it may be held at the gate for a while: ground handling, air traffic
// control, weather or a technical problem. While it waits it counts as "flying" (the passengers
// have boarded), but it stays at the gate: plane.flightDelay minutes come first, then the flight.
// A late plane is also late for its next scheduled flight, so delays can pile up through the day.
// Every passenger flight is counted as on time or late when it lands (state.punctuality),
// which reputation will use later. All numbers are in DELAY_SETTINGS in config.js.

const DLY = DELAY_SETTINGS;

// A random number of minutes with this average (most delays are short, a few are long)
function randomDelayMinutes(mean) {
  return Math.max(5, Math.round(-mean * Math.log(1 - Math.random())));
}

// How wintry it is at an airport this month: 0 (summer, or a warm place) to 1 (deep winter, far north or south)
function winterAt(airport, ms) {
  const month = new Date(ms).getUTCMonth();
  const northMonth = airport.lat < 0 ? (month + 6) % 12 : month;
  const season = [1, 1, 0.5, 0, 0, 0, 0, 0, 0, 0, 0.5, 1][northMonth];
  const cold = clamp((Math.abs(airport.lat) - 35) / 20, 0, 1);   // from 35° (none) to 55° (full)
  return season * cold;
}

// Rolls the dice for one departure. Returns { minutes, reason } (0 minutes = on time).
function rollDelay(plane, from) {
  const causes = [];
  const add = (chance, mean, reason) => {
    if (Math.random() < chance) causes.push({ minutes: randomDelayMinutes(mean), reason });
  };
  add(DLY.groundChance, DLY.groundMeanMin, "ground handling");
  add(DLY.atcChancePerSize * (from.size || 1), DLY.atcMeanMin, "air traffic control");
  add(DLY.weatherChance + DLY.winterWeatherChance * winterAt(from, state.clockMs), DLY.weatherMeanMin, "weather");
  const spec = maintSpec(plane);
  const wear = (plane.maint && plane.maint.wear) || 0;
  add(DLY.technicalChance * ratingFactor(spec.maintRating) * (1 + wear / 50), DLY.technicalMeanMin, "technical problem");
  if (causes.length === 0) return { minutes: 0, reason: "" };
  const worst = causes.sort((x, y) => y.minutes - x.minutes)[0];
  return { minutes: Math.min(DLY.maxDelayMin, worst.minutes), reason: worst.reason };
}

// Called by startFlight (logic.js) for every departure
function applyDepartureDelay(plane, from) {
  // A new player's very first flight always leaves on time (tutorial.js)
  const delay = isTutorialFlight(plane) ? { minutes: 0, reason: "" } : rollDelay(plane, from);
  plane.flightDelay = delay.minutes;
  plane.flightDelayReason = delay.reason;
  plane.flightStartMs = state.clockMs;   // when it was meant to leave the gate (for flights flown by hand)
  if (delay.minutes > 0) {
    addLog(`${plane.name} is delayed ${formatHM(delay.minutes)} at ${airportLabel(from)} (${delay.reason})`);
  }
}

// Minutes since the plane left the gate (0 while it is still held there)
function minutesOffBlock(plane, minutes) {
  return Math.max(0, (minutes ?? plane.minutesFlown) - (plane.flightDelay || 0));
}

function isHeldAtGate(plane) {
  return plane.status === "flying" && plane.minutesFlown < (plane.flightDelay || 0);
}

// "Delayed at OSL (weather), leaves in 12 min" or ""
function delayStatusText(plane) {
  if (!isHeldAtGate(plane)) return "";
  const here = AIRPORT_BY_ID[plane.locationId];
  return `Delayed at ${airportCode(here)} (${plane.flightDelayReason}), leaves the gate in ` +
         formatHM(Math.ceil(plane.flightDelay - plane.minutesFlown));
}

// ---------- Counting: on time or late ----------
// state.punctuality.days = { 20443: [flights, onTime, minutesLate], ... }  (day number = days since 1970)

function dayNumber(ms) {
  return Math.floor(ms / 86400000);
}

// How late a landing plane is compared with its timetable (or with when it was sent off, if flown by hand)
function arrivalLateMinutes(plane, blockMinutes) {
  const sched = plane.flightSched;
  const plannedArrival = sched ? sched.arrMs : (plane.flightStartMs || state.clockMs) + blockMinutes * 60000;
  return Math.max(0, Math.round((state.clockMs - plannedArrival) / 60000));
}

// Called by land() for passenger flights. Returns the minutes late.
function recordArrival(plane, leg, blockMinutes, passengers) {
  const late = arrivalLateMinutes(plane, blockMinutes);
  const onTime = late <= DLY.onTimeMinutes;
  if (!state.punctuality) state.punctuality = { days: {} };
  const day = dayNumber(state.clockMs);
  const row = state.punctuality.days[day] || (state.punctuality.days[day] = [0, 0, 0]);
  row[0] += 1;
  if (onTime) row[1] += 1;
  row[2] += late;
  // Keep 90 days
  Object.keys(state.punctuality.days).forEach(d => {
    if (Number(d) < day - DLY.keepDays) delete state.punctuality.days[d];
  });

  state.stats.arrivals = (state.stats.arrivals || 0) + 1;
  if (onTime) state.stats.onTime = (state.stats.onTime || 0) + 1;
  if (leg.route) {
    const stats = state.finance.byRoute[leg.route.id];
    if (stats) {
      stats.arrivals = (stats.arrivals || 0) + 1;
      if (onTime) stats.onTime = (stats.onTime || 0) + 1;
    }
  }

  // Long delays: passengers are paid compensation (like the EU rules). This is a forced payment.
  if (late >= DLY.compensation.minDelayMin && passengers > 0) {
    const band = DLY.compensation.bands.find(([km]) => leg.distanceKm <= km);
    const cost = passengers * band[1];
    changeMoney(-cost);
    state.finance.compensation = (state.finance.compensation || 0) + cost;
    addLog(`${plane.name} landed ${formatHM(late)} late: ${passengers} passengers got $${band[1]} each ($${cost.toLocaleString()})`);
    toastError("Delay compensation", `${plane.name} was ${formatHM(late)} late. Passengers were paid $${cost.toLocaleString()}.`);
  }
  return late;
}

// On-time performance over the last `days` days: { flights, onTime, share (0-1), averageLate }
function punctualitySummary(days) {
  const today = dayNumber(state.clockMs);
  let flights = 0, onTime = 0, late = 0;
  Object.entries((state.punctuality && state.punctuality.days) || {}).forEach(([d, row]) => {
    if (Number(d) > today - days) {
      flights += row[0];
      onTime += row[1];
      late += row[2];
    }
  });
  return { flights, onTime, share: flights ? onTime / flights : null, averageLate: flights ? late / flights : 0 };
}

function loadPunctuality(saved) {
  const p = saved.punctuality;
  state.punctuality = p && typeof p.days === "object" ? p : { days: {} };
}
