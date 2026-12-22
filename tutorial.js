// ---------- The tutorial: takes a new player to their first flight ----------
// A small card tells the player what to do next, and a blue ring shows where to click.
// The player does it for real: the next step comes by itself once the step is done.
//
// state.tutorial = { stage, planeId, replay }
//   stage "welcome" -> "route" (open a route) -> "depart" (send the plane off) -> "done"
//   null = no tutorial. Only new games start with one, so saves from before it never get it.
//   replay = started from Settings: every step also has a Next button, which changes nothing in the airline.
const TUTORIAL_STEPS = 5;          // the number in "Step 2 of 5"
const TUTORIAL_CHECK_MS = 200;     // how often it looks at what the player has done

let tutorialTimer = null;
let tutorialShown = "";            // the step on the card now, so it is only redrawn after a change
let tutorialTarget = null;         // the element the ring is around
let tutorialIdeas = {};            // airport id -> suggested first destinations (worked out once)

// Called by main.js when there is no saved game
function startNewGameTutorial() {
  state.tutorial = { stage: "welcome", planeId: null, replay: false };
}

function loadTutorial(saved) {
  const t = saved.tutorial;
  state.tutorial = (t && ["welcome", "route", "depart", "done"].includes(t.stage)) ? t : null;
}

// Called once when the game starts
function buildTutorial() {
  const ring = document.createElement("div");
  ring.id = "tutorial-ring";
  ring.className = "hidden";
  const card = document.createElement("div");
  card.id = "tutorial-card";
  card.className = "hidden";
  card.setAttribute("role", "region");
  card.setAttribute("aria-label", "Tutorial");
  card.setAttribute("aria-live", "polite");
  document.body.append(ring, card);

  document.getElementById("tutorial-replay").addEventListener("click", () => {
    closePanel();
    state.tutorial = { stage: "welcome", planeId: null, replay: true };
    runTutorial();
  });
  // Follow the page at once when it scrolls or changes size
  window.addEventListener("resize", placeTutorial);
  document.addEventListener("scroll", placeTutorial, true);

  if (state.tutorial) runTutorial();
}

function runTutorial() {
  clearInterval(tutorialTimer);
  tutorialShown = "";
  tutorialTimer = setInterval(updateTutorial, TUTORIAL_CHECK_MS);
  updateTutorial();
}

function endTutorial() {
  state.tutorial = null;
  clearInterval(tutorialTimer);
  tutorialTarget = null;
  document.getElementById("tutorial-ring").classList.add("hidden");
  document.getElementById("tutorial-card").classList.add("hidden");
  saveGame();
}

// Called by createRoute() in pages.js
function tutorialRouteCreated(plane) {
  if (!state.tutorial || state.tutorial.stage !== "route") return;
  state.tutorial.stage = "depart";
  state.tutorial.planeId = plane.id;
}

// The flight at the end of a new player's tutorial
function isTutorialFlight(plane) {
  const t = state.tutorial;
  return Boolean(t) && !t.replay && t.stage === "depart" && t.planeId === plane.id;
}

// true while the tutorial card is on the screen
function isTutorialOpen() {
  const card = document.getElementById("tutorial-card");
  return Boolean(card) && !card.classList.contains("hidden");
}

// ---------- Which step is it? ----------
function isShown(id) {
  return !document.getElementById(id).classList.contains("hidden");
}

// "Stockholm, Copenhagen or Amsterdam": big airports close by that the plane can fly to
function firstDestinations(plane) {
  const from = AIRPORT_BY_ID[plane.locationId];
  if (tutorialIdeas[from.id]) return tutorialIdeas[from.id];
  const nearby = AIRPORTS
    .filter(a => a.id !== from.id && a.size >= 8 && a.city !== from.city)
    .map(a => ({ airport: a, km: Math.round(haversineKm(from, a)) }))
    .filter(x => x.km >= 200)
    .sort((x, y) => x.km - y.km);
  const cities = [];
  for (const { airport, km } of nearby) {
    if (cities.length === 3) break;
    if (cities.includes(airport.city)) continue;
    if (!whyCannotFly(plane, { aId: from.id, bId: airport.id, distanceKm: km })) cities.push(airport.city);
  }
  return tutorialIdeas[from.id] = cities.length > 1
    ? `${cities.slice(0, -1).join(", ")} or ${cities[cities.length - 1]}`
    : cities[0] || "";
}

