// ---------- Engine options ----------
// Many aircraft could be ordered with engines from different makers. The engine changes
// how the plane performs. Every number below is a multiplier on the model's own value
// in PLANE_MODELS (1 = no change, 0.98 = 2% less, 1.05 = 5% more):
//
//   fuel    fuel burn per hour. Range changes with it: less fuel burn = longer range.
//   runway  the shortest runway the plane can take off from (more thrust = shorter)
//   price   the price of a new plane (and a little of a used one)
//   maint   check costs, repair costs and how often faults happen
//   share   how common this engine is on the model (used planes for sale follow it)
//
// The first engine of each list is the "standard" one. Planes bought before engines were
// added get it, with no change to their numbers.
// These numbers are close to real life, but some are guesses: edit them freely.

function engine(name, maker, effects) {
  const e = effects || {};
  return {
    id: name,
    name: name,
    maker: maker,
    fuel: e.fuel || 1,
    runway: e.runway || 1,
    price: e.price || 1,
    maint: e.maint || 1,
    share: e.share || 1,
  };
}

const CFM = "CFM International";
const IAE = "International Aero Engines";
const PW = "Pratt & Whitney";
const PWC = "Pratt & Whitney Canada";
const GE = "General Electric";
const RR = "Rolls-Royce";
const HW = "Honeywell";

// Engine lists that several models share
const ENG = {
  a320ceo: [engine("CFM56-5B", CFM, { share: 0.55 }),
            engine("IAE V2500-A5", IAE, { fuel: 0.985, maint: 1.05, share: 0.45 })],
  a318: [engine("CFM56-5B", CFM, { share: 0.9 }),
         engine("PW6000A", PW, { fuel: 1.01, maint: 1.1, share: 0.1 })],
  a320neo: [engine("CFM LEAP-1A", CFM, { share: 0.6 }),
            engine("PW1100G-JM", PW, { fuel: 0.99, maint: 1.25, share: 0.4 })],
  a300b: [engine("GE CF6-50C", GE, { share: 0.8 }),
          engine("PW JT9D-59A", PW, { fuel: 1.01, share: 0.2 })],
  a300_600: [engine("GE CF6-80C2A", GE, { share: 0.6 }),
             engine("PW4158", PW, { maint: 1.05, share: 0.4 })],
  a310_200: [engine("GE CF6-80A3", GE, { share: 0.5 }),
             engine("PW JT9D-7R4", PW, { fuel: 1.02, share: 0.5 })],
  a310_300: [engine("GE CF6-80C2A2", GE, { share: 0.6 }),
             engine("PW4152", PW, { maint: 1.05, share: 0.4 })],
  a330ceo: [engine("GE CF6-80E1", GE, { share: 0.3 }),
            engine("PW4000-100", PW, { fuel: 1.01, maint: 1.05, share: 0.2 }),
            engine("RR Trent 700", RR, { fuel: 0.985, runway: 0.97, price: 1.02, share: 0.5 })],
  a380: [engine("RR Trent 900", RR, { share: 0.6 }),
         engine("Engine Alliance GP7200", "Engine Alliance", { fuel: 0.99, share: 0.4 })],
  b747classic: [engine("PW JT9D-7", PW, { share: 0.5 }),
                engine("GE CF6-50E", GE, { fuel: 0.99, share: 0.3 }),
                engine("RR RB211-524D4", RR, { fuel: 0.98, runway: 0.97, price: 1.02, share: 0.2 })],
  b747sp: [engine("PW JT9D-7", PW, { share: 0.7 }),
           engine("RR RB211-524", RR, { fuel: 0.98, runway: 0.97, price: 1.02, share: 0.3 })],
  b744: [engine("PW4056", PW, { share: 0.45 }),
         engine("GE CF6-80C2B1F", GE, { fuel: 0.995, share: 0.35 }),
         engine("RR RB211-524H", RR, { fuel: 1.005, runway: 0.98, price: 1.02, share: 0.2 })],
  b757_200: [engine("RR RB211-535E4", RR, { maint: 0.9, share: 0.55 }),
             engine("PW2037", PW, { fuel: 0.98, maint: 1.1, share: 0.45 })],
  b757_300: [engine("RR RB211-535E4", RR, { maint: 0.9, share: 0.6 }),
             engine("PW2040", PW, { fuel: 0.98, maint: 1.1, share: 0.4 })],
  b767early: [engine("GE CF6-80A2", GE, { share: 0.5 }),
              engine("PW JT9D-7R4D", PW, { fuel: 1.01, share: 0.5 })],
  b767_300er: [engine("GE CF6-80C2B6", GE, { share: 0.55 }),
               engine("PW4060", PW, { share: 0.35 }),
               engine("RR RB211-524H", RR, { fuel: 1.01, runway: 0.98, price: 1.02, share: 0.1 })],
  b764: [engine("GE CF6-80C2B8F", GE, { share: 0.7 }),
         engine("PW4062", PW, { share: 0.3 })],
  b772: [engine("PW4077", PW, { share: 0.4 }),
         engine("GE GE90-77B", GE, { fuel: 0.99, maint: 1.05, share: 0.2 }),
         engine("RR Trent 877", RR, { runway: 0.97, price: 1.02, share: 0.4 })],
  b77a: [engine("GE GE90-94B", GE, { fuel: 0.99, maint: 1.05, share: 0.4 }),
         engine("PW4090", PW, { fuel: 1.01, maint: 1.1, share: 0.25 }),
         engine("RR Trent 895", RR, { runway: 0.97, price: 1.02, share: 0.35 })],
  b773: [engine("PW4098", PW, { share: 0.5 }),
         engine("RR Trent 892", RR, { fuel: 0.99, share: 0.5 })],
  b787: [engine("GE GEnx-1B", GE, { share: 0.55 }),
         engine("RR Trent 1000", RR, { fuel: 1.01, maint: 1.25, share: 0.45 })],
  md11: [engine("GE CF6-80C2D1F", GE, { share: 0.6 }),
         engine("PW4460", PW, { fuel: 0.995, share: 0.4 })],
  b720: [engine("PW JT3C", PW, { share: 0.6 }),
         engine("PW JT3D (720B)", PW, { fuel: 0.85, runway: 0.9, price: 1.05, share: 0.4 })],
};

