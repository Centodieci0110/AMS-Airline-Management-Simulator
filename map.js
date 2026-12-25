// ---------- Map ----------
let map;
let mapZooming = false;            // true while you zoom. The game's other work waits a moment, so zooming is smooth
const ZOOM_WAIT_MS = 3000;         // but never longer than this

// True when a job that last ran at lastAt (performance.now()) should wait until the zooming is done
function waitForZoom(lastAt) {
  return mapZooming && performance.now() - lastAt < ZOOM_WAIT_MS;
}

function buildMap() {
  map = L.map("map", {
    zoomControl: false, minZoom: 3, maxZoom: 10, worldCopyJump: true,
    // With fingers the map stays exactly where you let go, instead of jumping to the nearest whole zoom level
    zoomSnap: window.matchMedia("(pointer: coarse)").matches ? 0 : 1,
  }).setView([55, 12], 4);   // centred on northern Europe
  map.on("zoomstart", () => { mapZooming = true; });
  map.on("zoomend", () => { mapZooming = false; });
  addMapBackground();

  // Clicking the map closes the open panel. Not on a tablet: there the page is next to the map.
  map.on("click", () => {
    closeFlightInfo();
    if (!isTablet()) closePanel();
  });
}

// ---------- The map background ----------
// The land, sea, borders and names come from OpenFreeMap (free, also for commercial games).
// The planes and lines are drawn by Leaflet on top, so the game also works if the background can't load.
function addMapBackground() {
  map.attributionControl.addAttribution(MAP_BACKGROUND.credit);
  let layer;
  try {
    layer = L.maplibreGL({
      style: MAP_BACKGROUND.style,
      className: "map-tiles",   // darkened in dark mode (see style.css)
      attributionControl: { customAttribution: "" },   // the credit is already added above
      // Phones have up to 3x3 tiny pixels per point. 2x2 looks the same and is less than half the drawing work
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    });
    layer.addTo(map);
  } catch (error) {   // for example a browser without WebGL
    console.warn("The map background could not start:", error);
    if (layer) map.off(layer.getEvents(), layer);   // or it would give an error at every map move
    return;
  }

  const background = layer.getMaplibreMap();
  let styleLoaded = false;
  let retryTimer = null;
  background.on("styledata", () => { styleLoaded = true; });
  background.on("error", event => {
    console.warn("Map background:", event.error && event.error.message);
    // Missing pieces of the map are fetched again when the map moves. If the whole map is missing, try again later.
    if (styleLoaded || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      background.setStyle(MAP_BACKGROUND.style);
    }, MAP_BACKGROUND.retrySeconds * 1000);
  });
}

// ---------- Planes on the map ----------
let lastTickTime = performance.now();   // when the game last ticked, used to animate smoothly
const mapPlanes = {};                   // plane id -> { marker, el, angle, flight, wasFlying }

// Which colors to use for a plane's flight
function flightStyle(plane) {
  if (plane.ferryToId) {   // an empty ferry flight: orange
    return { planned: MAP_STYLE.plannedLine, flown: MAP_STYLE.ferryFlownLine };
  }
  return { planned: MAP_STYLE.plannedLine, flown: MAP_STYLE.flownLine };
}

// The airport the plane is parked at (or just departed from)
function airportId(plane) {
  return plane.locationId;
}

// The two ends of the plane's current flight as [lat, lon]: [from, to].
// A plane with no flight to fly has the same point for both.
function routeEnds(plane) {
  const leg = currentLeg(plane);
  if (leg) {
    const from = [leg.from.lat, leg.from.lon];
    let toLon = leg.to.lon;
    // Take the short way round the world, for example across the Pacific
    if (toLon - from[1] > 180) toLon -= 360;
    if (toLon - from[1] < -180) toLon += 360;
    return [from, [leg.to.lat, toLon]];
  }
  const here = AIRPORT_BY_ID[plane.locationId];
  return [[here.lat, here.lon], [here.lat, here.lon]];
}

// ---------- The line a flight follows ----------
// Flights follow the great circle (the shortest way over the globe), which shows as a curve
// on the flat map, like real flight paths do. A twin-engine plane that needs an ETOPS detour
// follows its detour instead (etops.js): several great-circle pieces joined together.

// The flight's line as points about every 100 km: { points: [[lat, lon], ...], km: [distance so far, ...] }
function flightLine(plane) {
  const leg = currentLeg(plane);
  if (!leg) return null;
  const path = etopsPath(plane, leg.from.id, leg.to.id);
  return greatCircleLine(path ? path.points : [leg.from, leg.to]);
}

