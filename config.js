// ---------- Developer mode ----------
// Accounts that get the dev bar on the live site too (for testing on any device).
// Put your own Firebase user id (UID) here. Find it in the Firebase console:
// Authentication -> Users -> the "User UID" column next to your Google account.
// Example: const DEV_UIDS = ["AbC123xYz..."];
const DEV_UIDS = [
  "jI8mIyINnnQrlJpxlamje6O2h7p2",   // Meow :3 (owner)
  "JY7mKq3D63Q4gC6UowC3LAwlfbV2",   // Meow :3 in the test game (its own Firebase project, so another UID)
];

// true when the game runs on your own computer (Live Server). After login it also
// turns true for the accounts in DEV_UIDS (see startGame in main.js).
// Dev tools (dev.js) and the game speed buttons only work when this is true.
let DEV_MODE = ["localhost", "127.0.0.1"].includes(location.hostname);

// ---------- Settings: change these to tune the game ----------
const CONFIG = {
  tickMs: 1000,              // one game tick every 1000 ms (1 second)
  turnaroundMinutes: 40,     // time on the ground after landing
  startMoney: 15000000,

  // ---------- Schedules ----------
  minTurnaroundMinutes: 40,        // a scheduled turnaround can never be shorter than this
  scheduleTurnaroundMinutes: 45,   // the turnaround a new scheduled flight starts with
  scheduleCancelHours: 4,          // a plane this many hours behind its timetable cancels the flights it missed

  // ---------- Cabin refit (changing the seating of a plane you own) ----------
  refitCostFraction: 0.05,   // changing the whole cabin costs this share of the model's price (less if less is changed)
  refitDowntimeHours: 96,    // out of service this long when the whole cabin is changed
  refitMinHours: 12,         // but never less than this

  // ---------- Pop-up messages ----------
  toastHoldMs: 2000,           // a pop-up stays fully visible this long
  toastFadeMs: 3000,           // then fades out over this long (total = hold + fade)
  toastWidthPx: 318,           // fixed width of a pop-up (25% narrower than the dev bar)
  resetConfirmMs: 4000,        // the "Are you sure?" on the Reset button goes back after this long

  deliveryAirportId: "ENGM",       // new planes are delivered to this airport (ENGM = Oslo)
  fuelBasePricePerKg: 1.5,        // normal fuel price, $ per kg (the market moves around it)
  fuelPriceUpdateMinutes: 1440,   // the price changes once every 1440 game minutes (24 hours)
  fuelChangeMinPct: 0.5,          // each change is at least this many percent
  fuelChangeMaxPct: 3,            // and at most this many percent
  fuelDensityKgPerLiter: 0.8,     // 1 liter of jet fuel weighs about 0.8 kg
  landingFeePerAirportSize: 300,   // $ per airport size point (sizes are 1 to 5)
  landingFeePerSeat: 6,            // $ per seat on the plane
  maxDemandPerDay: 3000,    // passengers per day each way between two size-10 airports
  demandSteepness: 2.6,     // higher = smaller airports get much less demand
  demandVariation: 0.25,    // each route gets up to this much more or less demand than its airport sizes give (0.25 = ±25%)
  classShareVariation: 0.3, // each route's split over the cabin classes differs by up to this much (0.3 = ±30% of each share)
  resaleFraction: 0.85,      // a plane sells for this share of its purchase price

  // ---------- Aircraft market ----------
  usedListingsPerModel: 3,        // about this many used planes for sale per model at any time
  usedListingDays: [7, 14],       // a listing stays for sale this many days (random), then disappears
  usedPriceFloor: 0.15,           // a plane at the end of its cycle life is worth this share of the "young used" price
  deliveryHours: {                // random delivery time, in hours
    used:        [8, 36],
    new:         [24, 72],
    uncertified: [168, 336],      // in hours
  },

  // ---------- Leasing (rent a plane, it stays the leasing company's) ----------
  // Rent per month = lease rate factor x the plane's value. Real lessors charged
  // about 0.75-0.85% a month for new planes in 2026, and more for older ones.
  lease: {
    rateNew: 0.008,             // lease rate factor (share of value per month) for a new plane
    rateOld: 0.013,             // ... rising to this for a plane oldAgeYears or older
    oldAgeYears: 25,
    shortTermExtra: 0.25,       // a 2-month lease costs 25% more per month; no extra from 3 years up
    // The security deposit (months of rent, paid back when the plane is returned)
    // depends on your credit rating: see creditRatings below. Used planes: 1 month more.
    minMonths: 2,               // shortest lease
    maxMonths: 144,             // longest lease (12 years)
    maxPlaneAgeAtEnd: 30,       // a used plane's lease should end before the plane is this old...
    oldPlaneMonths: 12,         // ...but a lease up to this many months is always possible
    earlyReturnMonths: 3,       // returning early costs this many months of rent (never more than the rent left)
    returnWearLimit: 40,        // at return, wear above this is charged...
    returnFixPerWearPoint: 0.002,   // ...at this share of the plane's value per wear point
  },

  // ---------- Loans (the bank pays for the plane, you own it and pay it back) ----------
  loan: {
    // Interest and down payment for a BBB airline. Your credit rating changes them (creditRatings below).
    downNew: 0.15,              // down payment for a new plane
    downUsed: 0.20,             // down payment for a used plane...
    downPerYearOver10: 0.01,    // ...plus 1% for every year it is older than 10
    rateNew: 0.065,             // interest per year, new plane
    rateUsed: 0.075,            // interest per year, used plane
    minMonths: 12,              // shortest loan
    maxMonths: 144,             // longest loan (12 years)
    maxPlaneAgeAtEnd: 30,       // a used plane's loan must end before the plane is this old
    earlyPayoffFee: 0.01,       // paying off early costs 1% of what is left
  },
  // ---------- Credit rating (credit.js) ----------
  // Your airline gets a score from 0 to 100, worked out again once a day, and a
  // credit rating from 1 to 10 (10 is the best). Better ratings get cheaper loans,
  // smaller down payments and deposits, can borrow more, and get a bigger overdraft
  // and credit line from the bank.
  // minScore: the lowest score for this rating.
  // rateExtra: added to the interest (0.01 = 1 percentage point more a year), for loans, overdraft and credit line.
  // downExtra: added to the down payment share. depositMonths: lease deposit (used planes +1).
  // borrowFactor: total loans can be this many times your net worth. 0 = no new loans or leases.
  // overdraft: how far below zero forced payments may take your balance before a payment counts as missed,
  //            as a share of your net worth. creditLine: how much cash the bank lends you on demand, same way.
  creditRatings: [
    { rating: 10, minScore: 90, rateExtra: -0.015, downExtra: -0.05, depositMonths: 1,   borrowFactor: 5,   overdraft: 0.05,  creditLine: 0.25 },
    { rating: 9,  minScore: 82, rateExtra: -0.010, downExtra: -0.04, depositMonths: 1,   borrowFactor: 4.5, overdraft: 0.04,  creditLine: 0.20 },
    { rating: 8,  minScore: 74, rateExtra: -0.005, downExtra: -0.02, depositMonths: 1.5, borrowFactor: 4,   overdraft: 0.035, creditLine: 0.15 },
    { rating: 7,  minScore: 65, rateExtra: 0,      downExtra: 0,     depositMonths: 2,   borrowFactor: 3.5, overdraft: 0.03,  creditLine: 0.12 },
    { rating: 6,  minScore: 55, rateExtra: 0.010,  downExtra: 0.03,  depositMonths: 2.5, borrowFactor: 3,   overdraft: 0.02,  creditLine: 0.08 },
    { rating: 5,  minScore: 45, rateExtra: 0.020,  downExtra: 0.06,  depositMonths: 3,   borrowFactor: 2.5, overdraft: 0.015, creditLine: 0.05 },
    { rating: 4,  minScore: 35, rateExtra: 0.035,  downExtra: 0.10,  depositMonths: 4,   borrowFactor: 2,   overdraft: 0.01,  creditLine: 0.02 },
    { rating: 3,  minScore: 25, rateExtra: 0.050,  downExtra: 0.15,  depositMonths: 5,   borrowFactor: 1,   overdraft: 0.005, creditLine: 0 },
    { rating: 2,  minScore: 15, rateExtra: 0.065,  downExtra: 0.20,  depositMonths: 6,   borrowFactor: 0.5, overdraft: 0,     creditLine: 0 },
    { rating: 1,  minScore: 0,  rateExtra: 0.080,  downExtra: 0.25,  depositMonths: 6,   borrowFactor: 0,   overdraft: 0,     creditLine: 0 },
  ],
  credit: {
    // The score is made of five parts. These are the most points each part can give (total 100).
    maxPayments: 30,        // paying on time (a new airline with no history starts at half)
    maxDebt: 20,            // how much debt you have compared to what you own (leases count as debt)
    maxProfit: 20,          // operating profit over the last 30 days, as a share of revenue
    maxCash: 15,            // how many months of lease, loan, hub and wage payments your cash covers
    maxHistory: 15,         // how long the airline has existed and how many flights it has flown
    paymentsForFullHistory: 100,   // on-time payments needed before a clean record gives all its points
    missedPaymentPoints: 10,       // a missed payment takes this many points off...
    repossessionPoints: 20,        // ...and a repossession this many
    penaltyHalfLifeDays: 180,      // a penalty counts half as much after this many days
    fullHistoryDays: 365,          // airline age that gives all its age points
    fullHistoryFlights: 2000,      // flights flown that give all their flight points
    goodDebtRatio: 0.4,            // debt (loans + lease rent still owed) up to 40% of what you own gives all debt points
    badDebtRatio: 1.1,             // ...and 110% or more gives none
    goodMarginPct: 15,             // a 30-day operating margin this high gives all profit points
    badMarginPct: -20,             // ...and this low gives none
    goodCashMonths: 6,             // cash that covers this many months of payments gives all cash points
  },

  // ---------- Bank: overdraft and credit line (bank.js) ----------
  bank: {
    overdraftRate: 0.12,        // interest per year on a negative balance (plus your rating's rateExtra)
    creditLineRate: 0.08,       // interest per year on what you have drawn from the credit line (plus rateExtra)
    creditLineMin: 100000,      // the smallest amount you can draw or repay at once
    reviewDays: 30,             // the bank lowers your limits only at a review this often (higher limits apply at once)
    excessRepayDays: 30,        // if your limit drops below what you owe, the extra is taken back over this many days
  },
  // ---------- Fuel hedging (hedging.js) ----------
  hedging: {
    maxShare: 0.8,              // at most 80% of your fuel can be hedged at once (airlines rarely go higher)
    months: [1, 3, 6, 12],      // lengths you can choose
    bankMargin: 0.01,           // the bank adds 1% to the expected price
    revertPerDay: 0.00875,      // how fast the market is expected to drift back toward the normal price (matches fuelPriceMove)
  },
  saleLeaseback: {
    priceShare: 0.95,           // a leasing company pays this share of the plane's market value
  },

  paymentGraceDays: 14,        // a plane is repossessed if its payment has been unpaid (balance below zero) this long
  repossessionLoss: 0.10,       // a repossessed financed plane is sold for this much less than its value

  // ---------- Maintenance ----------
  wearPerFlightHour: 0.01,   // wear points (0 to 100) per flight hour
  wearPerCycle: 0.02,        // wear points per flight (one pressurization cycle)
  failurePerFlight: 0.003,   // chance of a technical fault after a flight, for an average plane in good shape
  checkTolerance: 0.1,       // a check may be 10% overdue before the plane is grounded
  overdueFailureFactor: 3,   // faults are this many times more likely while a check is overdue
  ageCostFactor: 1,          // at the end of its pressurization life a plane needs this much extra (1 = twice as much)
};

// Demand on a route is split over these cabin classes (the shares add up to 1).
// seatSpace: how much cabin space one seat takes, in economy seats.
// priceFactor: the ticket price compared with the economy price.
const DEMAND_CLASSES = [
  { id: "economy",  name: "Economy",         share: 0.60, seatSpace: 1,   priceFactor: 1   },
  { id: "premium",  name: "Premium economy", share: 0.25, seatSpace: 1.5, priceFactor: 1.6 },
  { id: "business", name: "Business",        share: 0.10, seatSpace: 2.5, priceFactor: 3   },
  { id: "first",    name: "First",           share: 0.05, seatSpace: 4,   priceFactor: 5   },
];

// ---------- Demand (demand.js) ----------
// Demand per day = airport sizes x route character x distance x air travel growth x season
//                  x day of week x how well known you are x ticket price x price mood
//                  x your bases/hubs x reputation, and on top of that connecting passengers.
// Each factor is a number around 1 (1.2 = 20% more passengers, 0.8 = 20% fewer).
// Every number below can be changed by hand.
const DEMAND_SETTINGS = {
  // ----- Distance -----
  // Short routes lose travellers to cars, buses and trains; very long routes have fewer travellers
  shortKm: 300,           // below this the demand starts to drop...
  shortestKm: 100,        // ...down to shortestFactor at this distance and below
  shortestFactor: 0.3,
  longKm: 6000,           // above this the demand slowly drops...
  longestKm: 15000,       // ...down to longestFactor at this distance
  longestFactor: 0.6,

  // How the distance changes the cabin class split: [km, times the normal share], straight lines in between.
  // Almost nobody buys first class on a short flight; long flights sell more premium seats.
  classByDistance: {
    economy:  [[0, 1]],
    premium:  [[500, 0.6], [2500, 1], [8000, 1.2]],
    business: [[500, 0.6], [3000, 1], [8000, 1.3]],
    first:    [[1500, 0], [4000, 0.6], [8000, 1.4]],
  },

  // ----- Air travel growth -----
  growthPerYear: 0.03,     // +3% passengers every year...
  growthFromYear: 2027,    // ...counted from 1 January of this year

  // ----- Ticket price -----
  // Right away: demand x (normal price / your price) ^ this number. Higher = reacts more to price.
  priceElasticity: { economy: 1.3, premium: 1.0, business: 0.7, first: 0.5 },
  // Over time: the "price mood" follows your price averaged over about this many days...
  priceMoodDays: 14,
  // ...and changes demand by this much per 100% above or below the normal price (economy; other classes care less)
  priceMoodStrength: 1,
  priceMoodLimit: 0.3,     // at most 30% fewer or 30% more passengers

  // ----- How well known your airline is (awareness, per airport, 0 to 1) -----
  awarenessFloor: 0.4,          // an unknown airline still gets 40% of the full demand
  awarenessGain: 0.035,         // how much one flight with 180 seats teaches people at a size 3 airport
  awarenessFadePerDay: 0.01,    // 1% of it is forgotten every day (flying keeps it up)
  brandHalfPassengers: 1000000, // after this many passengers carried your airline is half "famous"...
  brandShare: 0.5,              // ...which makes you known at this share of the way at every airport
  oldSaveAwareness: 0.8,        // saves from before awareness existed start at this level where they fly

  // ----- Season (northern hemisphere, the south is turned around) -----
  // January ... December
  seasonByMonth: [0.88, 0.90, 0.97, 1.00, 1.03, 1.10, 1.15, 1.13, 1.03, 1.00, 0.92, 1.00],
  tropicsSeason: 0.5,      // near the equator (within 15°) the seasons count only this much
  christmasBoost: 0.15,    // 20 December to 4 January
  easterBoost: 0.10,       // Thursday before to Monday after Easter
  // Holiday places (LEISURE_AIRPORTS below, or "leisure": 0.5 in the airport files) get busier in
  // summer and quieter in winter; negative numbers for winter places. 1 = up to 60% swing.
  leisureSwing: 0.6,

  // ----- Day of week, Sunday first (like JavaScript) -----
  weekday: {
    leisure:  [1.12, 0.98, 0.90, 0.93, 1.02, 1.15, 0.90],   // economy and premium economy
    business: [0.85, 1.18, 1.05, 1.05, 1.12, 1.15, 0.60],   // business and first
  },

  // ----- Time of day: when passengers turn up at the airport, local time, 00:00 to 23:00 -----
  hourly: {
    shortLeisure:  [0.15, 0.08, 0.05, 0.05, 0.10, 0.40, 1.10, 1.50, 1.50, 1.35, 1.25, 1.20,
                    1.15, 1.15, 1.20, 1.30, 1.45, 1.55, 1.50, 1.35, 1.15, 0.90, 0.60, 0.30],
    shortBusiness: [0.05, 0.02, 0.02, 0.02, 0.05, 0.40, 1.80, 2.40, 2.00, 1.40, 1.00, 0.80,
                    0.70, 0.70, 0.80, 1.10, 1.60, 2.10, 2.00, 1.50, 1.00, 0.60, 0.30, 0.10],
    long:          [0.60, 0.45, 0.30, 0.25, 0.30, 0.50, 0.80, 1.00, 1.10, 1.10, 1.10, 1.10,
                    1.10, 1.10, 1.10, 1.15, 1.20, 1.30, 1.40, 1.50, 1.50, 1.40, 1.20, 0.90],
  },
  longHaulFromKm: 2500,    // from here the long haul pattern starts to mix in...
  longHaulFullKm: 5000,    // ...and from here it is used alone
  // Waiting passengers don't wait forever: half of them give up after this many hours
  giveUpHoursShort: 8,
  giveUpHoursLong: 16,

  // ----- Connecting passengers through your hubs -----
  connectionShare: 0.4,    // people prefer nonstop: a connection gets at most 40% of the demand a nonstop would...
  connectionNonstopPax: 100,  // ...less between big airports, where other airlines fly nonstop: with this many
                              // passengers per day between the two airports (from their sizes) it is halved
  fullDetour: 1.1,         // flying via the hub up to 1.1 x the direct distance is fine...
  maxDetour: 1.4,          // ...at 1.4 x or more nobody wants it
  throughFareDiscount: 0.15,   // a connecting ticket costs 15% less than two separate tickets
  minConnectMinutes: { domestic: 45, international: 60, longHaul: 90 },
  maxConnectHours: 6,      // connecting passengers give up after waiting this long at the hub
  minConnectingPerDay: 1,  // connecting trips with fewer passengers per day than this are left out...
  maxConnectingTrips: 2000,   // ...and only this many of the biggest ones count (keeps big networks fast)
};

