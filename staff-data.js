// ---------- Staff: all the numbers you can change by hand ----------
// Pay is in $ per year, before tax. How the staff system works is in staff.js, the page is in staff-ui.js.

const STAFF = {
  // ----- Flying hours -----
  // EU rules: crew may fly at most 900 hours a year. After holidays, training and sick days about 800 are left.
  crewHoursPerYear: 800,
  hoursBankPerPerson: 30,     // unused flying hours one person can save up (about two weeks' worth)
  seatsPerCabinCrew: 50,      // the law: one cabin crew member for every 50 seats
  noCabinCrewSeats: 19,       // planes with this many seats or fewer fly without cabin crew
  businessPerExtraCrew: 20,   // better service: one extra for every 20 business seats...
  firstPerExtraCrew: 8,       // ...and for every 8 first class seats
  relief1Hours: 9.5,          // flights longer than this need a third pilot (an extra first officer)...
  relief2Hours: 13,           // ...and longer than this a fourth one (an extra captain)
  assumedHoursPerDay: 4,      // a plane without a schedule is expected to fly this much, until the game has seen how much it really flies
  // A crew that ends its flight away from home gets a hotel and an allowance, $ per person. This is paid
  // when the flight was long, or when it did not start at the crew's base either.
  crewTravelPerPerson: 150,
  crewTravelFromHours: 6,

  // ----- How many people the other jobs need -----
  mechanicsPerPlane: 3,           // for a plane the size of an A320 (bigger planes need more)
  groundPerDailySeat: 0.019,      // ground staff per seat that leaves one of your bases each day (an A320 departure a day = 3.4 people)
  planesPerDispatcher: 4,
  planesPerSales: 3,
  peoplePerOffice: 60,
  peoplePerManager: 30,

  // ----- Pay and satisfaction (0 to 100) -----
  payMin: 0.6, payMax: 2,         // the pay you can choose, compared with the normal pay in that country
  satNormal: 70,                  // where satisfaction goes with normal pay and enough colleagues
  satPerUnderpay: 110,            // 10% less than normal pay = 11 points lower
  satPerOverpay: 45,              // 10% more = 4.5 points higher
  satShortage: 20,                // up to this many points lower when there are too few people (too much work)
  satNoManagers: 12,              // up to this many points lower without enough managers
  satUnpaid: 40,                  // this much lower while you can't pay (below your overdraft)
  satDays: 10,                    // satisfaction moves towards its target in about this many days
  payCutShock: 60,                // cutting pay by 10% also costs 6 points at once
  layoffShock: 40,                // letting half the people in a job go costs 20 points at once
  bonusWeeks: 1, bonusSat: 8, bonusEveryDays: 30,

  // ----- People who quit -----
  quitPerYear: 0.10,              // at normal satisfaction 10% of the people leave every year
  quitSteepness: 10,              // 10 points less satisfied = 2.7 times as many leave

  // ----- Unions -----
  disputeBelow: 30,               // satisfaction below this: the union demands more pay...
  disputeDays: 4,                 // ...and goes on strike if you have not agreed after this many days
  strikeDays: [1, 3],
  disputePauseDays: 14,           // after a strike or a deal it stays quiet this long

  // ----- Changing jobs -----
  promoteCost: 15000, promoteHours: 48,      // first officer becomes captain
  retrainCost: 20000, retrainHours: 48,      // a pilot learns another aircraft type
  transferCost: 8000, transferHours: 24,     // moving to another base

  startSatisfaction: 70,
  candidateDays: 7,               // new people apply for the top jobs this often
};

