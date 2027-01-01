// ---------- Demand: how many passengers want to fly a route ----------
// Demand per day = airport sizes x route character x distance x air travel growth x season
//                  x day of week x how well known you are x ticket price x price mood
//                  x your bases/hubs x reputation
// Every factor is a number around 1. routeDemand() also returns the list of factors,
// so the game can show the player why a route has the demand it has.
// On top of that come connecting passengers through your hubs (see the end of this file).
// All the numbers to tune are in DEMAND_SETTINGS in config.js.

const DS = DEMAND_SETTINGS;   // HOUR_MS comes from used-market.js

// ---------- Small helpers ----------
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

// Straight lines between [x, y] points; flat before the first and after the last
function pointsValue(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

// "+12%", "−8%", "±0%"
function percentText(factor) {
  const p = Math.round((factor - 1) * 100);
  if (p === 0) return "±0%";
  return p > 0 ? `+${p}%` : `−${-p}%`;
}

// Economy and premium economy travel for leisure; business and first for work
function classGroup(id) {
  return id === "business" || id === "first" ? "business" : "leisure";
}

// ---------- Local time at an airport ----------
// AIRPORT_TZ_DATA (airport-timezones.js) gives each airport its time zone, so summer time is right.
const AIRPORT_TZ = {};
(AIRPORT_TZ_DATA || "").split(" ").forEach(pair => {
  const [id, n] = pair.split(":");
  if (id) AIRPORT_TZ[id] = TIME_ZONES[Number(n)];
});

// Airports without a time zone (added by hand later) use the most common one in their country
const COUNTRY_TZ = (() => {
  const counts = {};
  AIRPORTS.forEach(a => {
    const zone = AIRPORT_TZ[a.id];
    if (!zone) return;
    const c = counts[a.country] || (counts[a.country] = {});
    c[zone] = (c[zone] || 0) + 1;
  });
  const out = {};
  Object.keys(counts).forEach(country => {
    out[country] = Object.entries(counts[country]).sort((x, y) => y[1] - x[1])[0][0];
  });
  return out;
})();

function airportZone(airport) {
  return AIRPORT_TZ[airport.id] || COUNTRY_TZ[airport.country] || null;
}

// Time zone offsets change at most once an hour, so each one is worked out once per hour
const zoneFormatters = {};
const zoneOffsetCache = {};
function zoneOffsetMinutes(zone, ms) {
  const bucket = Math.floor(ms / HOUR_MS);
  const cached = zoneOffsetCache[zone];
  if (cached && cached.bucket === bucket) return cached.offset;
  const fmt = zoneFormatters[zone] || (zoneFormatters[zone] = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric",
  }));
  const at = bucket * HOUR_MS;
  const p = {};
  fmt.formatToParts(new Date(at)).forEach(part => { p[part.type] = Number(part.value); });
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
  const offset = Math.round((local - at) / 60000);
  zoneOffsetCache[zone] = { bucket, offset };
  return offset;
}

// The UTC offset of an airport in minutes (Oslo in winter: 60)
function airportOffsetMinutes(airport, ms) {
  const zone = airportZone(airport);
  return zone ? zoneOffsetMinutes(zone, ms) : Math.round(airport.lon / 15) * 60;
}

// { hour: 7.5 (= 07:30), weekday: 0-6 (Sunday = 0), month: 0-11, offset: minutes } at the airport
function airportLocalTime(airport, ms) {
  const offset = airportOffsetMinutes(airport, ms);
  const d = new Date(ms + offset * 60000);
  return {
    hour: d.getUTCHours() + d.getUTCMinutes() / 60,
    weekday: d.getUTCDay(),
    month: d.getUTCMonth(),
    offset: offset,
  };
}

// "UTC+1", "UTC−3:30"
function utcOffsetText(minutes) {
  const sign = minutes < 0 ? "−" : "+";
  const m = Math.abs(minutes);
  return `UTC${sign}${Math.floor(m / 60)}${m % 60 ? ":" + String(m % 60).padStart(2, "0") : ""}`;
}

// ---------- 1. Airport sizes ----------
// Passengers per day, each way, between two airports at the normal price.
// Sizes run from 1 (tiny) to 10 (huge). 1 to 1 gives less than one a day, so none.
function baseDemandPerDay(sizeA, sizeB) {
  const a = sizeA || 1;
  const b = sizeB || 1;
  return CONFIG.maxDemandPerDay * Math.pow((a * b) / 100, CONFIG.demandSteepness);
}

