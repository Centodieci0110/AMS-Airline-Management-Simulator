// ---------- Staff and employees ----------
// People work at your bases, and each base pays the wages of its own country. Head office jobs are at
// your home base. Staff are counted in groups (for example "cabin crew at Oslo"), not one by one, so a big
// airline stays fast and its save stays small. All numbers are in staff-data.js.
//
// state.staff = {
//   auto: "off" | "replace" | "full"      what HR does by itself
//   day, lastMs                           the last day wages were paid, and the last time hours were counted
//   groups: { ENGM: { captain: { pay, sat, n: { "A320 family": 6 }, h: { "A320 family": 90 }, dispute, strikeUntil, quietUntil }, ... } }
//       pay = compared with the normal pay there (1 = normal), sat = satisfaction 0-100,
//       n = people, h = flying hours they have left. Jobs without an aircraft type use the type "all".
//   coming: [{ base, job, type, n, atMs, how }]    people who start later (hired, promoted, moved)
//   execs: { ops: { pay, sat } }, execsComing: { cfo: 1799025264488 (start) }, bonusMs, events: [{ ms, text, bad }]
// }
// A flying plane remembers its crew in plane.crew = { base, type, captain, fo, cabin }.

const STAFF_JOB = {};
STAFF_JOBS.forEach(job => { STAFF_JOB[job.id] = job; });
const CREW_JOBS = STAFF_JOBS.filter(job => job.crew).map(job => job.id);
const STAFF_ALL = "all";

// ---------- Small helpers ----------
const typeFamilyCache = {};
function typeFamilyOfModel(model) {
  if (!model) return "Other";
  if (!typeFamilyCache[model.id]) {
    const hit = TYPE_FAMILIES.find(([test]) => test.test(model.name));
    typeFamilyCache[model.id] = hit ? hit[1] : model.name;
  }
  return typeFamilyCache[model.id];
}
function typeFamily(plane) { return typeFamilyOfModel(modelOf(plane)); }

const familyCategory = {};   // "A320 family" -> "Narrowbody"
PLANE_MODELS.forEach(model => { familyCategory[typeFamilyOfModel(model)] = familyCategory[typeFamilyOfModel(model)] || model.category; });

function baseCode(baseId) { return airportCode(AIRPORT_BY_ID[baseId]); }

// Head office is at your home base: the first one you opened
function staffHq() { return Object.keys(state.hubs)[0]; }

function staffGroup(baseId, jobId) {
  const bases = state.staff.groups;
  const base = bases[baseId] || (bases[baseId] = {});
  return base[jobId] || (base[jobId] = { pay: 1, sat: STAFF.startSatisfaction, n: {}, h: {} });
}

function groupCount(group) { return Object.values(group.n).reduce((sum, n) => sum + n, 0); }

// Calls back for every group that has people in it
function eachGroup(call) {
  Object.keys(state.staff.groups).forEach(baseId => {
    Object.keys(state.staff.groups[baseId]).forEach(jobId => call(state.staff.groups[baseId][jobId], baseId, jobId));
  });
}

function staffCount() {
  let sum = 0;
  eachGroup(group => { sum += groupCount(group); });
  return sum + Object.keys(state.staff.execs).length;
}

function plural(job, n) { return `${n.toLocaleString()} ${n === 1 ? job.one : job.name.toLowerCase()}`; }

function staffEvent(text, bad) {
  state.staff.events.unshift({ ms: state.clockMs, text: text, bad: Boolean(bad) });
  state.staff.events = state.staff.events.slice(0, 15);
}

// ---------- Pay ----------
// The normal pay per year for a job in a country. type: the aircraft family, for pilots.
function normalPay(jobId, country, type) {
  const job = STAFF_JOB[jobId];
  const income = COUNTRY_INCOME[country] || COUNTRY_INCOME_DEFAULT;
  const own = (COUNTRY_PAY[country] && COUNTRY_PAY[country][jobId]) || 1;
  const size = job.pilot && type ? (PILOT_PAY_BY_CATEGORY[familyCategory[type]] || 1) : 1;
  const pay = job.pay * Math.pow(income / COUNTRY_INCOME.US, job.rich) * own * size;
  return Math.round(pay / 100) * 100;
}

function employerCost(country) { return EMPLOYER_COST[country] ?? EMPLOYER_COST_DEFAULT; }
function severanceMonths(country) { return SEVERANCE_MONTHS[country] ?? SEVERANCE_MONTHS_DEFAULT; }

// What a group costs per day, with the employer's part. pay: try another pay level.
function groupDailyCost(baseId, jobId, pay) {
  const group = staffGroup(baseId, jobId);
  const country = AIRPORT_BY_ID[baseId].country;
  const wages = Object.keys(group.n).reduce((sum, type) => sum + group.n[type] * normalPay(jobId, country, type), 0);
  return wages * (pay || group.pay) * (1 + employerCost(country)) / 365;
}

function execNormalPay(id) {
  const income = COUNTRY_INCOME[AIRPORT_BY_ID[staffHq()].country] || COUNTRY_INCOME_DEFAULT;
  const pay = STAFF_EXECS.find(e => e.id === id).pay;
  return Math.round(pay * Math.pow(income / COUNTRY_INCOME.US, STAFF_EXEC_RICH) / 1000) * 1000;
}