// How much of a holiday place each airport is (demand.js). Positive = busy in the local summer,
// negative = busy in the local winter (ski places, and "winter sun" places like the Canary Islands
// or the Caribbean). 1 = up to 60% more passengers in high season and 60% fewer in low season.
// A "leisure" value in the airport files wins over this list. Add or change airports as you like.
const LEISURE_AIRPORTS = {
  LEPA: 1.0, LEIB: 1.0, LEMH: 1.0, LEAL: 0.6, LEMG: 0.5, LERS: 0.6, LEGE: 0.7, LGIR: 1.0,
  LGRP: 1.0, LGKO: 1.0, LGSR: 1.0, LGMK: 1.0, LGKR: 1.0, LGZA: 1.0, LGSA: 0.9, LGKF: 1.0,
  LGSK: 1.0, LGTS: 0.3, LTAI: 0.9, LTFE: 1.0, LTBS: 1.0, LTFG: 1.0, LCPH: 0.6, LCLK: 0.4,
  LMML: 0.5, LPFR: 0.8, LDDU: 1.0, LDSP: 1.0, LDZD: 1.0, LDPL: 1.0, LYTV: 1.0, LIEO: 1.0,
  LIEE: 0.6, LICC: 0.4, LICJ: 0.4, LIBR: 0.6, LFKJ: 0.9, LFKB: 0.9, LFMN: 0.4, LFTH: 0.5,
  LWOH: 1.0, LATI: 0.5, LBBG: 1.0, LBWN: 1.0, DTTJ: 0.7, DTMB: 0.7, BIKF: 0.3, GCTS: -0.4,
  GCXO: -0.3, GCLP: -0.4, GCRR: -0.3, GCFV: -0.3, GCHI: -0.3, HEGN: -0.3, HESH: -0.3, GMMX: -0.2,
  MMUN: -0.4, MMSD: -0.4, MMPR: -0.4, KEYW: -0.4, TNCA: -0.3, TNCC: -0.3, MYNN: -0.3, MYEF: -0.3,
  TJSJ: -0.2, MDPC: -0.4, MDPP: -0.3, TBPB: -0.4, TFFR: -0.3, TFFF: -0.3, TAPA: -0.4, MKJS: -0.4,
  MWCR: -0.4, TXKF: -0.3, VRMM: -0.4, VTSP: -0.5, VTSM: -0.4, LOWI: -0.6, LOWS: -0.3, LFLB: -0.8,
  LFLS: -0.3, EFRO: -0.7, EFKT: -0.9, EFIV: -0.7, ESNQ: -0.4, ENTC: -0.2, KEGE: -0.9, KASE: -0.8,
  KHDN: -0.8, KJAC: -0.5, KSUN: -0.6, NZQN: -0.4, WADD: -0.3, NFFN: -0.2, NTAA: -0.2,
};

// The normal economy ticket price for a distance: [km, $] points, straight lines in between.
// About what an average one-way economy ticket costs: short flights cost more per km than long ones.
const FARE_CURVE = [
  [0, 45], [300, 85], [800, 120], [1500, 160], [3000, 250], [6000, 420], [10000, 620], [16000, 900],
];

// ---------- Delays (delays.js) ----------
// Each departure can be held at the gate. Every cause is rolled separately; the longest one counts.
const DELAY_SETTINGS = {
  groundChance: 0.10,          // ground handling, boarding, baggage: 10% of departures...
  groundMeanMin: 12,           // ...about 12 minutes on average
  atcChancePerSize: 0.012,     // air traffic control: more at big airports (size 10 = 12%)
  atcMeanMin: 18,
  weatherChance: 0.03,         // weather, anywhere
  winterWeatherChance: 0.10,   // extra in winter, far from the equator (snow, de-icing)
  weatherMeanMin: 30,
  technicalChance: 0.02,       // technical problems: more for planes that need much maintenance and worn planes
  technicalMeanMin: 60,
  maxDelayMin: 300,
  onTimeMinutes: 15,           // landing up to 15 minutes late still counts as on time (as airlines count it)
  keepDays: 90,                // on-time numbers are kept this many days
  // Passengers on a flight that lands 3 hours late or more get compensation (like the EU rules):
  // [up to this many km, $ per passenger]
  compensation: { minDelayMin: 180, bands: [[1500, 270], [3500, 430], [Infinity, 650]] },
};

// Used for any maintenance value you have not filled in for a model.
// hours / flights = check interval, downtime = hours out of service. The prices are in MAINTENANCE_COSTS below.
const MAINTENANCE_DEFAULTS = {
  "Turboprop": {
    cycleLimit: 70000,
    a: { hours: 500,   flights: 600,   downtime: 8 },
    c: { hours: 5000,  flights: 6000,  downtime: 168 },
    d: { hours: 20000, flights: 24000, downtime: 720 },
  },
  "Regional jet": {
    cycleLimit: 60000,
    a: { hours: 600,   flights: 450,   downtime: 8 },
    c: { hours: 6000,  flights: 4500,  downtime: 168 },
    d: { hours: 24000, flights: 18000, downtime: 720 },
  },
  "Narrowbody": {
    cycleLimit: 60000,
    a: { hours: 750,   flights: 500,   downtime: 10 },
    c: { hours: 7500,  flights: 5000,  downtime: 168 },
    d: { hours: 30000, flights: 20000, downtime: 720 },
  },
  "Widebody": {
    cycleLimit: 40000,
    a: { hours: 800,   flights: 200,   downtime: 16 },
    c: { hours: 8000,  flights: 2000,  downtime: 336 },
    d: { hours: 36000, flights: 9000,  downtime: 1080 },
  },
};

// What maintenance costs, in dollars, for a plane the size of an A320. Bigger planes cost more,
// smaller ones less (by wingspan x length, from aircraft-sizes.js), whatever the plane is worth.
// Based on published costs for the ATR 72, A320, A330, 737-800, 777 and 747, raised to today's prices.
// partsShare: how much of the bill is parts. The rest is labour. Only the parts get
// more expensive when they are hard to find (see parts.js).
// To set your own price for one model, add aCheckCost, cCheckCost or dCheckCost to its line in PLANE_MODELS.
const MAINTENANCE_COSTS = {
  sizeExponent: 0.9,    // 1 = twice the size costs twice as much, lower = big planes are relatively cheaper
  a: { cost: 25000,   partsShare: 0.4 },
  c: { cost: 250000,  partsShare: 0.3 },
  d: { cost: 2200000, partsShare: 0.4 },
  repairPartsShare: 0.7,
};

// The kinds of unscheduled repair. chance = how often, cost = dollars for a plane the size of an A320,
// partsWait = share of the waiting time for parts (small parts are usually in stock).
const REPAIR_KINDS = [
  { name: "minor",    chance: 0.75, cost: 8000,   downtimeHours: 2,  partsWait: 0.2 },
  { name: "moderate", chance: 0.20, cost: 75000,  downtimeHours: 12, partsWait: 0.6 },
  { name: "major",    chance: 0.05, cost: 600000, downtimeHours: 72, partsWait: 1 },
];

