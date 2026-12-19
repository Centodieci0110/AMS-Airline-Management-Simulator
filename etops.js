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
//   4. Twin-engine planes may fly the direct path only if those minutes are at most their
//      ETOPS rating (or ETOPS_BASE_MINUTES if the plane has no rating).
//      Planes with 3 or 4 engines have no limit.
//   5. If the direct path is too far from airports, the plane flies a longer detour that
//      stays close enough (see "Detours" below). That costs extra distance, time and fuel.
//      If no such detour exists, the flight is not allowed.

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

// ---------- Points as 3D vectors ----------
const DEG = Math.PI / 180;
// The pathfinder works with points as arrows from the centre of the Earth (x, y, z).
// That makes "is this point within R km of an airport" a quick multiplication.
const EARTH_KM = 6371;

function toVec(lat, lon) {
  const la = lat * DEG, lo = lon * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
}
function toLatLon(v) {
  return { lat: Math.atan2(v[2], Math.hypot(v[0], v[1])) / DEG, lon: Math.atan2(v[1], v[0]) / DEG };
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vecKm(a, b) { return Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * EARTH_KM; }

// The point a share t of the way along the great circle from vector a to vector b
function slerpVec(a, b, t) {
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  if (angle < 1e-9) return a.slice();
  const s = Math.sin(angle);
  const fa = Math.sin((1 - t) * angle) / s, fb = Math.sin(t * angle) / s;
  return [fa * a[0] + fb * b[0], fa * a[1] + fb * b[1], fa * a[2] + fb * b[2]];
}

// Airports a plane could divert to: runway long enough. Kept as vectors, per runway length.
const adequateCache = {};
function adequateAirports(minRunwayM) {
  const key = minRunwayM || 0;
  if (!adequateCache[key]) {
    adequateCache[key] = AIRPORTS
      .filter(ap => !minRunwayM || ap.runwayM >= minRunwayM)
      .map(ap => ({ id: ap.id, v: toVec(ap.lat, ap.lon) }));
  }
  return adequateCache[key];
}

// Answers "is this point within R km of an adequate airport?".
// It remembers the airport that covered the last point, because the next point
// along a line is almost always covered by the same airport.
function makeCoverage(list, radiusKm) {
  const minDot = Math.cos(radiusKm / EARTH_KM);
  let last = null;
  function covered(v) {
    if (last && dot(v, last.v) >= minDot) return true;
    let best = null, bestDot = minDot;
    for (const ap of list) {
      const d = dot(v, ap.v);
      if (d >= bestDot) { best = ap; bestDot = d; }   // keep the closest, it covers the most of what comes next
    }
    if (best) last = best;
    return !!best;
  }
  // Is every point of the great circle from a to b covered?
  function segmentOk(a, b) {
    const steps = Math.max(1, Math.ceil(vecKm(a, b) / ETOPS_STEP_KM));
    for (let i = 0; i <= steps; i++) {
      if (!covered(slerpVec(a, b, i / steps))) return false;
    }
    return true;
  }
  return { covered, segmentOk };
}

// ---------- The ETOPS check ----------
// The longest distance from the direct great-circle path to its nearest adequate airport.
// Remembered while the game is open, because the check looks at every airport in the world.
const etopsCache = {};

function worstDiversionKm(fromId, toId, minRunwayM) {
  const key = [fromId, toId].sort().join("-") + "|" + (minRunwayM || 0);
  if (key in etopsCache) return etopsCache[key];

  const A = AIRPORT_BY_ID[fromId], B = AIRPORT_BY_ID[toId];
  const a = toVec(A.lat, A.lon), b = toVec(B.lat, B.lon);
  const list = adequateAirports(minRunwayM);
  const steps = Math.max(1, Math.ceil(vecKm(a, b) / ETOPS_STEP_KM));

  let worstDot = 1;   // a bigger dot means closer, so the worst point has the smallest best dot
  for (let i = 0; i <= steps; i++) {
    const p = slerpVec(a, b, i / steps);
    let bestDot = -1;
    for (const ap of list) {
      const d = dot(p, ap.v);
      if (d > bestDot) {
        bestDot = d;
        if (bestDot >= worstDot) break;   // this point is no worse than one already found
      }
    }
    if (bestDot < worstDot) worstDot = bestDot;
  }
  etopsCache[key] = Math.acos(Math.max(-1, Math.min(1, worstDot))) * EARTH_KM;
  return etopsCache[key];
}

// How far (km) a plane may be from an airport: its ETOPS minutes at single-engine speed
function etopsRadiusKm(plane) {
  return etopsLimitMinutes(plane.modelId) / 60 * plane.speedKmh * ETOPS_SINGLE_ENGINE_SPEED;
}

// How many minutes from an airport the plane would be at the worst point of the direct path
function etopsMinutesNeeded(plane, fromId, toId) {
  const km = worstDiversionKm(fromId, toId, plane.minRunwayM);
  return Math.ceil(km / (plane.speedKmh * ETOPS_SINGLE_ENGINE_SPEED) * 60);
}

// True if the plane may fly the direct (great-circle) path
function directPathAllowed(plane, fromId, toId) {
  return etopsMinutesNeeded(plane, fromId, toId) <= etopsLimitMinutes(plane.modelId);
}

// ---------- Detours ----------
// When the direct path goes too far from airports, real airlines fly a longer path that
// stays inside the ETOPS circles around the diversion airports. The game finds that path:
//   1. It hops from airport to airport (each hop at most twice the circle radius,
//      so the whole hop is always inside a circle) and takes the shortest chain (A* search).
//   2. It straightens that chain: from each point it jumps as far ahead as it can
//      while staying inside the circles.
//   3. It pulls every corner towards the straight line between its neighbours for as
//      long as the path stays inside the circles, so the path hugs the edge of the circles.
// The result is close to the shortest path an airline would plan.
const detourCache = {};

// The path for a flight: { points: [{lat, lon}, ...] from start to end, km, detour: true/false }.
// Returns null if no path keeps the plane within its ETOPS limit.
function etopsPath(plane, fromId, toId) {
  const A = AIRPORT_BY_ID[fromId], B = AIRPORT_BY_ID[toId];
  const directKm = haversineKm(A, B);
  const direct = { points: [{ lat: A.lat, lon: A.lon }, { lat: B.lat, lon: B.lon }], km: directKm, detour: false };
  if (directPathAllowed(plane, fromId, toId)) return direct;

  const radius = etopsRadiusKm(plane);
  const flip = fromId > toId;   // remember each pair once, whichever way it is flown
  const key = (flip ? `${toId}-${fromId}` : `${fromId}-${toId}`) + `|${plane.minRunwayM || 0}|${Math.round(radius)}`;
  if (!(key in detourCache)) {
    detourCache[key] = flip ? findDetour(toId, fromId, radius, plane.minRunwayM)
                            : findDetour(fromId, toId, radius, plane.minRunwayM);
  }
  const found = detourCache[key];
  if (!found) return null;
  const points = flip ? found.points.slice().reverse() : found.points;
  return { points: points, km: found.km, detour: true };
}

function findDetour(fromId, toId, radiusKm, minRunwayM) {
  const list = adequateAirports(minRunwayM);
  const coverage = makeCoverage(list, radiusKm);
  const startIndex = list.findIndex(ap => ap.id === fromId);
  const endIndex = list.findIndex(ap => ap.id === toId);
  if (startIndex < 0 || endIndex < 0) return null;

  // 1. Shortest chain of airport hops (A* search)
  const hopDot = Math.cos(Math.min(2 * radiusKm, Math.PI * EARTH_KM) / EARTH_KM);
  const goal = list[endIndex].v;
  const cost = new Float64Array(list.length).fill(Infinity);
  const cameFrom = new Int32Array(list.length).fill(-1);
  const done = new Uint8Array(list.length);
  const open = [];   // a small heap of [estimated total, index]
  const push = item => {
    open.push(item);
    let i = open.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (open[parent][0] <= open[i][0]) break;
      [open[parent], open[i]] = [open[i], open[parent]];
      i = parent;
    }
  };
  const pop = () => {
    const top = open[0], last = open.pop();
    if (open.length > 0) {
      open[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < open.length && open[l][0] < open[m][0]) m = l;
        if (r < open.length && open[r][0] < open[m][0]) m = r;
        if (m === i) break;
        [open[m], open[i]] = [open[i], open[m]];
        i = m;
      }
    }
    return top;
  };

  cost[startIndex] = 0;
  push([vecKm(list[startIndex].v, goal), startIndex]);
  while (open.length > 0) {
    const [, i] = pop();
    if (done[i]) continue;
    done[i] = 1;
    if (i === endIndex) break;
    const here = list[i].v;
    for (let j = 0; j < list.length; j++) {
      if (done[j]) continue;
      const d = dot(here, list[j].v);
      if (d < hopDot) continue;   // too far for one hop
      const c = cost[i] + Math.acos(Math.min(1, d)) * EARTH_KM;
      if (c < cost[j]) {
        cost[j] = c;
        cameFrom[j] = i;
        push([c + vecKm(list[j].v, goal), j]);
      }
    }
  }
  if (!done[endIndex]) return null;   // the circles don't connect: no path at all

  let chain = [];
  for (let i = endIndex; i !== -1; i = cameFrom[i]) chain.push(list[i].v);
  chain.reverse();

  // 2. Straighten: points every ETOPS_STEP_KM along the chain, then jump as far ahead as possible
  const dense = [chain[0]];
  for (let k = 1; k < chain.length; k++) {
    const steps = Math.max(1, Math.ceil(vecKm(chain[k - 1], chain[k]) / ETOPS_STEP_KM));
    for (let s = 1; s <= steps; s++) dense.push(slerpVec(chain[k - 1], chain[k], s / steps));
  }
  let path = [dense[0]];
  let i = 0;
  while (i < dense.length - 1) {
    let j = i + 1;
    while (j + 1 < dense.length && coverage.segmentOk(dense[i], dense[j + 1])) j++;
    path.push(dense[j]);
    i = j;
  }

  // 3. Pull the corners in. Splitting the long legs once lets the path bend around the circles.
  path = pullCorners(path, coverage);
  const split = [path[0]];
  for (let k = 1; k < path.length; k++) {
    split.push(slerpVec(path[k - 1], path[k], 0.5), path[k]);
  }
  path = pullCorners(split, coverage);

  let km = 0;
  for (let k = 1; k < path.length; k++) km += vecKm(path[k - 1], path[k]);
  return { points: path.map(toLatLon), km: km };
}