function execDailyCost(id, exec) {
  return execNormalPay(id) * exec.pay * (1 + employerCost(AIRPORT_BY_ID[staffHq()].country)) / 365;
}

function staffDailyCost() {
  if (!state.staff) return 0;
  let sum = 0;
  eachGroup((group, baseId, jobId) => { if (AIRPORT_BY_ID[baseId]) sum += groupDailyCost(baseId, jobId); });
  Object.keys(state.staff.execs).forEach(id => { sum += execDailyCost(id, state.staff.execs[id]); });
  return Math.round(sum);
}

// ---------- Which base a plane's crew and mechanics come from ----------
function ensureCrewBase(plane) {
  if (state.hubs[plane.crewBase]) return plane.crewBase;
  // The base it visits most in its schedule, or an end of its route, or the nearest one
  const visits = {};
  const visit = id => { if (state.hubs[id]) visits[id] = (visits[id] || 0) + 1; };
  if (plane.schedule) plane.schedule.flights.forEach(f => { visit(f.from); visit(f.to); });
  const best = Object.keys(visits).sort((x, y) => visits[y] - visits[x])[0];
  const route = getRoute(plane);
  const here = AIRPORT_BY_ID[plane.locationId];
  plane.crewBase = best || (route && [route.aId, route.bId].find(id => state.hubs[id])) ||
    Object.keys(state.hubs).sort((x, y) => haversineKm(here, AIRPORT_BY_ID[x]) - haversineKm(here, AIRPORT_BY_ID[y]))[0];
  return plane.crewBase;
}

function setCrewBase(plane, baseId) {
  if (!state.hubs[baseId]) return;
  plane.crewBase = baseId;
  staffChanged();
  render();
}

// ---------- The crew of one flight ----------
function crewNeed(plane, blockMinutes, ferry) {
  const hours = blockMinutes / 60;
  const config = plane.seatConfig || {};
  const cabin = ferry || plane.seats <= STAFF.noCabinCrewSeats ? 0
    : Math.ceil(plane.seats / STAFF.seatsPerCabinCrew) +
      Math.floor((config.business || 0) / STAFF.businessPerExtraCrew) + Math.floor((config.first || 0) / STAFF.firstPerExtraCrew);
  return {
    captain: hours > STAFF.relief2Hours ? 2 : 1,
    fo: hours > STAFF.relief1Hours ? 2 : 1,
    cabin: cabin,
  };
}

function crewType(jobId, type) { return STAFF_JOB[jobId].pilot ? type : STAFF_ALL; }

// People who are in the air now. Counted again only after a departure or a landing.
let onDuty = null;
function dutyKey(baseId, jobId, type) { return `${baseId}|${jobId}|${type}`; }
function onDutyCount(baseId, jobId, type) {
  if (!onDuty) {
    onDuty = {};
    state.planes.forEach(plane => {
      const crew = plane.status === "flying" && plane.crew;
      if (!crew) return;
      CREW_JOBS.forEach(id => {
        const key = dutyKey(crew.base, id, crewType(id, crew.type));
        onDuty[key] = (onDuty[key] || 0) + crew[id];
      });
    });
  }
  return onDuty[dutyKey(baseId, jobId, type)] || 0;
}

function isOnStrike(group) { return Boolean(group.strikeUntil && state.clockMs < group.strikeUntil); }

// Returns "" if there is a crew for this flight, otherwise the reason there isn't
function crewProblem(plane, leg) {
  if (!state.staff || !leg) return "";
  const baseId = ensureCrewBase(plane);
  const family = typeFamily(plane);
  const block = flightProfile(plane, leg.from, leg.to, leg.distanceKm).block;
  const need = crewNeed(plane, block, !leg.route);
  for (const jobId of CREW_JOBS) {
    if (!need[jobId]) continue;
    const job = STAFF_JOB[jobId];
    const type = crewType(jobId, family);
    const group = staffGroup(baseId, jobId);
    const who = `${job.name.toLowerCase()}${job.pilot ? ` for the ${family}` : ""} at ${baseCode(baseId)}`;
    if (isOnStrike(group)) return `The ${who} are on strike`;
    const people = group.n[type] || 0;
    if (people < need[jobId]) return `Not enough ${who}: this flight needs ${need[jobId]}, you have ${people}`;
    if (people - onDutyCount(baseId, jobId, type) < need[jobId]) return `All ${who} are on other flights`;
    if ((group.h[type] || 0) < need[jobId] * block / 60) return `The ${who} have no flying hours left and must rest`;
  }
  return "";
}

// A flight that is not started yet. route can be a plain { aId, bId, distanceKm }; ferry = no passengers.
function crewProblemFor(plane, fromId, toId, distanceKm, ferry) {
  return crewProblem(plane, { from: AIRPORT_BY_ID[fromId], to: AIRPORT_BY_ID[toId], distanceKm: distanceKm, route: ferry ? null : true });
}