// Planes you can buy in the shop
const PLANE_MODELS = [
  { id: "AT42", name: "ATR 42-200",       manufacturer: "ATR",     category: "Turboprop",    seats: 48,  speedKmh: 495, price: 30000,  rangeKm: 890,  minRunwayM: 1040, fuelBurnKgPerHour:  560,  built: 2   },
  { id: "AT43", name: "ATR 42-300",       manufacturer: "ATR",     category: "Turboprop",    seats: 48,  speedKmh: 495, price: 30000,  rangeKm: 870,  minRunwayM: 1090, fuelBurnKgPerHour:  570,  built: 215 },
  { id: "AT47", name: "ATR 42-320",       manufacturer: "ATR",     category: "Turboprop",    seats: 48,  speedKmh: 500, price: 30000,  rangeKm: 850,  minRunwayM: 1040, fuelBurnKgPerHour:  580,  built: 75  },
  { id: "AT44", name: "ATR 42-400",       manufacturer: "ATR",     category: "Turboprop",    seats: 48,  speedKmh: 490, price: 30000,  rangeKm: 1470,  minRunwayM: 1130, fuelBurnKgPerHour: 580,  built: 5   },
  { id: "AT45", name: "ATR 42-500",       manufacturer: "ATR",     category: "Turboprop",    seats: 48,  speedKmh: 556, price: 30000,  rangeKm: 1330,  minRunwayM: 1170, fuelBurnKgPerHour: 770,  built: 110 },
  { id: "AT46", name: "ATR 42-600",       manufacturer: "ATR",     category: "Turboprop",    seats: 48,  speedKmh: 556, price: 30000,  rangeKm: 1330,  minRunwayM: 1110, fuelBurnKgPerHour: 750,  built: 96  },

  { id: "AT72", name: "ATR 72-200",       manufacturer: "ATR",     category: "Turboprop",    seats: 74,  speedKmh: 517, price: 40000,  rangeKm: 1610,  minRunwayM: 1410, fuelBurnKgPerHour: 720,  built: 185 },
  { id: "AT73", name: "ATR 72-210",       manufacturer: "ATR",     category: "Turboprop",    seats: 74,  speedKmh: 515, price: 40000,  rangeKm: 1480,  minRunwayM: 1210, fuelBurnKgPerHour: 760,  built: 95  },
  { id: "AT75", name: "ATR 72-500",       manufacturer: "ATR",     category: "Turboprop",    seats: 74,  speedKmh: 510, price: 40000,  rangeKm: 1430,  minRunwayM: 1290, fuelBurnKgPerHour: 760,  built: 365 },
  { id: "AT76", name: "ATR 72-600",       manufacturer: "ATR",     category: "Turboprop",    seats: 74,  speedKmh: 500, price: 40000,  rangeKm: 1340,  minRunwayM: 1330, fuelBurnKgPerHour: 650,  built: 588 },


  { id: "BCS1", name: "Airbus A220-100",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 127, speedKmh: 829, price: 120000, rangeKm: 6670,  minRunwayM: 1500, fuelBurnKgPerHour: 1700,  built: 75  },
  { id: "BCS3", name: "Airbus A220-300",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 149, speedKmh: 829, price: 120000, rangeKm: 6300,  minRunwayM: 2100, fuelBurnKgPerHour: 2000,  built: 494 },

  { id: "A30B", name: "Airbus A300 B2-100",  manufacturer: "Airbus",  category: "Widebody",     seats: 345, speedKmh: 847, price: 300000, rangeKm: 3100, minRunwayM: 1750, fuelBurnKgPerHour: 6200,  built: 30   },
  { id: "A30C", name: "Airbus A300 B2-200",  manufacturer: "Airbus",  category: "Widebody",     seats: 345, speedKmh: 847, price: 300000, rangeKm: 3250, minRunwayM: 1850, fuelBurnKgPerHour: 6250,  built: 9    },
  { id: "A30D", name: "Airbus A300 B2-320",  manufacturer: "Airbus",  category: "Widebody",     seats: 345, speedKmh: 847, price: 300000, rangeKm: 3250, minRunwayM: 1850, fuelBurnKgPerHour: 6250,  built: 4    },
  { id: "A30E", name: "Airbus A300 B4-100",  manufacturer: "Airbus",  category: "Widebody",     seats: 345, speedKmh: 847, price: 300000, rangeKm: 4900, minRunwayM: 2250, fuelBurnKgPerHour: 6400,  built: 51   },
  { id: "A30G", name: "Airbus A300 B4-200",  manufacturer: "Airbus",  category: "Widebody",     seats: 345, speedKmh: 850, price: 300000, rangeKm: 5300, minRunwayM: 2400, fuelBurnKgPerHour: 6500,  built: 137  },
  { id: "A306", name: "Airbus A300-600",     manufacturer: "Airbus",  category: "Widebody",     seats: 361, speedKmh: 845, price: 300000, rangeKm: 6600, minRunwayM: 2240, fuelBurnKgPerHour: 5900,  built: 53   },
  { id: "A308", name: "Airbus A300-600R",    manufacturer: "Airbus",  category: "Widebody",     seats: 361, speedKmh: 880, price: 300000, rangeKm: 7400, minRunwayM: 2380, fuelBurnKgPerHour: 6100,  built: 183  },

  { id: "A312", name: "Airbus A310-200",     manufacturer: "Airbus",  category: "Widebody",     seats: 279, speedKmh: 860, price: 300000, rangeKm: 6600, minRunwayM: 1950, fuelBurnKgPerHour: 5000,  built: 85   },
  { id: "A313", name: "Airbus A310-300",     manufacturer: "Airbus",  category: "Widebody",     seats: 279, speedKmh: 860, price: 300000, rangeKm: 8200, minRunwayM: 2400, fuelBurnKgPerHour: 5200,  built: 170  },

  { id: "A318", name: "Airbus A318-100",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 136, speedKmh: 829, price: 120000, rangeKm: 5740,  minRunwayM: 1780, fuelBurnKgPerHour: 2300,  built: 80     },
  { id: "A319", name: "Airbus A319-100",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 160, speedKmh: 829, price: 120000, rangeKm: 6850,  minRunwayM: 1950, fuelBurnKgPerHour: 2500,  built: 1464   },
  { id: "A322", name: "Airbus A319-100LR", manufacturer: "Airbus",  category: "Narrowbody",   seats: 160, speedKmh: 829, price: 120000, rangeKm: 8300,  minRunwayM: 2100, fuelBurnKgPerHour: 2650,  built: 20     },
  { id: "A320", name: "Airbus A320-200",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 180, speedKmh: 829, price: 120000, rangeKm: 6150,  minRunwayM: 2100, fuelBurnKgPerHour: 2500,  built: 4731   },
  { id: "A321", name: "Airbus A321-100",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 220, speedKmh: 829, price: 120000, rangeKm: 4400,  minRunwayM: 2180, fuelBurnKgPerHour: 2900,  built: 90     },
  { id: "A323", name: "Airbus A321-200",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 220, speedKmh: 829, price: 120000, rangeKm: 5900,  minRunwayM: 2400, fuelBurnKgPerHour: 2500,  built: 1674   },

  { id: "A19N", name: "Airbus A319neo",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 160, speedKmh: 833, price: 150000, rangeKm: 6700,  minRunwayM: 1950, fuelBurnKgPerHour: 2020,  built: 46     },
  { id: "A20N", name: "Airbus A320neo",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 180, speedKmh: 833, price: 150000, rangeKm: 6400,  minRunwayM: 2050, fuelBurnKgPerHour: 2100,  built: 2537   },
  { id: "A21N", name: "Airbus A321neo",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 220, speedKmh: 833, price: 150000, rangeKm: 6500,  minRunwayM: 2350, fuelBurnKgPerHour: 2300,  built: 2050   },
  { id: "A22N", name: "Airbus A321LR",    manufacturer: "Airbus",  category: "Narrowbody",   seats: 206, speedKmh: 833, price: 150000, rangeKm: 7400,  minRunwayM: 2500, fuelBurnKgPerHour: 2350,  built: 240    },
  { id: "A23N", name: "Airbus A321XLR",   manufacturer: "Airbus",  category: "Narrowbody",   seats: 220, speedKmh: 833, price: 150000, rangeKm: 8700,  minRunwayM: 2550, fuelBurnKgPerHour: 2400,  built: 51     },

  { id: "A332", name: "Airbus A330-200",  manufacturer: "Airbus",  category: "Widebody",     seats: 406, speedKmh: 871, price: 300000, rangeKm: 13200, minRunwayM: 2750, fuelBurnKgPerHour: 5900,  built: 662   },
  { id: "A333", name: "Airbus A330-300",  manufacturer: "Airbus",  category: "Widebody",     seats: 440, speedKmh: 871, price: 300000, rangeKm: 11700, minRunwayM: 2850, fuelBurnKgPerHour: 6000,  built: 786   },
  { id: "A338", name: "Airbus A330-800",  manufacturer: "Airbus",  category: "Widebody",     seats: 406, speedKmh: 895, price: 300000, rangeKm: 15000, minRunwayM: 2800, fuelBurnKgPerHour: 4950,  built: 7     },
  { id: "A339", name: "Airbus A330-900",  manufacturer: "Airbus",  category: "Widebody",     seats: 465, speedKmh: 895, price: 300000, rangeKm: 13000, minRunwayM: 3000, fuelBurnKgPerHour: 5150,  built: 168   },

  { id: "A342", name: "Airbus A340-200",  manufacturer: "Airbus",  category: "Widebody",     seats: 375, speedKmh: 885, price: 300000, rangeKm: 13700, minRunwayM: 2900, fuelBurnKgPerHour: 6800,  built: 28   },
  { id: "A343", name: "Airbus A340-300",  manufacturer: "Airbus",  category: "Widebody",     seats: 440, speedKmh: 880, price: 300000, rangeKm: 12400, minRunwayM: 3000, fuelBurnKgPerHour: 7000,  built: 218  },
  { id: "A345", name: "Airbus A340-500",  manufacturer: "Airbus",  category: "Widebody",     seats: 375, speedKmh: 890, price: 300000, rangeKm: 16000, minRunwayM: 3100, fuelBurnKgPerHour: 8600,  built: 34   },
  { id: "A346", name: "Airbus A340-600",  manufacturer: "Airbus",  category: "Widebody",     seats: 440, speedKmh: 890, price: 300000, rangeKm: 13900, minRunwayM: 3200, fuelBurnKgPerHour: 9000,  built: 97   },

  { id: "A359", name: "Airbus A350-900",            manufacturer: "Airbus",  category: "Widebody",     seats: 352, speedKmh: 903, price: 300000, rangeKm: 15000, minRunwayM: 2700, fuelBurnKgPerHour: 5600,  built: 585   },
  { id: "A351", name: "Airbus A350-900 Regional",   manufacturer: "Airbus",  category: "Widebody",     seats: 400, speedKmh: 903, price: 300000, rangeKm: 12600, minRunwayM: 2350, fuelBurnKgPerHour: 5300,  built: 15    },
  { id: "A352", name: "Airbus A350-900ULR",         manufacturer: "Airbus",  category: "Widebody",     seats: 200, speedKmh: 903, price: 300000, rangeKm: 18000, minRunwayM: 2650, fuelBurnKgPerHour: 5500,  built: 7     },
  { id: "A35K", name: "Airbus A350-1000",           manufacturer: "Airbus",  category: "Widebody",     seats: 420, speedKmh: 903, price: 300000, rangeKm: 16000, minRunwayM: 2900, fuelBurnKgPerHour: 6300,  built: 115   },
  { id: "A353", name: "Airbus A350-1000ULR",        manufacturer: "Airbus",  category: "Widebody",     seats: 240, speedKmh: 903, price: 300000, rangeKm: 18500, minRunwayM: 3100, fuelBurnKgPerHour: 6800,  built: 0     },

  { id: "A388", name: "Airbus A380-800",  manufacturer: "Airbus",  category: "Widebody",     seats: 853, speedKmh: 910, price: 300000, rangeKm: 14800, minRunwayM: 3200, fuelBurnKgPerHour: 12500,  built: 251   },


  { id: "B701", name: "Boeing 707-120",    manufacturer: "Boeing",  category: "Narrowbody",   seats: 174, speedKmh: 885, price: 120000, rangeKm: 5750,  minRunwayM: 3050, fuelBurnKgPerHour: 7300,  built: 138   },
  { id: "B703", name: "Boeing 707-320",    manufacturer: "Boeing",  category: "Narrowbody",   seats: 189, speedKmh: 885, price: 120000, rangeKm: 6940,  minRunwayM: 3200, fuelBurnKgPerHour: 7100,  built: 69    },
  { id: "B704", name: "Boeing 707-420",    manufacturer: "Boeing",  category: "Narrowbody",   seats: 189, speedKmh: 885, price: 120000, rangeKm: 7370,  minRunwayM: 3200, fuelBurnKgPerHour: 6960,  built: 37    },
  { id: "B705", name: "Boeing 707-320B",   manufacturer: "Boeing",  category: "Narrowbody",   seats: 192, speedKmh: 886, price: 120000, rangeKm: 9260,  minRunwayM: 3050, fuelBurnKgPerHour: 6540,  built: 174   },
  { id: "B706", name: "Boeing 707-320C",   manufacturer: "Boeing",  category: "Narrowbody",   seats: 194, speedKmh: 886, price: 120000, rangeKm: 9020,  minRunwayM: 3240, fuelBurnKgPerHour: 6400,  built: 337   },

  { id: "B712", name: "Boeing 717-200",   manufacturer: "Boeing",  category: "Narrowbody",   seats: 117, speedKmh: 811, price: 120000, rangeKm: 2645,  minRunwayM: 1750, fuelBurnKgPerHour: 2050,  built: 156   },

  { id: "B720", name: "Boeing 720",       manufacturer: "Boeing",  category: "Narrowbody",   seats: 149, speedKmh: 880, price: 120000, rangeKm: 5200,  minRunwayM: 2600, fuelBurnKgPerHour: 6170,  built: 154   },

  { id: "B721", name: "Boeing 727-100",            manufacturer: "Boeing",  category: "Narrowbody",   seats: 125, speedKmh: 917, price: 120000, rangeKm: 4170,  minRunwayM: 2500, fuelBurnKgPerHour: 4200,  built: 572   },
  { id: "B722", name: "Boeing 727-200",            manufacturer: "Boeing",  category: "Narrowbody",   seats: 155, speedKmh: 865, price: 120000, rangeKm: 3500,  minRunwayM: 2600, fuelBurnKgPerHour: 4500,  built: 310   },
  { id: "B723", name: "Boeing 727-200 Advanced",   manufacturer: "Boeing",  category: "Narrowbody",   seats: 155, speedKmh: 865, price: 120000, rangeKm: 4390,  minRunwayM: 3080, fuelBurnKgPerHour: 4800,  built: 935   },

  { id: "B731", name: "Boeing 737-100",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 115, speedKmh: 782, price: 120000, rangeKm: 2850,  minRunwayM: 1800, fuelBurnKgPerHour: 2700,  built: 30     },
  { id: "B732", name: "Boeing 737-200",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 132, speedKmh: 782, price: 120000, rangeKm: 3440,  minRunwayM: 2100, fuelBurnKgPerHour: 2500,  built: 991    },
  { id: "B733", name: "Boeing 737-300",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 145, speedKmh: 794, price: 120000, rangeKm: 4175,  minRunwayM: 2286, fuelBurnKgPerHour: 2450,  built: 1113   },
  { id: "B734", name: "Boeing 737-400",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 189, speedKmh: 794, price: 120000, rangeKm: 3815,  minRunwayM: 2649, fuelBurnKgPerHour: 2650,  built: 486    },
  { id: "B735", name: "Boeing 737-500",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 132, speedKmh: 794, price: 120000, rangeKm: 4400,  minRunwayM: 2630, fuelBurnKgPerHour: 2400,  built: 389    },
  { id: "B736", name: "Boeing 737-600",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 130, speedKmh: 839, price: 120000, rangeKm: 5650,  minRunwayM: 1878, fuelBurnKgPerHour: 2200,  built: 69     },
  { id: "B737", name: "Boeing 737-700",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 149, speedKmh: 839, price: 120000, rangeKm: 5570,  minRunwayM: 2040, fuelBurnKgPerHour: 2250,  built: 1130   },
  { id: "B738", name: "Boeing 737-800",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 189, speedKmh: 842, price: 120000, rangeKm: 5400,  minRunwayM: 2316, fuelBurnKgPerHour: 2250,  built: 4991   },
  { id: "B739", name: "Boeing 737-900",     manufacturer: "Boeing",  category: "Narrowbody",   seats: 189, speedKmh: 842, price: 120000, rangeKm: 5080,  minRunwayM: 2300, fuelBurnKgPerHour: 2350,  built: 52     },
  { id: "B73A", name: "Boeing 737-900ER",   manufacturer: "Boeing",  category: "Narrowbody",   seats: 215, speedKmh: 842, price: 120000, rangeKm: 5460,  minRunwayM: 2987, fuelBurnKgPerHour: 2500,  built: 505    },

  { id: "B37M", name: "Boeing 737 MAX 7",        manufacturer: "Boeing",  category: "Narrowbody",   seats: 172, speedKmh: 839, price: 120000, rangeKm: 7040,  minRunwayM: 2100, fuelBurnKgPerHour: 1950,  built: 27   },
  { id: "B38M", name: "Boeing 737 MAX 8",        manufacturer: "Boeing",  category: "Narrowbody",   seats: 189, speedKmh: 839, price: 120000, rangeKm: 6570,  minRunwayM: 2300, fuelBurnKgPerHour: 2100,  built: 1900   },
  { id: "B3AM", name: "Boeing 737 MAX 8-200",    manufacturer: "Boeing",  category: "Narrowbody",   seats: 195, speedKmh: 839, price: 120000, rangeKm: 6250,  minRunwayM: 2300, fuelBurnKgPerHour: 2120,  built: 220   },
  { id: "B39M", name: "Boeing 737 MAX 9",        manufacturer: "Boeing",  category: "Narrowbody",   seats: 212, speedKmh: 839, price: 120000, rangeKm: 6110,  minRunwayM: 2600, fuelBurnKgPerHour: 2250,  built: 230   },
  { id: "B3XM", name: "Boeing 737 MAX 10",       manufacturer: "Boeing",  category: "Narrowbody",   seats: 224, speedKmh: 839, price: 120000, rangeKm: 5740,  minRunwayM: 2750, fuelBurnKgPerHour: 2350,  built: 0   },


  { id: "B741", name: "Boeing 747-100",     manufacturer: "Boeing",  category: "Widebody",     seats: 480, speedKmh: 895, price: 250000, rangeKm: 8560,  minRunwayM: 3190, fuelBurnKgPerHour: 11000,  built: 128   },
  { id: "B74A", name: "Boeing 747-100SR",   manufacturer: "Boeing",  category: "Widebody",     seats: 550, speedKmh: 895, price: 250000, rangeKm: 4070,  minRunwayM: 2800, fuelBurnKgPerHour: 10500,  built: 29    },
  { id: "B74B", name: "Boeing 747-100B",    manufacturer: "Boeing",  category: "Widebody",     seats: 480, speedKmh: 895, price: 250000, rangeKm: 9260,  minRunwayM: 3250, fuelBurnKgPerHour: 11200,  built: 9     },
  { id: "B74C", name: "Boeing 747SP",       manufacturer: "Boeing",  category: "Widebody",     seats: 400, speedKmh: 914, price: 250000, rangeKm: 10800, minRunwayM: 2820, fuelBurnKgPerHour: 9800,   built: 45    },
  { id: "B742", name: "Boeing 747-200",     manufacturer: "Boeing",  category: "Widebody",     seats: 500, speedKmh: 895, price: 250000, rangeKm: 11300, minRunwayM: 3338, fuelBurnKgPerHour: 10500,  built: 225   },
  { id: "B74D", name: "Boeing 747-200B",    manufacturer: "Boeing",  category: "Widebody",     seats: 480, speedKmh: 900, price: 250000, rangeKm: 12150, minRunwayM: 3300, fuelBurnKgPerHour: 10700,  built: 208   },
  { id: "B743", name: "Boeing 747-300",     manufacturer: "Boeing",  category: "Widebody",     seats: 608, speedKmh: 900, price: 250000, rangeKm: 11720, minRunwayM: 3320, fuelBurnKgPerHour: 11300,  built: 56    },
  { id: "B744", name: "Boeing 747-400",     manufacturer: "Boeing",  category: "Widebody",     seats: 660, speedKmh: 907, price: 250000, rangeKm: 13490, minRunwayM: 2955, fuelBurnKgPerHour: 10230,  built: 429   },
  { id: "B74E", name: "Boeing 747-400D",    manufacturer: "Boeing",  category: "Widebody",     seats: 660, speedKmh: 900, price: 250000, rangeKm: 4630,  minRunwayM: 2600, fuelBurnKgPerHour: 10000,  built: 19    },
  { id: "B748", name: "Boeing 747-8I",      manufacturer: "Boeing",  category: "Widebody",     seats: 605, speedKmh: 907, price: 250000, rangeKm: 14320, minRunwayM: 3190, fuelBurnKgPerHour: 9600,   built: 48    },

 
  { id: "B752", name: "Boeing 757-200",       manufacturer: "Boeing",  category: "Narrowbody",  seats: 228, speedKmh: 850, price: 120000, rangeKm: 7222,   minRunwayM: 2010, fuelBurnKgPerHour: 3300,  built: 914   },
  { id: "B753", name: "Boeing 757-300",       manufacturer: "Boeing",  category: "Narrowbody",  seats: 289, speedKmh: 850, price: 120000, rangeKm: 6290,   minRunwayM: 2600, fuelBurnKgPerHour: 3650,  built: 55    },

  { id: "B762", name: "Boeing 767-200",       manufacturer: "Boeing",  category: "Widebody",    seats: 255, speedKmh: 851, price: 120000, rangeKm: 7200,   minRunwayM: 1980, fuelBurnKgPerHour: 4300,  built: 128   },
  { id: "B76A", name: "Boeing 767-200ER",     manufacturer: "Boeing",  category: "Widebody",    seats: 255, speedKmh: 851, price: 120000, rangeKm: 12220,  minRunwayM: 2450, fuelBurnKgPerHour: 4400,  built: 121   },
  { id: "B763", name: "Boeing 767-300",       manufacturer: "Boeing",  category: "Widebody",    seats: 350, speedKmh: 851, price: 120000, rangeKm: 7200,   minRunwayM: 2400, fuelBurnKgPerHour: 4800,  built: 104   },
  { id: "B76B", name: "Boeing 767-300ER",     manufacturer: "Boeing",  category: "Widebody",    seats: 350, speedKmh: 851, price: 120000, rangeKm: 11070,  minRunwayM: 2650, fuelBurnKgPerHour: 4900,  built: 583   },
  { id: "B764", name: "Boeing 767-400ER",     manufacturer: "Boeing",  category: "Widebody",    seats: 402, speedKmh: 850, price: 120000, rangeKm: 10415,  minRunwayM: 2900, fuelBurnKgPerHour: 5100,  built: 37    },

  { id: "B772", name: "Boeing 777-200",        manufacturer: "Boeing",  category: "Widebody",    seats: 440, speedKmh: 893, price: 120000, rangeKm: 9700,    minRunwayM: 2450, fuelBurnKgPerHour: 6200,  built: 88   },
  { id: "B77A", name: "Boeing 777-200ER",      manufacturer: "Boeing",  category: "Widebody",    seats: 440, speedKmh: 893, price: 120000, rangeKm: 13080,   minRunwayM: 3100, fuelBurnKgPerHour: 6400,  built: 422  },
  { id: "B77B", name: "Boeing 777-200LR",      manufacturer: "Boeing",  category: "Widebody",    seats: 440, speedKmh: 893, price: 120000, rangeKm: 15840,   minRunwayM: 3200, fuelBurnKgPerHour: 6600,  built: 61   },

  { id: "B773", name: "Boeing 777-300",        manufacturer: "Boeing",  category: "Widebody",    seats: 550, speedKmh: 893, price: 120000, rangeKm: 11130,   minRunwayM: 2900, fuelBurnKgPerHour: 7000,  built: 60    },
  { id: "B77C", name: "Boeing 777-300ER",      manufacturer: "Boeing",  category: "Widebody",    seats: 550, speedKmh: 893, price: 120000, rangeKm: 13650,   minRunwayM: 3050, fuelBurnKgPerHour: 7200,  built: 838   },

  { id: "B778", name: "Boeing 777-8X",      manufacturer: "Boeing",  category: "Widebody",       seats: 426, speedKmh: 895, price: 120000, rangeKm: 16190,   minRunwayM: 2850, fuelBurnKgPerHour: 6100,  built: 0   },
  { id: "B779", name: "Boeing 777-9X",      manufacturer: "Boeing",  category: "Widebody",       seats: 475, speedKmh: 895, price: 120000, rangeKm: 13500,   minRunwayM: 3050, fuelBurnKgPerHour: 6300,  built: 0   },

  { id: "B788", name: "Boeing 787-8",      manufacturer: "Boeing",  category: "Widebody",     seats: 359, speedKmh: 903, price: 250000, rangeKm: 14820, minRunwayM: 2500, fuelBurnKgPerHour: 4800,  built: 405   },
  { id: "B789", name: "Boeing 787-9",      manufacturer: "Boeing",  category: "Widebody",     seats: 402, speedKmh: 903, price: 250000, rangeKm: 15110, minRunwayM: 2700, fuelBurnKgPerHour: 5100,  built: 775   },
  { id: "B78X", name: "Boeing 787-10",     manufacturer: "Boeing",  category: "Widebody",     seats: 434, speedKmh: 903, price: 250000, rangeKm: 13890, minRunwayM: 2900, fuelBurnKgPerHour: 5400,  built: 150   },
  
  
  { id: "B461", name: "BAe 146-100",        manufacturer: "British Aerospace", category: "Regional jet", seats: 93,  speedKmh: 767, price: 40000, rangeKm: 3870, minRunwayM: 1195,  fuelBurnKgPerHour: 2230,  built: 30   },
  { id: "B462", name: "BAe 146-200",        manufacturer: "British Aerospace", category: "Regional jet", seats: 112, speedKmh: 767, price: 40000, rangeKm: 3650, minRunwayM: 1390,  fuelBurnKgPerHour: 2240,  built: 115  },
  { id: "B463", name: "BAe 146-300",        manufacturer: "British Aerospace", category: "Regional jet", seats: 128, speedKmh: 767, price: 40000, rangeKm: 3340, minRunwayM: 1535,  fuelBurnKgPerHour: 2290,  built: 76   },


  { id: "BE99", name: "Beechcraft Model 99",       manufacturer: "Beechcraft", category: "Turboprop", seats: 17, speedKmh: 410, price: 40000, rangeKm: 1690, minRunwayM: 975,   fuelBurnKgPerHour: 270,  built: 239   },
  { id: "BE20", name: "Beechcraft Model B200",     manufacturer: "Beechcraft", category: "Turboprop", seats: 11, speedKmh: 505, price: 40000, rangeKm: 2100, minRunwayM: 1615,  fuelBurnKgPerHour: 310,  built: 1800  },
  { id: "B350", name: "King Air 300",              manufacturer: "Beechcraft", category: "Turboprop", seats: 10, speedKmh: 500, price: 40000, rangeKm: 2705, minRunwayM: 1204,  fuelBurnKgPerHour: 350,  built: 247   },
  { id: "B35I", name: "King Air 350i",             manufacturer: "Beechcraft", category: "Turboprop", seats: 11, speedKmh: 530, price: 40000, rangeKm: 2667, minRunwayM: 1006,  fuelBurnKgPerHour: 290,  built: 440   },

  { id: "B19C", name: "Beechcraft 1900C",             manufacturer: "Beechcraft", category: "Turboprop", seats: 19, speedKmh: 485, price: 40000, rangeKm: 740,  minRunwayM: 1000,  fuelBurnKgPerHour: 355,  built: 254   },
  { id: "B19D", name: "Beechcraft 1900D",             manufacturer: "Beechcraft", category: "Turboprop", seats: 19, speedKmh: 518, price: 40000, rangeKm: 1120, minRunwayM: 1180,  fuelBurnKgPerHour: 415,  built: 439   },


  { id: "CRJ1", name: "Bombardier CRJ100",          manufacturer: "Bombardier", category: "Regional jet", seats: 50, speedKmh: 786, price: 40000, rangeKm: 1820, minRunwayM: 1770,  fuelBurnKgPerHour: 1700,  built: 170    },
  { id: "CR1L", name: "Bombardier CRJ100LR",        manufacturer: "Bombardier", category: "Regional jet", seats: 50, speedKmh: 786, price: 40000, rangeKm: 3056, minRunwayM: 1920,  fuelBurnKgPerHour: 1750,  built: 56     },
  { id: "CRJ2", name: "Bombardier CRJ200",          manufacturer: "Bombardier", category: "Regional jet", seats: 50, speedKmh: 786, price: 40000, rangeKm: 1824, minRunwayM: 1770,  fuelBurnKgPerHour: 1560,  built: 530    },
  { id: "CR2L", name: "Bombardier CRJ200LR",        manufacturer: "Bombardier", category: "Regional jet", seats: 50, speedKmh: 786, price: 40000, rangeKm: 3148, minRunwayM: 1920,  fuelBurnKgPerHour: 1600,  built: 179    },

  { id: "CRJ5", name: "Bombardier CRJ550",            manufacturer: "Bombardier", category: "Regional jet", seats: 50, speedKmh: 829, price: 40000, rangeKm: 1850, minRunwayM: 1360,  fuelBurnKgPerHour: 1350,  built: 85   },

  { id: "CRJ7", name: "Bombardier CRJ700",            manufacturer: "Bombardier", category: "Regional jet", seats: 69, speedKmh: 829, price: 40000, rangeKm: 3152, minRunwayM: 1516,  fuelBurnKgPerHour: 1400,  built: 135   },
  { id: "CR7E", name: "Bombardier CRJ700ER",          manufacturer: "Bombardier", category: "Regional jet", seats: 68, speedKmh: 829, price: 40000, rangeKm: 3763, minRunwayM: 1605,  fuelBurnKgPerHour: 1400,  built: 125   },
  { id: "CR71", name: "Bombardier CRJ701",            manufacturer: "Bombardier", category: "Regional jet", seats: 72, speedKmh: 829, price: 40000, rangeKm: 2656, minRunwayM: 1564,  fuelBurnKgPerHour: 1410,  built: 50    },
  { id: "CR7R", name: "Bombardier CRJ701ER",          manufacturer: "Bombardier", category: "Regional jet", seats: 72, speedKmh: 829, price: 40000, rangeKm: 3208, minRunwayM: 1676,  fuelBurnKgPerHour: 1400,  built: 40    },
  { id: "CR72", name: "Bombardier CRJ702",            manufacturer: "Bombardier", category: "Regional jet", seats: 78, speedKmh: 829, price: 40000, rangeKm: 2300, minRunwayM: 1564,  fuelBurnKgPerHour: 1400,  built: 12    },
  { id: "CR73", name: "Bombardier CRJ702ER",          manufacturer: "Bombardier", category: "Regional jet", seats: 78, speedKmh: 829, price: 40000, rangeKm: 2900, minRunwayM: 1676,  fuelBurnKgPerHour: 1400,  built: 8     },

  { id: "CRJ9", name: "Bombardier CRJ900",              manufacturer: "Bombardier", category: "Regional jet", seats: 90, speedKmh: 829, price: 40000, rangeKm: 2500, minRunwayM: 1760,  fuelBurnKgPerHour: 1525,  built: 145   },
  { id: "CR9E", name: "Bombardier CRJ900ER",            manufacturer: "Bombardier", category: "Regional jet", seats: 90, speedKmh: 829, price: 40000, rangeKm: 2535, minRunwayM: 1770,  fuelBurnKgPerHour: 1525,  built: 185   },
  { id: "CR9L", name: "Bombardier CRJ900LR",            manufacturer: "Bombardier", category: "Regional jet", seats: 90, speedKmh: 829, price: 40000, rangeKm: 2915, minRunwayM: 1860,  fuelBurnKgPerHour: 1530,  built: 161   },

  { id: "CRJX", name: "Bombardier CRJ1000",             manufacturer: "Bombardier", category: "Regional jet", seats: 104, speedKmh: 829, price: 40000, rangeKm: 2698, minRunwayM: 1990,  fuelBurnKgPerHour: 1675,  built: 25   },
  { id: "CRXR", name: "Bombardier CRJ1000ER",           manufacturer: "Bombardier", category: "Regional jet", seats: 104, speedKmh: 829, price: 40000, rangeKm: 3056, minRunwayM: 2030,  fuelBurnKgPerHour: 1675,  built: 23   },
  { id: "CRXL", name: "Bombardier CRJ1000EL",           manufacturer: "Bombardier", category: "Regional jet", seats: 104, speedKmh: 829, price: 40000, rangeKm: 1908, minRunwayM: 1820,  fuelBurnKgPerHour: 1625,  built: 15   },


  { id: "C408", name: "Cessna 408P",                    manufacturer: "Cessna", category: "Turboprop", seats: 19, speedKmh: 390, price: 40000, rangeKm: 715,  minRunwayM: 1116,  fuelBurnKgPerHour: 410,  built: 15     },
  { id: "C208", name: "Cessna 208",                     manufacturer: "Cessna", category: "Turboprop", seats: 12, speedKmh: 335, price: 40000, rangeKm: 1100, minRunwayM: 626,   fuelBurnKgPerHour: 155,  built: 850    },
  { id: "C2GC", name: "Cessna 208B Grand Caravan",      manufacturer: "Cessna", category: "Turboprop", seats: 14, speedKmh: 335, price: 40000, rangeKm: 1280, minRunwayM: 738,   fuelBurnKgPerHour: 160,  built: 1550   },
  { id: "C2EX", name: "Cessna 208B Grand Caravan EX",   manufacturer: "Cessna", category: "Turboprop", seats: 14, speedKmh: 350, price: 40000, rangeKm: 1275, minRunwayM: 569,   fuelBurnKgPerHour: 180,  built: 650    },


  { id: "DH6A", name: "DHC 6-100",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 19, speedKmh: 278, price: 40000, rangeKm: 1435, minRunwayM: 366,  fuelBurnKgPerHour: 220,  built: 115   },
  { id: "DH6B", name: "DHC 6-200",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 19, speedKmh: 278, price: 40000, rangeKm: 1435, minRunwayM: 366,  fuelBurnKgPerHour: 220,  built: 115   },
  { id: "DH6C", name: "DHC 6-300",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 19, speedKmh: 295, price: 40000, rangeKm: 1427, minRunwayM: 366,  fuelBurnKgPerHour: 230,  built: 614   },
  { id: "DH6D", name: "DHC 6-400",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 19, speedKmh: 295, price: 40000, rangeKm: 1443, minRunwayM: 366,  fuelBurnKgPerHour: 227,  built: 156   },

  { id: "DH7A", name: "DHC 7-100",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 50, speedKmh: 400, price: 40000, rangeKm: 1280, minRunwayM: 689,  fuelBurnKgPerHour: 800,  built: 90   },
  { id: "DH7B", name: "DHC 7-150",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 50, speedKmh: 405, price: 40000, rangeKm: 2165, minRunwayM: 730,  fuelBurnKgPerHour: 820,  built: 22   },

  { id: "DH8A", name: "Dash 8 100",        manufacturer: "De Havilland Canada", category: "Turboprop", seats: 40, speedKmh: 500, price: 40000, rangeKm: 1400, minRunwayM: 950,  fuelBurnKgPerHour: 460,  built: 245   },
  { id: "DH8E", name: "Dash 8 Q100",       manufacturer: "De Havilland Canada", category: "Turboprop", seats: 40, speedKmh: 500, price: 40000, rangeKm: 1400, minRunwayM: 950,  fuelBurnKgPerHour: 460,  built: 54    },
  { id: "DH8B", name: "Dash 8 Q200",       manufacturer: "De Havilland Canada", category: "Turboprop", seats: 40, speedKmh: 540, price: 40000, rangeKm: 1800, minRunwayM: 1000, fuelBurnKgPerHour: 500,  built: 105   },
  { id: "DH8C", name: "Dash 8 Q300",       manufacturer: "De Havilland Canada", category: "Turboprop", seats: 56, speedKmh: 530, price: 40000, rangeKm: 1600, minRunwayM: 1200, fuelBurnKgPerHour: 580,  built: 267   },
  { id: "DH8D", name: "Dash 8 Q400",       manufacturer: "De Havilland Canada", category: "Turboprop", seats: 86, speedKmh: 655, price: 40000, rangeKm: 1600, minRunwayM: 1300, fuelBurnKgPerHour: 950,  built: 590   },


  { id: "D810", name: "Douglas DC-8-10",     manufacturer: "Douglas",  category: "Narrowbody", seats: 144, speedKmh: 870, price: 40000, rangeKm: 6050, minRunwayM: 2800, fuelBurnKgPerHour: 6300, built: 28   },
  { id: "D820", name: "Douglas DC-8-20",     manufacturer: "Douglas",  category: "Narrowbody", seats: 144, speedKmh: 880, price: 40000, rangeKm: 7400, minRunwayM: 2900, fuelBurnKgPerHour: 6400, built: 34   },
  { id: "D830", name: "Douglas DC-8-30",     manufacturer: "Douglas",  category: "Narrowbody", seats: 144, speedKmh: 880, price: 40000, rangeKm: 8500, minRunwayM: 3100, fuelBurnKgPerHour: 6500, built: 57   },
  { id: "D840", name: "Douglas DC-8-40",     manufacturer: "Douglas",  category: "Narrowbody", seats: 144, speedKmh: 885, price: 40000, rangeKm: 9200, minRunwayM: 3000, fuelBurnKgPerHour: 5900, built: 32   },
  { id: "D850", name: "Douglas DC-8-50",     manufacturer: "Douglas",  category: "Narrowbody", seats: 144, speedKmh: 885, price: 40000, rangeKm: 9600, minRunwayM: 3000, fuelBurnKgPerHour: 5500, built: 143   },
  { id: "D861", name: "Douglas DC-8-61",     manufacturer: "Douglas",  category: "Narrowbody", seats: 210, speedKmh: 885, price: 40000, rangeKm: 6040, minRunwayM: 3100, fuelBurnKgPerHour: 5800, built: 88   },
  { id: "D862", name: "Douglas DC-8-62",     manufacturer: "Douglas",  category: "Narrowbody", seats: 159, speedKmh: 895, price: 40000, rangeKm: 9620, minRunwayM: 3100, fuelBurnKgPerHour: 5700, built: 67   },
  { id: "D863", name: "Douglas DC-8-63",     manufacturer: "Douglas",  category: "Narrowbody", seats: 210, speedKmh: 895, price: 40000, rangeKm: 7240, minRunwayM: 3200, fuelBurnKgPerHour: 5900, built: 107   },
  { id: "D871", name: "Douglas DC-8-71",     manufacturer: "Douglas",  category: "Narrowbody", seats: 210, speedKmh: 885, price: 40000, rangeKm: 6500, minRunwayM: 2800, fuelBurnKgPerHour: 4600, built: 32   },
  { id: "D872", name: "Douglas DC-8-72",     manufacturer: "Douglas",  category: "Narrowbody", seats: 159, speedKmh: 895, price: 40000, rangeKm: 10400, minRunwayM: 2800, fuelBurnKgPerHour: 4500, built: 19   },
  { id: "D873", name: "Douglas DC-8-73",     manufacturer: "Douglas",  category: "Narrowbody", seats: 210, speedKmh: 895, price: 40000, rangeKm: 8200, minRunwayM: 2900, fuelBurnKgPerHour: 4700, built: 59   },


  { id: "E110", name: "Embraer EMB 110",        manufacturer: "Embraer", category: "Turboprop", seats: 12, speedKmh: 350, price: 40000, rangeKm: 1800, minRunwayM: 550,  fuelBurnKgPerHour: 280,  built: 90   },
  { id: "E111", name: "Embraer EMB 110C",       manufacturer: "Embraer", category: "Turboprop", seats: 15, speedKmh: 350, price: 40000, rangeKm: 1800, minRunwayM: 550,  fuelBurnKgPerHour: 280,  built: 75   },
  { id: "E112", name: "Embraer EMB 110P",       manufacturer: "Embraer", category: "Turboprop", seats: 18, speedKmh: 345, price: 40000, rangeKm: 2000, minRunwayM: 800,  fuelBurnKgPerHour: 300,  built: 220   },
  { id: "E113", name: "Embraer EMB 110P2/41",   manufacturer: "Embraer", category: "Turboprop", seats: 21, speedKmh: 355, price: 40000, rangeKm: 1960, minRunwayM: 950,  fuelBurnKgPerHour: 305,  built: 115   },

  { id: "E120", name: "Embraer EMB 120",        manufacturer: "Embraer", category: "Turboprop", seats: 30, speedKmh: 490, price: 40000, rangeKm: 920,  minRunwayM: 1400,  fuelBurnKgPerHour: 500,  built: 150   },
  { id: "E121", name: "Embraer EMB 120ER",      manufacturer: "Embraer", category: "Turboprop", seats: 30, speedKmh: 515, price: 40000, rangeKm: 1480, minRunwayM: 1560,  fuelBurnKgPerHour: 510,  built: 205   },

  { id: "E135", name: "Embraer ERJ135ER",     manufacturer: "Embraer", category: "Regional jet", seats: 37,  speedKmh: 790, price: 70000,  rangeKm: 2400,  minRunwayM: 1600, fuelBurnKgPerHour: 880,  built: 190   },
  { id: "E136", name: "Embraer ERJ135LR",     manufacturer: "Embraer", category: "Regional jet", seats: 37,  speedKmh: 790, price: 70000,  rangeKm: 3240,  minRunwayM: 1750, fuelBurnKgPerHour: 920,  built: 131   },
  
  { id: "E140", name: "Embraer ERJ140ER",     manufacturer: "Embraer", category: "Regional jet", seats: 44,  speedKmh: 790, price: 70000,  rangeKm: 2315,  minRunwayM: 1900, fuelBurnKgPerHour: 900,  built: 30   },
  { id: "E141", name: "Embraer ERJ140LR",     manufacturer: "Embraer", category: "Regional jet", seats: 44,  speedKmh: 790, price: 70000,  rangeKm: 3050,  minRunwayM: 1650, fuelBurnKgPerHour: 950,  built: 44   },
  
  { id: "E145", name: "Embraer ERJ145EU",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 1900,  minRunwayM: 1600, fuelBurnKgPerHour: 970,   built: 15    },
  { id: "E146", name: "Embraer ERJ145ER",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 2400,  minRunwayM: 1900, fuelBurnKgPerHour: 1000,  built: 220   },
  { id: "E147", name: "Embraer ERJ145EP",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 2460,  minRunwayM: 2000, fuelBurnKgPerHour: 1050,  built: 45    },
  { id: "E148", name: "Embraer ERJ145LR",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 2900,  minRunwayM: 2200, fuelBurnKgPerHour: 1100,  built: 260   },
  { id: "E149", name: "Embraer ERJ145LU",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 2900,  minRunwayM: 2200, fuelBurnKgPerHour: 1100,  built: 35    },
  { id: "E150", name: "Embraer ERJ145MP",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 2460,  minRunwayM: 2000, fuelBurnKgPerHour: 1050,  built: 75    },
  { id: "E151", name: "Embraer ERJ145XR",     manufacturer: "Embraer", category: "Regional jet", seats: 50,  speedKmh: 790, price: 70000,  rangeKm: 3700,  minRunwayM: 2050, fuelBurnKgPerHour: 1100,  built: 150   },

  { id: "E170", name: "Embraer E170STD",    manufacturer: "Embraer", category: "Regional jet", seats: 80,  speedKmh: 820, price: 70000,  rangeKm: 3330,  minRunwayM: 1480, fuelBurnKgPerHour: 1200,  built: 55   },
  { id: "E171", name: "Embraer E170LR",     manufacturer: "Embraer", category: "Regional jet", seats: 80,  speedKmh: 820, price: 70000,  rangeKm: 3880,  minRunwayM: 1580, fuelBurnKgPerHour: 1250,  built: 85   },
  { id: "E172", name: "Embraer E170SU",     manufacturer: "Embraer", category: "Regional jet", seats: 76,  speedKmh: 820, price: 70000,  rangeKm: 3900,  minRunwayM: 1580, fuelBurnKgPerHour: 1250,  built: 15   },
  { id: "E173", name: "Embraer E170SE",     manufacturer: "Embraer", category: "Regional jet", seats: 70,  speedKmh: 825, price: 70000,  rangeKm: 3900,  minRunwayM: 1550, fuelBurnKgPerHour: 1250,  built: 36   },

  { id: "E175", name: "Embraer E175STD",    manufacturer: "Embraer", category: "Regional jet", seats: 88,  speedKmh: 820, price: 70000,  rangeKm: 3330,  minRunwayM: 1600, fuelBurnKgPerHour: 1250,  built: 85    },
  { id: "E176", name: "Embraer E175LR",     manufacturer: "Embraer", category: "Regional jet", seats: 88,  speedKmh: 820, price: 70000,  rangeKm: 3980,  minRunwayM: 1720, fuelBurnKgPerHour: 1300,  built: 520   },
  { id: "E177", name: "Embraer E175SU",     manufacturer: "Embraer", category: "Regional jet", seats: 76,  speedKmh: 820, price: 70000,  rangeKm: 4000,  minRunwayM: 1720, fuelBurnKgPerHour: 1300,  built: 45    },
  { id: "E178", name: "Embraer E175SC",     manufacturer: "Embraer", category: "Regional jet", seats: 70,  speedKmh: 820, price: 70000,  rangeKm: 4000,  minRunwayM: 1720, fuelBurnKgPerHour: 1300,  built: 220   },

  { id: "E190", name: "Embraer E190STD",    manufacturer: "Embraer", category: "Regional jet", seats: 106,  speedKmh: 830, price: 70000,  rangeKm: 2330,  minRunwayM: 1600, fuelBurnKgPerHour: 1650,  built: 115   },
  { id: "E191", name: "Embraer E190LR",     manufacturer: "Embraer", category: "Regional jet", seats: 106,  speedKmh: 830, price: 70000,  rangeKm: 4450,  minRunwayM: 1830, fuelBurnKgPerHour: 1700,  built: 310   },
  { id: "E192", name: "Embraer E190AR",     manufacturer: "Embraer", category: "Regional jet", seats: 106,  speedKmh: 830, price: 70000,  rangeKm: 4530,  minRunwayM: 2000, fuelBurnKgPerHour: 1700,  built: 143   },

  { id: "E195", name: "Embraer E195STD",    manufacturer: "Embraer", category: "Regional jet", seats: 122,  speedKmh: 830, price: 70000,  rangeKm: 2600,  minRunwayM: 1740, fuelBurnKgPerHour: 1700,  built: 25   },
  { id: "E196", name: "Embraer E195LR",     manufacturer: "Embraer", category: "Regional jet", seats: 122,  speedKmh: 830, price: 70000,  rangeKm: 3700,  minRunwayM: 1990, fuelBurnKgPerHour: 1750,  built: 55   },
  { id: "E197", name: "Embraer E195AR",     manufacturer: "Embraer", category: "Regional jet", seats: 122,  speedKmh: 830, price: 70000,  rangeKm: 4260,  minRunwayM: 2180, fuelBurnKgPerHour: 1750,  built: 92   },

  { id: "E275", name: "Embraer E175-E2",  manufacturer: "Embraer", category: "Regional jet", seats: 90,  speedKmh: 833, price: 120000, rangeKm: 3730,  minRunwayM: 1740, fuelBurnKgPerHour: 1000,  built: 0     },
  { id: "E290", name: "Embraer E190-E2",  manufacturer: "Embraer", category: "Regional jet", seats: 114, speedKmh: 833, price: 120000, rangeKm: 5270,  minRunwayM: 1650, fuelBurnKgPerHour: 1380,  built: 42    },
  { id: "E295", name: "Embraer E195-E2",  manufacturer: "Embraer", category: "Regional jet", seats: 146, speedKmh: 833, price: 120000, rangeKm: 4550,  minRunwayM: 1800, fuelBurnKgPerHour: 1500,  built: 182   },


  { id: "FH27", name: "Fairchild FH227",                    manufacturer: "Fairchild", category: "Turboprop", seats: 52, speedKmh: 435, price: 40000, rangeKm: 1650, minRunwayM: 1200, fuelBurnKgPerHour: 520, built: 78   },

  { id: "SW46", name: "Swearingen Metroliner SA226",        manufacturer: "Fairchild", category: "Turboprop", seats: 19, speedKmh: 460, price: 40000, rangeKm: 1290, minRunwayM: 1050, fuelBurnKgPerHour: 330, built: 198   },
  { id: "SW47", name: "Swearingen Metroliner SA227",        manufacturer: "Fairchild", category: "Turboprop", seats: 19, speedKmh: 500, price: 40000, rangeKm: 1700, minRunwayM: 1100, fuelBurnKgPerHour: 350, built: 291   },
  { id: "SW43", name: "Swearingen Metro 23",                manufacturer: "Fairchild", category: "Turboprop", seats: 19, speedKmh: 540, price: 40000, rangeKm: 2050, minRunwayM: 1180, fuelBurnKgPerHour: 360, built: 115   },


  { id: "F271", name: "Fokker F27-100",        manufacturer: "Fokker", category: "Turboprop", seats: 44, speedKmh: 430, price: 40000, rangeKm: 1713, minRunwayM: 1200, fuelBurnKgPerHour: 480, built: 84    },
  { id: "F272", name: "Fokker F27-200",        manufacturer: "Fokker", category: "Turboprop", seats: 44, speedKmh: 460, price: 40000, rangeKm: 1850, minRunwayM: 1200, fuelBurnKgPerHour: 500, built: 117   },
  { id: "F275", name: "Fokker F27-500",        manufacturer: "Fokker", category: "Turboprop", seats: 52, speedKmh: 460, price: 40000, rangeKm: 1926, minRunwayM: 1250, fuelBurnKgPerHour: 520, built: 123   },

  { id: "F281", name: "Fokker F28-1000",        manufacturer: "Fokker", category: "Regional jet", seats: 65, speedKmh: 843, price: 40000, rangeKm: 1850, minRunwayM: 1676, fuelBurnKgPerHour: 2050, built: 94    },
  { id: "F282", name: "Fokker F28-2000",        manufacturer: "Fokker", category: "Regional jet", seats: 79, speedKmh: 843, price: 40000, rangeKm: 1350, minRunwayM: 1650, fuelBurnKgPerHour: 2100, built: 10    },
  { id: "F283", name: "Fokker F28-3000",        manufacturer: "Fokker", category: "Regional jet", seats: 65, speedKmh: 843, price: 40000, rangeKm: 2740, minRunwayM: 1640, fuelBurnKgPerHour: 2050, built: 19    },
  { id: "F284", name: "Fokker F28-4000",        manufacturer: "Fokker", category: "Regional jet", seats: 85, speedKmh: 843, price: 40000, rangeKm: 1900, minRunwayM: 1676, fuelBurnKgPerHour: 2150, built: 112   },

  { id: "FO50", name: "Fokker F50",         manufacturer: "Fokker", category: "Turboprop",     seats: 52,  speedKmh:  500, price: 40000, rangeKm: 1700, minRunwayM: 1350, fuelBurnKgPerHour: 540, built: 213     },
  { id: "FO70", name: "Fokker F70",         manufacturer: "Fokker", category: "Regional jet",  seats: 79,  speedKmh:  845, price: 40000, rangeKm: 3410, minRunwayM: 1640, fuelBurnKgPerHour: 1900, built: 47     },
  { id: "F100", name: "Fokker F100",        manufacturer: "Fokker", category: "Regional jet",  seats: 107, speedKmh:  845, price: 40000, rangeKm: 3170, minRunwayM: 1520, fuelBurnKgPerHour: 2200, built: 283    },


  { id: "D228", name: "Dornier 228",            manufacturer: "Dornier", category: "Turboprop",    seats: 19, speedKmh: 413, price: 40000, rangeKm: 1037, minRunwayM: 790,  fuelBurnKgPerHour: 390, built: 245   },
  { id: "D229", name: "Dornier 228NG",          manufacturer: "Dornier", category: "Turboprop",    seats: 19, speedKmh: 413, price: 40000, rangeKm: 1740, minRunwayM: 613,  fuelBurnKgPerHour: 360, built: 25    },
  { id: "D328", name: "Dornier 328-100",        manufacturer: "Dornier", category: "Turboprop",    seats: 30, speedKmh: 620, price: 40000, rangeKm: 1650, minRunwayM: 1090, fuelBurnKgPerHour: 650, built: 35    },
  { id: "D329", name: "Dornier 328-110",        manufacturer: "Dornier", category: "Turboprop",    seats: 32, speedKmh: 620, price: 40000, rangeKm: 1852, minRunwayM: 1090, fuelBurnKgPerHour: 680, built: 72    },
  { id: "J328", name: "Dornier 328JET",         manufacturer: "Dornier", category: "Regional jet", seats: 32, speedKmh: 750, price: 40000, rangeKm: 2740, minRunwayM: 1370, fuelBurnKgPerHour: 780, built: 110   },


  { id: "L101", name: "Lockheed Martin L1011-1",          manufacturer: "Lockheed Martin", category: "Widebody", seats: 256, speedKmh: 890, price: 40000, rangeKm: 5315, minRunwayM: 2450, fuelBurnKgPerHour: 6500, built: 161   },
  { id: "L105", name: "Lockheed Martin L1011-50",         manufacturer: "Lockheed Martin", category: "Widebody", seats: 256, speedKmh: 890, price: 40000, rangeKm: 6110, minRunwayM: 2500, fuelBurnKgPerHour: 6550, built: 15    },
  { id: "L110", name: "Lockheed Martin L1011-100",        manufacturer: "Lockheed Martin", category: "Widebody", seats: 256, speedKmh: 890, price: 40000, rangeKm: 6780, minRunwayM: 2550, fuelBurnKgPerHour: 6700, built: 14    },
  { id: "L115", name: "Lockheed Martin L1011-150",        manufacturer: "Lockheed Martin", category: "Widebody", seats: 290, speedKmh: 890, price: 40000, rangeKm: 7000, minRunwayM: 2600, fuelBurnKgPerHour: 6750, built: 10    },
  { id: "L120", name: "Lockheed Martin L1011-200",        manufacturer: "Lockheed Martin", category: "Widebody", seats: 256, speedKmh: 890, price: 40000, rangeKm: 6820, minRunwayM: 2650, fuelBurnKgPerHour: 6850, built: 24    },
  { id: "L125", name: "Lockheed Martin L1011-250",        manufacturer: "Lockheed Martin", category: "Widebody", seats: 256, speedKmh: 890, price: 40000, rangeKm: 7400, minRunwayM: 2700, fuelBurnKgPerHour: 6900, built: 4     },
  { id: "L150", name: "Lockheed Martin L1011-500",        manufacturer: "Lockheed Martin", category: "Widebody", seats: 246, speedKmh: 890, price: 40000, rangeKm: 9900, minRunwayM: 2750, fuelBurnKgPerHour: 6600, built: 50    },


  { id: "D911", name: "DC9-11",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 80, speedKmh: 870, price: 40000, rangeKm: 2040, minRunwayM: 1850, fuelBurnKgPerHour: 2450, built: 29     },
  { id: "D912", name: "DC9-12",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 80, speedKmh: 870, price: 40000, rangeKm: 2100, minRunwayM: 1850, fuelBurnKgPerHour: 2450, built: 3      },
  { id: "D914", name: "DC9-14",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 80, speedKmh: 870, price: 40000, rangeKm: 2340, minRunwayM: 1950, fuelBurnKgPerHour: 2500, built: 54     },
  { id: "D915", name: "DC9-15",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 80, speedKmh: 870, price: 40000, rangeKm: 2500, minRunwayM: 2000, fuelBurnKgPerHour: 2550, built: 51     },
  { id: "D921", name: "DC9-21",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 80, speedKmh: 880, price: 40000, rangeKm: 2965, minRunwayM: 1520, fuelBurnKgPerHour: 2600, built: 10     },
  { id: "D931", name: "DC9-31",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 105, speedKmh: 880, price: 40000, rangeKm: 2630, minRunwayM: 2050, fuelBurnKgPerHour: 2650, built: 190   },
  { id: "D932", name: "DC9-32",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 105, speedKmh: 880, price: 40000, rangeKm: 3030, minRunwayM: 2150, fuelBurnKgPerHour: 2700, built: 390   },
  { id: "D933", name: "DC9-33",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 105, speedKmh: 880, price: 40000, rangeKm: 3300, minRunwayM: 2250, fuelBurnKgPerHour: 2750, built: 22    },
  { id: "D934", name: "DC9-34",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 105, speedKmh: 880, price: 40000, rangeKm: 3500, minRunwayM: 2300, fuelBurnKgPerHour: 2800, built: 19    },
  { id: "D941", name: "DC9-41",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 115, speedKmh: 880, price: 40000, rangeKm: 2850, minRunwayM: 2250, fuelBurnKgPerHour: 2850, built: 71    },
  { id: "D951", name: "DC9-51",        manufacturer: "Mcdonnell Douglas", category: "Regional jet", seats: 125, speedKmh: 880, price: 40000, rangeKm: 3030, minRunwayM: 2450, fuelBurnKgPerHour: 2950, built: 96    },

  { id: "D110", name: "DC10-10",        manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 270, speedKmh: 908, price: 40000, rangeKm: 6115, minRunwayM: 2600, fuelBurnKgPerHour: 6800, built: 122   },
  { id: "D115", name: "DC10-15",        manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 270, speedKmh: 908, price: 40000, rangeKm: 7000, minRunwayM: 2450, fuelBurnKgPerHour: 6900, built: 7     },
  { id: "D130", name: "DC10-30",        manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 270, speedKmh: 908, price: 40000, rangeKm: 9630, minRunwayM: 3100, fuelBurnKgPerHour: 7100, built: 164   },
  { id: "D13E", name: "DC10-30ER",      manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 270, speedKmh: 908, price: 40000, rangeKm: 10620, minRunwayM: 3200, fuelBurnKgPerHour: 7200, built: 11   },
  { id: "D140", name: "DC10-40",        manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 270, speedKmh: 908, price: 40000, rangeKm: 9265, minRunwayM: 3150, fuelBurnKgPerHour: 7300, built: 22    },
  { id: "D14D", name: "DC10-40D",       manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 310, speedKmh: 908, price: 40000, rangeKm: 6500, minRunwayM: 2800, fuelBurnKgPerHour: 7300, built: 20    },

  { id: "MD11", name: "MD-11",         manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 298, speedKmh: 945, price: 40000, rangeKm: 12670, minRunwayM: 2950, fuelBurnKgPerHour: 7600, built: 131   },
  { id: "MD1E", name: "MD-11ER",       manufacturer: "Mcdonnell Douglas", category: "Widebody", seats: 298, speedKmh: 945, price: 40000, rangeKm: 13410, minRunwayM: 3290, fuelBurnKgPerHour: 7800, built: 5     },

  { id: "MD81", name: "MD-81",       manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 155, speedKmh: 811, price: 40000, rangeKm: 2898, minRunwayM: 2100, fuelBurnKgPerHour: 2900, built: 80    },
  { id: "MD82", name: "MD-82",       manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 155, speedKmh: 811, price: 40000, rangeKm: 3800, minRunwayM: 2200, fuelBurnKgPerHour: 3100, built: 603   },
  { id: "MD83", name: "MD-83",       manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 155, speedKmh: 811, price: 40000, rangeKm: 4640, minRunwayM: 2300, fuelBurnKgPerHour: 3250, built: 277   },
  { id: "MD87", name: "MD-87",       manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 130, speedKmh: 812, price: 40000, rangeKm: 4440, minRunwayM: 1950, fuelBurnKgPerHour: 2750, built: 75    },
  { id: "MD88", name: "MD-88",       manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 155, speedKmh: 811, price: 40000, rangeKm: 3800, minRunwayM: 2200, fuelBurnKgPerHour: 3100, built: 158   },

  { id: "MD90", name: "MD-90-30",         manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 158, speedKmh: 812, price: 40000, rangeKm: 3860, minRunwayM: 2270, fuelBurnKgPerHour: 2450, built: 114   },
  { id: "MD9E", name: "MD-90-30ER",       manufacturer: "Mcdonnell Douglas", category: "Narrowbody", seats: 158, speedKmh: 812, price: 40000, rangeKm: 4425, minRunwayM: 2350, fuelBurnKgPerHour: 2500, built: 2     },


  { id: "SF34", name: "Saab 340A",           manufacturer: "Saab", category: "Turboprop", seats: 34, speedKmh: 467, price: 40000, rangeKm: 1300, minRunwayM: 1220, fuelBurnKgPerHour: 430, built: 159   },
  { id: "SF3B", name: "Saab 340B",           manufacturer: "Saab", category: "Turboprop", seats: 34, speedKmh: 502, price: 40000, rangeKm: 1520, minRunwayM: 1290, fuelBurnKgPerHour: 450, built: 200   },
  { id: "SF3P", name: "Saab 340B PLUS",      manufacturer: "Saab", category: "Turboprop", seats: 34, speedKmh: 502, price: 40000, rangeKm: 1732, minRunwayM: 1290, fuelBurnKgPerHour: 450, built: 100   },
  { id: "SF20", name: "Saab 2000",           manufacturer: "Saab", category: "Turboprop", seats: 50, speedKmh: 665, price: 40000, rangeKm: 2185, minRunwayM: 1300, fuelBurnKgPerHour: 980, built: 63    },

];

