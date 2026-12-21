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
// "t" = minutes after the flight started (the start of the taxi out).
// Returns { phase, altFt, vsFpm, speedKmh }. phase is one of:
// "taxi-out", "takeoff", "climb", "cruise", "descent", "landing", "taxi-in"
function flightStateAt(plane, profile, t) {
  const model = modelOf(plane) || {};
  const p = SPEED_RAMP_EXPONENT;
  const climbStart = profile.taxiOut;
  const cruiseStart = climbStart + profile.climb;
  const descentStart = cruiseStart + profile.cruise;
  const end = descentStart + profile.descent;

  // Short flights level off lower: the altitude shrinks with the squeezed climb
  const fullAlt = model.cruiseAltFt || CRUISE_ALTITUDE_FT[model.category] || CRUISE_ALTITUDE_FT["Narrowbody"];
  const spec = planeProfileSpec(plane);
  const squeeze = Math.min(1, profile.climb / spec.climb);
  const top = Math.round(Math.max(MIN_CRUISE_ALTITUDE_FT, fullAlt * squeeze) / 1000) * 1000;

  // The share of the climb (or descent) spent on the runway, before lift-off (or after touchdown):
  // speed = peak × u^p, so the plane reaches the lift-off speed at u = share^(1/p)
  const runwayShare = Math.pow(ROTATE_SPEED_SHARE, 1 / p);

  if (t < climbStart) return { phase: "taxi-out", altFt: 0, vsFpm: 0, speedKmh: TAXI_SPEED_KMH };

  if (t < cruiseStart) {
    const u = (t - climbStart) / profile.climb;
    const speedKmh = profile.peak * Math.pow(u, p);
    if (u < runwayShare) return { phase: "takeoff", altFt: 0, vsFpm: 0, speedKmh };
    // Climbs fast at first, then slower near the top (like real jets)
    const x = (u - runwayShare) / (1 - runwayShare);
    const a = 0.3;
    const altFt = top * (a * x + (1 - a) * (1 - (1 - x) * (1 - x)));
    const minutes = profile.climb * (1 - runwayShare);
    const vsFpm = (top / minutes) * (a + 2 * (1 - a) * (1 - x));
    return { phase: "climb", altFt, vsFpm, speedKmh };
  }

  if (t < descentStart) return { phase: "cruise", altFt: top, vsFpm: 0, speedKmh: profile.peak };

  if (t < end) {
    const left = (end - t) / profile.descent;   // 1 at the top of descent, 0 when stopped on the runway
    const speedKmh = profile.peak * Math.pow(left, p);
    if (left < runwayShare) return { phase: "landing", altFt: 0, vsFpm: 0, speedKmh };
    // Steady descent at first, gentler on the final approach
    const r = (left - runwayShare) / (1 - runwayShare);
    const k = 1.3;
    const altFt = top * Math.pow(r, k);
    const minutes = profile.descent * (1 - runwayShare);
    const vsFpm = -(top / minutes) * k * Math.pow(r, k - 1);
    return { phase: "descent", altFt, vsFpm, speedKmh };
  }

  return { phase: "taxi-in", altFt: 0, vsFpm: 0, speedKmh: TAXI_SPEED_KMH };
}