// Models with only one engine type (shown, but nothing to choose)
function only(name, maker) { return [engine(name, maker)]; }

// Engine list per model id
const ENGINE_OPTIONS = {
  // ATR
  AT42: only("PW120", PWC), AT43: only("PW120", PWC), AT47: only("PW121", PWC), AT44: only("PW121", PWC),
  AT45: only("PW127E", PWC), AT46: only("PW127M", PWC),
  AT72: only("PW124B", PWC), AT73: only("PW127", PWC), AT75: only("PW127F", PWC), AT76: only("PW127M", PWC),
  // Airbus
  BCS1: only("PW1500G", PW), BCS3: only("PW1500G", PW),
  A30B: ENG.a300b, A30C: ENG.a300b, A30D: ENG.a300b, A30E: ENG.a300b, A30G: ENG.a300b,
  A306: ENG.a300_600, A308: ENG.a300_600,
  A312: ENG.a310_200, A313: ENG.a310_300,
  A318: ENG.a318,
  A319: ENG.a320ceo, A322: ENG.a320ceo, A320: ENG.a320ceo, A321: ENG.a320ceo, A323: ENG.a320ceo,
  A19N: ENG.a320neo, A20N: ENG.a320neo, A21N: ENG.a320neo, A22N: ENG.a320neo, A23N: ENG.a320neo,
  A332: ENG.a330ceo, A333: ENG.a330ceo,
  A338: only("RR Trent 7000", RR), A339: only("RR Trent 7000", RR),
  A342: only("CFM56-5C", CFM), A343: only("CFM56-5C", CFM),
  A345: only("RR Trent 500", RR), A346: only("RR Trent 500", RR),
  A359: only("RR Trent XWB-84", RR), A351: only("RR Trent XWB-84", RR), A352: only("RR Trent XWB-84", RR),
  A35K: only("RR Trent XWB-97", RR), A353: only("RR Trent XWB-97", RR),
  A388: ENG.a380,
  // Boeing
  B701: only("PW JT3C", PW), B703: only("PW JT4A", PW), B704: only("RR Conway", RR),
  B705: only("PW JT3D", PW), B706: only("PW JT3D", PW), B720: ENG.b720,
  B712: only("RR BR715", RR),
  B721: only("PW JT8D", PW), B722: only("PW JT8D", PW), B723: only("PW JT8D", PW),
  B731: only("PW JT8D", PW), B732: only("PW JT8D", PW),
  B733: only("CFM56-3", CFM), B734: only("CFM56-3", CFM), B735: only("CFM56-3", CFM),
  B736: only("CFM56-7B", CFM), B737: only("CFM56-7B", CFM), B738: only("CFM56-7B", CFM),
  B739: only("CFM56-7B", CFM), B73A: only("CFM56-7B", CFM),
  B37M: only("CFM LEAP-1B", CFM), B38M: only("CFM LEAP-1B", CFM), B3AM: only("CFM LEAP-1B", CFM),
  B39M: only("CFM LEAP-1B", CFM), B3XM: only("CFM LEAP-1B", CFM),
  B741: only("PW JT9D-7", PW), B74A: only("PW JT9D-7", PW), B74B: ENG.b747classic, B74C: ENG.b747sp,
  B742: ENG.b747classic, B74D: ENG.b747classic, B743: ENG.b747classic,
  B744: ENG.b744, B74E: [ENG.b744[0], ENG.b744[1]], B748: only("GE GEnx-2B67", GE),
  B752: ENG.b757_200, B753: ENG.b757_300,
  B762: ENG.b767early, B76A: ENG.b767early, B763: ENG.b767early, B76B: ENG.b767_300er, B764: ENG.b764,
  B772: ENG.b772, B77A: ENG.b77a, B773: ENG.b773,
  B77B: only("GE GE90-115B", GE), B77C: only("GE GE90-115B", GE),
  B778: only("GE GE9X", GE), B779: only("GE GE9X", GE),
  B788: ENG.b787, B789: ENG.b787, B78X: ENG.b787,
  // BAe, Beechcraft, Cessna, de Havilland Canada
  B461: only("Lycoming ALF 502R", "Lycoming"), B462: only("Lycoming ALF 502R", "Lycoming"),
  B463: only("Lycoming ALF 502R", "Lycoming"),
  BE99: only("PT6A-27", PWC), BE20: only("PT6A-42", PWC), B350: only("PT6A-60A", PWC),
  B35I: only("PT6A-60A", PWC), B19C: only("PT6A-65B", PWC), B19D: only("PT6A-67D", PWC),
  C408: only("PT6A-65SC", PWC), C208: only("PT6A-114A", PWC), C2GC: only("PT6A-114A", PWC),
  C2EX: only("PT6A-140", PWC),
  DH6A: only("PT6A-20", PWC), DH6B: only("PT6A-20", PWC), DH6C: only("PT6A-27", PWC),
  DH6D: only("PT6A-34", PWC), DH7A: only("PT6A-50", PWC), DH7B: only("PT6A-50", PWC),
  DH8A: only("PW120A", PWC), DH8E: only("PW121", PWC), DH8B: only("PW123C", PWC),
  DH8C: only("PW123", PWC), DH8D: only("PW150A", PWC),
  // Bombardier
  CRJ1: only("GE CF34-3A1", GE), CR1L: only("GE CF34-3A1", GE), CRJ2: only("GE CF34-3B1", GE),
  CR2L: only("GE CF34-3B1", GE), CRJ5: only("GE CF34-8C5", GE),
  CRJ7: only("GE CF34-8C5", GE), CR7E: only("GE CF34-8C5", GE), CR71: only("GE CF34-8C5", GE),
  CR7R: only("GE CF34-8C5", GE), CR72: only("GE CF34-8C5", GE), CR73: only("GE CF34-8C5", GE),
  CRJ9: only("GE CF34-8C5", GE), CR9E: only("GE CF34-8C5", GE), CR9L: only("GE CF34-8C5", GE),
  CRJX: only("GE CF34-8C5A1", GE), CRXR: only("GE CF34-8C5A1", GE), CRXL: only("GE CF34-8C5A1", GE),
  // Douglas / McDonnell Douglas
  D810: only("PW JT3C", PW), D820: only("PW JT4A", PW), D830: only("PW JT4A", PW),
  D840: only("RR Conway", RR), D850: only("PW JT3D", PW), D861: only("PW JT3D", PW),
  D862: only("PW JT3D", PW), D863: only("PW JT3D", PW),
  D871: only("CFM56-2", CFM), D872: only("CFM56-2", CFM), D873: only("CFM56-2", CFM),
  D911: only("PW JT8D", PW), D912: only("PW JT8D", PW), D914: only("PW JT8D", PW),
  D915: only("PW JT8D", PW), D921: only("PW JT8D", PW), D931: only("PW JT8D", PW),
  D932: only("PW JT8D", PW), D933: only("PW JT8D", PW), D934: only("PW JT8D", PW),
  D941: only("PW JT8D", PW), D951: only("PW JT8D", PW),
  D110: only("GE CF6-6", GE), D115: only("GE CF6-50C2F", GE), D130: only("GE CF6-50C", GE),
  D13E: only("GE CF6-50C2B", GE), D140: only("PW JT9D-20", PW), D14D: only("PW JT9D-59A", PW),
  MD11: ENG.md11, MD1E: ENG.md11,
  MD81: only("PW JT8D-209", PW), MD82: only("PW JT8D-217", PW), MD83: only("PW JT8D-219", PW),
  MD87: only("PW JT8D-217C", PW), MD88: only("PW JT8D-217C", PW),
  MD90: only("IAE V2525-D5", IAE), MD9E: only("IAE V2528-D5", IAE),
  // Embraer
  E110: only("PT6A-27", PWC), E111: only("PT6A-27", PWC), E112: only("PT6A-34", PWC),
  E113: only("PT6A-34", PWC), E120: only("PW118", PWC), E121: only("PW118A", PWC),
  E135: only("RR AE 3007A", RR), E136: only("RR AE 3007A", RR), E140: only("RR AE 3007A", RR),
  E141: only("RR AE 3007A", RR), E145: only("RR AE 3007A", RR), E146: only("RR AE 3007A", RR),
  E147: only("RR AE 3007A", RR), E148: only("RR AE 3007A1", RR), E149: only("RR AE 3007A1", RR),
  E150: only("RR AE 3007A1", RR), E151: only("RR AE 3007A1E", RR),
  E170: only("GE CF34-8E", GE), E171: only("GE CF34-8E", GE), E172: only("GE CF34-8E", GE),
  E173: only("GE CF34-8E", GE), E175: only("GE CF34-8E", GE), E176: only("GE CF34-8E", GE),
  E177: only("GE CF34-8E", GE), E178: only("GE CF34-8E", GE),
  E190: only("GE CF34-10E", GE), E191: only("GE CF34-10E", GE), E192: only("GE CF34-10E", GE),
  E195: only("GE CF34-10E", GE), E196: only("GE CF34-10E", GE), E197: only("GE CF34-10E", GE),
  E275: only("PW1700G", PW), E290: only("PW1900G", PW), E295: only("PW1900G", PW),
  // Fairchild, Fokker, Dornier, Lockheed, Saab, Swearingen
  FH27: only("RR Dart", RR),
  SW46: only("Garrett TPE331", HW), SW47: only("Garrett TPE331", HW), SW43: only("Garrett TPE331", HW),
  F271: only("RR Dart", RR), F272: only("RR Dart", RR), F275: only("RR Dart", RR),
  F281: only("RR Spey", RR), F282: only("RR Spey", RR), F283: only("RR Spey", RR), F284: only("RR Spey", RR),
  FO50: only("PW125B", PWC), FO70: only("RR Tay 620", RR), F100: only("RR Tay 650", RR),
  D228: only("Garrett TPE331", HW), D229: only("Honeywell TPE331-10", HW),
  D328: only("PW119B", PWC), D329: only("PW119C", PWC), J328: only("PW306B", PWC),
  L101: only("RR RB211-22B", RR), L105: only("RR RB211-22B", RR), L110: only("RR RB211-22B", RR),
  L115: only("RR RB211-22B", RR), L120: only("RR RB211-524B", RR), L125: only("RR RB211-524B4", RR),
  L150: only("RR RB211-524B", RR),
  SF34: only("GE CT7-5A2", GE), SF3B: only("GE CT7-9B", GE), SF3P: only("GE CT7-9B", GE),
  SF20: only("RR AE 2100A", RR),
};