// Called by startFlight (logic.js): the crew goes on board and uses its flying hours
function assignCrew(plane, leg) {
  if (!state.staff) return;
  const block = flightProfile(plane, leg.from, leg.to, leg.distanceKm).block;
  const need = crewNeed(plane, block, !leg.route);
  const crew = { base: ensureCrewBase(plane), type: typeFamily(plane), ...need };
  CREW_JOBS.forEach(jobId => {
    const type = crewType(jobId, crew.type);
    const group = staffGroup(crew.base, jobId);
    group.h[type] = Math.max(0, (group.h[type] || 0) - need[jobId] * block / 60);
  });
  plane.crew = crew;
  plane.minToday = (plane.minToday || 0) + block;   // how much it flies, for the number of people needed
  onDuty = null;
}

// Called by land() (logic.js): the crew is free again. Away from home they need a hotel.
function releaseCrew(plane, leg, blockMinutes) {
  onDuty = null;
  const crew = plane.crew;
  plane.crew = null;
  if (!crew) return;
  const away = leg.to.id !== crew.base && (leg.from.id !== crew.base || blockMinutes > STAFF.crewTravelFromHours * 60);
  if (!away) return;
  const cost = CREW_JOBS.reduce((sum, id) => sum + crew[id], 0) * STAFF.crewTravelPerPerson;
  changeMoney(-cost);
  state.finance.crewTravel = (state.finance.crewTravel || 0) + cost;
}

// ---------- How many people are needed ----------
// { ENGM: { captain: { "A320 family": 6 }, cabin: { all: 22 }, ... }, ... }
function calculateStaffNeeds() {
  const needs = {};
  Object.keys(state.hubs).forEach(id => { needs[id] = {}; });
  const exact = {};   // flying hours a day
  const sets = {};    // at least one whole crew per plane
  const mechanics = {}, ground = {};
  let active = 0;
  const add = (table, key, n) => { table[key] = (table[key] || 0) + n; };
  const blocks = new Map();   // the same flight by the same model is only worked out once
  const blockOf = (plane, fromId, toId) => {
    const key = `${plane.modelId}|${plane.engineId}|${fromId}|${toId}`;
    if (!blocks.has(key)) blocks.set(key, legTimes(plane, fromId, toId).block);
    return blocks.get(key);
  };

  const countPlane = (plane, baseId, flights) => {
    // flights: [{ block (minutes), perDay, from }]
    const family = typeFamily(plane);
    const most = { captain: 0, fo: 0, cabin: 0 };
    flights.forEach(flight => {
      const crew = crewNeed(plane, flight.block, false);
      CREW_JOBS.forEach(id => {
        most[id] = Math.max(most[id], crew[id]);
        add(exact, dutyKey(baseId, id, crewType(id, family)), crew[id] * flight.perDay * flight.block / 60);
      });
      if (state.hubs[flight.from]) add(ground, flight.from, plane.seats * flight.perDay * STAFF.groundPerDailySeat);
    });
    CREW_JOBS.forEach(id => add(sets, dutyKey(baseId, id, crewType(id, family)), most[id]));
    add(mechanics, baseId, STAFF.mechanicsPerPlane * maintSizeFactor(modelOf(plane) || {}));
    active += 1;
  };

  state.planes.forEach(plane => {
    if (plane.grounded) return;
    const baseId = ensureCrewBase(plane);
    if (scheduleFlies(plane)) {
      countPlane(plane, baseId, plane.schedule.flights.filter(f => f.days.some(Boolean)).map(f => ({
        block: blockOf(plane, f.from, f.to), perDay: f.days.filter(Boolean).length / 7, from: f.from,
      })));
      return;
    }
    const route = getRoute(plane);
    const hours = plane.hoursPerDay ?? STAFF.assumedHoursPerDay;
    if (!route && hours < 0.5) return;   // parked and not used
    const block = route ? blockOf(plane, route.aId, route.bId) : typicalBlock(modelOf(plane));
    const perDay = hours * 60 / block / 2;
    countPlane(plane, baseId, [{ block, perDay, from: route ? route.aId : baseId }, { block, perDay, from: route ? route.bId : null }]);
  });

  // Aircraft that are on order need people too
  state.orders.forEach(order => {
    const model = MODEL_BY_ID[order.modelId];
    if (!model || !state.hubs[order.airportId]) return;
    const block = typicalBlock(model);
    const perDay = STAFF.assumedHoursPerDay * 60 / block / 2;
    const plane = { modelId: model.id, modelName: model.name, name: model.name, seats: model.seats, seatConfig: order.seatConfig };
    countPlane(plane, order.airportId, [{ block, perDay, from: order.airportId }, { block, perDay, from: null }]);
  });

  const perPerson = STAFF.crewHoursPerYear / 365;
  Object.keys(sets).forEach(key => {
    const [baseId, jobId, type] = key.split("|");
    const n = Math.max(sets[key], Math.ceil((exact[key] || 0) / perPerson - 0.001));
    if (n > 0) (needs[baseId][jobId] = needs[baseId][jobId] || {})[type] = n;
  });
  Object.keys(mechanics).forEach(id => { needs[id].mechanic = { all: Math.ceil(mechanics[id]) }; });
  Object.keys(ground).forEach(id => { needs[id].ground = { all: Math.ceil(ground[id]) }; });

  if (active > 0) {
    const hq = needs[staffHq()];
    hq.dispatcher = { all: Math.ceil(active / STAFF.planesPerDispatcher) };
    hq.sales = { all: Math.ceil(active / STAFF.planesPerSales) };
    let people = 0;
    Object.values(needs).forEach(jobs => Object.values(jobs).forEach(types => Object.values(types).forEach(n => { people += n; })));
    hq.office = { all: Math.ceil(people / STAFF.peoplePerOffice) };
    hq.manager = { all: Math.ceil(people / STAFF.peoplePerManager) };
  }
  return needs;
}