const USED_FOR_SALE_SHARE = 0.03;   // about this share of the aircraft still flying is for sale at any time
const USED_INACTIVE_YEARS = 30;     // years after the last delivery until most aircraft of a type are retired

// Which models can be bought how, and for how much.
//   status: "production"      = Buy New + Buy Used
//           "outOfProduction" = Buy Used only
//           "uncertified"     = Buy New only (long delivery)
//   priceNew:  price of a brand new plane
//   priceUsed: price of a young used plane (older ones get cheaper automatically)
// A model with no entry here counts as "production" and uses its old price field,
// so the game keeps working while you fill this in.
const MARKET = {
  AT42: { status: "outOfProduction", priceUsed: 1500000 }, 
  AT43: { status: "outOfProduction", priceUsed: 3500000 }, 
  AT47: { status: "outOfProduction", priceUsed: 4000000 }, 
  AT44: { status: "outOfProduction", priceUsed: 4500000 }, 
  AT45: { status: "outOfProduction", priceUsed: 9700000 }, 
  AT46: { status: "production",      priceNew: 21000000, priceUsed: 18000000 },  

  AT72: { status: "outOfProduction", priceUsed: 3200000 }, 
  AT73: { status: "outOfProduction", priceUsed: 4200000 }, 
  AT75: { status: "outOfProduction", priceUsed: 11500000 }, 
  AT76: { status: "production",      priceNew: 26000000, priceUsed: 22000000 },

  BCS1: { status: "production",      priceNew: 81000000, priceUsed: 74000000 },
  BCS3: { status: "production",      priceNew: 91500000, priceUsed: 86000000 },

  A30B: { status: "outOfProduction", priceUsed: 2500000 }, 
  A30C: { status: "outOfProduction", priceUsed: 3000000 }, 
  A30D: { status: "outOfProduction", priceUsed: 3500000 }, 
  A30E: { status: "outOfProduction", priceUsed: 5500000 }, 
  A30G: { status: "outOfProduction", priceUsed: 6000000 }, 
  A306: { status: "outOfProduction", priceUsed: 8000000 }, 
  A308: { status: "outOfProduction", priceUsed: 1500000 }, 

  A312: { status: "outOfProduction", priceUsed: 3500000 }, 
  A313: { status: "outOfProduction", priceUsed: 7500000 }, 

  A318: { status: "outOfProduction", priceUsed: 12000000 }, 
  A319: { status: "outOfProduction", priceUsed: 22000000 }, 
  A322: { status: "outOfProduction", priceUsed: 16000000 }, 
  A320: { status: "outOfProduction", priceUsed: 32000000 }, 
  A321: { status: "outOfProduction", priceUsed: 8500000 }, 
  A323: { status: "outOfProduction", priceUsed: 38500000 }, 

  A19N: { status: "production",      priceNew: 101500000, priceUsed: 86000000 },
  A20N: { status: "production",      priceNew: 110600000, priceUsed: 107000000 },
  A21N: { status: "production",      priceNew: 129500000, priceUsed: 123000000 },
  A22N: { status: "production",      priceNew: 134000000, priceUsed: 126000000 },
  A23N: { status: "production",      priceNew: 142000000, priceUsed: 135000000 },

  A332: { status: "outOfProduction",                      priceUsed: 66000000 }, 
  A333: { status: "outOfProduction",                      priceUsed: 75000000 }, 
  A338: { status: "production",      priceNew: 259900000, priceUsed: 240000000 },
  A339: { status: "production",      priceNew: 296400000, priceUsed: 280000000 },

  A342: { status: "outOfProduction",                      priceUsed: 18000000 }, 
  A343: { status: "outOfProduction",                      priceUsed: 22000000 }, 
  A345: { status: "outOfProduction",                      priceUsed: 42000000 }, 
  A346: { status: "outOfProduction",                      priceUsed: 58000000 }, 

  A359: { status: "production",      priceNew: 317400000, priceUsed: 310000000 },
  A351: { status: "production",      priceNew: 317400000, priceUsed: 310000000 },
  A352: { status: "production",      priceNew: 330000000, priceUsed: 310000000 },
  A35K: { status: "production",      priceNew: 366500000, priceUsed: 340000000 },
  A353: { status: "production",      priceNew: 380000000, priceUsed: 370000000 },

  A388: { status: "outOfProduction", priceUsed: 250000000 },


  B701: { status: "outOfProduction", priceUsed: 1200000 }, 
  B703: { status: "outOfProduction", priceUsed: 1500000 }, 
  B704: { status: "outOfProduction", priceUsed: 1800000 }, 
  B705: { status: "outOfProduction", priceUsed: 2500000 }, 
  B706: { status: "outOfProduction", priceUsed: 4500000 }, 

  B712: { status: "outOfProduction", priceUsed: 8500000 }, 

  B720: { status: "outOfProduction", priceUsed: 1200000 }, 

  B721: { status: "outOfProduction", priceUsed: 1500000 }, 
  B722: { status: "outOfProduction", priceUsed: 2200000 }, 
  B723: { status: "outOfProduction", priceUsed: 5000000 }, 

  B731: { status: "outOfProduction", priceUsed: 1000000 }, 
  B732: { status: "outOfProduction", priceUsed: 2500000 }, 
  B733: { status: "outOfProduction", priceUsed: 3500000 }, 
  B734: { status: "outOfProduction", priceUsed: 5500000 }, 
  B735: { status: "outOfProduction", priceUsed: 3400000 }, 
  B736: { status: "outOfProduction", priceUsed: 8500000 }, 
  B737: { status: "outOfProduction", priceUsed: 18000000 }, 
  B738: { status: "outOfProduction", priceUsed: 85000000 }, 
  B739: { status: "outOfProduction", priceUsed: 50000000 }, 
  B73A: { status: "outOfProduction", priceUsed: 100000000 }, 

  B37M: { status: "Production",      priceNew:  99700000,  priceUsed: 99000000 }, 
  B38M: { status: "Production",      priceNew:  121600000, priceUsed: 117000000 }, 
  B3AM: { status: "Production",      priceNew:  124800000, priceUsed: 121000000 }, 
  B39M: { status: "Production",      priceNew:  128900000, priceUsed: 124000000 }, 
  B3XM: { status: "uncertified",     priceNew:  134900000 },  

  B741: { status: "outOfProduction", priceUsed: 2500000 }, 
  B74A: { status: "outOfProduction", priceUsed: 2200000 }, 
  B74B: { status: "outOfProduction", priceUsed: 2800000 }, 
  B74C: { status: "outOfProduction", priceUsed: 3800000 }, 
  B742: { status: "outOfProduction", priceUsed: 4800000 }, 
  B74D: { status: "outOfProduction", priceUsed: 3500000 }, 
  B743: { status: "outOfProduction", priceUsed: 4500000 }, 
  B744: { status: "outOfProduction", priceUsed: 28000000 }, 
  B74E: { status: "outOfProduction", priceUsed: 6000000 }, 
  B748: { status: "outOfProduction", priceUsed: 100000000 }, 

  B752: { status: "outOfProduction", priceUsed: 10000000 }, 
  B753: { status: "outOfProduction", priceUsed: 11000000 }, 

  B762: { status: "outOfProduction", priceUsed: 4500000 }, 
  B76A: { status: "outOfProduction", priceUsed: 6500000 }, 
  B763: { status: "outOfProduction", priceUsed: 5500000 }, 
  B76B: { status: "outOfProduction", priceUsed: 12000000 }, 
  B764: { status: "outOfProduction", priceUsed: 14000000 }, 

  B772: { status: "outOfProduction", priceUsed: 8500000 }, 
  B77A: { status: "outOfProduction", priceUsed: 4500000 }, 
  B77B: { status: "outOfProduction", priceUsed: 6500000 }, 

  B773: { status: "outOfProduction", priceUsed: 3500000 }, 
  B77C: { status: "outOfProduction", priceUsed: 300000000 }, 

  B778: { status: "uncertified",     priceNew: 410200000 },  
  B779: { status: "uncertified",     priceNew: 442200000 },  

  B788: { status: "Production",      priceNew:  248000000,  priceUsed: 245000000 }, 
  B789: { status: "Production",      priceNew:  293000000,  priceUsed: 290000000 }, 
  B78X: { status: "Production",      priceNew:  338000000,  priceUsed: 335000000 }, 


  B461: { status: "outOfProduction", priceUsed: 3000000 }, 
  B462: { status: "outOfProduction", priceUsed: 4500000 }, 
  B463: { status: "outOfProduction", priceUsed: 5900000 }, 


  BE99: { status: "outOfProduction", priceUsed: 700000 }, 
  BE20: { status: "outOfProduction", priceUsed: 3500000 }, 
  B350: { status: "outOfProduction", priceUsed: 4000000 }, 
  B35I: { status: "outOfProduction", priceUsed: 6500000 }, 

  B19C: { status: "outOfProduction", priceUsed: 1800000 }, 
  B19D: { status: "outOfProduction", priceUsed: 3200000 }, 


  C408: { status: "Production",      priceNew:  8350000,  priceUsed: 8000000 }, 
  C208: { status: "Production",      priceNew:  2450000,  priceUsed: 2200000 }, 
  C2GC: { status: "outOfProduction", priceUsed: 2200000 }, 
  C2EX: { status: "Production",      priceNew:  2950000,  priceUsed: 2700000 }, 


  CRJ1: { status: "outOfProduction", priceUsed: 1500000 }, 
  CR1L: { status: "outOfProduction", priceUsed: 3200000 }, 
  CRJ2: { status: "outOfProduction", priceUsed: 5500000 }, 
  CR2L: { status: "outOfProduction", priceUsed: 7000000 }, 

  CRJ5: { status: "outOfProduction", priceUsed: 30500000 }, 

  CRJ7: { status: "outOfProduction", priceUsed: 12100000  }, 
  CR7E: { status: "outOfProduction", priceUsed: 15500000 }, 
  CR71: { status: "outOfProduction", priceUsed: 13100000  }, 
  CR7R: { status: "outOfProduction", priceUsed: 14200000  }, 
  CR72: { status: "outOfProduction", priceUsed: 13600000  }, 
  CR73: { status: "outOfProduction", priceUsed: 15700000  }, 

  CRJ9: { status: "outOfProduction", priceUsed: 26000000  }, 
  CR9E: { status: "outOfProduction", priceUsed: 29000000  }, 
  CR9L: { status: "outOfProduction", priceUsed: 33000000  }, 

  CRJX: { status: "outOfProduction", priceUsed: 38000000  }, 
  CRXR: { status: "outOfProduction", priceUsed: 39200000  }, 
  CRXL: { status: "outOfProduction", priceUsed: 35100000  }, 


  DH6A: { status: "outOfProduction", priceUsed: 1800000 }, 
  DH6B: { status: "outOfProduction", priceUsed: 2200000 }, 
  DH6C: { status: "outOfProduction", priceUsed: 4500000 }, 
  DH6D: { status: "Production",      priceNew:  7250000, priceUsed: 6800000 }, 

  DH7A: { status: "outOfProduction", priceUsed: 4000000 }, 
  DH7B: { status: "outOfProduction", priceUsed: 5000000 }, 


  FH27: { status: "outOfProduction", priceUsed: 1000000 }, 
  SW46: { status: "outOfProduction", priceUsed: 900000  }, 
  SW47: { status: "outOfProduction", priceUsed: 1200000 }, 
  SW43: { status: "outOfProduction", priceUsed: 1800000 }, 


  F271: { status: "outOfProduction", priceUsed: 1000000 }, 
  F272: { status: "outOfProduction", priceUsed: 1200000 }, 
  F275: { status: "outOfProduction", priceUsed: 1500000 }, 

  F281: { status: "outOfProduction", priceUsed: 1000000 }, 
  F282: { status: "outOfProduction", priceUsed: 1400000 }, 
  F283: { status: "outOfProduction", priceUsed: 1700000 }, 
  F284: { status: "outOfProduction", priceUsed: 2100000 }, 

  FO50: { status: "outOfProduction", priceUsed: 2800000 }, 
  FO70: { status: "outOfProduction", priceUsed: 4000000 }, 
  F100: { status: "outOfProduction", priceUsed: 5000000 }, 


  D228: { status: "outOfProduction", priceUsed: 2000000 }, 
  D229: { status: "outOfProduction", priceUsed: 4500000 }, 
  D328: { status: "outOfProduction", priceUsed: 3500000 }, 
  D329: { status: "outOfProduction", priceUsed: 4600000 }, 
  J328: { status: "outOfProduction", priceUsed: 5700000 }, 


  L101: { status: "outOfProduction", priceUsed: 3000000 }, 
  L105: { status: "outOfProduction", priceUsed: 3200000 }, 
  L110: { status: "outOfProduction", priceUsed: 3800000 }, 
  L115: { status: "outOfProduction", priceUsed: 4000000 }, 
  L120: { status: "outOfProduction", priceUsed: 5000000 }, 
  L125: { status: "outOfProduction", priceUsed: 5500000 }, 
  L150: { status: "outOfProduction", priceUsed: 7500000 }, 


  D810: { status: "outOfProduction", priceUsed: 1500000 }, 
  D820: { status: "outOfProduction", priceUsed: 1800000 }, 
  D830: { status: "outOfProduction", priceUsed: 2000000 }, 
  D840: { status: "outOfProduction", priceUsed: 2200000 }, 
  D850: { status: "outOfProduction", priceUsed: 2500000 }, 
  D861: { status: "outOfProduction", priceUsed: 3000000 }, 
  D862: { status: "outOfProduction", priceUsed: 3500000 }, 
  D863: { status: "outOfProduction", priceUsed: 4000000 }, 
  D871: { status: "outOfProduction", priceUsed: 6500000 }, 
  D872: { status: "outOfProduction", priceUsed: 7500000 }, 
  D873: { status: "outOfProduction", priceUsed: 8500000 }, 

  D911: { status: "outOfProduction", priceUsed: 1000000 }, 
  D912: { status: "outOfProduction", priceUsed: 1000000 }, 
  D914: { status: "outOfProduction", priceUsed: 1200000 }, 
  D915: { status: "outOfProduction", priceUsed: 1300000 }, 
  D921: { status: "outOfProduction", priceUsed: 1500000 }, 
  D931: { status: "outOfProduction", priceUsed: 1800000 }, 
  D932: { status: "outOfProduction", priceUsed: 2200000 }, 
  D933: { status: "outOfProduction", priceUsed: 2500000 }, 
  D934: { status: "outOfProduction", priceUsed: 2800000 }, 
  D941: { status: "outOfProduction", priceUsed: 2600000 }, 
  D951: { status: "outOfProduction", priceUsed: 3200000 }, 

  D110: { status: "outOfProduction", priceUsed: 3500000 }, 
  D115: { status: "outOfProduction", priceUsed: 4200000 }, 
  D130: { status: "outOfProduction", priceUsed: 5500000 }, 
  D13E: { status: "outOfProduction", priceUsed: 6500000 }, 
  D140: { status: "outOfProduction", priceUsed: 4500000 }, 
  D14D: { status: "outOfProduction", priceUsed: 4500000 }, 

  MD11: { status: "outOfProduction", priceUsed: 12000000 }, 
  MD1E: { status: "outOfProduction", priceUsed: 14000000 }, 

  MD81: { status: "outOfProduction", priceUsed: 1800000 }, 
  MD82: { status: "outOfProduction", priceUsed: 2200000 }, 
  MD83: { status: "outOfProduction", priceUsed: 2800000 }, 
  MD87: { status: "outOfProduction", priceUsed: 2500000 }, 
  MD88: { status: "outOfProduction", priceUsed: 2600000 }, 

  MD90: { status: "outOfProduction", priceUsed: 5500000 }, 
  MD9E: { status: "outOfProduction", priceUsed: 6500000 }, 

  SF34: { status: "outOfProduction", priceUsed: 2200000 }, 
  SF3B: { status: "outOfProduction", priceUsed: 3200000 }, 
  SF3P: { status: "outOfProduction", priceUsed: 4200000 }, 
  SF20: { status: "outOfProduction", priceUsed: 6500000 }, 

};