// ----- The jobs -----
// pay: normal pay per year in a country as rich as the USA.
// rich: how much the pay follows how rich a country is. 0 = the same everywhere, 1 = exactly as rich or poor as the
//       country. Pilots can work anywhere in the world, so their pay differs much less than ground staff's.
// hireCost: recruiting and training, $ per person. hireHours: how long that takes.
// market: how many people a day are easy to find, per point of airport size. More than that takes longer.
// where: "base" = at every base, "hq" = only at your head office (your home base).
const STAFF_JOBS = [
  { id: "captain",    name: "Captains",          one: "captain",          where: "base", crew: true, pilot: true,
    pay: 190000, rich: 0.17, hireCost: 25000, hireHours: 72, market: 6,
    info: "Every flight needs one, and very long flights two. A captain can only fly the aircraft type they are trained for." },
  { id: "fo",         name: "First officers",    one: "first officer",    where: "base", crew: true, pilot: true,
    pay: 105000, rich: 0.25, hireCost: 22000, hireHours: 60, market: 10,
    info: "Every flight needs one, and long flights two. You can promote them to captain." },
  { id: "cabin",      name: "Cabin crew",        one: "cabin crew member", where: "base", crew: true,
    pay: 54000,  rich: 0.58, hireCost: 2500, hireHours: 36, market: 20,
    info: "One for every 50 seats, and extra for business and first class. Happy cabin crew bring more passengers." },
  { id: "mechanic",   name: "Mechanics",         one: "mechanic",         where: "base",
    pay: 76000,  rich: 0.62, hireCost: 3000, hireHours: 36, market: 10,
    info: "Look after the aircraft based here. Too few: checks take longer, and more faults and technical delays." },
  { id: "ground",     name: "Ground staff",      one: "ground staff member", where: "base",
    pay: 44000,  rich: 0.75, hireCost: 800, hireHours: 18, market: 40,
    info: "Check-in, boarding and baggage at this base. Too few: more delays. At other airports this is part of the landing fee." },
  { id: "dispatcher", name: "Operations control", one: "dispatcher",      where: "hq",
    pay: 72000,  rich: 0.60, hireCost: 3000, hireHours: 48, market: 6,
    info: "Plan the flights and solve problems. Too few: more air traffic control delays." },
  { id: "sales",      name: "Sales and marketing", one: "salesperson",    where: "hq",
    pay: 75000,  rich: 0.65, hireCost: 1500, hireHours: 24, market: 15,
    info: "Too few: up to 8% fewer passengers. Half as many extra: 2% more." },
  { id: "office",     name: "Office staff",      one: "office worker",    where: "hq",
    pay: 68000,  rich: 0.68, hireCost: 1500, hireHours: 24, market: 20,
    info: "Recruitment, finance and IT. Too few: hiring new people takes up to twice as long." },
  { id: "manager",    name: "Managers",          one: "manager",          where: "hq",
    pay: 125000, rich: 0.50, hireCost: 8000, hireHours: 36, market: 6,
    info: "Lead the teams at all your bases. Too few: everybody gets less satisfied." },
];

// Pilots of bigger aircraft earn more
const PILOT_PAY_BY_CATEGORY = { "Turboprop": 0.65, "Regional jet": 0.75, "Narrowbody": 1, "Widebody": 1.3 };

// ----- The top managers: one person each -----
// Every skill star (1 to 5) is worth "perStar".
const STAFF_EXECS = [
  { id: "ops",   title: "Operations Director", pay: 260000, perStar: 0.03,  effect: p => `${p}% fewer ground and air traffic control delays` },
  { id: "pilot", title: "Chief Pilot",         pay: 250000, perStar: 0.01,  effect: p => `Crews can fly ${p}% more hours` },
  { id: "tech",  title: "Technical Director",  pay: 220000, perStar: 0.03,  effect: p => `${p}% fewer technical faults` },
  { id: "sales", title: "Commercial Director", pay: 260000, perStar: 0.006, effect: p => `${p}% more passengers` },
  { id: "hr",    title: "HR Director",         pay: 180000, perStar: 0.05,  effect: p => `Hiring is ${p}% quicker and everybody is a bit more satisfied` },
  { id: "cfo",   title: "Finance Director",    pay: 240000, perStar: 0.01,  effect: p => `${p}% lower landing fees` },
];