// The usual length of a flight for a model, when it has no route yet (minutes)
function typicalBlock(model) { return model && model.category === "Widebody" ? 480 : 120; }

// Counting this takes a moment with a big fleet, so the answer is kept until something changes
let staffCache = null;
function staffChanged() { staffCache = null; }
function staffInfo() {
  if (staffCache && staffCache.day === Math.floor(state.clockMs / DAY_MS) &&
      (advancing || performance.now() - staffCache.madeAt < 5000)) return staffCache;
  const needs = calculateStaffNeeds();
  const info = { needs, day: Math.floor(state.clockMs / DAY_MS), madeAt: performance.now(), mechanic: {}, ground: {} };
  staffCache = info;
  // How well each job is filled: 1 = enough people, 0 = nobody
  const share = (baseId, jobId, most) => {
    const needed = needCount(baseId, jobId);
    if (!needed) return 1;
    const group = staffGroup(baseId, jobId);
    return isOnStrike(group) ? 0 : Math.min(most || 1, groupCount(group) / needed);
  };
  Object.keys(state.hubs).forEach(id => {
    info.mechanic[id] = share(id, "mechanic");
    info.ground[id] = share(id, "ground");
  });
  const hq = staffHq();
  ["dispatcher", "office", "manager"].forEach(id => { info[id] = share(hq, id); });
  info.sales = share(hq, "sales", 1.5);
  // Service: how satisfied the people are that the passengers meet
  let people = 0, satisfaction = 0;
  eachGroup((group, baseId, jobId) => {
    if (jobId !== "cabin" && jobId !== "ground") return;
    people += groupCount(group);
    satisfaction += groupCount(group) * group.sat;
  });
  const service = people ? satisfaction / people : STAFF.satNormal;
  info.demand = (1 + (service - STAFF.satNormal) * 0.0009) *
    (info.sales < 1 ? 0.92 + 0.08 * info.sales : 1 + 0.04 * (info.sales - 1));
  return info;
}

// People needed for a job at a base. type: only for that aircraft family.
function needCount(baseId, jobId, type) {
  const needs = staffCache ? staffCache.needs : staffInfo().needs;
  const types = (needs[baseId] && needs[baseId][jobId]) || {};
  return type ? types[type] || 0 : Object.values(types).reduce((sum, n) => sum + n, 0);
}

function comingCount(baseId, jobId, type) {
  return state.staff.coming.reduce((sum, c) =>
    sum + (c.base === baseId && c.job === jobId && (!type || c.type === type) ? c.n : 0), 0);
}

// Every shortage: [{ base, job, type, n }] (people who are already on their way are counted)
function staffShortages() {
  const list = [];
  const needs = staffInfo().needs;
  Object.keys(needs).forEach(baseId => Object.keys(needs[baseId]).forEach(jobId => {
    Object.keys(needs[baseId][jobId]).forEach(type => {
      const n = needs[baseId][jobId][type] - (staffGroup(baseId, jobId).n[type] || 0) - comingCount(baseId, jobId, type);
      if (n > 0) list.push({ base: baseId, job: jobId, type: type, n: n });
    });
  }));
  return list;
}

// ---------- What the staff change in the rest of the game ----------
function staffDemandFactor() { return state.staff ? staffInfo().demand : 1; }                         // demand.js
function staffGroundDelayFactor(airportId) {                                                          // delays.js
  const filled = state.staff && state.hubs[airportId] ? staffInfo().ground[airportId] : 1;
  return 1 + 3 * (1 - filled);
}
function staffAtcDelayFactor() {
  return state.staff ? 1 + 1.5 * (1 - staffInfo().dispatcher) : 1;
}
function mechanicsFilled(plane) { return state.staff ? staffInfo().mechanic[ensureCrewBase(plane)] ?? 1 : 1; }
function staffFaultFactor(plane) { return 2 - mechanicsFilled(plane); }   // delays.js, maintenance.js
function staffCheckTimeFactor(plane) { return 2 - mechanicsFilled(plane); }                           // maintenance.js

