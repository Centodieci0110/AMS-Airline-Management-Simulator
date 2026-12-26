// ---------- Editing the week in the calendar: select, drag, copy, paste, delete, undo ----------
// Every block in the calendar has a key: a flight on one day, or a maintenance check.
// A flight that goes on several days is one flight in the schedule, but each day can be dragged on
// its own. It then becomes a separate flight, and flights that end up the same are joined again.
let scheduleSelection = new Set();   // the keys of the blocks that are lit up
let scheduleClipboard = [];          // copied flights: [{ from, to, start }], start = minutes after Monday 00:00
let scheduleCopying = false;         // true while Ctrl + C is held down: clicked flights are copied too
let schedulePointer = null;          // where the mouse is over the calendar: { x, y } or null
let scheduleDrag = null;             // what is being dragged right now
let scheduleHistory = [];            // earlier versions of the week, for undo
let scheduleSnapshot = "";           // the week as it was last drawn

const DRAG_START_PX = 5;             // the mouse has to move this far before a click becomes a drag
const TOUCH_HOLD_MS = 350;           // on a touch screen: hold this long before dragging
const SNAP_MIN = 10;                 // a dragged flight jumps to a handy time that is this close

function flightKey(flight, weekday) { return `f|${flight.from}|${flight.to}|${flight.time}|${weekday}`; }
function checkKey(check) { return `c|${check.id}`; }

// The keys of all days of a flight, or the key of a check
function itemKeys(item) {
  if (item.key) return [checkKey(item)];
  return WEEKDAY_ORDER.filter(wd => item.days[wd]).map(wd => flightKey(item, wd));
}

function selectItem(item) { scheduleSelection = new Set(itemKeys(item)); }

function wrapWeek(minute) { return ((minute % WEEK_MIN) + WEEK_MIN) % WEEK_MIN; }

// The selected flights, one for each day: [{ flight, weekday, start }], in order
function selectedFlights() {
  const out = [];
  scheduleDraft.flights.forEach(flight => WEEKDAY_ORDER.forEach((weekday, i) => {
    if (flight.days[weekday] && scheduleSelection.has(flightKey(flight, weekday))) {
      out.push({ flight: flight, weekday: weekday, start: i * DAY_MIN + flight.time });
    }
  }));
  return out.sort((x, y) => x.start - y.start);
}

function selectedChecks() { return scheduleDraft.checks.filter(check => scheduleSelection.has(checkKey(check))); }

// The one flight or check to show the details of, or null
function detailItem() {
  const items = new Set([...selectedFlights().map(s => s.flight), ...selectedChecks()]);
  return items.size === 1 ? [...items][0] : null;
}

// Puts a flight on one moment of the week. Returns its key.
function putFlight(from, to, start) {
  const minute = wrapWeek(start);
  const time = minute % DAY_MIN;
  const weekday = WEEKDAY_ORDER[Math.floor(minute / DAY_MIN)];
  let flight = scheduleDraft.flights.find(f => f.from === from && f.to === to && f.time === time);
  if (!flight) {
    flight = { id: nextDraftId(), from: from, to: to, time: time, days: Array(7).fill(false) };
    scheduleDraft.flights.push(flight);
  }
  flight.days[weekday] = true;
  return flightKey(flight, weekday);
}

function takeOutSelectedFlights() {
  const taken = selectedFlights();
  taken.forEach(s => { s.flight.days[s.weekday] = false; });
  const touched = new Set(taken.map(s => s.flight));
  scheduleDraft.flights = scheduleDraft.flights.filter(f => !touched.has(f) || f.days.some(Boolean));
  return taken;
}

// Joins flights with the same airports and time into one
function joinSameFlights() {
  const kept = [];
  scheduleDraft.flights.forEach(flight => {
    const same = kept.find(f => f.from === flight.from && f.to === flight.to && f.time === flight.time);
    if (same) same.days = same.days.map((on, wd) => on || flight.days[wd]);
    else kept.push(flight);
  });
  scheduleDraft.flights = kept;
}