// A line through these places ({ lat, lon }), each piece following the great circle
function greatCircleLine(corners) {
  const points = [[corners[0].lat, corners[0].lon]];
  const km = [0];
  let lastVec = toVec(corners[0].lat, corners[0].lon);
  for (let c = 1; c < corners.length; c++) {
    const a = toVec(corners[c - 1].lat, corners[c - 1].lon);
    const b = toVec(corners[c].lat, corners[c].lon);
    const steps = Math.min(256, Math.max(1, Math.ceil(vecKm(a, b) / 100)));
    for (let i = 1; i <= steps; i++) {
      const v = slerpVec(a, b, i / steps);
      const p = toLatLon(v);
      // Keep the longitude next to the point before, so lines across the Pacific don't jump
      const prevLon = points[points.length - 1][1];
      let lon = p.lon;
      while (lon - prevLon > 180) lon -= 360;
      while (lon - prevLon < -180) lon += 360;
      points.push([p.lat, lon]);
      km.push(km[km.length - 1] + vecKm(lastVec, v));
      lastVec = v;
    }
  }
  return { points, km };
}

// Where on the line the plane is (progress 0 to 1): { position, index } (index = the piece it is on)
function pointOnLine(line, progress) {
  const total = line.km[line.km.length - 1];
  const target = progress * total;
  let i = 1;
  while (i < line.km.length - 1 && line.km[i] < target) i++;
  const span = line.km[i] - line.km[i - 1];
  const t = span > 0 ? Math.min(1, Math.max(0, (target - line.km[i - 1]) / span)) : 1;
  const a = line.points[i - 1], b = line.points[i];
  return { position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], index: i };
}

// The part of the line already flown, ending at the plane
function flownPart(line, spot) {
  return line.points.slice(0, spot.index).concat([spot.position]);
}

// Direction of travel on the screen at this point of the flight
function headingOnLine(line, spot) {
  return screenAngle(line.points[spot.index - 1], line.points[spot.index]);
}

// Direction of travel on the screen (0 = up, 90 = right), used to turn the icon
function screenAngle(from, to) {
  const p1 = map.project(L.latLng(from), 0);
  const p2 = map.project(L.latLng(to), 0);
  return Math.atan2(p2.x - p1.x, -(p2.y - p1.y)) * 180 / Math.PI;
}

// Which way a parked plane faces: the way it was flying when it landed.
// A plane that has never flown faces along its next flight, or east if it has none.
function parkedAngle(plane) {
  if (typeof plane.heading === "number") return plane.heading;
  const [from, to] = routeEnds(plane);
  if (from[0] !== to[0] || from[1] !== to[1]) return screenAngle(from, to);
  return 90;
}

// Every plane gets one icon that stays on the map for the whole game
function createMapPlane(plane) {
  const [here] = routeEnds(plane);
  const marker = L.marker(here, { icon: makePlaneIcon(plane.modelId), interactive: false, keyboard: false }).addTo(map);
  const item = {
    planeId: plane.id,
    marker: marker,
    el: marker.getElement().querySelector(".plane-icon"),
    modelId: plane.modelId,
    rotationOffset: planeRotationOffset(plane.modelId),
    angle: parkedAngle(plane),   // direction the icon faces (0 = up, 90 = east)
    flight: null,       // the lines of the latest flight
    wasFlying: false,
  };
  hookPlaneClick(item, item.planeId);   // a click on a flying plane opens its flight info card (flight-info.js)
  return item;
}

function removeFlightLines(flight) {
  if (!flight) return;
  map.removeLayer(flight.planned);
  map.removeLayer(flight.flown);
}

// A plane's flight line is on the map when Settings shows the route lines, or when its flight info card is open
function flightLinesVisible(plane) {
  return state.settings.showRoutes !== false || plane.id === flightInfoPlaneId;
}

function showFlightLines(flight, show) {
  if (!show) {
    removeFlightLines(flight);
    return;
  }
  // The planned line goes first so the flown line lies on top of it. After landing only the flown line is left.
  if (!flight.landed && !map.hasLayer(flight.planned)) flight.planned.addTo(map);
  if (!map.hasLayer(flight.flown)) flight.flown.addTo(map);
}

function startMapFlight(item, plane) {
  removeFlightLines(item.flight);   // remove the line left over from the last flight

  const [from, to] = routeEnds(plane);
  const style = flightStyle(plane);
  const line = flightLine(plane) || { points: [from, to], km: [0, 1] };
  // showFlightLines puts these on the map.
  // Not clickable, so a click goes through to the route line underneath
  const planned = L.polyline(line.points, { ...style.planned, interactive: false });
  const flown = L.polyline([from, from], { ...style.flown, interactive: false });

  item.flight = { from, to, line, planned, flown, routeId: plane.routeId, landed: false };
  item.angle = headingOnLine(line, pointOnLine(line, 0));
  plane.heading = item.angle;   // saved, so the plane still faces this way after landing and after a reload
  item.marker.setZIndexOffset(1000);   // flying planes are drawn above parked ones
}

