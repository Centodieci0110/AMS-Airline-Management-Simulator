// ---------- Flight profile: taxi, climb, cruise, descent, taxi ----------
// Times are in minutes after the flight starts (the start of the taxi out).

function planeProfileSpec(plane) {
  const model = modelOf(plane) || {};
  const d = FLIGHT_PROFILE_DEFAULTS[model.category] || FLIGHT_PROFILE_DEFAULTS["Narrowbody"];
  return {
    climb: model.climbMinutes || d.climb,
    descent: model.descentMinutes || d.descent,
    taxiOut: model.taxiOutMinutes || d.taxiOut,
    taxiIn: model.taxiInMinutes || d.taxiIn,
  };
}

function taxiMinutes(baseMinutes, airport) {
  const size = (airport && airport.size) || 5;
  return baseMinutes * (TAXI_SIZE_BASE + TAXI_SIZE_PER_POINT * size);
}

const flightProfileCache = {};

// The profile of a flight of "km" kilometres between two airports
function flightProfile(plane, fromAirport, toAirport, km) {
  km = flownKm(plane, fromAirport, toAirport, km);   // a longer ETOPS detour, if the plane needs one (etops.js)
  const key = `${plane.id}|${plane.speedKmh}|${fromAirport.id}|${toAirport.id}|${km}`;
  if (flightProfileCache[key]) return flightProfileCache[key];
  if (Object.keys(flightProfileCache).length > 3000) {
    Object.keys(flightProfileCache).forEach(k => { delete flightProfileCache[k]; });
  }

  const spec = planeProfileSpec(plane);
  const V = plane.speedKmh;
  const k = 1 / (SPEED_RAMP_EXPONENT + 1);
  const rampMinutes = spec.climb + spec.descent;
  const fullKm = (V * k * rampMinutes) / 60;   // distance of a full climb and descent

  let scale = 1;      // short flights: the climb and descent are squeezed
  let peak = V;       // the highest speed reached
  let cruise = 0;     // minutes at cruise speed
  if (km >= fullKm) {
    cruise = ((km - fullKm) / V) * 60;
  } else {
    scale = Math.max(km / fullKm, MIN_AIRBORNE_MINUTES / rampMinutes);
    peak = (km * 60) / (k * scale * rampMinutes);
  }

  const climb = spec.climb * scale;
  const descent = spec.descent * scale;
  const taxiOut = taxiMinutes(spec.taxiOut, fromAirport);
  const taxiIn = taxiMinutes(spec.taxiIn, toAirport);
  const airborne = climb + cruise + descent;

  const profile = {
    km: km, peak: peak,
    taxiOut: taxiOut, climb: climb, cruise: cruise, descent: descent, taxiIn: taxiIn,
    airborne: airborne,
    block: taxiOut + airborne + taxiIn,   // from leaving the gate to arriving at the gate
  };
  flightProfileCache[key] = profile;
  return profile;
}

// How far along the route (km) the plane is "t" minutes after the flight started
function distanceAt(profile, t) {
  const p = SPEED_RAMP_EXPONENT;
  const climbStart = profile.taxiOut;
  const cruiseStart = climbStart + profile.climb;
  const descentStart = cruiseStart + profile.cruise;
  const end = descentStart + profile.descent;

  if (t <= climbStart) return 0;   // taxiing: it has not moved yet
  const climbKm = (profile.peak * (profile.climb / 60)) / (p + 1);
  if (t <= cruiseStart) {
    const u = (t - climbStart) / profile.climb;
    return (profile.peak * (profile.climb / 60) * Math.pow(u, p + 1)) / (p + 1);
  }
  if (t <= descentStart) return climbKm + (profile.peak * (t - cruiseStart)) / 60;
  if (t < end) {
    const left = end - t;   // minutes until it has stopped
    return profile.km - (profile.peak * (profile.descent / 60) * Math.pow(left / profile.descent, p + 1)) / (p + 1);
  }
  return profile.km;   // arrived and taxiing to the gate
}

// For the map: how far along the route the plane is, from 0 to 1
function flightProgress(plane, minutes) {
  const leg = currentLeg(plane);
  if (!leg) return 0;
  const profile = flightProfile(plane, leg.from, leg.to, leg.distanceKm);
  return profile.km > 0 ? Math.min(1, distanceAt(profile, minutes) / profile.km) : 1;
}

// Hours in the air on a route (used for maintenance hours)
function flightHours(plane, route) {
  return flightProfile(plane, AIRPORT_BY_ID[route.aId], AIRPORT_BY_ID[route.bId], route.distanceKm).airborne / 60;
}
// ---------- What the plane is doing right now (for the flight info card) ----------
// The altitude follows real climb and descent rates (CLIMB_RATE_FPM and DESCENT_RATE_FPM in config.js).
// The climb starts at lift-off and the descent ends at touchdown. Between them the plane cruises.
// If the flight is too short to reach its normal cruise altitude, it levels off lower.