// The engine list of a model (a placeholder if the model is not in the table)
function engineOptions(modelId) {
  return ENGINE_OPTIONS[modelId] || [engine("Standard engines", "")];
}

function findEngine(modelId, engineId) {
  const list = engineOptions(modelId);
  return list.find(e => e.id === engineId) || list[0];
}

// The engine a plane has. Planes from before engines were added get the standard one.
function engineOf(plane) {
  return findEngine(plane.modelId, plane.engineId);
}

// A random engine for a used plane, as common as it is in real life
function randomEngineId(modelId) {
  const list = engineOptions(modelId);
  const total = list.reduce((sum, e) => sum + e.share, 0);
  let roll = Math.random() * total;
  for (const e of list) {
    roll -= e.share;
    if (roll <= 0) return e.id;
  }
  return list[0].id;
}

// The specs a model has with this engine
function engineSpecs(model, engineId) {
  const e = findEngine(model.id, engineId);
  return {
    engine: e,
    fuelBurnKgPerHour: Math.round(model.fuelBurnKgPerHour * e.fuel),
    rangeKm: Math.round(model.rangeKm / e.fuel / 10) * 10,
    minRunwayM: Math.round(model.minRunwayM * e.runway / 10) * 10,
  };
}

// The price of a new plane with this engine
function enginePrice(price, modelId, engineId) {
  return Math.round(price * findEngine(modelId, engineId).price);
}

