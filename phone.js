// ---------- Phone layout ----------
// On a phone the icon bar on the left is replaced by a bar at the bottom: Map, Fleet, Routes, Shop and Menu.
// Menu opens all pages as a grid. How it looks is in phone.css.

// When the phone layout is used. The same rule is at the top of phone.css: change both together.
// The second part is for a phone held sideways.
const PHONE_QUERY = "(max-width: 700px), (max-height: 500px)";

function isPhone() { return window.matchMedia(PHONE_QUERY).matches; }

function closePhoneMenu() {
  document.body.classList.remove("menu-open");
  updatePhoneBar();
}

function buildPhoneBar() {
  document.getElementById("phone-map").addEventListener("click", () => {
    closePhoneMenu();
    closePanel();
  });
  document.getElementById("phone-menu").addEventListener("click", () => {
    document.body.classList.toggle("menu-open");
    updatePhoneBar();
  });

  // While the menu is open, tapping the page that is already open goes back to it instead of closing it
  ["sidebar", "phone-bar"].forEach(id => {
    document.getElementById(id).addEventListener("click", event => {
      if (!document.body.classList.contains("menu-open")) return;
      const button = event.target.closest("[data-panel]");
      if (!button || button.dataset.panel !== openPanel) return;
      event.stopPropagation();
      closePhoneMenu();
    }, true);
  });

  updatePhoneBar();
}

// Lights up Map when no page is open, and Menu when the open page is not on the bar itself
function updatePhoneBar() {
  const menuOpen = document.body.classList.contains("menu-open");
  const onBar = document.querySelector(`#phone-bar [data-panel="${openPanel}"]`);
  document.getElementById("phone-map").classList.toggle("active", !openPanel && !menuOpen);
  document.getElementById("phone-menu").classList.toggle("active", menuOpen || (!!openPanel && !onBar));
}

// Called by showPanel(): the title at the top of the page, and back to the top of the page
function updatePhonePanel() {
  document.body.classList.toggle("panel-open", openPanel !== null);
  updatePhoneBar();
  if (!openPanel) return;
  const label = document.querySelector(`#sidebar [data-panel="${openPanel}"] .label`);
  document.getElementById("panel-title").textContent = label.textContent;
  document.getElementById("panel").scrollTop = 0;
}
