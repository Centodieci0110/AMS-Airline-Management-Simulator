// ---------- The cabin map: the cabin seen from above, one seat at a time (used in seating.js) ----------
// How many seats there are side by side in economy. "3-3" = 3 seats, aisle, 3 seats.
// A model that is not listed gets a guess based on how many seats it has.
const CABIN_LAYOUTS = {};
function cabin(economy, ids) { ids.split(" ").forEach(id => { CABIN_LAYOUTS[id] = { economy: economy }; }); }

cabin("1-1", "BE99 BE20 B350 B35I B19C B19D SW46 SW47 SW43 D228 D229");
cabin("1-2", "C408 C208 C2GC C2EX DH6A DH6B DH6C DH6D E110 E111 E112 E113 E120 E121 D328 D329 J328 SF34 SF3B SF3P SF20 " +
             "E135 E136 E140 E141 E145 E146 E147 E148 E149 E150 E151");
cabin("2-2", "AT42 AT43 AT47 AT44 AT45 AT46 AT72 AT73 AT75 AT76 DH7A DH7B DH8A DH8E DH8B DH8C DH8D FH27 F271 F272 F275 FO50 " +
             "CRJ1 CR1L CRJ2 CR2L CRJ5 CRJ7 CR7E CR71 CR7R CR72 CR73 CRJ9 CR9E CR9L CRJX CRXR CRXL " +
             "E170 E171 E172 E173 E175 E176 E177 E178 E190 E191 E192 E195 E196 E197 E275 E290 E295");
cabin("2-3", "BCS1 BCS3 B712 F281 F282 F283 F284 FO70 F100 D911 D912 D914 D915 D921 D931 D932 D933 D934 D941 D951 " +
             "MD81 MD82 MD83 MD87 MD88 MD90 MD9E");
cabin("3-3", "A318 A319 A322 A320 A321 A323 A19N A20N A21N A22N A23N " +
             "B701 B703 B704 B705 B706 B720 B721 B722 B723 B731 B732 B733 B734 B735 B736 B737 B738 B739 B73A " +
             "B37M B38M B3AM B39M B3XM B752 B753 B461 B462 B463 " +
             "D810 D820 D830 D840 D850 D861 D862 D863 D871 D872 D873");
cabin("2-3-2", "B762 B76A B763 B76B B764");
cabin("2-4-2", "A30B A30C A30D A30E A30G A306 A308 A312 A313 A332 A338 A342 A345");
cabin("2-5-2", "L101 L105 L110 L115 L120 L125 L150 D110 D115 D130 D13E D140 D14D MD11 MD1E");
cabin("3-3-3", "A333 A339 A343 A346 A359 A351 A352 A35K A353 B788 B789 B78X");
cabin("3-4-3", "B772 B77A B77B B773 B77C B778 B779 A388 B741 B74A B74B B74C B742 B74D B743 B744 B74E B748");

// Aircraft with an upper deck: its seats side by side, and its share of all economy seats
function upperDeck(economy, share, ids) {
  ids.split(" ").forEach(id => { CABIN_LAYOUTS[id].upper = { economy: economy, share: share }; });
}
upperDeck("2-4-2", 0.37, "A388");
upperDeck("3-3", 0.07, "B741 B74A B74B B74C B742 B74D");
upperDeck("3-3", 0.15, "B743 B744 B74E B748");

// The other classes have fewer and wider seats side by side. The key is the number side by side in economy.
const CLASS_LAYOUTS = {
  premium:  { 2: "1-1", 3: "1-1", 4: "1-2", 5: "2-2", 6: "2-2", 7: "2-2-2", 8: "2-3-2", 9: "2-3-2", 10: "2-4-2" },
  business: { 2: "1-1", 3: "1-1", 4: "1-2", 5: "2-2", 6: "2-2", 7: "1-2-1", 8: "1-2-1", 9: "1-2-1", 10: "1-2-1" },
  first:    { 2: "1-1", 3: "1-1", 4: "1-1", 5: "1-1", 6: "1-1", 7: "1-1-1", 8: "1-2-1", 9: "1-2-1", 10: "1-2-1" },
};

function seatsAcross(layout) { return layout.split("-").reduce((sum, n) => sum + Number(n), 0); }

function guessLayout(capacity) {
  if (capacity <= 20) return "1-1";
  if (capacity <= 40) return "1-2";
  if (capacity <= 90) return "2-2";
  return capacity <= 240 ? "3-3" : "3-3-3";
}

// The layout of a class: cabinLayout("A20N", 180, "business") = "2-2"
function cabinLayout(modelId, capacity, classId) {
  const economy = (CABIN_LAYOUTS[modelId] || {}).economy || guessLayout(capacity);
  return classLayout(economy, classId);
}

function classLayout(economy, classId) {
  return classId === "economy" ? economy : CLASS_LAYOUTS[classId][seatsAcross(economy)];
}