// ---------- Satisfaction and quitting ----------
// The satisfaction a group is moving towards, and why: { target, parts: [[text, points], ...] }
function satisfactionTarget(baseId, jobId, pay) {
  const group = staffGroup(baseId, jobId);
  pay = pay || group.pay;
  const parts = [["Normal", STAFF.satNormal]];
  const add = (text, points) => { if (Math.abs(points) >= 0.5) parts.push([text, points]); };
  add(pay < 1 ? "Low pay" : "Good pay", pay < 1 ? (pay - 1) * STAFF.satPerUnderpay : (pay - 1) * STAFF.satPerOverpay);
  const needed = needCount(baseId, jobId);
  const filled = needed ? Math.min(1, groupCount(group) / needed) : 1;
  add("Too much work", -(1 - filled) * STAFF.satShortage);
  add("Too few managers", -(1 - staffInfo().manager) * STAFF.satNoManagers);
  const leader = STAFF_EXECS.find(e => e.leads.includes(jobId));
  if (execsNeeded() && !state.staff.execs[leader.id]) add(`No ${leader.title}`, -STAFF.satNoExec);
  if (state.money < -overdraftLimit()) add("Worried about the company's money", -STAFF.satUnpaid);
  const target = parts.reduce((sum, part) => sum + part[1], 0);
  return { target: Math.max(0, Math.min(100, target)), parts };
}

// The share of people that leaves per year at this satisfaction
function quitRate(satisfaction) {
  return STAFF.quitPerYear * Math.exp((STAFF.satNormal - satisfaction) / STAFF.quitSteepness);
}

function shock(group, points) { group.sat = Math.max(0, Math.min(100, group.sat + points)); }

// Takes people out of a group, and their share of the saved-up flying hours
function removePeople(group, type, n) {
  const before = group.n[type] || 0;
  n = Math.min(n, before);
  if (n <= 0) return 0;
  if (group.h[type]) group.h[type] *= (before - n) / before;
  group.n[type] = before - n;
  if (group.n[type] === 0) { delete group.n[type]; delete group.h[type]; }
  return n;
}

function addPeople(baseId, jobId, type, n) {
  const group = staffGroup(baseId, jobId);
  const before = groupCount(group);
  group.sat = before ? (group.sat * before + STAFF.satNormal * n) / (before + n) : STAFF.satNormal;   // new people start fresh
  group.n[type] = (group.n[type] || 0) + n;
  if (STAFF_JOB[jobId].crew) group.h[type] = (group.h[type] || 0) + n * STAFF.hoursBankPerPerson / 2;
}

// ---------- Hiring ----------
function hireCost(n, jobId, type) {
  const job = STAFF_JOB[jobId];
  const size = job.pilot ? PILOT_PAY_BY_CATEGORY[familyCategory[type]] || 1 : 1;
  return Math.round(n * job.hireCost * size);
}

// How long it takes until n new people start: longer for many people at a small airport and for low pay
function hireHours(baseId, jobId, n) {
  const job = STAFF_JOB[jobId];
  const easy = job.market * (AIRPORT_BY_ID[baseId].size || 1);
  const many = 1 + 0.5 * Math.max(0, (n + comingCount(baseId, jobId)) / easy - 1);
  const pay = Math.pow(staffGroup(baseId, jobId).pay, 1.5);
  const office = 2 - staffInfo().office;
  return Math.max(4, Math.min(21 * 24, job.hireHours * Math.min(4, many) / pay * office));
}

function comeLater(baseId, jobId, type, n, hours, how) {
  state.staff.coming.push({ base: baseId, job: jobId, type: type, n: n, atMs: Math.round(state.clockMs + hours * HOUR_MS), how: how });
  state.staff.coming.sort((x, y) => x.atMs - y.atMs);
}

function payStaffCost(cost) {
  changeMoney(-cost);
  state.finance.staffCosts = (state.finance.staffCosts || 0) + cost;
}

// Returns "" or what is wrong
function hireStaff(baseId, jobId, type, n) {
  n = Math.floor(n);
  if (!(n > 0)) return "Choose how many people to hire.";
  if (n > 5000) return "You can hire at most 5,000 people at once.";
  const cost = hireCost(n, jobId, type);
  if (state.money < cost) return `Recruiting and training costs $${cost.toLocaleString()}.`;
  const hours = hireHours(baseId, jobId, n);
  payStaffCost(cost);
  comeLater(baseId, jobId, type, n, hours, "hired");
  return "";
}

// Hires everybody who is missing, the crews first, as far as the money goes. Returns { people, cost }.
function hireAllNeeded() {
  const order = STAFF_JOBS.map(job => job.id);
  let people = 0, cost = 0;
  staffShortages().sort((x, y) => order.indexOf(x.job) - order.indexOf(y.job)).forEach(s => {
    const n = Math.min(s.n, Math.floor(state.money / hireCost(1, s.job, s.type)));
    if (n <= 0 || hireStaff(s.base, s.job, s.type, n)) return;
    people += n;
    cost += hireCost(n, s.job, s.type);
  });
  return { people, cost };
}

// ---------- Letting people go, promoting and moving ----------
// People on a flight can't be let go or moved until they have landed
function freePeople(baseId, jobId, type) {
  const people = staffGroup(baseId, jobId).n[type] || 0;
  return Math.max(0, people - (STAFF_JOB[jobId].crew ? onDutyCount(baseId, jobId, type) : 0));
}

function severanceCost(baseId, jobId, type, n) {
  const country = AIRPORT_BY_ID[baseId].country;
  return Math.round(n * normalPay(jobId, country, type) * staffGroup(baseId, jobId).pay / 12 * severanceMonths(country));
}