// Moves everything that is selected by this many minutes
function moveSelection(minutes) {
  const keys = new Set();
  selectedChecks().forEach(check => {
    if (check.date !== undefined) {
      const ms = timeOnDay(checkDateMs(check), 0, check.time + minutes);
      check.date = dateText(ms);
      check.time = wrapWeek(check.time + minutes) % DAY_MIN;
    } else {
      const minute = wrapWeek(WEEKDAY_ORDER.indexOf(check.day) * DAY_MIN + check.time + minutes);
      check.day = WEEKDAY_ORDER[Math.floor(minute / DAY_MIN)];
      check.time = minute % DAY_MIN;
    }
    delete check.nextMs;   // planned again when you save
    keys.add(checkKey(check));
  });
  takeOutSelectedFlights().forEach(s => keys.add(putFlight(s.flight.from, s.flight.to, s.start + minutes)));
  scheduleSelection = keys;
}

// ---------- Copy, paste, delete, undo ----------
function scheduleStatus(text) { document.getElementById("sch-status").textContent = text; }

function copySelection() {
  const flights = selectedFlights();
  if (flights.length === 0) return;
  scheduleClipboard = flights.map(s => ({ from: s.flight.from, to: s.flight.to, start: s.start }));
  scheduleStatus(`${flights.length} ${flights.length === 1 ? "flight" : "flights"} copied. ` +
                 "Point at a day in the calendar and press Ctrl + V, or press Paste to put them on the next day.");
  document.getElementById("sch-paste").disabled = false;
}

// Pastes at the mouse. Without a mouse over the calendar: one day later, at the same time.
function pasteFlights() {
  if (scheduleClipboard.length === 0) return;
  const first = scheduleClipboard[0].start;
  const at = schedulePointer && calendarMinute(schedulePointer.x, schedulePointer.y);
  const last = scheduleClipboard[scheduleClipboard.length - 1];
  const length = last.start - first + legTimes(schedulePlane, last.from, last.to).printed;
  const target = Number.isFinite(at)
    ? snapStart(roundToStep(at), first, length, weekFlights(schedulePlane, scheduleDraft), 30)
    : first + DAY_MIN;
  scheduleSelection = new Set(scheduleClipboard.map(c => putFlight(c.from, c.to, c.start + target - first)));
  if (!Number.isFinite(at)) {   // pressing Paste again fills the day after that
    scheduleClipboard = scheduleClipboard.map(c => Object.assign({}, c, { start: c.start + DAY_MIN }));
  }
  renderScheduleDialog();
  scheduleStatus(`Pasted ${scheduleClipboard.length === 1 ? "1 flight" : scheduleClipboard.length + " flights"}.`);
}

function deleteSelection() {
  const checks = selectedChecks();
  if (takeOutSelectedFlights().length + checks.length === 0) return;
  scheduleDraft.checks = scheduleDraft.checks.filter(check => !checks.includes(check));
  scheduleSelection = new Set();
  renderScheduleDialog();
  scheduleStatus("Deleted.");
}

function resetScheduleHistory() {
  scheduleHistory = [];
  scheduleSnapshot = JSON.stringify(scheduleDraft);
}

// Called every time the window is drawn: remembers the week as it was before the change
function rememberSchedule() {
  const now = JSON.stringify(scheduleDraft);
  if (now === scheduleSnapshot) return;
  scheduleHistory.push(scheduleSnapshot);
  if (scheduleHistory.length > 50) scheduleHistory.shift();
  scheduleSnapshot = now;
}

function undoSchedule() {
  if (scheduleHistory.length === 0) return;
  scheduleSnapshot = scheduleHistory.pop();
  scheduleDraft = JSON.parse(scheduleSnapshot);
  renderScheduleDialog();
  scheduleStatus("Undone.");
}

function scheduleKeyDown(event) {
  const open = scheduleDraft && document.getElementById("airport-picker").classList.contains("hidden");
  if (!open) return;
  if (event.key === "Escape") {
    if (scheduleDrag) endDrag(false);
    else closeScheduleDialog();
    return;
  }
  if (event.target.closest("input, select, textarea")) return;   // keys belong to the box you type in
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    if (!["c", "v", "z"].includes(key)) return;
    event.preventDefault();
    if (scheduleDrag) return;
    if (key === "c" && !event.repeat) {
      scheduleCopying = true;
      copySelection();
    }
    if (key === "v" && !event.repeat) pasteFlights();
    if (key === "z") undoSchedule();
  } else if ((key === "delete" || key === "backspace") && !scheduleDrag) {
    event.preventDefault();
    deleteSelection();
  }
}

