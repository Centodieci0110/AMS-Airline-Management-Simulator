// ---------- ETOPS ----------
// ETOPS (Extended-range Twin-engine Operations) is the rule that decides how far a
// twin-engine plane may fly from the nearest airport it could land at if one engine fails.
//
// How the game checks it:
//   1. The flight follows the great-circle path (the shortest way over the globe).
//   2. Every ETOPS_STEP_KM along that path, the game finds the nearest airport whose
//      runway is long enough for the plane (an "adequate" diversion airport).
//   3. The longest of those distances is flown at single-engine speed
//      (ETOPS_SINGLE_ENGINE_SPEED × cruise speed). That gives the minutes the route needs.
//   4. Twin-engine planes may fly the route only if those minutes are at most their
//      ETOPS rating (or ETOPS_BASE_MINUTES if the plane has no rating).
//      Planes with 3 or 4 engines have no limit.

const ETOPS_BASE_MINUTES = 60;          // every twin may fly this far from an airport without ETOPS
const ETOPS_SINGLE_ENGINE_SPEED = 0.85; // single-engine speed as a share of cruise speed
const ETOPS_STEP_KM = 50;               // how often along the path the game looks for an airport

// Engines per model. Models not listed here have 2 engines.
const ENGINES = {
  // 4 engines
  A342: 4, A343: 4, A345: 4, A346: 4, A388: 4,
  B701: 4, B703: 4, B704: 4, B705: 4, B706: 4, B720: 4,
  B741: 4, B74A: 4, B74B: 4, B74C: 4, B742: 4, B74D: 4, B743: 4, B744: 4, B74E: 4, B748: 4,
  B461: 4, B462: 4, B463: 4,
  DH7A: 4, DH7B: 4,
  D810: 4, D820: 4, D830: 4, D840: 4, D850: 4, D861: 4, D862: 4, D863: 4, D871: 4, D872: 4, D873: 4,
  // 3 engines
  B721: 3, B722: 3, B723: 3,
  L101: 3, L105: 3, L110: 3, L115: 3, L120: 3, L125: 3, L150: 3,
  D110: 3, D115: 3, D130: 3, D13E: 3, D140: 3, D14D: 3,
  MD11: 3, MD1E: 3,
  // 1 engine (they follow the same 60-minute rule as a twin without ETOPS)
  C208: 1, C2GC: 1, C2EX: 1,
};

// ETOPS rating in minutes for twin-engine models. Models not listed have none (60-minute rule).
// These are close to the real type approvals, but some are guesses: edit them freely.
// Real ratings are 120, 138, 180, 207, 240, 330 and 370.
const ETOPS_RATING = {
  // Airbus
  BCS1: 180, BCS3: 180,
  A30E: 120, A30G: 120, A306: 180, A308: 180,
  A312: 120, A313: 180,
  A318: 180, A319: 180, A322: 180, A320: 180, A321: 180, A323: 180,
  A19N: 180, A20N: 180, A21N: 180, A22N: 180, A23N: 180,
  A332: 240, A333: 240, A338: 285, A339: 285,
  A359: 370, A351: 370, A352: 370, A35K: 370, A353: 370,
  // Boeing
  B731: 120, B732: 120, B733: 120, B734: 120, B735: 120,
  B736: 180, B737: 180, B738: 180, B739: 180, B73A: 180,
  B37M: 180, B38M: 180, B3AM: 180, B39M: 180, B3XM: 180,
  B752: 180, B753: 180,
  B762: 120, B76A: 180, B763: 120, B76B: 207, B764: 180,
  B772: 180, B77A: 330, B77B: 330, B773: 180, B77C: 330, B778: 330, B779: 330,
  B788: 330, B789: 330, B78X: 330,
  // Turboprops
  AT45: 120, AT46: 120, AT75: 120, AT76: 120,
};

function enginesOf(modelId) {
  return ENGINES[modelId] || 2;
}

