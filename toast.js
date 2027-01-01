// ---------- Pop-up messages ----------
const TOAST_MAX = 3;   // when more are showing, the oldest is removed
// Drawn as lines, so they look the same on every device. Colors and size are in style.css.
const TOAST_ICONS = {
  success: '<path d="M4 12.5 9.5 18 20 6.5"/>',
  error: '<path d="M5.5 5.5 18.5 18.5M18.5 5.5 5.5 18.5"/>',
};

function toastBox() {
  let box = document.getElementById("toast-box");
  if (!box) {
    box = document.createElement("div");
    box.id = "toast-box";
    document.body.appendChild(box);
  }
  // Just above the dev bar (12 px from the bottom + its height + a small gap).
  // Without a dev bar (the released game) the pop-ups sit 12 px from the bottom.
  const devBar = document.getElementById("dev-bar");
  // On a phone they sit above the bottom bar as well.
  const phoneBar = isPhone() ? document.getElementById("sidebar").offsetHeight : 0;
  box.style.bottom = phoneBar + (devBar ? devBar.offsetHeight + 12 + 8 : 12) + "px";
  box.style.width = CONFIG.toastWidthPx + "px";
  return box;
}

// about: "game" (blue) or "system" (grey)
function showToast(type, title, detail, about) {
  const box = toastBox();
  const toast = document.createElement("div");
  toast.className = `toast toast-${about}`;
  toast.innerHTML = `
    <div class="toast-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${TOAST_ICONS[type]}</svg></div>
    <div class="toast-text"><strong></strong><span></span></div>`;
  toast.querySelector("strong").textContent = title;
  toast.querySelector("span").textContent = detail || "";
  toast.style.opacity = "0";
  box.appendChild(toast);
  while (box.children.length > TOAST_MAX) box.firstChild.remove();

  requestAnimationFrame(() => {
    toast.style.transition = "opacity 0.15s";
    toast.style.opacity = "1";
  });
  setTimeout(() => {
    toast.style.transition = `opacity ${CONFIG.toastFadeMs}ms linear`;
    toast.style.opacity = "0";
  }, CONFIG.toastHoldMs);
  setTimeout(() => toast.remove(), CONFIG.toastHoldMs + CONFIG.toastFadeMs);
}

// Everything about your airline
function toastSuccess(title, detail) { showToast("success", title, detail, "game"); }
function toastError(title, detail) { showToast("error", title, detail, "game"); }
// Everything around the game: saving, connection, account, news and support
function toastSystem(ok, title, detail) { showToast(ok ? "success" : "error", title, detail, "system"); }