// The rate (ft/min) at this altitude, from a table of [altitude, rate] lines
function rateAtAltitude(table, alt) {
  if (alt <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (alt <= table[i][0]) {
      const [a0, r0] = table[i - 1], [a1, r1] = table[i];
      return r0 + (r1 - r0) * (alt - a0) / (a1 - a0);
    }
  }
  return table[table.length - 1][1];
}

// How long (minutes) it takes to climb (or descend) to each altitude, in 100 ft steps:
// minutes[i] = minutes from the ground to i × 100 ft
const altitudeCurveCache = {};
function altitudeCurve(table) {
  const key = JSON.stringify(table);
  if (altitudeCurveCache[key]) return altitudeCurveCache[key];
  const minutes = [0];
  const top = table[table.length - 1][0];
  for (let alt = 0; alt < top; alt += 100) {
    minutes.push(minutes[minutes.length - 1] + 100 / rateAtAltitude(table, alt + 50));
  }
  return (altitudeCurveCache[key] = minutes);
}

function minutesToAltitude(curve, alt) {
  const i = Math.min(curve.length - 1, alt / 100);
  const lo = Math.floor(i), hi = Math.min(curve.length - 1, lo + 1);
  return curve[lo] + (curve[hi] - curve[lo]) * (i - lo);
}

function altitudeAfterMinutes(curve, minutes) {
  if (minutes <= 0) return 0;
  let lo = 0, hi = curve.length - 1;
  if (minutes >= curve[hi]) return hi * 100;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid] <= minutes) lo = mid; else hi = mid;
  }
  return (lo + (minutes - curve[lo]) / (curve[hi] - curve[lo])) * 100;
}

// "t" = minutes after the flight started (the start of the taxi out).
// Returns { phase, altFt, vsFpm, speedKmh }. phase is one of:
// "taxi-out", "takeoff", "climb", "cruise", "descent", "landing", "taxi-in"
function flightStateAt(plane, profile, t) {
  const model = modelOf(plane) || {};
  const category = CLIMB_RATE_FPM[model.category] ? model.category : "Narrowbody";
  const climbCurve = altitudeCurve(CLIMB_RATE_FPM[category]);
  const descentCurve = altitudeCurve(DESCENT_RATE_FPM[category]);
  const p = SPEED_RAMP_EXPONENT;

  // The plane lifts off (and touches down) at ROTATE_SPEED_SHARE of its top speed:
  // speed = peak × u^p, so that is at u = share^(1/p) of the way into the climb (or out of the descent)
  const runwayShare = Math.pow(ROTATE_SPEED_SHARE, 1 / p);
  const climbStart = profile.taxiOut;
  const liftOff = climbStart + profile.climb * runwayShare;
  const descentEnd = climbStart + profile.climb + profile.cruise + profile.descent;
  const touchdown = descentEnd - profile.descent * runwayShare;
  const airborne = touchdown - liftOff;

  // The cruise altitude: the normal one, or lower if the flight is too short to climb that high
  // and come down again (leaving at least a tenth of the time in the air to cruise)
  const normal = model.cruiseAltFt || CRUISE_ALTITUDE_FT[model.category] || CRUISE_ALTITUDE_FT["Narrowbody"];
  let top = Math.floor(normal / 1000) * 1000;
  while (top > MIN_CRUISE_ALTITUDE_FT &&
         minutesToAltitude(climbCurve, top) + minutesToAltitude(descentCurve, top) > airborne * 0.9) {
    top -= 1000;
  }

  if (t < climbStart) return { phase: "taxi-out", altFt: 0, vsFpm: 0, speedKmh: TAXI_SPEED_KMH };
  if (t >= descentEnd) return { phase: "taxi-in", altFt: 0, vsFpm: 0, speedKmh: TAXI_SPEED_KMH };

  // Speed along the ground (the same as the map uses)
  let speedKmh = profile.peak;
  if (t < climbStart + profile.climb) speedKmh = profile.peak * Math.pow((t - climbStart) / profile.climb, p);
  else if (t > descentEnd - profile.descent) speedKmh = profile.peak * Math.pow((descentEnd - t) / profile.descent, p);

  if (t < liftOff) return { phase: "takeoff", altFt: 0, vsFpm: 0, speedKmh };
  if (t >= touchdown) return { phase: "landing", altFt: 0, vsFpm: 0, speedKmh };

  const climbAlt = Math.min(top, altitudeAfterMinutes(climbCurve, t - liftOff));
  const descentAlt = Math.min(top, altitudeAfterMinutes(descentCurve, touchdown - t));
  if (climbAlt < top && climbAlt <= descentAlt) {
    return { phase: "climb", altFt: climbAlt, vsFpm: rateAtAltitude(CLIMB_RATE_FPM[category], climbAlt), speedKmh };
  }
  if (descentAlt < top) {
    return { phase: "descent", altFt: descentAlt, vsFpm: -rateAtAltitude(DESCENT_RATE_FPM[category], descentAlt), speedKmh };
  }
  return { phase: "cruise", altFt: top, vsFpm: 0, speedKmh };
}