function pullCorners(path, coverage) {
  path = path.slice();
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (let k = 1; k < path.length - 1; k++) {
      const before = path[k - 1], after = path[k + 1];
      // A corner that isn't needed any more is removed
      if (coverage.segmentOk(before, after)) {
        path.splice(k, 1);
        k--;
        moved = true;
        continue;
      }
      // Otherwise move it part of the way towards the middle of its neighbours
      const middle = slerpVec(before, after, 0.5);
      for (const share of [0.5, 0.25, 0.1, 0.03]) {
        const candidate = slerpVec(path[k], middle, share);
        if (coverage.segmentOk(before, candidate) && coverage.segmentOk(candidate, after)) {
          path[k] = candidate;
          moved = true;
          break;
        }
      }
    }
    if (!moved) break;
  }
  return path;
}

// The distance the plane really flies between two airports, detour included.
// knownKm is the direct distance the caller already has (used when no detour is needed).
function flownKm(plane, fromAirport, toAirport, knownKm) {
  if (!plane.modelId || etopsLimitMinutes(plane.modelId) === Infinity) return knownKm;
  if (directPathAllowed(plane, fromAirport.id, toAirport.id)) return knownKm;
  const path = etopsPath(plane, fromAirport.id, toAirport.id);
  return path ? Math.round(path.km) : knownKm;
}