function marketInfo(model) {
  const entry = MARKET[model.id] || {};
  const status = entry.status || "production";
  return {
    status: status,
    priceNew:  status === "outOfProduction" ? null : (entry.priceNew  ?? model.price),
    priceUsed: status === "uncertified"     ? null : (entry.priceUsed ?? Math.round(model.price * 0.6)),
  };
}

// Routes you start the game with (pairs of airport ICAO codes), for example ["ENGM", "ENBR"].
// Empty means you start with no routes and open your own.
const STARTER_ROUTES = [];

// ---------- Map look ----------
// The map background (map.js). OpenFreeMap also has the styles liberty, positron, dark and fiord.
// In dark mode the map is darkened with a CSS filter (.map-tiles in style.css), so pick a light style here.
const MAP_BACKGROUND = {
  style: "https://tiles.openfreemap.org/styles/bright",
  // This credit must stay on the map: the licence of the map data asks for it
  credit: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> ' +
          '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> ' +
          'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  retrySeconds: 30,              // how long to wait before trying again if the background could not load
};

const MAP_STYLE = {
  planeIcon: "✈️",               // any emoji or text character
  planeSizesPx: [16, 22, 28, 36, 46],   // very small, small, medium, large, very large (the Settings slider): how many pixels an A320-sized plane gets
  planeSizeReferenceM: 38,       // the real size (metres) that gets the pixels above. Bigger planes get more, smaller ones fewer (sizes are in aircraft-sizes.js)
  planeMinSizePx: 8,             // the smallest a plane icon can get, so tiny planes stay visible
  planeRotationOffsetDeg: -45,   // ✈️ usually points north-east. Change this if your plane points the wrong way.
  keepRouteAfterLanding: true,   // true = the blue line stays until the next departure, false = it disappears when the plane lands
  parkedStackOffsetPx: 0,   // 0 = parked planes sit exactly on top of each other. Try 3 for a slight stack.

  // The planned route: thin gray dashed line
  plannedLine: { color: "#868686", weight: 2, opacity: 1.9, dashArray: "6 6" },

  // The part of the route already flown: thin light blue line
  flownLine: { color: "#17237d", weight: 3, opacity: 1 },

  // All your routes (Settings > Map > Show route lines): thinner, fainter gray dashed lines.
  // Clicking one shows info about the route.
  routeLine: { color: "#868686", weight: 1.5, opacity: 0.7, dashArray: "4 6" },
  routeLineHover: { color: "#b0b0b0", weight: 3, opacity: 1, dashArray: "4 6" },   // under the mouse
  routeLineClickPx: 14,          // how wide (pixels) the clickable area around a route line is

  // The part of a ferry flight (no passengers) already flown: orange
  ferryFlownLine: { color: "#e8a33d", weight: 2, opacity: 1 },
};