function fireStaff(baseId, jobId, type, n) {
  n = Math.floor(n);
  const free = freePeople(baseId, jobId, type);
  if (!(n > 0)) return "Choose how many people to let go.";
  if (n > free) return free ? `Only ${free} are not on a flight right now.` : "Nobody is free right now.";
  const group = staffGroup(baseId, jobId);
  const cost = severanceCost(baseId, jobId, type, n);
  payStaffCost(cost);   // the law: it has to be paid, even if the money runs out
  shock(group, -STAFF.layoffShock * n / groupCount(group));
  removePeople(group, type, n);
  staffEvent(`${plural(STAFF_JOB[jobId], n)} let go at ${baseCode(baseId)} ($${cost.toLocaleString()} severance pay)`, true);
  staffChanged();
  return "";
}

// kind: "promote" (first officer to captain), "retrain" (to = aircraft family) or "transfer" (to = base)
function moveStaff(kind, baseId, jobId, type, n, to) {
  n = Math.floor(n);
  if (!(n > 0)) return "Choose how many people.";
  const free = freePeople(baseId, jobId, type);
  if (n > free) return free ? `Only ${free} are not on a flight right now.` : "Nobody is free right now.";
  const cost = n * STAFF[`${kind}Cost`];
  if (state.money < cost) return `This costs $${cost.toLocaleString()}.`;
  payStaffCost(cost);
  const group = staffGroup(baseId, jobId);
  removePeople(group, type, n);
  if (kind === "promote") shock(group, 3);
  comeLater(kind === "transfer" ? to : baseId, kind === "promote" ? "captain" : jobId,
            kind === "retrain" ? to : type, n, STAFF[`${kind}Hours`], kind);
  staffChanged();
  return "";
}

// A new pay level. Cutting pay makes people angry at once; a raise calms the union.
function setStaffPay(baseId, jobId, pay) {
  const group = staffGroup(baseId, jobId);
  pay = Math.max(STAFF.payMin, Math.min(STAFF.payMax, Math.round(pay * 100) / 100));
  if (pay === group.pay) return;
  shock(group, pay < group.pay ? (pay - group.pay) * STAFF.payCutShock : Math.min(8, (pay - group.pay) * 30));
  group.pay = pay;
  if (group.dispute && pay >= group.dispute.pay - 0.001) endDispute(group, 15);
  staffChanged();
}

function payBonus() {
  const s = state.staff;
  const cost = Math.round(staffDailyCost() * 7 * STAFF.bonusWeeks);
  if (!cost) return "You have no staff.";
  if (bonusWaitDays() > 0) return `You can pay a bonus again in ${bonusWaitDays()} days.`;
  if (state.money < cost) return `A bonus costs $${cost.toLocaleString()}.`;
  payStaffCost(cost);
  s.bonusMs = state.clockMs;
  eachGroup(group => shock(group, STAFF.bonusSat));
  Object.values(s.execs).forEach(exec => shock(exec, STAFF.bonusSat));
  staffEvent(`Everybody got a bonus ($${cost.toLocaleString()} in total)`);
  staffChanged();
  return "";
}

function bonusWaitDays() {
  const since = (state.clockMs - (state.staff.bonusMs ?? -Infinity)) / DAY_MS;
  return since < 0 ? 0 : Math.max(0, Math.ceil(STAFF.bonusEveryDays - since));
}

// ---------- Unions ----------
function startDispute(group, baseId, jobId) {
  const pay = Math.min(STAFF.payMax, Math.round(Math.max(1, group.pay + 0.1) * 100) / 100);
  group.dispute = { pay: pay, deadlineMs: state.clockMs + STAFF.disputeDays * DAY_MS };
  const who = `${STAFF_JOB[jobId].name} at ${baseCode(baseId)}`;
  staffEvent(`${who} demand ${Math.round(pay * 100)}% of normal pay, or they go on strike`, true);
  toastError("The union demands more pay", `${who} want ${Math.round(pay * 100)}% of normal pay. They strike in ${STAFF.disputeDays} days if you don't agree.`);
}

function endDispute(group, points) {
  delete group.dispute;
  delete group.strikeUntil;
  group.quietUntil = state.clockMs + STAFF.disputePauseDays * DAY_MS;
  shock(group, points);
}

// Every game step: strikes start and end
function checkStrikes() {
  eachGroup((group, baseId, jobId) => {
    const who = `${STAFF_JOB[jobId].name} at ${baseCode(baseId)}`;
    if (group.strikeUntil && state.clockMs >= group.strikeUntil) {
      endDispute(group, 10);
      staffEvent(`${who} are back at work after the strike`);
      staffChanged();
    } else if (group.dispute && !group.strikeUntil && state.clockMs >= group.dispute.deadlineMs) {
      group.strikeUntil = state.clockMs + randomBetween(...STAFF.strikeDays) * DAY_MS;
      staffEvent(`${who} went on strike`, true);
      toastError("Strike!", `${who} are on strike until ${formatStamp(group.strikeUntil)}, or until you give them the pay they ask for.`);
      staffChanged();
    }
  });
}

// ---------- Top managers ----------
// A small airline is led by you. From STAFF.execFromPlanes aircraft the teams expect a director.
function execsNeeded() { return state.planes.length >= STAFF.execFromPlanes; }