function endMapFlight(item) {
  const flight = item.flight;
  item.marker.setZIndexOffset(0);
  if (!flight) return;

  if (MAP_STYLE.keepRouteAfterLanding) {
    flight.flown.setLatLngs(flight.line.points);   // the whole route in blue
    map.removeLayer(flight.planned);
    flight.landed = true;
  } else {
    removeFlightLines(flight);
    item.flight = null;
  }
}

function removeMapPlane(planeId) {
  const item = mapPlanes[planeId];
  if (!item) return;
  removeFlightLines(item.flight);
  map.removeLayer(item.marker);
  delete mapPlanes[planeId];
}

// Runs many times per second: creates, moves and parks the planes on the map
function updateMapFlights() {
  // Game time that has passed since the last tick, so the planes glide between ticks
  const extraMinutes = Math.min(performance.now() - lastTickTime, CONFIG.tickMs * 1.5) / 60000 * gameSpeed;

  // Group the parked planes by airport, so they can be stacked
  const parked = {};
  state.planes.forEach(plane => {
    if (plane.status === "flying") return;
    const key = airportId(plane);
    (parked[key] = parked[key] || []).push(plane.id);
  });

  const zoom = map.getZoom();
  state.planes.forEach(plane => {
    const item = mapPlanes[plane.id] || (mapPlanes[plane.id] = createMapPlane(plane));
    const [from, to] = routeEnds(plane);
    let position = from;
    let stackIndex = 0;
    let flownTo = null;   // where on its line a flying plane is

    if (plane.status === "flying") {
      if (!item.wasFlying) {
        startMapFlight(item, plane);
        item.wasFlying = true;
      }

      const minutes = plane.minutesFlown + (plane.minutesFlown === 0 ? 0 : extraMinutes);
      const progress = flightProgress(plane, minutesOffBlock(plane, minutes));   // still at the gate while delayed

      const line = item.flight.line;
      const spot = pointOnLine(line, progress);
      position = spot.position;
      flownTo = spot;
      // The icon turns as it follows the curve
      item.angle = headingOnLine(line, spot);
      plane.heading = item.angle;   // saved, so the plane faces this way after landing
    } else {
      if (item.wasFlying) {
        endMapFlight(item);
        item.wasFlying = false;
      }
      // If the plane was given another route, the old line goes away
      if (item.flight && item.flight.routeId !== plane.routeId) {
        removeFlightLines(item.flight);
        item.flight = null;
      }
      stackIndex = parked[airportId(plane)].indexOf(plane.id);
    }

    if (item.flight) showFlightLines(item.flight, flightLinesVisible(plane));

    // Most planes have not moved far enough to see since the last time: leave those alone
    const point = map.project(L.latLng(position));
    const look = [zoom, plane.status === "flying", plane.id === flightInfoPlaneId, flightLinesVisible(plane),
                  stackIndex, Math.round(item.angle)].join();
    const old = item.drawn;
    if (old && old.look === look && old.flight === item.flight &&
        Math.abs(old.x - point.x) < 0.2 && Math.abs(old.y - point.y) < 0.2) return;
    item.drawn = { look, flight: item.flight, x: point.x, y: point.y };

    if (flownTo && flightLinesVisible(plane)) item.flight.flown.setLatLngs(flownPart(item.flight.line, flownTo));
    item.marker.setLatLng(position);
    // Only flying planes can be clicked, so parked ones don't cover the route lines at airports
    const markerEl = item.marker.getElement();
    markerEl.classList.toggle("plane-clickable", plane.status === "flying");
    markerEl.classList.toggle("plane-selected", plane.id === flightInfoPlaneId);

    // Leaflet puts markers on whole pixels. At low zoom that makes slow planes
    // jump and shake, so the remaining fraction of a pixel is added back here.
    const fx = point.x - Math.round(point.x);
    const fy = point.y - Math.round(point.y);
    const offset = stackIndex * MAP_STYLE.parkedStackOffsetPx;
    item.el.style.transform =
      `translate(${fx + offset}px, ${fy - offset}px) rotate(${item.angle + item.rotationOffset}deg)`;
  });
}