// ---------- Plane icons on the map ----------
// assignIcon("file in images", [model ids that use it])
const PLANE_ICONS = {};
function assignIcon(file, ids) { ids.forEach(id => { PLANE_ICONS[id] = file; }); }

assignIcon("C208.png", ["C208", "C2GC", "C2EX"]);
assignIcon("AT46.png", ["AT42", "AT43", "AT44", "AT45", "AT46", "AT47", "AT72", "AT73", "AT75", "AT76", "BE99", "BE20", "B350", "B35I", "B19C", "C408", "B19D", "DH6A", "DH6B", "DH6C", "DH6D", "DH7A", "DH7B", "DH8A", "DH8B", "DH8C", "DH8D", "DH8E", "E110", "E111", "E112", "E113", "E120", "E121", "FH27", "SW46", "SW47", "SW43", "F271", "F272", "F275", "FO50", "D228", "D229", "D328", "D329", "SF34", "SF3B", "SF3P", "SF20"]);
assignIcon("A320.png", ["A318", "A319", "A322", "A320", "A321", "A323", "A19N", "A20N", "A21N", "A22N", "A23N"]);
assignIcon("A333.png", ["A30B", "A30E", "A30C", "A30D", "A30G", "A306", "A308", "A312", "A313", "A332", "A333", "A338", "A339", "A359", "A351", "A352", "A35K", "A353", "B762", "B76A", "B763", "B76B", "B764", "B788", "B789", "B78X"]);
assignIcon("A345.png", ["A342", "A343", "A345", "A346", "B701", "B703", "B704", "B705", "B706", "D810", "D820", "D830", "D840", "D850", "D861", "D862", "D863", "D871", "D872", "D873"]);
assignIcon("E190.png", ["E170", "E171", "E172", "E173", "E175", "E176", "E177", "E178", "E190", "E191", "E192", "E195", "E196", "E197", "E275", "E290", "E295", "B731", "B732", "B733", "B735", "BCS1", "BCS3"]);
assignIcon("L101.png", ["L101", "L105", "L110", "L115", "L120", "L125", "L150", "D110", "D115", "D130", "D13E", "D140", "D14D", "MD11", "MD1E", "B720", "B721", "B722", "B723"]);
assignIcon("MD92.png", ["CRJ1", "CR1L", "CRJ2", "CR2L", "CRJ5", "CRJ7", "CR7E", "CR71", "CR7R", "CR72", "CR73", "CRJ9", "CR9E", "CR9L", "CRJX","CRXR", "CRXL", "E135", "E136", "E140", "E141", "E145", "E146", "E147", "E148", "E149", "E150", "E151", "F281", "F282", "F283", "F284", "FO70", "F100", "D911", "D912", "D914", "D915", "D921", "D931", "D932", "D933", "D934", "D941", "D951", "MD81", "MD82", "MD83", "MD87", "MD88", "MD90", "MD9E", "B712"]);
assignIcon("B742.png", ["B741", "B74A", "B74B", "B74C", "B742", "B74D", "B743", "B744", "B74E", "B748"]);



