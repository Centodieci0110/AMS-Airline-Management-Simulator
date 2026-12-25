// ---------- Pop-up messages ----------
const TOAST_MAX = 3;   // when more are showing, the oldest is removed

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

function showToast(type, title, detail) {
  const box = toastBox();
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <div class="toast-icon">${type === "success" ? "✔" : "✖"}</div>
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

function toastSuccess(title, detail) {
  if (isTutorialOpen()) return;   // it would cover the tutorial card on a phone; errors are always shown
  showToast("success", title, detail);
}
function toastError(title, detail) { showToast("error", title, detail); }