function missingExecs() {
  return execsNeeded() ? STAFF_EXECS.filter(e => !state.staff.execs[e.id] && !state.staff.execsComing[e.id]).map(e => e.id) : [];
}

function hireExec(id) {
  const s = state.staff;
  if (s.execs[id] || s.execsComing[id]) return "This job is already filled.";
  if (state.money < STAFF.execHireCost) return `Recruiting costs $${STAFF.execHireCost.toLocaleString()}.`;
  payStaffCost(STAFF.execHireCost);
  s.execsComing[id] = Math.round(state.clockMs + STAFF.execHireHours * HOUR_MS);
  return "";
}

function execSeverance(id) {
  const exec = state.staff.execs[id];
  return Math.round(execNormalPay(id) * exec.pay / 12 * severanceMonths(AIRPORT_BY_ID[staffHq()].country));
}

function fireExec(id) {
  const exec = state.staff.execs[id];
  if (!exec) return;
  payStaffCost(execSeverance(id));
  delete state.staff.execs[id];
  staffEvent(`Your ${STAFF_EXECS.find(e => e.id === id).title} was let go`, true);
  staffChanged();
}

function setExecPay(id, change) {
  const exec = state.staff.execs[id];
  if (!exec) return;
  const pay = Math.max(STAFF.payMin, Math.min(STAFF.payMax, Math.round((exec.pay + change) * 100) / 100));
  shock(exec, pay < exec.pay ? (pay - exec.pay) * STAFF.payCutShock : (pay - exec.pay) * 30);
  exec.pay = pay;
}

// ---------- Time passes ----------
// Called every game step from advanceGame (logic.js)
function processStaff() {
  const s = state.staff;
  if (!s) return;
  const now = state.clockMs;
  const hours = Math.max(0, (now - s.lastMs) / HOUR_MS);   // 0 if the clock was set back
  s.lastMs = now;

  // Crews rest: they slowly get flying hours back
  const perHour = STAFF.crewHoursPerYear / 365 / 24;
  Object.values(s.groups).forEach(jobs => CREW_JOBS.forEach(id => {
    const group = jobs[id];
    if (!group) return;
    for (const type in group.n) {
      group.h[type] = Math.min(group.n[type] * STAFF.hoursBankPerPerson, (group.h[type] || 0) + group.n[type] * perHour * hours);
    }
  }));

  while (s.coming.length && s.coming[0].atMs <= now) {
    const c = s.coming.shift();
    const baseId = state.hubs[c.base] ? c.base : staffHq();
    addPeople(baseId, c.job, c.type, c.n);
    staffEvent(`${plural(STAFF_JOB[c.job], c.n)}${STAFF_JOB[c.job].pilot ? ` for the ${c.type}` : ""} started at ${baseCode(baseId)}`);
    staffChanged();
  }
  Object.keys(s.execsComing).forEach(id => {
    if (s.execsComing[id] > now) return;
    delete s.execsComing[id];
    s.execs[id] = { pay: 1, sat: STAFF.satNormal };
    staffEvent(`Your new ${STAFF_EXECS.find(e => e.id === id).title} started`);
    staffChanged();
  });
  checkStrikes();

  const day = Math.floor(now / DAY_MS);
  if (day < s.day) s.day = day;   // the clock was set back
  if (day > s.day) {
    const days = day - s.day;
    s.day = day;
    staffDay(days);
  }
}

// Once a game day: wages, satisfaction, people who quit, unions and automatic hiring
function staffDay(days) {
  const s = state.staff;
  const wages = staffDailyCost() * days;
  changeMoney(-wages);   // forced: wages are paid even if the balance goes below zero
  state.finance.wages = (state.finance.wages || 0) + wages;

  // How much each plane really flies, averaged over about two weeks
  state.planes.forEach(plane => {
    const today = (plane.minToday || 0) / 60 / days;
    const keep = Math.pow(1 - 1 / 14, days);
    plane.hoursPerDay = Math.round(((plane.hoursPerDay ?? STAFF.assumedHoursPerDay) * keep + today * (1 - keep)) * 100) / 100;
    plane.minToday = 0;
  });
  staffChanged();

  const move = 1 - Math.exp(-days / STAFF.satDays);
  let quits = 0;
  const quitTexts = [];
  eachGroup((group, baseId, jobId) => {
    if (!state.hubs[baseId] || groupCount(group) === 0) return;
    group.sat += (satisfactionTarget(baseId, jobId).target - group.sat) * move;
    const chance = quitRate(group.sat) * days / 365;
    let left = 0;
    Object.keys(group.n).forEach(type => {
      const n = removePeople(group, type, Math.min(poissonCount(group.n[type] * chance), group.n[type]));
      left += n;
      if (n > 0 && s.auto === "replace") hireStaff(baseId, jobId, type, n);
    });
    if (left > 0) {
      quits += left;
      quitTexts.push(`${plural(STAFF_JOB[jobId], left)} (${baseCode(baseId)})`);
    }
    if (group.sat < STAFF.disputeBelow && !group.dispute && !inFuture(group.quietUntil)) startDispute(group, baseId, jobId);
  });
  if (quits > 0) staffEvent(`Quit: ${quitTexts.slice(0, 6).join(", ")}${quitTexts.length > 6 ? " and more" : ""}`, true);

  Object.keys(s.execs).forEach(id => {
    const exec = s.execs[id];
    const target = STAFF.satNormal + (exec.pay < 1 ? (exec.pay - 1) * STAFF.satPerUnderpay : (exec.pay - 1) * STAFF.satPerOverpay);
    exec.sat += (target - exec.sat) * move;
    if (Math.random() < quitRate(exec.sat) * days / 365) {
      delete s.execs[id];
      const title = STAFF_EXECS.find(e => e.id === id).title;
      staffEvent(`Your ${title} quit`, true);
      toastError("A top manager quit", `Your ${title} has left the airline.`);
      if (s.auto !== "off") hireExec(id);
    }
  });

  staffChanged();
  if (s.auto === "full") {
    hireAllNeeded();
    missingExecs().forEach(hireExec);
  }

}

