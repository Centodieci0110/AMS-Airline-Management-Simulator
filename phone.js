// ---------- Phone and tablet layout ----------
// On a phone the icon bar on the left becomes a bar at the bottom that you swipe left and right.
// It also gets a Map button, which closes the open page. How it looks is in phone.css.

// When the phone layout is used. The same rule is at the top of phone.css: change both together.
// The second part is for a phone held sideways.
const PHONE_QUERY = "(max-width: 700px), (max-height: 500px)";

function isPhone() { return window.matchMedia(PHONE_QUERY).matches; }

// When the tablet layout is used: a touch screen bigger than a phone. The same rule is in tablet.css.
const TABLET_QUERY = "(pointer: coarse) and (min-width: 701px) and (min-height: 501px)";

function isTablet() { return window.matchMedia(TABLET_QUERY).matches; }

function buildPhoneBar() {
  document.getElementById("phone-map").addEventListener("click", closePanel);
  updatePhoneBar();
}

// Lights up Map when no page is open, and slides the bar so the button of the open page is in view
function updatePhoneBar() {
  const mapButton = document.getElementById("phone-map");
  mapButton.classList.toggle("active", !openPanel);
  if (!openPanel || !isPhone()) return;

  const bar = document.getElementById("sidebar");
  const button = bar.querySelector(`[data-panel="${openPanel}"]`);
  const box = button.getBoundingClientRect();
  const left = mapButton.getBoundingClientRect().right;   // Map covers the start of the bar
  const middle = (left + bar.getBoundingClientRect().right) / 2;
  if (box.left < left || box.right > window.innerWidth) {
    bar.scrollBy({ left: (box.left + box.right) / 2 - middle, behavior: "smooth" });
  }
}

// Called by showPanel(): the title at the top of the page, and back to the top of the page
function updatePhonePanel() {
  document.body.classList.toggle("panel-open", openPanel !== null);
  document.body.dataset.page = openPanel || "";   // used by wide.css
  if (map && isTablet()) map.invalidateSize({ animate: false });   // the map is smaller next to an open page
  updatePhoneBar();
  if (!openPanel) return;
  const label = document.querySelector(`#sidebar [data-panel="${openPanel}"] .label`);
  document.getElementById("panel-title").textContent = label.textContent;
  document.getElementById("panel").scrollTop = 0;
}