// ----- How rich each country is: income per person in $ per year -----
// World Bank numbers (GNI per capita, Atlas method, the newest year there is). Small islands that are not in that
// list have an estimate. This decides the normal pay, together with "rich" above.
const COUNTRY_INCOME = {
  // Europe
  AD: 53230, AL: 12060, AT: 60360, BA: 9940, BE: 59500, BG: 17780, BY: 9160, CH: 110330, CY: 36110, CZ: 32960,
  DE: 60200, DK: 77190, EE: 32310, ES: 37120, FI: 55250, FO: 73120, FR: 48630, GB: 54550, GG: 54000, GI: 54000,
  GR: 25360, HR: 25360, HU: 23850, IE: 87360, IM: 87030, IS: 89220, IT: 42080, JE: 55000, LT: 30500, LU: 95720,
  LV: 24980, MD: 8050, ME: 14150, MK: 9490, MT: 41440, NL: 68530, NO: 97310, PL: 25520, PT: 29930, RO: 20190,
  RS: 13480, RU: 15960, SE: 63010, SI: 35520, SK: 26410, UA: 5510, XK: 7760,
  // Asia and the Middle East
  AE: 51550, AF: 390, AM: 9020, AZ: 7360, BD: 2840, BH: 28790, BN: 34790, BT: 4310, CN: 14230, GE: 8990, HK: 62500,
  ID: 5120, IL: 56180, IN: 2760, IQ: 5690, IR: 4650, JO: 5260, JP: 38340, KG: 2800, KH: 2750, KP: 650, KR: 37880,
  KW: 41110, KZ: 13740, LA: 2150, LB: 3560, LK: 4670, MM: 1320, MN: 6210, MO: 69920, MV: 12950, MY: 12380, NP: 1570,
  OM: 19520, PH: 4850, PK: 1500, PS: 3250, QA: 74330, SA: 36070, SG: 81760, SY: 830, TH: 7690, TJ: 2080, TL: 1510,
  TM: 6340, TR: 16300, TW: 39730, UZ: 3670, VN: 4970, XP: 14230, YE: 470,
  // Africa
  AO: 2860, BF: 980, BI: 240, BJ: 1600, BW: 7390, CD: 720, CF: 560, CG: 2280, CI: 2780, CM: 1860, CV: 5590, DJ: 3960,
  DZ: 5850, EG: 3260, EH: 4360, ER: 960, ET: 1110, GA: 8090, GH: 2630, GM: 930, GN: 1730, GQ: 5890, GW: 1090, KE: 2200,
  KM: 1950, LR: 830, LS: 1280, LY: 7250, MA: 4360, MG: 560, ML: 1120, MR: 2210, MU: 14040, MW: 600, MZ: 570, NA: 4340,
  NE: 750, NG: 1360, RE: 28000, RW: 1150, SC: 19200, SD: 900, SH: 10000, SL: 830, SN: 1780, SO: 640, SS: 350, ST: 3800,
  SZ: 3730, TD: 970, TG: 1350, TN: 4300, TZ: 1270, UG: 1120, YT: 12000, ZA: 6270, ZM: 1200, ZW: 2660,
  // North and Central America, Caribbean
  AG: 23790, AI: 25000, AW: 35200, BB: 27080, BL: 40000, BM: 139370, BQ: 28000, BS: 37020, BZ: 7530, CA: 56420,
  CR: 17930, CU: 9010, CW: 22570, DM: 10690, DO: 10620, GD: 11660, GL: 34800, GP: 27000, GT: 6360, HN: 3270, HT: 2010,
  JM: 7790, KN: 24530, KY: 81920, LC: 13410, MF: 25000, MQ: 29000, MS: 13000, MX: 13730, NI: 2850, PA: 19140,
  PM: 35000, PR: 27320, SV: 5410, SX: 38950, TC: 36760, TT: 18550, US: 88810, VC: 12000, VG: 40000, VI: 42000,
  // South America
  AR: 14650, BO: 4420, BR: 10550, CL: 16960, CO: 7900, EC: 6890, FK: 60000, GF: 20000, GY: 28470, PE: 8430, PY: 6750,
  SR: 6140, UY: 24020, VE: 3860,
  // Oceania
  UM: 88810, AS: 15000, AU: 64120, CC: 64120, CK: 20000, CX: 64120, FJ: 6230, FM: 4760, GU: 38000, KI: 3930, MH: 9710, MP: 22000,
  NC: 30070, NF: 50000, NR: 20690, NU: 15000, NZ: 46630, PF: 24100, PG: 2890, PW: 19890, SB: 2020, TO: 6840, TV: 8770,
  VU: 4410, WF: 15000, WS: 5640,
};
const COUNTRY_INCOME_DEFAULT = 10000;

// Countries where a job is paid clearly more or less than the rule above gives (1.5 = 50% more).
// US airline pilots earn far more than pilots anywhere else ($258,000 on average in 2023).
const COUNTRY_PAY = {
  US: { captain: 1.65, fo: 1.6, cabin: 1.3, mechanic: 1.25, ground: 1.15 },
  CA: { captain: 1.15, fo: 1.1 },
  CN: { captain: 1.25 },
};

// What the employer pays on top of the wage (pension, health insurance and so on), as a share of the wage.
// Rounded numbers, so change them if you know better. Countries that are not here use the default.
const EMPLOYER_COST_DEFAULT = 0.15;
const EMPLOYER_COST = {
  NO: 0.14, SE: 0.31, DK: 0.03, FI: 0.20, IS: 0.18, GB: 0.15, IE: 0.11, DE: 0.21, FR: 0.42, ES: 0.31, PT: 0.24, IT: 0.30,
  NL: 0.19, BE: 0.27, AT: 0.21, CH: 0.08, PL: 0.20, CZ: 0.34, SK: 0.35, HU: 0.13, RO: 0.03, BG: 0.19, GR: 0.22, EE: 0.34,
  LV: 0.24, LT: 0.02, TR: 0.20, RU: 0.30, UA: 0.22, US: 0.09, CA: 0.08, MX: 0.28, BR: 0.36, AR: 0.27, CL: 0.05, CO: 0.28,
  CN: 0.27, JP: 0.16, KR: 0.11, IN: 0.13, SG: 0.17, HK: 0.05, TW: 0.15, MY: 0.14, TH: 0.05, AU: 0.17, NZ: 0.04, ZA: 0.02,
  AE: 0.02, QA: 0.02, KW: 0.03, BH: 0.05, SA: 0.04, OM: 0.05,
};