// What is wrong with the airports in the New Route window, or ""
function newRouteProblem(plane, fromId, toId) {
  if (fromId === toId) return "From and To are the same airport.";
  const distanceKm = Math.round(haversineKm(AIRPORT_BY_ID[fromId], AIRPORT_BY_ID[toId]));
  return whyCannotFly(plane, { aId: fromId, bId: toId, distanceKm: distanceKm });
}

// The step to show now: { id, step, title, text, target, buttons }. null = show nothing for a moment.
// It is worked out from what is open on the screen, so closing a window simply goes back a step.
function tutorialStep() {
  const t = state.tutorial;
  const byId = id => document.getElementById(id);

  if (t.stage === "welcome") {
    return {
      id: "welcome",
      title: "Welcome, captain!",
      text: `You now run your own airline. Let's get ${t.replay ? "a" : "your first"} plane in the air. It takes about two minutes.`,
      nameBox: !t.replay,
      buttons: [["Start", () => { t.stage = "route"; }, true], ["Skip tutorial", endTutorial]],
    };
  }

  // Another window is open (the shop, seating ...): wait until it is closed
  const others = [...document.querySelectorAll(".picker:not(.hidden)")]
    .filter(el => el.id !== "new-route-dialog" && el.id !== "airport-picker");
  if (others.length > 0) return null;

  let plane = planeById(t.planeId);
  if (t.stage === "depart" && !t.replay && (!plane || !getRoute(plane))) t.stage = "route";   // sold, or the route was closed
  if (t.stage === "depart" && plane && plane.status !== "idle") t.stage = "done";
  if (t.stage === "done") return tutorialDoneStep(plane);

  if (openPanel !== "routes") {
    return {
      id: "open-routes", step: 1,
      title: "Open the Routes page",
      text: "Planes earn money by flying routes. This is where you set them up.",
      target: document.querySelector('#sidebar [data-panel="routes"]'),
      next: () => showPanel("routes"),
    };
  }

  if (t.stage === "depart") {
    const row = plane && planeUI[plane.id] ? planeUI[plane.id].row : null;
    if (plane && plane.grounded) {
      return {
        id: "unground", step: 5,
        title: "Let the plane fly again",
        text: `${plane.name} is grounded, so it stays where it is. Press Unground.`,
        target: row.ground,
      };
    }
    const ferry = plane && !isAtRouteEnd(plane);
    return {
      id: ferry ? "ferry" : "depart", step: 5,
      title: "Send it off!",
      text: ferry
        ? `${plane.name} is not at this route yet, so it first flies there empty. Press the Ferry button.`
        : "The passengers are waiting. Press Depart.",
      target: row ? row.depart : [...document.querySelectorAll(".rr-depart")].find(b => b.offsetParent),
      next: () => { t.stage = "done"; },
    };
  }

  if (!isShown("new-route-dialog")) {
    return {
      id: "new-route", step: 2,
      title: "Make a new route",
      text: "Press New Route to choose where to fly.",
      target: byId("new-route"),
      next: openNewRouteDialog,
    };
  }

  // The New Route window
  plane = planeById(byId("nr-plane").value);
  if (!plane) { endTutorial(); return null; }   // no aircraft left to do the tutorial with
  const here = AIRPORT_BY_ID[plane.locationId];
  const fromId = byId("nr-from").dataset.airportId;
  const toId = byId("nr-to").dataset.airportId;

  if (isShown("airport-picker")) {
    // On a phone the card would cover the airports, so it goes away once the player is searching
    const searching = byId("picker-filter").value || Object.values(pickerOpen).some(Boolean) || byId("picker-list").scrollTop > 0;
    if (isPhone() && searching) return null;
    const ideas = firstDestinations(plane);
    return {
      id: "picker-" + pickerLabel, step: 3,
      title: pickerLabel === "From" ? "Where does the route start?" : "Where will you fly?",
      text: pickerLabel === "From"
        ? `Choose ${airportLabel(here)}, where ${plane.name} is parked.`
        : `Search for a city, then press an airport in the list.${ideas ? ` Try ${ideas}.` : ""}`,
      target: byId("picker-filter"),
      next: () => { closePicker(); t.pastAirports = true; },
    };
  }
  if (fromId !== plane.locationId && !t.replay) {
    return {
      id: "from", step: 3,
      title: "Start where the plane is",
      text: `${plane.name} is parked at ${airportLabel(here)}. Press From and choose that airport.`,
      target: byId("nr-from"),
    };
  }
  if (!toId && !t.pastAirports) {
    return {
      id: "to", step: 3,
      title: "Choose a destination",
      text: `Your ${plane.modelName} ${plane.name} is parked at ${airportLabel(here)}, so From is already filled in. Press To.`,
      target: byId("nr-to"),
      next: () => { t.pastAirports = true; },
    };
  }
  const problem = toId ? newRouteProblem(plane, fromId, toId) : "";
  if (problem) {
    return {
      id: "problem-" + toId, step: 3,
      title: "Choose another airport",
      text: `${problem} Press To and pick a different one.`,
      target: byId("nr-to"),
      next: () => { closeNewRouteDialog(); t.stage = "depart"; },
    };
  }
  return {
    id: "create-" + toId, step: 4,
    title: "Open the route",
    text: "The window shows how many passengers want to fly each day. Bigger airports have more. Happy with it? Press Create route.",
    target: byId("nr-create"),
    next: () => { closeNewRouteDialog(); t.stage = "depart"; },
  };
}