// Which way your icons point: 0 = up. If they point right use -90, left 90, down 180.
const PLANE_ICON_ROTATION_DEG = 0;

// ---------- Aircraft photos on the shop and Fleet cards ----------
// A model uses images/aircraft/<its id>.jpg by itself, so A20N gets A20N.jpg without a line here.
// To let other models use the same photo, add a line: assignPhoto("file in images/aircraft", [model ids that use it])
const AIRCRAFT_PHOTOS = {};
function assignPhoto(file, ids) { ids.forEach(id => { AIRCRAFT_PHOTOS[id] = file; }); }
function aircraftPhoto(modelId) { return `images/aircraft/${AIRCRAFT_PHOTOS[modelId] || modelId + ".jpg"}`; }


assignPhoto("AT43.jpg", ["AT42", "AT43", "AT47", "AT44"]);
assignPhoto("AT45.jpg", ["AT45"]);
assignPhoto("AT46.jpg", ["AT46"]);

assignPhoto("AT72.jpg", ["AT72", "AT73"]);
assignPhoto("AT75.jpg", ["AT75"]);
assignPhoto("AT76.jpg", ["AT76"]);


assignPhoto("BCS1.jpg", ["BCS1"]);
assignPhoto("BCS3.jpg", ["BCS3"]);

assignPhoto("A30B.jpg", ["A30B", "A30E", "A30C", "A30D", "A30G"]);
assignPhoto("A306.jpg", ["A306", "A308"]);

assignPhoto("A313.jpg", ["A312", "A313"]);

assignPhoto("A318.jpg", ["A318"]);

assignPhoto("A319.jpg", ["A319", "A322"]);

assignPhoto("A320.jpg", ["A320"]);

assignPhoto("A321.jpg", ["A321", "A323"]);

assignPhoto("A19N.jpg", ["A19N"]);

assignPhoto("A20N.jpg", ["A20N"]);

assignPhoto("A21N.jpg", ["A21N", "A22N", "A23N"]);

assignPhoto("A332.jpg", ["A332"]);
assignPhoto("A333.jpg", ["A333"]);

assignPhoto("A338.jpg", ["A338"]);
assignPhoto("A339.jpg", ["A339"]);

assignPhoto("A342.jpg", ["A342"]);
assignPhoto("A343.jpg", ["A343"]);
assignPhoto("A345.jpg", ["A345"]);
assignPhoto("A346.jpg", ["A346"]);

assignPhoto("A359.jpg", ["A359", "A351", "A352"]);
assignPhoto("A35K.jpg", ["A35K", "A353"]);

assignPhoto("A388.jpg", ["A388"]);


assignPhoto("B703.jpg", ["B701", "B703", "B704", "B705", "B706"]);

assignPhoto("B712.jpg", ["B712"]);

assignPhoto("B720.jpg", ["B720"]);

assignPhoto("B722.jpg", ["B721", "B722", "B723"]);

assignPhoto("B731.jpg", ["B731", "B732"]);
assignPhoto("B733.jpg", ["B733"]);
assignPhoto("B734.jpg", ["B734"]);
assignPhoto("B735.jpg", ["B735"]);
assignPhoto("B736.jpg", ["B736"]);
assignPhoto("B737.jpg", ["B737"]);
assignPhoto("B738.jpg", ["B738"]);
assignPhoto("B739.jpg", ["B739", "B73A"]);

assignPhoto("B37M.jpg", ["B37M"]);
assignPhoto("B38M.jpg", ["B38M", "B3AM"]);
assignPhoto("B39M.jpg", ["B39M"]);
assignPhoto("B3XM.jpg", ["B3XM"]);

assignPhoto("B741.jpg", ["B741", "B74A", "B74B", "B742", "B74D"]);
assignPhoto("B74C.jpg", ["B74C"]);
assignPhoto("B743.jpg", ["B743"]);
assignPhoto("B744.jpg", ["B744", "B74E"]);
assignPhoto("B748.jpg", ["B748"]);

assignPhoto("B752.jpg", ["B752"]);
assignPhoto("B753.jpg", ["B753"]);

assignPhoto("B762.jpg", ["B762", "B76A"]);
assignPhoto("B763.jpg", ["B763", "B76B"]);
assignPhoto("B764.jpg", ["B764"]);

assignPhoto("B772.jpg", ["B772", "B77A", "B77B"]);
assignPhoto("B773.jpg", ["B773", "B77C"]);
assignPhoto("B779.jpg", ["B778", "B779"]);

assignPhoto("B788.jpg", ["B788"]);
assignPhoto("B789.jpg", ["B789"]);
assignPhoto("B78X.jpg", ["B78X"]);


assignPhoto("B462.jpg", ["B461", "B462"]);
assignPhoto("B463.jpg", ["B463"]);


assignPhoto("BE99.jpg", ["BE20", "BE99"]);
assignPhoto("B35I.jpg", ["B350", "B35I"]);
assignPhoto("B19D.jpg", ["B19C", "B19D"]);


assignPhoto("CRJ1.jpg", ["CRJ1", "CR1L", "CRJ2", "CR2L"]);
assignPhoto("CRJ7.jpg", ["CRJ5", "CRJ7", "CR7E", "CR71", "CR7R", "CR72", "CR73"]);
assignPhoto("CRJ9.jpg", ["CRJ9", "CR9E", "CR9L"]);
assignPhoto("CRJX.jpg", ["CRJX", "CRXR", "CRXL"]);


assignPhoto("C208.jpg", ["C208", "C2GC", "C2EX"]);
assignPhoto("C408.jpg", ["C408"]);


assignPhoto("DH6A.jpg", ["DH6A", "DH6B"]);
assignPhoto("DH6C.jpg", ["DH6C"]);
assignPhoto("DH6D.jpg", ["DH6D"]);

assignPhoto("DH7A.jpg", ["DH7A", "DH7B"]);

assignPhoto("DH8A.jpg", ["DH8A", "DH8E", "DH8B"]);
assignPhoto("DH8C.jpg", ["DH8C"]);
assignPhoto("DH8D.jpg", ["DH8D"]);


assignPhoto("D873.jpg", ["D810", "D820", "D830", "D840", "D850", "D861", "D862", "D863", "D871", "D872", "D873"]);


assignPhoto("E110.jpg", ["E110", "E111", "E112", "E113"]);
assignPhoto("E120.jpg", ["E120", "E121"]);

assignPhoto("E135.jpg", ["E135", "E136"]);
assignPhoto("E140.jpg", ["E140", "E141"]);
assignPhoto("E145.jpg", ["E145", "E146", "E147", "E148", "E149", "E150", "E151"]);

assignPhoto("E170.jpg", ["E170", "E171", "E172", "E173"]);
assignPhoto("E175.jpg", ["E175", "E176", "E177", "E178"]);
assignPhoto("E190.jpg", ["E190", "E191", "E192"]);
assignPhoto("E195.jpg", ["E195", "E196", "E197"]);

assignPhoto("E275.jpg", ["E275"]);
assignPhoto("E290.jpg", ["E290"]);
assignPhoto("E295.jpg", ["E295"]);


assignPhoto("SW46.jpg", ["SW46", "SW47", "SW43"]);