function scheduleKeyUp(event) {
  if (["c", "control", "meta"].includes(event.key.toLowerCase())) scheduleCopying = false;
}

// A click on a block. With Ctrl held it is added to the selection (or taken out again).
function clickBlock(key, event) {
  if (event.ctrlKey || event.metaKey || scheduleCopying) {
    if (scheduleSelection.has(key) && !scheduleCopying) scheduleSelection.delete(key);
    else scheduleSelection.add(key);
  } else {
    scheduleSelection = new Set([key]);
  }
  renderScheduleDialog();
  if (scheduleCopying) copySelection();
}

// ---------- Dragging ----------
// The minute of the week at a place on the screen
function calendarMinute(x, y) {
  const columns = [...document.querySelectorAll("#sch-cal .sch-cal-day")];
  const box = columns[0].getBoundingClientRect();
  const day = Math.max(0, Math.min(6, Math.floor((x - box.left) / box.width)));
  const minute = Math.max(0, Math.min(DAY_MIN - 1, (y - box.top) / CAL_HOUR_PX * 60));
  return day * DAY_MIN + minute;
}

// Jumps to a handy start time close by: the same time as before on another day, right after the
// turnaround of the flight before it, or just in time for the flight after it.
// oldStart: where it was. length: minutes from the first departure to the last landing.
function snapStart(start, oldStart, length, others, reach) {
  const handy = [];
  const day = Math.floor(start / DAY_MIN);
  if (day !== Math.floor(oldStart / DAY_MIN)) handy.push(day * DAY_MIN + wrapWeek(oldStart) % DAY_MIN);
  others.forEach(row => {
    handy.push(roundUpToStep(row.arrive + CONFIG.minTurnaroundMinutes));
    handy.push(row.start - CONFIG.minTurnaroundMinutes - length);
  });
  const distance = minute => Math.min(wrapWeek(minute - start), wrapWeek(start - minute));
  const best = handy.sort((x, y) => distance(x) - distance(y))[0];
  return best !== undefined && distance(best) <= reach ? best : start;
}

// The mouse button (or a finger) goes down on a block
function pressBlock(key, event, block) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || scheduleCopying || scheduleDrag) return;
  const touch = event.pointerType === "touch";
  const drag = {
    key: key, allDays: event.shiftKey, active: false, delta: 0,
    startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
    pointerId: event.pointerId,
  };
  scheduleDrag = drag;
  if (!touch) return;
  drag.holdTimer = setTimeout(startDrag, TOUCH_HOLD_MS);
  // While dragging with a finger the calendar must not scroll
  block.addEventListener("touchmove", e => { if (drag.active) e.preventDefault(); }, { passive: false });
}

function startDrag() {
  const drag = scheduleDrag;
  drag.active = true;
  if (!scheduleSelection.has(drag.key)) scheduleSelection = new Set([drag.key]);
  if (drag.allDays) {   // Shift: the flight on all its days
    new Set(selectedFlights().map(s => s.flight)).forEach(f => itemKeys(f).forEach(k => scheduleSelection.add(k)));
  }
  drag.before = JSON.stringify(scheduleDraft);
  drag.selection = new Set(scheduleSelection);
  drag.grab = calendarMinute(drag.startX, drag.startY);

  // The block you hold decides where the others go
  const flights = selectedFlights();
  const held = flights.find(s => flightKey(s.flight, s.weekday) === drag.key);
  const ends = flights.map(s => s.start + legTimes(schedulePlane, s.flight.from, s.flight.to).printed);
  const check = scheduleDraft.checks.find(c => checkKey(c) === drag.key);
  drag.held = held ? held.start
    : WEEKDAY_ORDER.indexOf(check.date === undefined ? check.day : new Date(checkDateMs(check)).getDay()) * DAY_MIN + check.time;
  drag.first = held ? flights[0].start : drag.held;
  drag.length = held ? Math.max(...ends) - flights[0].start : checkMinutes(schedulePlane, check.key);
  drag.others = weekFlights(schedulePlane, scheduleDraft)
    .filter(row => !scheduleSelection.has(flightKey(row.flight, row.weekday)));

  const cal = document.getElementById("sch-cal");
  cal.setPointerCapture(drag.pointerId);
  cal.classList.add("dragging");
  drag.scrollTimer = setInterval(scrollWhileDragging, 30);
  showDrag(true);
}

