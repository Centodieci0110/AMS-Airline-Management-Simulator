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