// How long the planes can wait before they have moved far enough to see (a quarter of a pixel).
// Zoomed out, a plane needs many seconds to cross one pixel, so drawing every frame would be wasted work.
const PLANE_REDRAW_MAX_MS = 250;
function planeRedrawMs() {
  const kmPerPixel = 40075 / (256 * 2 ** map.getZoom()) / 3;   // far north a pixel is about 3x fewer km than at the equator
  const kmPerMs = 1000 / 3600000 * gameSpeed;                  // about 1000 km/h
  return Math.min(PLANE_REDRAW_MAX_MS, kmPerPixel / 4 / kmPerMs);
}

function startMapAnimation() {
  let nextAt = 0;
  let lastAt = 0;
  map.on("zoomend", () => { nextAt = 0; });   // put the planes on their exact pixels again right away
  function frame() {
    requestAnimationFrame(frame);
    const start = performance.now();
    if (catchUp || start < nextAt) return;   // the map is covered while the game catches up (logic.js)
    if (waitForZoom(lastAt)) return;
    if (openPanel && isPhone()) return;   // the page covers the whole map
    lastAt = start;
    updateMapFlights();
    updateFlightInfo(Math.min(performance.now() - lastTickTime, CONFIG.tickMs * 1.5) / 60000 * gameSpeed);
    // With hundreds of planes on a slow computer the map moves in fewer, bigger steps,
    // so there is always time left for clicks
    const cost = performance.now() - start;
    nextAt = start + Math.max(planeRedrawMs(), cost > 8 ? cost * 4 : 0);
  }
  requestAnimationFrame(frame);
  trimAllPlaneIcons();
}

// ---------- Plane icon pictures ----------
// The pictures in images/ have empty space around the plane, and the plane is not
// always in the middle. Here the empty space is cut off, so the plane turns around
// its own centre and its size on the map matches the real aircraft.
const trimmedIcons = {};   // file -> cut picture (data URL), or null if it could not be cut

function trimIcon(file) {
  if (file in trimmedIcons) return;
  trimmedIcons[file] = null;
  const img = new Image();
  img.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

      // Find the box around every pixel that is not see-through
      let left = canvas.width, right = -1, top = canvas.height, bottom = -1;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (pixels[(y * canvas.width + x) * 4 + 3] > 10) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
      }
      if (right < 0) return;

      // Copy the plane alone onto a smaller canvas (at most 256 pixels, plenty for the map)
      const w = right - left + 1, h = bottom - top + 1;
      const scale = Math.min(1, 256 / Math.max(w, h));
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(w * scale));
      out.height = Math.max(1, Math.round(h * scale));
      out.getContext("2d").drawImage(canvas, left, top, w, h, 0, 0, out.width, out.height);
      trimmedIcons[file] = out.toDataURL("image/png");
      applyPlaneSize();   // show the cut picture on the map
    } catch (err) {
      // Opened straight from disk (file://) the browser does not allow this: the full picture is used
    }
  };
  img.src = `images/${file}`;
}

function trimAllPlaneIcons() {
  new Set(Object.values(PLANE_ICONS)).forEach(trimIcon);
}

// How many pixels a model's icon gets: real size × the Settings size
function planeIconPx(modelId) {
  const real = AIRCRAFT_SIZE_M[modelId];
  const metres = real ? Math.max(real.wingspanM, real.lengthM) : MAP_STYLE.planeSizeReferenceM;
  const px = currentPlaneSizePx() * metres / MAP_STYLE.planeSizeReferenceM;
  return Math.max(MAP_STYLE.planeMinSizePx, Math.round(px));
}

// Your own icon for a model, or the emoji if the model has none
function planeIconHtml(modelId) {
  const file = PLANE_ICONS[modelId];
  if (!file) return MAP_STYLE.planeIcon;
  const src = trimmedIcons[file] || `images/${file}`;
  // If the file is missing, the emoji is shown instead
  return `<img src="${src}" alt="" draggable="false" ` +
         `onerror="this.replaceWith(document.createTextNode('${MAP_STYLE.planeIcon}'))">`;
}

function planeRotationOffset(modelId) {
  return PLANE_ICONS[modelId] ? PLANE_ICON_ROTATION_DEG : MAP_STYLE.planeRotationOffsetDeg;
}

function makePlaneIcon(modelId) {
  const size = planeIconPx(modelId);
  return L.divIcon({
    className: "plane-marker",
    html: `<div class="plane-icon" style="font-size:${size}px">${planeIconHtml(modelId)}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// Redraws every plane icon (after the Settings size changes, or a picture is ready)
function applyPlaneSize() {
  if (!map) return;
  Object.values(mapPlanes).forEach(item => {
    item.marker.setIcon(makePlaneIcon(item.modelId));
    item.el = item.marker.getElement().querySelector(".plane-icon");
    item.drawn = null;   // the new icon still has to be turned the right way
    hookPlaneClick(item, item.planeId);
  });
}