function tutorialDoneStep(plane) {
  const flying = plane && plane.status === "flying";
  let text = "A flight takes as long as in real life, and it goes on while the game is closed.";
  if (flying) {
    const left = Math.max(0, flightDurationMinutes(plane) - plane.minutesFlown);
    const lands = formatTimeOnly(state.clockMs + left * 60000);
    text = plane.ferryToId
      ? `${plane.name} lands at ${lands}. Then press Depart on the Routes page to fly with passengers. ` + text
      : `${plane.name} lands at ${lands} with ${plane.flightPassengers} passengers, and then you get paid. ` + text;
  }
  const finish = ["Done", endTutorial, !flying];
  return {
    id: "done",
    title: flying ? "You have a plane in the air!" : "That's how you fly!",
    text: text,
    list: [
      ["Fleet", "press Schedule on a plane, and it departs by itself at the times you choose."],
      ["Shop", "buy or lease more planes, new or used."],
      ["Maintenance", "keep an eye on the checks. A plane with an overdue check can't fly."],
    ],
    buttons: flying
      ? [["Watch my flight", () => { closePanel(); openFlightInfo(plane.id); endTutorial(); }, true], finish]
      : [finish],
  };
}

// ---------- Drawing the card ----------
function updateTutorial() {
  if (!state.tutorial) return;
  const step = tutorialStep();
  if (!state.tutorial) return;   // the step ended the tutorial
  const card = document.getElementById("tutorial-card");
  if (!step) {
    tutorialShown = "";
    tutorialTarget = null;
    card.classList.add("hidden");
    placeTutorial();
    return;
  }

  tutorialTarget = step.target || null;
  if (step.id !== tutorialShown) {
    tutorialShown = step.id;
    drawTutorialCard(card, step);
    if (tutorialTarget) tutorialTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  placeTutorial();
}

function drawTutorialCard(card, step) {
  card.innerHTML = "";
  const add = (tag, className, text, parent) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    (parent || card).appendChild(el);
    return el;
  };
  if (step.step) add("div", "tut-step", `Step ${step.step} of ${TUTORIAL_STEPS}`);
  add("strong", "tut-title", step.title);
  add("p", "", step.text);

  let nameInput = null;
  if (step.nameBox) {
    const label = add("label", "tut-name", "What is your airline called?");
    nameInput = add("input", "", "", label);
    nameInput.maxLength = AIRLINE_NAME_MAX;
    nameInput.placeholder = "You can also choose this later";
    nameInput.value = state.airline.name;
  }
  if (step.list) {
    const list = add("ul");
    step.list.forEach(([name, what]) => {
      const item = add("li", "", "", list);
      add("strong", "", name, item);
      item.append(`: ${what}`);
    });
  }

  const row = add("div", "tut-buttons");
  const buttons = step.buttons ||
    (state.tutorial.replay && step.next ? [["Next", step.next, true]] : []).concat([["Skip tutorial", endTutorial]]);
  buttons.forEach(([label, action, main]) => {
    add("button", main ? "tut-main" : "", label, row).addEventListener("click", () => {
      if (nameInput) saveTutorialName(nameInput.value);
      action();
      updateTutorial();
    });
  });
  card.classList.remove("hidden");
}