function inFuture(ms) { return Boolean(ms && state.clockMs < ms); }

// ---------- Opening, loading and closing ----------
// Gives the airline all the people it needs. Used for a new game, and once for a game from before staff existed,
// so nothing that flies today is grounded by this update.
function createStaff(isOldGame) {
  state.staff = {
    auto: "replace", day: Math.floor(state.clockMs / DAY_MS), lastMs: state.clockMs,
    groups: {}, coming: [], execs: {}, execsComing: {}, bonusMs: null, events: [],
  };
  if (isOldGame) {
    state.planes.forEach(plane => {
      if (!plane.routeId && !scheduleFlies(plane)) plane.hoursPerDay = 0;   // parked aircraft don't need a crew
    });
  }
  staffChanged();
  const needs = calculateStaffNeeds();
  // At least one crew for every kind of aircraft, also for a kind that is only parked
  state.planes.forEach(plane => {
    const jobs = needs[ensureCrewBase(plane)];
    const crew = crewNeed(plane, typicalBlock(modelOf(plane)), false);
    CREW_JOBS.forEach(id => {
      const type = crewType(id, typeFamily(plane));
      const types = jobs[id] = jobs[id] || {};
      types[type] = Math.max(types[type] || 0, crew[id]);
    });
  });
  Object.keys(needs).forEach(baseId => Object.keys(needs[baseId]).forEach(jobId => {
    Object.keys(needs[baseId][jobId]).forEach(type => {
      const n = needs[baseId][jobId][type];
      if (!n) return;
      const group = staffGroup(baseId, jobId);
      group.n[type] = n;
      if (STAFF_JOB[jobId].crew) group.h[type] = n * STAFF.hoursBankPerPerson;
    });
  }));
  if (execsNeeded()) STAFF_EXECS.forEach(e => { state.staff.execs[e.id] = { pay: 1, sat: STAFF.startSatisfaction }; });
  staffEvent(isOldGame ? `Your airline now has staff: ${staffCount().toLocaleString()} people joined for free` : "Your first crew is ready to fly");
  staffChanged();
}

// Called by startGame (main.js) when everything else is loaded
function startStaff(isOldGame) {
  const s = state.staff;
  if (!s || typeof s.groups !== "object" || !Array.isArray(s.coming)) {
    createStaff(isOldGame);
    return;
  }
  s.events = Array.isArray(s.events) ? s.events : [];
  s.execs = s.execs || {};
  s.execsComing = s.execsComing || {};
  // The first version had top managers with names and skills: they stay in their job as normal employees
  Object.keys(s.execs).forEach(id => { s.execs[id] = { pay: s.execs[id].pay, sat: s.execs[id].sat }; });
  delete s.candidates;
  s.lastMs = Number.isFinite(s.lastMs) ? s.lastMs : state.clockMs;
  s.day = Number.isFinite(s.day) ? s.day : Math.floor(state.clockMs / DAY_MS);
  Object.keys(s.groups).forEach(id => { if (!state.hubs[id]) moveBaseStaff(id); });
  onDuty = null;
  staffChanged();
}

// A base closes: everybody moves to your home base, or to your next base if it was the home base
function moveBaseStaff(baseId) {
  const jobs = state.staff.groups[baseId];
  if (!jobs) return 0;
  const target = staffHq();
  let moved = 0;
  Object.keys(jobs).forEach(jobId => Object.keys(jobs[jobId].n).forEach(type => {
    const n = jobs[jobId].n[type];
    comeLater(target, jobId, type, n, STAFF.transferHours, "transfer");
    moved += n;
  }));
  delete state.staff.groups[baseId];
  state.staff.coming.forEach(c => { if (c.base === baseId) c.base = target; });
  state.planes.forEach(plane => { if (plane.crew && plane.crew.base === baseId) plane.crew = null; });
  onDuty = null;
  staffChanged();
  return moved;
}

function baseStaffCount(baseId) {
  const jobs = (state.staff && state.staff.groups[baseId]) || {};
  return Object.values(jobs).reduce((sum, group) => sum + groupCount(group), 0);
}
function baseMoveCost(baseId) { return baseStaffCount(baseId) * STAFF.transferCost; }
