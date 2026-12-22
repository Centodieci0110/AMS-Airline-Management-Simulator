// ---------- Spare parts: how easy it is to find parts for each aircraft ----------
// Every number and every aircraft's level below can be changed by hand.
//
// costFactor:   parts cost this many times the normal price (labour is not affected)
// checkTime:    A, C and D checks take this many times as long, because of waiting for parts
// repairWaitH:  [shortest, longest] hours a plane waits for parts before a repair can start
const PARTS_LEVELS = {
  1: { name: "Very abundant", costFactor: 0.9, checkTime: 1,    repairWaitH: [0, 2] },
  2: { name: "Abundant",      costFactor: 1,   checkTime: 1,    repairWaitH: [0, 6] },
  3: { name: "Good",          costFactor: 1.2, checkTime: 1.1,  repairWaitH: [2, 24] },
  4: { name: "Limited",       costFactor: 1.6, checkTime: 1.25, repairWaitH: [12, 72] },
  5: { name: "Scarce",        costFactor: 2.5, checkTime: 1.6,  repairWaitH: [48, 240] },
  6: { name: "Rare",          costFactor: 4,   checkTime: 2,    repairWaitH: [120, 504] },
};

// parts(level, [model ids])
// The level looks at the whole family, because sister models share most of their parts:
// how many were built, how many still fly, how long ago production ended,
// and how many retired ones have been taken apart for their parts.
const PARTS_LEVEL_OF = {};
function parts(level, ids) {
  ids.forEach(id => { PARTS_LEVEL_OF[id] = level; });
}

// ATR
parts(3, ["AT42", "AT43", "AT47", "AT44", "AT72", "AT73"]);
parts(2, ["AT45", "AT46", "AT75", "AT76"]);

// Airbus
parts(3, ["BCS1", "BCS3"]);
parts(5, ["A30B", "A30C", "A30D", "A30E", "A30G"]);
parts(4, ["A306", "A308", "A312", "A313"]);
parts(1, ["A319", "A322", "A320", "A321", "A323"]);
parts(2, ["A318"]);                                     // an A320 family plane, but with some parts of its own
parts(2, ["A19N", "A20N", "A21N", "A22N", "A23N"]);
parts(2, ["A332", "A333"]);
parts(3, ["A338", "A339"]);
parts(3, ["A342", "A343"]);                             // shares a lot with the A330
parts(4, ["A345", "A346"]);
parts(3, ["A359", "A351", "A352", "A35K", "A353"]);
parts(4, ["A388"]);

// Boeing
parts(6, ["B701", "B703", "B704", "B720"]);
parts(5, ["B705", "B706"]);
parts(4, ["B712"]);
parts(5, ["B721", "B722", "B723"]);
parts(6, ["B731"]);
parts(4, ["B732"]);
parts(3, ["B733", "B734", "B735"]);
parts(1, ["B736", "B737", "B738", "B739", "B73A"]);
parts(2, ["B37M", "B38M", "B3AM", "B39M", "B3XM"]);
parts(6, ["B741", "B74A", "B74B", "B74C"]);
parts(5, ["B742", "B74D", "B743"]);
parts(3, ["B744", "B74E", "B748"]);
parts(3, ["B752", "B753"]);
parts(3, ["B762", "B76A", "B763"]);
parts(2, ["B76B"]);
parts(4, ["B764"]);
parts(3, ["B772", "B773"]);
parts(2, ["B77A", "B77B", "B77C"]);
parts(4, ["B778", "B779"]);                             // brand new: hardly any spare parts in stock yet
parts(3, ["B788", "B789", "B78X"]);

// British Aerospace, Beechcraft
parts(4, ["B461", "B462", "B463"]);
parts(4, ["BE99"]);
parts(2, ["BE20", "B350", "B35I"]);
parts(3, ["B19C", "B19D"]);

// Bombardier
parts(3, ["CRJ1", "CR1L", "CRJ2", "CR2L"]);
parts(2, ["CRJ5", "CRJ7", "CR7E", "CR71", "CR7R", "CR72", "CR73", "CRJ9", "CR9E", "CR9L"]);
parts(3, ["CRJX", "CRXR", "CRXL"]);

// Cessna
parts(3, ["C408"]);
parts(2, ["C208", "C2GC", "C2EX"]);

// De Havilland Canada
parts(4, ["DH6A", "DH6B"]);
parts(3, ["DH6C", "DH6D"]);
parts(5, ["DH7A", "DH7B"]);
parts(3, ["DH8A", "DH8E", "DH8B", "DH8C"]);
parts(2, ["DH8D"]);

// Douglas DC-8 (the -70 series has the CFM56-2, which is easier to keep running)
parts(6, ["D810", "D820", "D830", "D840", "D850", "D861", "D862", "D863"]);
parts(5, ["D871", "D872", "D873"]);

// Embraer
parts(5, ["E110", "E111", "E112", "E113"]);
parts(4, ["E120", "E121"]);
parts(3, ["E135", "E136", "E140", "E141", "E145", "E146", "E147", "E148", "E149", "E150", "E151"]);
parts(2, ["E170", "E171", "E172", "E173", "E175", "E176", "E177", "E178"]);
parts(2, ["E190", "E191", "E192", "E195", "E196", "E197"]);
parts(3, ["E290", "E295"]);
parts(4, ["E275"]);

// Fairchild / Swearingen, Fokker, Dornier
parts(6, ["FH27"]);
parts(5, ["SW46"]);
parts(4, ["SW47", "SW43"]);
parts(5, ["F271", "F272", "F275", "F281", "F282", "F283", "F284"]);
parts(4, ["FO50", "FO70", "F100"]);
parts(4, ["D228", "D229", "D328", "D329", "J328"]);

// Lockheed
parts(6, ["L101", "L105", "L110", "L115", "L120", "L125", "L150"]);

// McDonnell Douglas
parts(5, ["D911", "D912", "D914", "D915", "D921", "D931", "D932", "D933", "D934", "D941", "D951"]);
parts(5, ["D110", "D115", "D130", "D13E", "D140", "D14D"]);
parts(4, ["MD11", "MD1E"]);
parts(4, ["MD81", "MD82", "MD83", "MD87", "MD88"]);
parts(5, ["MD90", "MD9E"]);

// Saab
parts(3, ["SF34", "SF3B", "SF3P"]);
parts(5, ["SF20"]);

// For a model that is not in the list above: a guess from how many were built
// and how many years ago production ended.
function guessPartsLevel(model) {
  const built = builtCountOf(model) || 0;
  let level = built >= 2000 ? 1 : built >= 500 ? 2 : built >= 150 ? 3 : 4;
  const years = productionYearsOf(model);
  if (years && years[1] !== null) {
    const nowYear = new Date(state.clockMs).getFullYear();
    level += Math.floor(Math.max(0, nowYear - years[1]) / 20);   // one level worse for every 20 years
  }
  return Math.min(6, level);
}

function partsLevel(model) {
  return PARTS_LEVEL_OF[model.id] || guessPartsLevel(model);
}

function partsSpec(model) {
  return PARTS_LEVELS[partsLevel(model)];
}

// "Rare" in the colour of its level, for a page
function partsBadge(model) {
  return `<span class="parts-level parts-${partsLevel(model)}">${partsSpec(model).name}</span>`;
}

// "parts cost ×4, checks take ×2 as long"
function partsEffectText(model) {
  const level = partsSpec(model);
  const effects = [level.costFactor === 1 ? "normal parts prices" : `parts cost ×${level.costFactor}`];
  if (level.checkTime !== 1) effects.push(`checks take ×${level.checkTime} as long`);
  return effects.join(", ");
}
