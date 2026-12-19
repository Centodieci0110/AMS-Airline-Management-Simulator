// ---------- Map ----------
let map;

function buildMap() {
  map = L.map("map", { zoomControl: false, minZoom: 3, worldCopyJump: true })
    .setView([55, 12], 4);   // centred on northern Europe

  // In dark mode this map is darkened with a CSS filter (see style.css)
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 10,
    className: "map-tiles",
  }).addTo(map);

  // Clicking the map closes the open panel
  map.on("click", () => {
    if (openPanel) showPanel(openPanel);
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

// The point a share of the way along the great circle (the shortest way over the globe).
// On the flat map this shows as a curve, like real flight paths do.
// from and to are [lat, lon], with to already moved to the short way round the world.
function pointAlongPath(from, to, progress) {
  const p = greatCirclePoint({ lat: from[0], lon: from[1] }, { lat: to[0], lon: to[1] }, progress);
  // Keep the longitude next to the rest of the line, so lines across the Pacific don't jump
  const straightLon = from[1] + (to[1] - from[1]) * progress;
  let lon = p.lon;
  while (lon - straightLon > 180) lon -= 360;
  while (lon - straightLon < -180) lon += 360;
  return [p.lat, lon];
}

// The whole curved line as a list of points, one about every 100 km
function curvedPath(from, to) {
  const km = haversineKm({ lat: from[0], lon: from[1] }, { lat: to[0], lon: to[1] });
  const steps = Math.min(256, Math.max(1, Math.ceil(km / 100)));
  const points = [];
  for (let i = 0; i <= steps; i++) points.push(pointAlongPath(from, to, i / steps));
  return points;
}

// The part of the curved line already flown, ending at the plane
function flownPart(path, progress, position) {
  const done = Math.floor(progress * (path.length - 1));
  return path.slice(0, done + 1).concat([position]);
}

// Direction of travel on the screen at this point of the flight
function headingAlongPath(from, to, progress) {
  const a = Math.min(progress, 0.998);
  return screenAngle(pointAlongPath(from, to, a), pointAlongPath(from, to, a + 0.002));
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
  return {
    marker: marker,
    el: marker.getElement().querySelector(".plane-icon"),
    modelId: plane.modelId,
    rotationOffset: planeRotationOffset(plane.modelId),
    angle: parkedAngle(plane),   // direction the icon faces (0 = up, 90 = east)
    flight: null,       // the lines of the latest flight
    wasFlying: false,
  };
}

function removeFlightLines(flight) {
  if (!flight) return;
  map.removeLayer(flight.planned);
  map.removeLayer(flight.flown);
}

function startMapFlight(item, plane) {
  removeFlightLines(item.flight);   // remove the line left over from the last flight

  const [from, to] = routeEnds(plane);
  const style = flightStyle(plane);
  const path = curvedPath(from, to);
  // Draw the planned line first so the flown line lies on top of it
  const planned = L.polyline(path, style.planned).addTo(map);
  const flown = L.polyline([from, from], style.flown).addTo(map);

  item.flight = { from, to, path, planned, flown, routeId: plane.routeId };
  item.angle = headingAlongPath(from, to, 0);
  plane.heading = item.angle;   // saved, so the plane still faces this way after landing and after a reload
  item.marker.setZIndexOffset(1000);   // flying planes are drawn above parked ones
}

function endMapFlight(item) {
  const flight = item.flight;
  item.marker.setZIndexOffset(0);
  if (!flight) return;

  if (MAP_STYLE.keepRouteAfterLanding) {
    flight.flown.setLatLngs(flight.path);   // the whole route in blue
    map.removeLayer(flight.planned);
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

  state.planes.forEach(plane => {


    const item = mapPlanes[plane.id] || (mapPlanes[plane.id] = createMapPlane(plane));
    const [from, to] = routeEnds(plane);
    let position = from;
    let stackIndex = 0;

    if (plane.status === "flying") {
      if (!item.wasFlying) {
        startMapFlight(item, plane);
        item.wasFlying = true;
      }

      const minutes = plane.minutesFlown + (plane.minutesFlown === 0 ? 0 : extraMinutes);
      const progress = flightProgress(plane, minutes);

      position = pointAlongPath(from, to, progress);
      item.flight.flown.setLatLngs(flownPart(item.flight.path, progress, position));
      // The icon turns as it follows the curve
      item.angle = headingAlongPath(from, to, progress);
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

    item.marker.setLatLng(position);

    // Leaflet puts markers on whole pixels. At low zoom that makes slow planes
    // jump and shake, so the remaining fraction of a pixel is added back here.
    const point = map.project(L.latLng(position));
    const fx = point.x - Math.round(point.x);
    const fy = point.y - Math.round(point.y);
    const offset = stackIndex * MAP_STYLE.parkedStackOffsetPx;
    item.el.style.transform =
      `translate(${fx + offset}px, ${fy - offset}px) rotate(${item.angle + item.rotationOffset}deg)`;
  });
}

function startMapAnimation() {
  function frame() {
    updateMapFlights();
    requestAnimationFrame(frame);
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
  });
}