// Multiplier for check costs, repair costs and faults
function engineMaintFactor(plane) {
  return engineOf(plane).maint;
}

// "2 × CFM LEAP-1A"
function engineText(plane) {
  return `${enginesOf(plane.modelId)} × ${engineOf(plane).name}`;
}

// For the shop card: "CFM LEAP-1A or PW1100G-JM"
function engineChoiceText(modelId) {
  return engineOptions(modelId).map(e => e.name).join(" or ");
}

// "Fuel -1.5% · runway -3% · price +2% · maintenance +25%" (or "Standard")
function engineEffectText(e) {
  const parts = [];
  const pct = (label, factor) => {
    const p = Math.round((factor - 1) * 1000) / 10;
    if (p !== 0) parts.push(`${label} ${p > 0 ? "+" : ""}${p}%`);
  };
  pct("fuel burn", e.fuel);
  pct("min. runway", e.runway);
  pct("price", e.price);
  pct("maintenance", e.maint);
  return parts.length ? parts.join(" · ") : "baseline";
}

// The engine picker in the order dialog. onChange(engineId) is called when it changes.
function buildEngineChooser(container, model, onChange) {
  const list = engineOptions(model.id);
  const box = document.createElement("div");
  box.className = "engine-chooser";
  const title = document.createElement("strong");
  title.textContent = list.length > 1 ? "Engines" : "Engines (only one type for this model)";
  box.appendChild(title);
  const group = `engine-${model.id}-${Math.random().toString(36).slice(2, 6)}`;
  list.forEach((e, i) => {
    const label = document.createElement("label");
    label.className = "engine-option";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = group;
    radio.value = e.id;
    radio.checked = i === 0;
    radio.addEventListener("change", () => onChange(e.id));
    const text = document.createElement("span");
    const name = document.createElement("b");
    name.textContent = e.name;
    const sub = document.createElement("span");
    sub.className = "shop-sub";
    sub.textContent = `${e.maker ? e.maker + " · " : ""}${engineEffectText(e)}`;
    text.appendChild(name);
    text.appendChild(document.createElement("br"));
    text.appendChild(sub);
    label.appendChild(radio);
    label.appendChild(text);
    box.appendChild(label);
  });
  const specs = document.createElement("div");
  specs.className = "specs engine-specs";
  box.appendChild(specs);
  container.appendChild(box);

  function showSpecs(engineId) {
    const s = engineSpecs(model, engineId);
    specs.innerHTML = `
      <span>Fuel burn</span><span>${s.fuelBurnKgPerHour.toLocaleString()} kg/h</span>
      <span>Range</span><span>${s.rangeKm.toLocaleString()} km</span>
      <span>Min. runway</span><span>${s.minRunwayM.toLocaleString()} m</span>`;
  }
  showSpecs(list[0].id);
  return { showSpecs };
}