// The longest a model may fly from an airport, in minutes. Infinity = no limit.
function etopsLimitMinutes(modelId) {
  if (enginesOf(modelId) >= 3) return Infinity;
  return Math.max(ETOPS_BASE_MINUTES, ETOPS_RATING[modelId] || 0);
}

// Short text for the shop and fleet: "ETOPS 180", "No ETOPS (60 min)" or "No limit (4 engines)"
function etopsLabel(modelId) {
  const engines = enginesOf(modelId);
  if (engines >= 3) return `No limit (${engines} engines)`;
  const rating = ETOPS_RATING[modelId];
  return rating ? `ETOPS ${rating}` : `No ETOPS (${ETOPS_BASE_MINUTES} min)`;
}

// ---------- Great-circle maths ----------
const DEG = Math.PI / 180;

// The point a share t (0 to 1) of the way along the great circle from a to b.
// a and b are { lat, lon }. Returns { lat, lon } with lon between -180 and 180.
function greatCirclePoint(a, b, t) {
  const lat1 = a.lat * DEG, lon1 = a.lon * DEG, lat2 = b.lat * DEG, lon2 = b.lon * DEG;
  const d = haversineKm(a, b) / 6371;   // angle between the two points
  if (d < 1e-9) return { lat: a.lat, lon: a.lon };
  const A = Math.sin((1 - t) * d) / Math.sin(d);
  const B = Math.sin(t * d) / Math.sin(d);
  const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
  const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
  const z = A * Math.sin(lat1) + B * Math.sin(lat2);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / DEG, lon: Math.atan2(y, x) / DEG };
}

// ---------- The ETOPS check ----------
// Distance from the worst point of the path to its nearest adequate airport, per route and runway.
// Remembered while the game is open, because the check looks at every airport in the world.
const etopsCache = {};

function worstDiversionKm(fromId, toId, minRunwayM) {
  const key = [fromId, toId].sort().join("-") + "|" + (minRunwayM || 0);
  if (key in etopsCache) return etopsCache[key];

  const A = AIRPORT_BY_ID[fromId];
  const B = AIRPORT_BY_ID[toId];
  const adequate = AIRPORTS.filter(ap => !minRunwayM || ap.runwayM >= minRunwayM);
  const steps = Math.max(1, Math.ceil(haversineKm(A, B) / ETOPS_STEP_KM));

  let worst = { km: 0, lat: A.lat, lon: A.lon };
  for (let i = 0; i <= steps; i++) {
    const p = greatCirclePoint(A, B, i / steps);
    let nearest = Infinity;
    for (const ap of adequate) {
      const km = haversineKm(p, ap);
      if (km < nearest) {
        nearest = km;
        if (nearest <= worst.km) break;   // this point is no worse than one already found
      }
    }
    if (nearest > worst.km) worst = { km: nearest, lat: p.lat, lon: p.lon };
  }
  etopsCache[key] = worst.km;
  return worst.km;
}

// How many minutes from an airport the plane would be at the worst point of the flight
function etopsMinutesNeeded(plane, fromId, toId) {
  const km = worstDiversionKm(fromId, toId, plane.minRunwayM);
  const singleEngineKmh = plane.speedKmh * ETOPS_SINGLE_ENGINE_SPEED;
  return Math.ceil(km / singleEngineKmh * 60);
}

// "" if the plane may fly from fromId to toId, otherwise the reason it may not
function whyEtopsBlocks(plane, fromId, toId) {
  const limit = etopsLimitMinutes(plane.modelId);
  if (limit === Infinity) return "";
  const needed = etopsMinutesNeeded(plane, fromId, toId);
  if (needed <= limit) return "";
  const A = AIRPORT_BY_ID[fromId], B = AIRPORT_BY_ID[toId];
  const rating = ETOPS_RATING[plane.modelId];
  const has = rating ? `is rated ETOPS ${rating}` : `has no ETOPS rating (${ETOPS_BASE_MINUTES} min)`;
  return `${airportCode(A)}–${airportCode(B)} needs ETOPS ${needed} min, but ${plane.modelName || plane.name} ${has}.`;
}