assignPhoto("F271.jpg", ["FH27", "F271", "F272", "F275"]);

assignPhoto("F281.jpg", ["F281", "F282", "F283", "F284"]);

assignPhoto("FO50.jpg", ["FO50"]);
assignPhoto("FO70.jpg", ["FO70"]);
assignPhoto("F100.jpg", ["F100"]);


assignPhoto("D228.jpg", ["D228", "D229"]);
assignPhoto("D328.jpg", ["D328", "D329"]);
assignPhoto("J328.jpg", ["J328"]);


assignPhoto("L110.jpg", ["L101", "L105", "L110", "L115", "L120", "L125", "L150"]);


assignPhoto("D921.jpg", ["D911", "D912", "D914", "D915", "D921", "D931", "D932", "D933", "D934", "D941", "D951"]);

assignPhoto("D130.jpg", ["D110", "D115", "D130", "D13E", "D140", "D14D"]);

assignPhoto("MD11.jpg", ["MD11", "MD1E"]);

assignPhoto("MD82.jpg", ["MD81", "MD82", "MD83", "MD88"]);
assignPhoto("MD87.jpg", ["MD87"]);

assignPhoto("MD90.jpg", ["MD90", "MD9E"]);


assignPhoto("SF34.jpg", ["SF34", "SF3B", "SF3P"]);
assignPhoto("SF20.jpg", ["SF20"]);




// ---------- Production years (used aircraft can only be as old as the model really is) ----------
// built(first delivery year, last delivery year or null if still produced, [model ids])
const PRODUCTION_YEARS = {};
function built(first, last, ids) { ids.forEach(id => { PRODUCTION_YEARS[id] = [first, last]; }); }

// ATR
built(1984, 1985, ["AT42"]);
built(1985, 1996, ["AT43"]);
built(1987, 1996, ["AT47"]);
built(1995, 1996, ["AT44"]);
built(1994, 2012, ["AT45"]);
built(2010, null, ["AT46"]);

built(1989, 1997, ["AT72"]);
built(1992, 1998, ["AT73"]);
built(1996, 2012, ["AT75"]);
built(2009, null, ["AT76"]);


// Airbus
built(2016, null, ["BCS1", "BCS3"]);

built(1973, 1980, ["A30B", "A30E"]);
built(1976, 1980, ["A30C"]);
built(1979, 1980, ["A30D"]);
built(1980, 1984, ["A30G"]);
built(1984, 1988, ["A306"]);
built(1988, 2007, ["A308"]);

built(1983, 1988, ["A312"]);
built(1985, 1998, ["A313"]);

built(2003, 2013, ["A318"]);

built(1996, 2021, ["A319"]);
built(2003, 2008, ["A322"]);

built(1989, 2021, ["A320"]);

built(1994, 2003, ["A321"]);
built(1997, 2021, ["A323"]);

built(2019, null, ["A19N"]);

built(2016, null, ["A20N"]);

built(2017, null, ["A21N"]);
built(2018, null, ["A22N"]);
built(2024, null, ["A23N"]);

built(1998, 2019, ["A332"]);
built(1993, 2020, ["A333"]);
built(2020, null, ["A339"]);
built(2018, null, ["A338"]);

built(1993, 1997, ["A342"]);
built(1993, 2008, ["A343"]);
built(2003, 2012, ["A345"]);
built(2002, 2010, ["A346"]);

built(2014, null, ["A359"]);
built(2018, null, ["A351"]);
built(2018, 2018, ["A352"]);
built(2018, null, ["A35K"]);
built(2026, null, ["A353"]);

built(2007, 2021, ["A388"]);


// Boeing
built(1958, 1960, ["B701"]);
built(1959, 1963, ["B703"]);
built(1960, 1963, ["B704"]);
built(1962, 1975, ["B705"]);
built(1963, 1978, ["B706"]);

built(1999, 2006, ["B712"]);

built(1960, 1967, ["B720"]);

built(1963, 1972, ["B721"]);
built(1967, 1972, ["B722"]);
built(1972, 1984, ["B723"]);

built(1967, 1969, ["B731"]);
built(1967, 1988, ["B732"]);
built(1984, 1999, ["B733"]);
built(1988, 2000, ["B734"]);
built(1990, 1999, ["B735"]);
built(1998, 2020, ["B736"]);
built(1998, 2020, ["B737"]);
built(1998, 2020, ["B738"]);
built(2001, 2005, ["B739"]);
built(2007, 2019, ["B73A"]);

built(2026, null, ["B37M"]);
built(2017, null, ["B38M"]);
built(2021, null, ["B3AM"]);
built(2018, null, ["B39M"]);
built(2026, null, ["B3XM"]);

built(1970, 1976, ["B741"]);
built(1973, 1985, ["B74A"]);
built(1979, 1982, ["B74B"]);
built(1976, 1989, ["B74C"]);
built(1971, 1991, ["B742"]);
built(1971, 1991, ["B74D"]);
built(1983, 1990, ["B743"]);
built(1989, 2005, ["B744"]);
built(1991, 1996, ["B74E"]);
built(2012, 2017, ["B748"]);

built(1982, 2005, ["B752"]);
built(1999, 2004, ["B753"]);

built(1982, 1994, ["B762"]);
built(1984, 2008, ["B76A"]);
built(1986, 2001, ["B763"]);
built(1988, 2014, ["B76B"]);
built(2000, 2002, ["B764"]);

built(1995, 2007, ["B772"]);
built(1997, 2013, ["B77A"]);
built(2006, 2021, ["B77B"]);
built(1998, 2006, ["B773"]);
built(2004, 2024, ["B77C"]);

built(2026, null, ["B778"]);
built(2026, null, ["B779"]);

built(2011, null, ["B788"]);
built(2014, null, ["B789"]);
built(2018, null, ["B78X"]);


// British Aerospace
built(1983, 1992, ["B461"]);
built(1983, 1993, ["B462"]);
built(1988, 1993, ["B463"]);


// Beechcraft
built(1968, 1986, ["BE99"]);
built(1981, 2009, ["BE20"]);
built(1984, 1994, ["B350"]);
built(2009, 2020, ["B35I"]);

built(1984, 1991, ["B19C"]);
built(1991, 2002, ["B19D"]);


// Bombardier
built(1992, 1996, ["CRJ1"]);
built(1992, 1996, ["CR1L"]);
built(1996, 2006, ["CRJ2"]);
built(1996, 2006, ["CR2L"]);

built(2019, 2026, ["CRJ5"]);

built(2001, 2020, ["CRJ7"]);
built(2001, 2020, ["CR7E"]);
built(2001, 2020, ["CR71"]);
built(2001, 2020, ["CR7R"]);
built(2001, 2020, ["CR72"]);
built(2001, 2020, ["CR73"]);

built(2003, 2021, ["CRJ9"]);
built(2003, 2021, ["CR9E"]);
built(2003, 2021, ["CR9L"]);

built(2010, 2020, ["CRJX"]);
built(2010, 2020, ["CRXR"]);
built(2010, 2020, ["CRXL"]);


// Cessna
built(2023, null, ["C408"]);
built(1984, null, ["C208"]);
built(1990, 2013, ["C2GC"]);
built(2013, null, ["C2EX"]);


// DHC 6
built(1966, 1968, ["DH6A"]);
built(1968, 1969, ["DH6B"]);
built(1969, 1988, ["DH6C"]);
built(2010, null, ["DH6D"]);

// DHC 7
built(1978, 1986, ["DH7A"]);
built(1986, 1988, ["DH7B"]);

// Dash 8
built(1984, 2005, ["DH8A"]);
built(1996, 2005, ["DH8E"]);
built(1995, 2009, ["DH8B"]);
built(1989, 2009, ["DH8C"]);
built(2000, 2022, ["DH8D"]);


// Douglas
built(1958, 1960, ["D810"]);
built(1959, 1961, ["D820"]);
built(1959, 1961, ["D830"]);
built(1960, 1962, ["D840"]);
built(1961, 1966, ["D850"]);
built(1966, 1971, ["D861"]);
built(1966, 1972, ["D862"]);
built(1967, 1972, ["D863"]);
built(1982, 1986, ["D871"]);
built(1982, 1986, ["D872"]);
built(1982, 1986, ["D873"]);


// Embraer
built(1973, 1990, ["E110"]);
built(1973, 1976, ["E111"]);
built(1974, 1978, ["E112"]);
built(1980, 1990, ["E113"]);
built(1985, 1993, ["E120"]);
built(1993, 2001, ["E121"]);

built(1999, 2013, ["E135"]);
built(1999, 2013, ["E136"]);

built(2001, 2003, ["E140"]);
built(2001, 2003, ["E141"]);

built(1996, 2013, ["E145"]);
built(1997, 2005, ["E146"]);
built(1998, 2006, ["E147"]);
built(1998, 2016, ["E148"]);
built(1999, 2005, ["E149"]);
built(2000, 2006, ["E150"]);
built(2002, 2013, ["E151"]);

built(2004, 2017, ["E170"]);
built(2004, 2017, ["E171"]);
built(2005, 2017, ["E172"]);
built(2005, 2017, ["E173"]);

built(2005, null, ["E175"]);
built(2005, null, ["E176"]);
built(2006, null, ["E177"]);
built(2017, null, ["E178"]);

built(2005, 2021, ["E190"]);
built(2005, 2021, ["E191"]);
built(2007, 2021, ["E192"]);
built(2006, 2020, ["E195"]);
built(2006, 2020, ["E196"]);
built(2008, 2020, ["E197"]);

built(2026, null, ["E275"]);
built(2018, null, ["E290"]);
built(2019, null, ["E295"]);


// Fairchild
built(1966, 1968, ["FH27"]);
built(1969, 1981, ["SW46"]);
built(1980, 1998, ["SW47"]);
built(1990, 2001, ["SW43"]);


// Fokker
built(1955, 1987, ["F271"]);
built(1955, 1987, ["F272"]);
built(1955, 1987, ["F275"]);

built(1967, 1978, ["F281"]);
built(1971, 1972, ["F282"]);
built(1978, 1983, ["F283"]);
built(1976, 1987, ["F284"]);

built(1985, 1997, ["FO50"]);
built(1993, 1997, ["FO70"]);
built(1986, 1997, ["F100"]);


// Dornier
built(1981, 1998, ["D228"]);
built(2009, null, ["D229"]);
built(1991, 2000, ["D328"]);
built(1993, 2000, ["D329"]);
built(1998, 2002, ["J328"]);


// Lockheed Martin
built(1970, 1981, ["L101"]);
built(1972, 1981, ["L105"]);
built(1973, 1981, ["L110"]);
built(1974, 1982, ["L115"]);
built(1976, 1982, ["L120"]);
built(1978, 1982, ["L125"]);
built(1978, 1984, ["L150"]);


// Mcdonnell Douglas
built(1965, 1966, ["D911"]);
built(1965, 1966, ["D912"]);
built(1965, 1968, ["D914"]);
built(1966, 1968, ["D915"]);
built(1968, 1969, ["D921"]);
built(1966, 1974, ["D931"]);
built(1967, 1982, ["D932"]);
built(1968, 1973, ["D933"]);
built(1975, 1982, ["D934"]);
built(1967, 1979, ["D941"]);
built(1974, 1981, ["D951"]);

built(1970, 1981, ["D110"]);
built(1981, 1982, ["D115"]);
built(1972, 1988, ["D130"]);
built(1981, 1988, ["D13E"]);
built(1972, 1974, ["D140"]);
built(1975, 1978, ["D14D"]);

built(1988, 1998, ["MD11"]);
built(1995, 1997, ["MD1E"]);

built(1979, 1994, ["MD81"]);
built(1981, 1997, ["MD82"]);
built(1984, 1999, ["MD83"]);
built(1986, 1992, ["MD87"]);
built(1987, 1997, ["MD88"]);

built(1993, 2000, ["MD90"]);
built(1996, 1998, ["MD9E"]);


// Saab
built(1983, 1989, ["SF34"]);
built(1989, 1994, ["SF3B"]);
built(1994, 1999, ["SF3P"]);
built(1992, 1999, ["SF20"]);




// ---------- Bases and hubs ----------
// openCost / dailyCost are for an airport of size 1. Bigger airports cost more (HUB_SIZE_GROWTH per size point).
// feeFactor / maintFactor: landing fees and maintenance checks cost this share of the normal price.
// demandBonus: extra passengers on routes that start or end at the airport (0.05 = +5%).
const HUB_TIERS = {
  base: { name: "Base", openCost: 500000,  dailyCost: 1000,  feeFactor: 0.9,  maintFactor: 0.9, demandBonus: 0.05 },
  hub:  { name: "Hub",  openCost: 5000000, dailyCost: 15000, feeFactor: 0.75, maintFactor: 0.8, demandBonus: 0.15 },
};
const HUB_SIZE_GROWTH = 1.45;    // each airport size point makes the costs this many times higher
const HUB_CLOSE_FRACTION = 0.5;  // closing a hub costs this share of what it cost to open

// ---------- Flight profile (see flight-profile.js) ----------
// Minutes per aircraft category. To change one model, add climbMinutes, descentMinutes,
// taxiOutMinutes or taxiInMinutes to its line in PLANE_MODELS.
// The taxi times are for an airport of size 5: bigger airports take longer, smaller ones less.
const FLIGHT_PROFILE_DEFAULTS = {
  "Turboprop":    { climb: 14, descent: 11, taxiOut: 6,  taxiIn: 4 },
  "Regional jet": { climb: 18, descent: 15, taxiOut: 8,  taxiIn: 5 },
  "Narrowbody":   { climb: 22, descent: 20, taxiOut: 10, taxiIn: 6 },
  "Widebody":     { climb: 28, descent: 24, taxiOut: 13, taxiIn: 8 },
};
const SPEED_RAMP_EXPONENT = 0.5;   // 0.5 = quick acceleration at first, then easing off (average = 2/3 of cruise speed). 1 = steady.
const MIN_AIRBORNE_MINUTES = 12;   // the shortest time in the air, so very short hops are not unrealistically quick
const TAXI_SIZE_BASE = 0.4;        // taxi time = base time x (TAXI_SIZE_BASE + TAXI_SIZE_PER_POINT x airport size)
const TAXI_SIZE_PER_POINT = 0.12;
const TAXI_FUEL_FACTOR = 0.15;     // taxiing burns this share of the cruise fuel per hour
// ---------- Flight info card (click a flying plane on the map, see flight-info.js) ----------
// Cruise altitude in feet per aircraft category. To change one model, add cruiseAltFt to its line in PLANE_MODELS.
// Short flights do not climb this high: they level off lower (see flightStateAt in flight-profile.js).
const CRUISE_ALTITUDE_FT = {
  "Turboprop":    24000,
  "Regional jet": 35000,
  "Narrowbody":   36000,
  "Widebody":     38000,
};
const MIN_CRUISE_ALTITUDE_FT = 3000;   // even the shortest hop climbs at least this high

// Climb and descent rates in feet per minute at each altitude, like real airliners fly them.
// Each line is [altitude in ft, rate in ft/min]; between two lines the rate changes smoothly.
// Climb: strong near the ground, weaker high up where the air is thin.
// Descent: about 2,000-2,300 ft/min high up, slower below 10,000 ft (250 knot limit),
// and about 700-800 ft/min on the final approach (a 3° glide path).
const CLIMB_RATE_FPM = {
  "Turboprop":    [[0, 1700], [10000, 1400], [17000, 1100], [24000, 600], [27000, 300]],
  "Regional jet": [[0, 2800], [10000, 2500], [20000, 2000], [30000, 1400], [35000, 900], [41000, 300]],
  "Narrowbody":   [[0, 2600], [10000, 2400], [20000, 2000], [30000, 1300], [36000, 800], [41000, 300]],
  "Widebody":     [[0, 2400], [10000, 2200], [20000, 1800], [30000, 1300], [38000, 700], [43000, 300]],
};
const DESCENT_RATE_FPM = {
  "Turboprop":    [[0, 650], [2000, 700], [3000, 900], [10000, 1300], [27000, 1600]],
  "Regional jet": [[0, 750], [2000, 800], [3000, 1100], [10000, 1500], [12000, 2000], [43000, 2300]],
  "Narrowbody":   [[0, 750], [2000, 800], [3000, 1100], [10000, 1500], [12000, 2000], [43000, 2300]],
  "Widebody":     [[0, 750], [2000, 800], [3000, 1100], [10000, 1500], [12000, 2000], [43000, 2300]],
};
const ROTATE_SPEED_SHARE = 0.3;        // the plane lifts off (and touches down) at this share of its cruise speed
const TAXI_SPEED_KMH = 30;             // shown while taxiing (about 16 knots)