// Months of pay a person gets when you let them go. Not in the list = the default. Rounded, easy to change.
const SEVERANCE_MONTHS_DEFAULT = 1.5;
const SEVERANCE_MONTHS = {
  US: 0.5, CA: 1, GB: 1.5, IE: 1.5, CH: 2, NO: 3, SE: 3, DK: 3, FI: 2.5, IS: 3, DE: 3, FR: 3, ES: 3, PT: 2.5, IT: 3, NL: 3,
  BE: 4, AT: 2.5, GR: 3, PL: 2, CZ: 3, SG: 1, HK: 1, AE: 1, QA: 1, AU: 2, NZ: 1, BR: 3, ID: 4, TR: 3,
};

// ----- Type ratings: which aircraft a pilot can fly with the same training -----
// The first line that fits the aircraft's name is used. An aircraft that fits none needs its own pilots.
const TYPE_FAMILIES = [
  [/^ATR /, "ATR 42/72"],
  [/A220/, "A220"],
  [/A300 B/, "A300"],
  [/A300-600|A310/, "A300-600/A310"],
  [/A318|A319|A320|A321/, "A320 family"],
  [/A330/, "A330"], [/A340/, "A340"], [/A350/, "A350"], [/A380/, "A380"],
  [/Boeing 7(07|20)/, "707/720"], [/Boeing 717/, "717"], [/Boeing 727/, "727"],
  [/Boeing 737-[12]00/, "737-100/200"], [/Boeing 737/, "737"],
  [/Boeing 747-(400|8)/, "747-400/-8"], [/Boeing 747/, "747 Classic"],
  [/Boeing 7[56]7/, "757/767"], [/Boeing 777/, "777"], [/Boeing 787/, "787"],
  [/BAe 146/, "BAe 146"],
  [/King Air|Model B200/, "King Air"], [/Model 99/, "Beech 99"], [/Beechcraft 1900/, "Beech 1900"],
  [/CRJ/, "CRJ"], [/Cessna 408/, "Cessna 408"], [/Cessna 208/, "Cessna 208"],
  [/DHC 6/, "Twin Otter"], [/DHC 7/, "Dash 7"], [/Dash 8/, "Dash 8"],
  [/DC-8/, "DC-8"], [/^DC10/, "DC-10"], [/^MD-11/, "MD-11"], [/^DC9|^MD-[89]/, "DC-9/MD-80/MD-90"],
  [/EMB 110/, "EMB 110"], [/EMB 120/, "EMB 120"], [/ERJ1/, "ERJ 135/145"], [/Embraer E1/, "E-Jets"],
  [/FH227|F27/, "F27"], [/F28/, "F28"], [/Fokker F50/, "Fokker 50"], [/Fokker F(70|100)/, "Fokker 70/100"],
  [/Metro/, "Metroliner"], [/Dornier 228/, "Dornier 228"], [/328JET/, "Dornier 328JET"], [/Dornier 328/, "Dornier 328"],
  [/L1011/, "L-1011"], [/Saab 340/, "Saab 340"], [/Saab 2000/, "Saab 2000"],
];

// Made-up people for the top jobs
const STAFF_FIRST_NAMES = ["Ingrid", "Lars", "Maya", "Tomas", "Elena", "Omar", "Priya", "Jonas", "Sofia", "Kenji", "Amara", "Piotr",
  "Lucia", "Henrik", "Nadia", "Mateo", "Astrid", "Samir", "Clara", "Viktor", "Aisha", "Marek", "Freya", "Diego", "Hana", "Oskar",
  "Leila", "Andrei", "Marta", "Emil", "Yuki", "Rafael", "Signe", "Tariq", "Julia", "Nils", "Zara", "Pavel", "Camille", "Ravi"];
const STAFF_LAST_NAMES = ["Berg", "Novak", "Silva", "Haddad", "Lindqvist", "Tanaka", "Okafor", "Kowalski", "Moreau", "Sharma", "Jansen",
  "Ferrari", "Kaya", "Nilsen", "Santos", "Petrov", "Weber", "Costa", "Ozols", "Kim", "Dahl", "Rossi", "Mensah", "Horvat", "Larsen",
  "Ruiz", "Kazlauskas", "Ito", "Farah", "Virtanen", "Dubois", "Popescu", "Hansen", "Chen", "Mendez", "Vogel", "Rahman", "Strand",
  "Murphy", "Saar"];