// Uses the box on the Airline page, so the name is checked and saved in one place
function saveTutorialName(name) {
  const input = document.getElementById("airline-name");
  input.value = name;
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("change"));
}

// How much two boxes overlap, in square pixels
function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

// Puts the ring around the target, and the card where it covers as little as possible
function placeTutorial() {
  const ring = document.getElementById("tutorial-ring");
  const card = document.getElementById("tutorial-card");
  const target = tutorialTarget ? tutorialTarget.getBoundingClientRect() : null;
  const visible = Boolean(target) && target.width > 0 && target.bottom > 0 && target.top < window.innerHeight;
  ring.classList.toggle("hidden", !visible);
  if (visible) {
    const pad = 4;
    ring.style.left = target.left - pad + "px";
    ring.style.top = target.top - pad + "px";
    ring.style.width = target.width + 2 * pad + "px";
    ring.style.height = target.height + 2 * pad + "px";
    ring.classList.toggle("no-dim", Boolean(tutorialTarget.closest(".picker")));   // windows dim the page already
  }
  if (card.classList.contains("hidden")) return;

  const W = window.innerWidth, H = window.innerHeight, gap = 14, edge = 8;
  const w = card.offsetWidth, h = card.offsetHeight;
  let spots = [[(W - w) / 2, (H - h) / 2]];
  let box = null;
  if (visible) {
    const picker = tutorialTarget.closest(".picker");
    box = picker ? picker.querySelector(".picker-box").getBoundingClientRect() : null;
    const midX = (target.left + target.right - w) / 2, midY = (target.top + target.bottom - h) / 2;
    spots = [[target.right + gap, midY], [target.left - gap - w, midY],
             [midX, target.bottom + gap], [midX, target.top - gap - h],
             [(W - w) / 2, H - h - edge], [(W - w) / 2, edge]];
    if (box) spots.unshift([box.right + gap, midY], [box.left - gap - w, midY]);
  }
  let best = null;
  spots.forEach(([x, y]) => {
    x = Math.max(edge, Math.min(W - w - edge, x));
    y = Math.max(edge, Math.min(H - h - edge, y));
    const spot = { left: x, top: y, right: x + w, bottom: y + h };
    const cost = (visible ? overlapArea(spot, target) * 1000 : 0) + (box ? overlapArea(spot, box) : 0);
    if (!best || cost < best.cost) best = { x: x, y: y, cost: cost };
  });
  card.style.left = best.x + "px";
  card.style.top = best.y + "px";
}