function moveDrag(event) {
  schedulePointer = { x: event.clientX, y: event.clientY };
  const drag = scheduleDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.active) {
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < DRAG_START_PX) return;
    if (drag.holdTimer) {   // the finger moved before the hold: it is scrolling
      clearTimeout(drag.holdTimer);
      scheduleDrag = null;
      return;
    }
    startDrag();
  }
  showDrag(false);
}

// Near the edge of the calendar it scrolls along
function scrollWhileDragging() {
  const drag = scheduleDrag;
  const cal = document.getElementById("sch-cal");
  const box = cal.getBoundingClientRect();
  const push = (at, low, high) => at < low + 15 ? -10 : at > high - 15 ? 10 : 0;
  const [left, top] = [cal.scrollLeft, cal.scrollTop];
  cal.scrollBy(push(drag.x, box.left + 46, box.right), push(drag.y, box.top + 45, box.bottom));
  if (cal.scrollLeft !== left || cal.scrollTop !== top) showDrag(false);
}

// Draws the calendar as it would be if you let go now
function showDrag(always) {
  const drag = scheduleDrag;
  const wanted = roundToStep(drag.held + calendarMinute(drag.x, drag.y) - drag.grab);
  const lead = drag.held - drag.first;
  const delta = snapStart(wanted - lead, drag.first, drag.length, drag.others, SNAP_MIN) - drag.first;
  if (delta === drag.delta && !always) return;
  drag.delta = delta;
  scheduleDraft = JSON.parse(drag.before);
  scheduleSelection = new Set(drag.selection);
  if (delta !== 0) moveSelection(delta);
  drawScheduleWeek();
  const at = wrapWeek(drag.held + delta);
  scheduleStatus(`${WEEKDAY_NAMES[WEEKDAY_ORDER[Math.floor(at / DAY_MIN)]]} ${minutesToTime(at % DAY_MIN)}`);
}

function endDrag(keep) {
  const drag = scheduleDrag;
  if (!drag) return;
  scheduleDrag = null;
  clearTimeout(drag.holdTimer);
  clearInterval(drag.scrollTimer);
  if (!drag.active) return;
  document.getElementById("sch-cal").classList.remove("dragging");
  if (!keep) {
    scheduleDraft = JSON.parse(drag.before);
    scheduleSelection = drag.selection;
  }
  renderScheduleDialog();
  scheduleStatus(keep && drag.delta !== 0 ? "Moved." : "");
}

// Connects the mouse, touch screen and keyboard. Called once, when the window is built.
function setupScheduleEditing() {
  const cal = document.getElementById("sch-cal");
  document.addEventListener("pointermove", event => {
    moveDrag(event);
    if (!cal.contains(event.target)) schedulePointer = null;
  });
  document.addEventListener("pointerup", event => {
    if (event.pointerType === "touch") schedulePointer = null;
    endDrag(true);
  });
  document.addEventListener("pointercancel", () => endDrag(false));
  cal.addEventListener("contextmenu", event => { if (scheduleDrag) event.preventDefault(); });   // long press on Android
  document.addEventListener("keydown", scheduleKeyDown);
  document.addEventListener("keyup", scheduleKeyUp);
  window.addEventListener("blur", () => { scheduleCopying = false; });
  document.getElementById("sch-copy").addEventListener("click", copySelection);
  document.getElementById("sch-paste").addEventListener("click", () => { schedulePointer = null; pasteFlights(); });
  document.getElementById("sch-delete").addEventListener("click", deleteSelection);
  document.getElementById("sch-undo").addEventListener("click", undoSchedule);
}