// ---------- 2. Route character ----------
// A list of numbers between 0 and 1 that is always the same for the same two airports,
// whichever way round they are. Used to make every route a little different.
function routeRandoms(idA, idB, count) {
  const key = [idA, idB].sort().join("-");
  let h = 2166136261;                                  // FNV-1a hash of the airport pair
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out = [];
  for (let i = 0; i < count; i++) {                    // mulberry32 random numbers from that hash
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out.push(((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }
  return out;
}

// How this route's demand and class split differ from a plain route between airports of the same sizes
function routeCharacter(idA, idB) {
  const r = routeRandoms(idA, idB, 1 + DEMAND_CLASSES.length);
  const factor = 1 + (r[0] * 2 - 1) * CONFIG.demandVariation;
  const raw = DEMAND_CLASSES.map((c, i) => c.share * (1 + (r[i + 1] * 2 - 1) * CONFIG.classShareVariation));
  const sum = raw.reduce((x, y) => x + y, 0);
  const shares = {};
  DEMAND_CLASSES.forEach((c, i) => { shares[c.id] = raw[i] / sum; });
  return { factor, shares };
}

// ---------- 3. Distance ----------
function distanceFactor(km) {
  if (km < DS.shortKm) {
    const t = clamp((km - DS.shortestKm) / (DS.shortKm - DS.shortestKm), 0, 1);
    const smooth = t * t * (3 - 2 * t);
    return DS.shortestFactor + (1 - DS.shortestFactor) * smooth;
  }
  if (km > DS.longKm) {
    const t = clamp((km - DS.longKm) / (DS.longestKm - DS.longKm), 0, 1);
    return 1 - (1 - DS.longestFactor) * t;
  }
  return 1;
}

// The share of a route's passengers in one cabin class: the route's own split, changed by the distance
function routeClassShares(route) {
  const raw = {};
  let sum = 0;
  DEMAND_CLASSES.forEach(c => {
    const own = (route.classShares && route.classShares[c.id]) ?? c.share;
    const points = DS.classByDistance[c.id] || [[0, 1]];
    raw[c.id] = own * pointsValue(points, route.distanceKm);
    sum += raw[c.id];
  });
  DEMAND_CLASSES.forEach(c => { raw[c.id] = sum > 0 ? raw[c.id] / sum : 0; });
  return raw;
}

function classShare(route, id) {
  return routeClassShares(route)[id];
}

// ---------- 4. Air travel growth ----------
function growthFactor(ms) {
  const start = Date.UTC(DS.growthFromYear, 0, 1);
  const years = Math.max(0, (ms - start) / (365.25 * 24 * HOUR_MS));
  return Math.pow(1 + DS.growthPerYear, years);
}

// ---------- 5. Season ----------
// Western Easter Sunday of a year (the "anonymous Gregorian" method), as a UTC time
function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

// Holiday peaks: { factor, name }
function holidayAt(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  if ((m === 11 && day >= 20) || (m === 0 && day <= 4)) return { factor: 1 + DS.christmasBoost, name: "Christmas" };
  const easter = easterSunday(y);
  if (ms >= easter - 3 * 24 * HOUR_MS && ms < easter + 2 * 24 * HOUR_MS) return { factor: 1 + DS.easterBoost, name: "Easter" };
  return { factor: 1, name: "" };
}

// The yearly curve, smooth between the middles of the months. monthPos: 0 = 1 January, 12 = a year later.
function seasonCurve(monthPos) {
  const m = DS.seasonByMonth;
  const x = ((monthPos - 0.5) % 12 + 12) % 12;
  const i = Math.floor(x);
  const t = x - i;
  return m[i] + (m[(i + 1) % 12] - m[i]) * t;
}

// The season at one airport (without holidays)
function airportSeason(airport, ms) {
  const d = new Date(ms);
  const monthPos = d.getUTCMonth() + (d.getUTCDate() - 1) / 31;
  const south = airport.lat < 0;
  const pos = south ? monthPos + 6 : monthPos;
  let f = seasonCurve(pos);
  if (Math.abs(airport.lat) < 15) f = 1 + (f - 1) * DS.tropicsSeason;
  // Holiday places: +leisure in summer, −leisure in winter (summer = July in the north)
  const leisure = Number(airport.leisure ?? LEISURE_AIRPORTS[airport.id]) || 0;
  if (leisure) {
    const summerness = Math.cos(((pos - 6.5) / 12) * 2 * Math.PI);   // 1 in mid July, −1 in mid January
    f *= Math.max(0.1, 1 + leisure * DS.leisureSwing * summerness);
  }
  return f;
}

function seasonFactor(route, ms) {
  const A = AIRPORT_BY_ID[route.aId], B = AIRPORT_BY_ID[route.bId];
  return (airportSeason(A, ms) + airportSeason(B, ms)) / 2 * holidayAt(ms).factor;
}

// ---------- 6. Day of week ----------
function weekdayFactor(airport, ms, classId) {
  return DS.weekday[classGroup(classId)][airportLocalTime(airport, ms).weekday];
}

// ---------- 7. How well known your airline is (awareness) ----------
// state.awareness = { ENGM: 0.45, ... } from 0 (nobody has heard of you) to 1 (everybody knows you)

// Your airline-wide fame, from the passengers you have carried (0 to 1)
function brandAwareness() {
  const p = (state.stats && state.stats.passengers) || 0;
  return p / (p + DS.brandHalfPassengers);
}

// How well known you are at one airport, with your airline-wide fame counted in
function airportAwareness(airportId) {
  const local = (state.awareness && state.awareness[airportId]) || 0;
  return local + (1 - local) * brandAwareness() * DS.brandShare;
}

function awarenessFactor(route) {
  const known = (airportAwareness(route.aId) + airportAwareness(route.bId)) / 2;
  return DS.awarenessFloor + (1 - DS.awarenessFloor) * known;
}

// Every passenger flight makes you better known at both ends.
// Bigger planes teach more people; big airports take longer to get to know you.
function gainAwareness(airportId, seats) {
  if (!state.awareness) state.awareness = {};
  const airport = AIRPORT_BY_ID[airportId];
  if (!airport) return;
  const now = state.awareness[airportId] || 0;
  const step = Math.min(0.1, DS.awarenessGain * Math.sqrt(Math.max(1, seats) / 180) * 6 / ((airport.size || 1) + 3));
  state.awareness[airportId] = now + (1 - now) * step;
}

// People slowly forget an airline they don't see
function fadeAwareness(minutes) {
  if (!state.awareness) return;
  const keep = Math.exp(-DS.awarenessFadePerDay * minutes / 1440);
  Object.keys(state.awareness).forEach(id => {
    const value = state.awareness[id] * keep;
    if (value < 0.001) delete state.awareness[id];
    else state.awareness[id] = value;
  });
}

// ---------- 8. Ticket price, right now ----------
// Each class compares its own price with the normal price for that class
function priceFactor(route, classId) {
  const ratio = normalClassPrice(route, classId) / Math.max(1, routePrice(route, classId));
  return Math.pow(ratio, DS.priceElasticity[classId] ?? 1);
}

// ---------- 9. Price mood: your prices over the last weeks ----------
// route.priceRefs = { economy: 1.1, ... }: your price divided by the normal price in each class,
// averaged over about DS.priceMoodDays.
function priceRefOf(route, classId) {
  return (route.priceRefs && route.priceRefs[classId]) ?? route.priceRef ?? 1;
}

function priceMoodFactor(route, classId) {
  const ref = priceRefOf(route, classId);
  const strength = DS.priceMoodStrength * (DS.priceElasticity[classId] ?? 1) / DS.priceElasticity.economy;
  return clamp(1 - strength * (ref - 1), 1 - DS.priceMoodLimit, 1 + DS.priceMoodLimit);
}

function updatePriceMood(route, minutes) {
  const t = 1 - Math.exp(-minutes / (DS.priceMoodDays * 1440));
  const refs = {};
  CLASS_IDS.forEach(id => {
    const ratio = routePrice(route, id) / Math.max(1, normalClassPrice(route, id));
    const ref = priceRefOf(route, id);
    refs[id] = ref + (ratio - ref) * t;
  });
  route.priceRefs = refs;
  delete route.priceRef;   // the old single number is replaced by one per class
}

// ---------- 10. Reputation (comes later: on-time flights, cancellations, cabin, aircraft age...) ----------
function reputationFactor(route) {
  return 1;
}

// ---------- The normal ticket price ----------
function normalTicketPrice(distanceKm) {
  return Math.round(pointsValue(FARE_CURVE, distanceKm));
}

// The normal price before FARE_CURVE (saves from before it are scaled to the new prices)
function oldNormalTicketPrice(distanceKm) {
  return Math.round(40 + 0.1 * distanceKm);
}

// The parts of a route that demand needs, without opening it (used for connecting trips)
function tripRoute(aId, bId) {
  const A = AIRPORT_BY_ID[aId], B = AIRPORT_BY_ID[bId];
  const distanceKm = Math.round(haversineKm(A, B));
  const basePrice = normalTicketPrice(distanceKm);
  return {
    id: `${aId}-${bId}`, aId, bId, distanceKm, basePrice, ticketPrice: basePrice,
    classShares: routeCharacter(aId, bId).shares,
  };
}

// ---------- Everything together ----------
// The demand of a route per day, each way.
// options.side: "a" or "b" = passengers starting at that end (for the day of week there).
//               Left out = the average of both ends.
// options.ms: the time (default: now in the game).
// options.explain: also return the list of factors with their names (for Route info).
// Returns { total, perClass: { economy: 412.3, ... }, base, factors: [{ id, label, factor }] }
function routeDemand(route, options) {
  options = options || {};
  const ms = options.ms ?? state.clockMs;
  const A = AIRPORT_BY_ID[route.aId], B = AIRPORT_BY_ID[route.bId];
  const sides = options.side ? [options.side === "a" ? A : B] : [A, B];

  const shares = routeClassShares(route);
  const base = baseDemandPerDay(A.size, B.size);
  const character = routeCharacter(route.aId, route.bId).factor;
  const distance = distanceFactor(route.distanceKm);
  const growth = growthFactor(ms);
  const season = seasonFactor(route, ms);
  const known = awarenessFactor(route);
  const hubs = hubDemandFactor(route);
  const reputation = reputationFactor(route);
  const staff = staffDemandFactor();   // service and sales (staff.js)
  const common = base * character * distance * growth * season * known * hubs * staff * reputation;

  // The factors that are different for each class
  const perClass = {};
  const avg = { weekday: 0, price: 0, mood: 0 };
  let total = 0;
  DEMAND_CLASSES.forEach(c => {
    const weekday = sides.reduce((sum, ap) => sum + weekdayFactor(ap, ms, c.id), 0) / sides.length;
    const price = priceFactor(route, c.id);
    const mood = priceMoodFactor(route, c.id);
    const value = common * shares[c.id] * weekday * price * mood;
    perClass[c.id] = value;
    total += value;
    avg.weekday += shares[c.id] * weekday;
    avg.price += shares[c.id] * price;
    avg.mood += shares[c.id] * mood;
  });

  if (!options.explain) return { total, perClass, base, factors: null };

  // The list shown on Route info
  const month = new Date(ms).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  const holiday = holidayAt(ms).name;
  const dayNames = sides.map(ap => WEEKDAY_NAMES[airportLocalTime(ap, ms).weekday]);
  const sameDay = dayNames.every(d => d === dayNames[0]);
  const knownText = [A, B].map(ap => `${airportCode(ap)} ${Math.round(airportAwareness(ap.id) * 100)}%`).join(", ");
  const factors = [
    { id: "character", label: "This route's own character", factor: character },
    { id: "distance", label: route.distanceKm < DS.shortKm
        ? "Distance (short trips go by car or train)"
        : route.distanceKm > DS.longKm ? "Distance (very long trip)" : "Distance", factor: distance },
    { id: "growth", label: "Air travel growth", factor: growth },
    { id: "season", label: `Season (${month}${holiday ? ", " + holiday : ""})`, factor: season },
    { id: "weekday", label: `Day of the week (${sameDay ? dayNames[0] : dayNames.join("/")})`, factor: avg.weekday },
    { id: "awareness", label: `How well known you are (${knownText})`, factor: known },
    { id: "price", label: `Ticket prices (${priceCompareText(route)} of normal)`, factor: avg.price },
    { id: "mood", label: "Price mood (your prices over the last weeks)", factor: avg.mood },
    { id: "hubs", label: "Your bases and hubs", factor: hubs },
    { id: "staff", label: "Your staff (service and sales)", factor: staff },
    { id: "reputation", label: "Reputation (coming later)", factor: reputation },
  ];
  return { total, perClass, base, factors };
}

// "100%" if all prices are normal, otherwise "economy 110%, business 90%, ..."
function priceCompareText(route) {
  const parts = DEMAND_CLASSES.map(c => ({ name: c.name.toLowerCase(),
    pct: Math.round(routePrice(route, c.id) / normalClassPrice(route, c.id) * 100) }));
  if (parts.every(p => p.pct === parts[0].pct)) return `${parts[0].pct}%`;
  const changed = parts.filter(p => p.pct !== 100).map(p => `${p.name} ${p.pct}%`);
  return changed.length < parts.length ? changed.join(", ") + ", others 100%" : changed.join(", ");
}

// Passengers per day each way, right now
function demandPerDay(route) {
  return routeDemand(route).total;
}

// Splits a daily demand into whole passengers per class that add up to the rounded total
function demandSplit(route, total) {
  const d = routeDemand(route);
  const exact = DEMAND_CLASSES.map(c => d.total > 0 ? total * d.perClass[c.id] / d.total : 0);
  const whole = exact.map(Math.floor);
  let left = Math.round(total) - whole.reduce((x, y) => x + y, 0);
  exact.map((x, i) => [x - whole[i], i])
    .sort((p, q) => q[0] - p[0])
    .forEach(([, i]) => { if (left > 0) { whole[i]++; left--; } });
  const split = {};
  DEMAND_CLASSES.forEach((c, i) => { split[c.id] = whole[i]; });
  return split;
}

// Whole passengers: "0", "8" or "1,735"
function formatDemand(perDay) {
  return Math.round(perDay).toLocaleString();
}

// ---------- When passengers turn up: time of day ----------
const HOURLY_NORMALIZED = (() => {
  const out = {};
  Object.keys(DS.hourly).forEach(key => {
    const list = DS.hourly[key];
    const mean = list.reduce((x, y) => x + y, 0) / list.length;
    out[key] = list.map(x => x / mean);   // the average over a day is exactly 1
  });
  return out;
})();

function hourlyValue(list, hour) {
  const i = Math.floor(hour) % 24;
  const t = hour - Math.floor(hour);
  return list[i] + (list[(i + 1) % 24] - list[i]) * t;
}

// How much of a long haul route's pattern is the long haul one (0 to 1)
function longHaulShare(km) {
  return clamp((km - DS.longHaulFromKm) / (DS.longHaulFullKm - DS.longHaulFromKm), 0, 1);
}

// How busy this hour is compared with the day's average (1 = average), for one class
function hourWeight(hour, classId, km) {
  const short = hourlyValue(classGroup(classId) === "business"
    ? HOURLY_NORMALIZED.shortBusiness : HOURLY_NORMALIZED.shortLeisure, hour);
  const long = hourlyValue(HOURLY_NORMALIZED.long, hour);
  const t = longHaulShare(km);
  return short + (long - short) * t;
}

// After how many minutes half of the waiting passengers have given up
function giveUpMinutes(km) {
  const t = longHaulShare(km);
  return (DS.giveUpHoursShort + (DS.giveUpHoursLong - DS.giveUpHoursShort) * t) * 60;
}

// The daily numbers only change slowly, so passengers turning up use numbers that are
// worked out once per game hour (or when you change the price)
const demandCache = new Map();
function cachedSideDemand(route, side, ms) {
  const key = `${route.id}|${side}`;
  const bucket = Math.floor(ms / HOUR_MS);
  const hit = demandCache.get(key);
  const price = CLASS_IDS.map(id => routePrice(route, id)).join("|");
  if (hit && hit.bucket === bucket && hit.price === price) return hit.perClass;
  const perClass = routeDemand(route, { side: side, ms: ms }).perClass;
  demandCache.set(key, { bucket, price, perClass });
  return perClass;
}

// Waiting passengers: new ones keep turning up, and some of the waiting ones give up.
// This is worked out exactly for any length of time, so long jumps give the same result.
// pool: { economy: 12.3, ... }, ratePerMin: { economy: 0.4, ... } passengers per minute
function updatePool(pool, ratePerMin, minutes, halfLifeMinutes) {
  const k = Math.LN2 / halfLifeMinutes;
  const keep = Math.exp(-k * minutes);
  CLASS_IDS.forEach(id => {
    const rate = ratePerMin[id] || 0;
    pool[id] = (pool[id] || 0) * keep + (rate / k) * (1 - keep);
  });
}

// The passengers waiting at the start of a route, per class: as many as on an average day
function startWaiting(route) {
  const waiting = {};
  const d = routeDemand(route);
  const half = giveUpMinutes(route.distanceKm);
  DEMAND_CLASSES.forEach(c => { waiting[c.id] = (d.perClass[c.id] / 1440) * half / Math.LN2; });
  return waiting;
}

// Passengers keep arriving at both ends of a route, in each class, following the time of day there
function accrueDemand(route, minutes) {
  const ms = state.clockMs;
  const half = giveUpMinutes(route.distanceKm);
  ["a", "b"].forEach(side => {
    const airport = AIRPORT_BY_ID[side === "a" ? route.aId : route.bId];
    const perClass = cachedSideDemand(route, side, ms);
    const hour = airportLocalTime(airport, ms - minutes * 30000).hour;   // the middle of this step
    const rate = {};
    CLASS_IDS.forEach(id => { rate[id] = (perClass[id] || 0) / 1440 * hourWeight(hour, id, route.distanceKm); });
    updatePool(route.waiting[side], rate, minutes, half);
  });
  updatePriceMood(route, minutes);
}

// How busy each hour of the day is for passengers leaving from one end (local time), for the chart.
// Returns 24 numbers where 1 = an average hour.
function hourlyProfile(route) {
  const out = [];
  for (let h = 0; h < 24; h++) out.push(hourBusy(route, h + 0.5));
  return out;
}

// How busy one moment of the day is for a route (all classes together), 1 = an average hour.
// localHour: the local time at the airport the passengers leave from, 7.5 = 07:30.
function hourBusy(route, localHour) {
  const shares = routeClassShares(route);
  const hour = ((localHour % 24) + 24) % 24;
  return CLASS_IDS.reduce((sum, id) => sum + (shares[id] || 0) * hourWeight(hour, id, route.distanceKm), 0);
}

// The local time at an airport minus your computer's time, in minutes
function clockDifferenceMinutes(airport) {
  return airportOffsetMinutes(airport, state.clockMs) + new Date(state.clockMs).getTimezoneOffset();
}

// Runs every game step (advanceGame)
function tickDemand(minutes) {
  state.routes.forEach(route => accrueDemand(route, minutes));
  fadeAwareness(minutes);
  tickConnections(minutes);
}

// ---------- Connecting passengers through your hubs ----------
// If you fly X ⇄ Hub and Hub ⇄ Y (and not X ⇄ Y nonstop), people can fly X → Y with a change at the hub.
// route.conn[side] = { Y: { economy: 3.2, ... } }  passengers waiting at this end who fly on to Y
// route.transfer[side] = [{ pax: {...}, readyMs, expireMs }]  passengers who landed at this end (the hub)
//                                                             and continue on this route

function otherEnd(route, airportId) {
  return route.aId === airportId ? route.bId : route.aId;
}
function sideOf(route, airportId) {
  return route.aId === airportId ? "a" : route.bId === airportId ? "b" : null;
}

// How much a detour via the hub puts people off (1 = not at all, 0 = nobody)
function detourFactor(detour) {
  return clamp((DS.maxDetour - detour) / (DS.maxDetour - DS.fullDetour), 0, 1);
}

// The connecting trips you offer right now, one per pair of places (the best hub if there are several).
// Worked out again when your routes, hubs or prices change, and once per game hour.
let connectionCache = { key: "", list: [] };

// With 300 routes there are tens of thousands of connecting trips, so the results are remembered.
// Opening one route then only needs its own trips worked out, not all of them again.
let tripResults = { key: "", map: new Map() };   // thrown away every game hour, or when hubs change
const connectionTrips = new Map();               // "X>Y" -> its distance, price and character, which never change

function connectionTrip(fromId, toId) {
  const key = `${fromId}>${toId}`;
  let trip = connectionTrips.get(key);
  if (!trip) {
    trip = tripRoute(fromId, toId);
    connectionTrips.set(key, trip);
  }
  return Object.assign({}, trip);
}

function connectionMarkets() {
  const hubIds = Object.keys(state.hubs).filter(id => state.hubs[id].level === "hub");
  const priceKeys = new Map(state.routes.map(r => [r.id, `${r.id}:${CLASS_IDS.map(id => routePrice(r, id)).join("-")}`]));
  // Bases count too: they change the demand of a trip
  const hourAndHubs = Math.floor(state.clockMs / HOUR_MS) + "|" +
                      Object.keys(state.hubs).map(id => id + state.hubs[id].level).join(",");
  const key = hourAndHubs + "|" + [...priceKeys.values()].join(",");
  if (connectionCache.key === key) return connectionCache.list;
  if (tripResults.key !== hourAndHubs) tripResults = { key: hourAndHubs, map: new Map() };

  const direct = new Set();   // both ways round, so no sorting is needed below
  state.routes.forEach(r => { direct.add(`${r.aId}>${r.bId}`); direct.add(`${r.bId}>${r.aId}`); });
  const best = {};   // "X>Y" -> market
  hubIds.forEach(hubId => {
    const H = AIRPORT_BY_ID[hubId];
    const atHub = state.routes.filter(r => r.aId === hubId || r.bId === hubId);
    atHub.forEach(first => {
      atHub.forEach(second => {
        if (first === second) return;
        const xId = otherEnd(first, hubId);
        const yId = otherEnd(second, hubId);
        const k = `${xId}>${yId}`;
        if (xId === yId || direct.has(k)) return;
        const X = AIRPORT_BY_ID[xId], Y = AIRPORT_BY_ID[yId];
        const directKm = Math.max(1, haversineKm(X, Y));
        const detour = (first.distanceKm + second.distanceKm) / directKm;
        const df = detourFactor(detour);
        if (df <= 0) return;
        if (best[k] && best[k].detour <= detour) return;
        best[k] = { first, second, hubId, fromId: xId, toId: yId, detour, directKm: Math.round(directKm), df, H };
      });
    });
  });

  let list = Object.values(best).map(m => {
    const resultKey = priceKeys.get(m.first.id) + "|" + priceKeys.get(m.second.id) + "|" + m.hubId;
    const known = tripResults.map.get(resultKey);
    if (known) return known;
    // The trip X → Y as if it were a nonstop route, but with the through fare and the connection penalty
    const trip = connectionTrip(m.fromId, m.toId);
    // The through fare in each class: both flights' prices, a bit cheaper
    trip.prices = {};
    trip.priceRefs = {};
    CLASS_IDS.forEach(id => {
      trip.prices[id] = Math.max(1, Math.round((1 - DS.throughFareDiscount) *
                                 (routePrice(m.first, id) + routePrice(m.second, id))));
      trip.priceRefs[id] = (priceRefOf(m.first, id) + priceRefOf(m.second, id)) / 2;
    });
    trip.ticketPrice = trip.prices.economy;
    const d = routeDemand(trip, { side: "a" });
    // Between big airports other airlines already fly nonstop, so few people take a connection there.
    // Between small ones there is often no nonstop flight, so many do.
    const competition = 1 / (1 + d.base / DS.connectionNonstopPax);
    const factor = DS.connectionShare * m.df * competition / hubDemandFactor(trip);   // no hub bonus for the trip itself
    const perClass = {};
    CLASS_IDS.forEach(id => { perClass[id] = (d.perClass[id] || 0) * factor; });
    const result = {
      firstId: m.first.id, secondId: m.second.id, hubId: m.hubId, fromId: m.fromId, toId: m.toId,
      detour: m.detour, tripKm: m.first.distanceKm + m.second.distanceKm,
      perClass, total: CLASS_IDS.reduce((s, id) => s + perClass[id], 0),
    };
    tripResults.map.set(resultKey, result);
    return result;
  });
  // Only trips with at least DS.minConnectingPerDay passengers, and at most DS.maxConnectingTrips
  // of the biggest ones, so that very big networks don't slow the game down
  list = list.filter(m => m.total >= DS.minConnectingPerDay)
             .sort((x, y) => y.total - x.total)
             .slice(0, DS.maxConnectingTrips);
  connectionCache = { key, list };
  return list;
}

function ensureConnectionData(route) {
  if (!route.conn) route.conn = { a: {}, b: {} };
  if (!route.transfer) route.transfer = { a: [], b: [] };
}

// Connecting passengers turn up and give up just like other passengers
let connectionLinks = { list: null, items: [] };
function tickConnections(minutes) {
  const ms = state.clockMs;
  const markets = connectionMarkets();

  // When the list of trips changes: find their routes, and send home the passengers of trips you no longer offer
  if (connectionLinks.list !== markets) {
    const byRoute = new Map(state.routes.map(r => [r.id, r]));
    const live = new Set();
    const items = [];
    markets.forEach(m => {
      const first = byRoute.get(m.firstId);
      if (!first) return;
      ensureConnectionData(first);
      const side = sideOf(first, m.fromId);
      if (!first.conn[side][m.toId]) first.conn[side][m.toId] = {};
      live.add(`${first.id}|${side}|${m.toId}`);
      items.push({ m, pool: first.conn[side][m.toId], half: giveUpMinutes(m.tripKm), from: AIRPORT_BY_ID[m.fromId] });
    });
    state.routes.forEach(route => {
      if (!route.conn) return;
      ["a", "b"].forEach(side => {
        Object.keys(route.conn[side]).forEach(toId => {
          if (!live.has(`${route.id}|${side}|${toId}`)) delete route.conn[side][toId];
        });
      });
    });
    connectionLinks = { list: markets, items };
  }

  const hours = new Map();   // local hour per airport, worked out once per step
  const middle = ms - minutes * 30000;
  connectionLinks.items.forEach(item => {
    let hour = hours.get(item.from.id);
    if (hour === undefined) {
      hour = airportLocalTime(item.from, middle).hour;
      hours.set(item.from.id, hour);
    }
    const rate = {};
    CLASS_IDS.forEach(id => { rate[id] = item.m.perClass[id] / 1440 * hourWeight(hour, id, item.m.tripKm); });
    updatePool(item.pool, rate, minutes, item.half);
  });

  // Passengers at the hub who waited too long give up
  state.routes.forEach(route => {
    if (!route.transfer) return;
    ["a", "b"].forEach(side => {
      if (route.transfer[side].length === 0) return;
      route.transfer[side] = route.transfer[side].filter(g => g.expireMs > ms && paxCount(g.pax) >= 0.5);
    });
  });
}

function paxCount(pax) {
  return CLASS_IDS.reduce((sum, id) => sum + (pax[id] || 0), 0);
}

// The connecting passengers per day each way that start on this route (for Route info)
function connectingPerDay(route) {
  const list = connectionMarkets().filter(m => m.firstId === route.id || m.secondId === route.id);
  const total = list.reduce((sum, m) => sum + m.total, 0) / 2;   // both directions, each way
  const places = new Set();
  list.forEach(m => { places.add(m.firstId === route.id ? m.toId : m.fromId); });
  return { total, places: places.size };
}

// The minimum time between landing at the hub and flying on
function minConnectMinutes(fromId, hubId, toId, km) {
  const ids = [fromId, hubId, toId].map(id => AIRPORT_BY_ID[id].country);
  if (km > DS.longHaulFullKm) return DS.minConnectMinutes.longHaul;
  return ids.every(c => c === ids[0]) ? DS.minConnectMinutes.domestic : DS.minConnectMinutes.international;
}

// Who boards a plane: first connecting passengers who changed planes here, then everybody else.
// If commit is true the passengers really board (they leave the waiting pools).
// Returns { pax: seats taken per class, discount: $ less than full fares, onward: { Y: pax } }
function boardingPlan(plane, route, side, commit) {
  ensureConnectionData(route);
  const ms = state.clockMs;
  const free = Object.assign({}, plane.seatConfig);
  const pax = {};
  CLASS_IDS.forEach(id => { pax[id] = 0; });
  let discount = 0;
  const price = routePrices(route);
  const take = seated => {
    CLASS_IDS.forEach(id => { pax[id] += seated[id]; free[id] = (free[id] || 0) - seated[id]; });
  };

  // 1. Passengers changing planes at this airport (all who are ready, sharing the seats fairly)
  const groups = route.transfer[side].filter(g => g.readyMs <= ms && g.expireMs > ms);
  const changing = {};
  CLASS_IDS.forEach(id => { changing[id] = groups.reduce((s, g) => s + (g.pax[id] || 0), 0); });
  const first = seatPassengers(free, changing);
  take(first.pax);
  discount += paxIncome(first.pax, price) * DS.throughFareDiscount;
  if (commit) {
    groups.forEach(g => {
      CLASS_IDS.forEach(id => {
        if (changing[id] > 0) g.pax[id] = (g.pax[id] || 0) * first.left[id] / changing[id];
      });
    });
  }

  // 2. Everybody else: people flying only this route and people who change planes at the other end.
  //    Seats go to them in proportion to how many of each are waiting.
  const local = route.waiting[side];
  const conn = route.conn[side];
  const pool = {};
  CLASS_IDS.forEach(id => {
    pool[id] = (local[id] || 0) + Object.values(conn).reduce((s, p) => s + (p[id] || 0), 0);
  });
  const seated = seatPassengers(free, pool);
  take(seated.pax);
  const boardedShare = {};
  CLASS_IDS.forEach(id => { boardedShare[id] = pool[id] > 0 ? (pool[id] - seated.left[id]) / pool[id] : 0; });

  const onward = {};
  let connBoarded = 0;
  Object.keys(conn).forEach(toId => {
    const group = {};
    CLASS_IDS.forEach(id => {
      group[id] = (conn[toId][id] || 0) * boardedShare[id];
      connBoarded += group[id];
      if (commit) conn[toId][id] -= group[id];
    });
    if (paxCount(group) > 0) onward[toId] = group;
  });
  const secondTotal = paxCount(seated.pax);
  if (secondTotal > 0) discount += paxIncome(seated.pax, price) * DS.throughFareDiscount * (connBoarded / secondTotal);
  if (commit) CLASS_IDS.forEach(id => { local[id] = (local[id] || 0) * (1 - boardedShare[id]); });

  return { pax, discount: Math.round(discount), onward };
}

// A plane landed at a hub: its connecting passengers wait there for their next flight
function deliverConnections(plane, fromId, hubId) {
  const onward = plane.flightOnward;
  if (!onward) return;
  Object.keys(onward).forEach(toId => {
    const next = state.routes.find(r => r.id === `${hubId}-${toId}` || r.id === `${toId}-${hubId}`);
    if (!next) return;   // the onward route was closed: these passengers are lost
    ensureConnectionData(next);
    const minutes = minConnectMinutes(fromId, hubId, toId, Math.max(next.distanceKm, haversineKm(AIRPORT_BY_ID[fromId], AIRPORT_BY_ID[hubId])));
    next.transfer[sideOf(next, hubId)].push({
      pax: onward[toId],
      readyMs: state.clockMs + minutes * 60000,
      expireMs: state.clockMs + DS.maxConnectHours * HOUR_MS,
    });
  });
}

// How many connecting passengers are waiting at one end of a route (for the route windows)
function connectingWaiting(route, side) {
  if (!route.conn) return 0;
  const going = Object.values(route.conn[side]).reduce((s, p) => s + paxCount(p), 0);
  const changing = route.transfer[side].reduce((s, g) => s + paxCount(g.pax), 0);
  return Math.floor(going + changing);
}

// ---------- Saves ----------
// Keeps what the demand system remembers about a route when a save is loaded
function loadRouteDemand(route, saved) {
  if (saved.priceRefs && typeof saved.priceRefs === "object") route.priceRefs = Object.assign({}, saved.priceRefs);
  else if (Number.isFinite(saved.priceRef)) route.priceRef = saved.priceRef;
  if (saved.conn && saved.conn.a && saved.conn.b) route.conn = saved.conn;
  if (saved.transfer && Array.isArray(saved.transfer.a) && Array.isArray(saved.transfer.b)) route.transfer = saved.transfer;
}

function loadAwareness(saved) {
  if (saved.awareness && typeof saved.awareness === "object") {
    state.awareness = saved.awareness;
    return;
  }
  // Saves from before awareness: you are fairly well known where you already fly and have bases
  state.awareness = {};
  const ids = new Set(Object.keys(saved.hubs || {}));
  (saved.routes || []).forEach(r => { ids.add(r.aId); ids.add(r.bId); });
  ids.forEach(id => { if (AIRPORT_BY_ID[id]) state.awareness[id] = DS.oldSaveAwareness; });
}