// "" if the plane may fly from fromId to toId, otherwise the reason it may not
function whyEtopsBlocks(plane, fromId, toId) {
  const limit = etopsLimitMinutes(plane.modelId);
  if (limit === Infinity) return "";
  if (etopsPath(plane, fromId, toId)) return "";   // direct, or with a detour
  const A = AIRPORT_BY_ID[fromId], B = AIRPORT_BY_ID[toId];
  const rating = ETOPS_RATING[plane.modelId];
  const has = rating ? `ETOPS ${rating}` : `no ETOPS rating (${ETOPS_BASE_MINUTES} min)`;
  return `No path from ${airportCode(A)} to ${airportCode(B)} keeps ${plane.modelName || plane.name} ` +
         `(${has}) close enough to an airport. The direct path needs ETOPS ${etopsMinutesNeeded(plane, fromId, toId)} min.`;
}

// One line for the route dialog
function etopsRouteText(plane, route) {
  const limit = etopsLimitMinutes(plane.modelId);
  if (limit === Infinity) return `ETOPS: no limit for ${plane.modelName} (${enginesOf(plane.modelId)} engines)`;
  const needed = etopsMinutesNeeded(plane, route.aId, route.bId);
  if (needed <= limit) {
    return `ETOPS: the direct path is at most ${needed} min from an airport (${plane.modelName} allowed: ${limit} min)`;
  }
  const path = etopsPath(plane, route.aId, route.bId);
  if (!path) return `ETOPS: ${plane.modelName} can't fly this route (needs ${needed} min, allowed ${limit} min)`;
  const extra = Math.round(path.km - route.distanceKm);
  return `ETOPS detour: the direct path needs ${needed} min, ${plane.modelName} is allowed ${limit} min, ` +
         `so it flies ${Math.round(path.km).toLocaleString()} km (+${extra.toLocaleString()} km, ` +
         `+${Math.round(extra / route.distanceKm * 100)}%) to stay close to airports`;
}