// ---------- Placing the rows ----------
// Lengths are counted in economy rows. Classes go from the nose to the tail, first class in front.
// When the main deck is full, the rest sits on the upper deck (if there is one).
function cabinDecks(modelId, capacity, config) {
  const spec = CABIN_LAYOUTS[modelId] || { economy: guessLayout(capacity) };
  const upperSeats = spec.upper ? Math.round(capacity * spec.upper.share) : 0;
  const deck = (name, economy, seats) => ({
    name: name, economy: economy, length: Math.ceil(seats / seatsAcross(economy)), used: 0, rows: [],
  });
  const decks = [deck("Main deck", spec.economy, capacity - upperSeats)];
  if (spec.upper) decks.push(deck("Upper deck", spec.upper.economy, upperSeats));

  let d = 0;
  [...CLASS_IDS].reverse().forEach(id => {
    let left = config[id] || 0;
    while (left > 0) {
      const rowOn = deck => {
        const layout = classLayout(deck.economy, id);
        return { layout: layout, length: seatsAcross(layout) * spaceOf(id) / seatsAcross(deck.economy) };
      };
      let row = rowOn(decks[d]);
      // 0.5: a half-filled last row may still go here
      if (d + 1 < decks.length && decks[d].used + row.length > decks[d].length + 0.5) row = rowOn(decks[++d]);
      const seats = Math.min(left, seatsAcross(row.layout));
      decks[d].rows.push({ classId: id, layout: row.layout, at: decks[d].used, length: row.length, seats: seats });
      decks[d].used += row.length;
      left -= seats;
    }
  });
  return decks;
}

// ---------- Drawing ----------
const CABIN_ROW = 1.7;      // length of an economy row, in seat widths
const CABIN_AISLE = 0.9;    // width of an aisle, in seat widths

function deckSvg(deck) {
  const aisles = deck.economy.split("-").length - 1;
  const width = seatsAcross(deck.economy) + aisles * CABIN_AISLE;
  const length = Math.max(deck.length, deck.used) * CABIN_ROW;
  const nose = width * 1.1, tail = width * 1.3, wing = width * 0.45;
  const end = length + 1;
  const num = n => n.toFixed(2);

  const seats = deck.rows.map(row => {
    const blocks = row.layout.split("-").map(Number);
    const across = seatsAcross(row.layout);
    const size = (width - (blocks.length - 1) * CABIN_AISLE) / across;   // premium seats are wider
    const pitch = row.length * CABIN_ROW;
    let y = 0, left = row.seats, out = "";
    blocks.forEach(n => {
      for (let i = 0; i < n; i++, y += size) {
        if (left-- <= 0) continue;
        out += `<rect class="seg-${row.classId}" x="${num(row.at * CABIN_ROW + pitch * 0.12)}" y="${num(y + size * 0.1)}" ` +
               `width="${num(pitch * 0.76)}" height="${num(size * 0.8)}" rx="0.22"/>`;
      }
      y += CABIN_AISLE;
    });
    return out;
  }).join("");

  const w = width + 0.5;
  const hull = `M0 -0.5 H${num(end)} Q${num(end + tail * 0.6)} -0.3 ${num(end + tail)} ${num(width / 2 - 0.5)} ` +
    `V${num(width / 2 + 0.5)} Q${num(end + tail * 0.6)} ${num(width + 0.3)} ${num(end)} ${num(w)} ` +
    `H0 C${num(-nose * 0.7)} ${num(w)} ${num(-nose)} ${num(width * 0.7)} ${num(-nose)} ${num(width / 2)} ` +
    `C${num(-nose)} ${num(width * 0.3)} ${num(-nose * 0.7)} -0.5 0 -0.5 Z`;
  const wx = length * 0.4, ww = length * 0.2;
  const wings = `<path class="cabin-wing" d="M${num(wx)} -0.5 L${num(wx + wing)} ${num(-0.5 - wing)} H${num(wx + ww + wing * 0.4)} L${num(wx + ww)} -0.5 Z ` +
    `M${num(wx)} ${num(w)} L${num(wx + wing)} ${num(w + wing)} H${num(wx + ww + wing * 0.4)} L${num(wx + ww)} ${num(w)} Z"/>`;
  return `<svg viewBox="${num(-nose - 0.5)} ${num(-1 - wing)} ${num(nose + end + tail + 1)} ${num(width + 2 + wing * 2)}" aria-hidden="true">` +
    `${deck.name === "Main deck" ? wings : ""}<path class="cabin-hull" d="${hull}"/>${seats}</svg>`;
}

function cabinMapHtml(modelId, capacity, config) {
  const decks = cabinDecks(modelId, capacity, config);
  return decks.reverse().map(deck =>
    (decks.length > 1 ? `<div class="cabin-deck-name">${deck.name}</div>` : "") + deckSvg(deck)).join("");
}
