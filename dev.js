// ---------- DEV TOOLS: game speed controls ----------
// Temporary, for development only.
// To remove them for the release: delete this file and its <script> line in index.html.
(function () {
  // Dev tools only run on your own computer, never on the live site
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
  const SPEEDS = [
    { label: "⏸",    value: 0,    title: "Pause" },
    { label: "1×",    value: 1,    title: "Real time" },
    { label: "10×",   value: 10,   title: "10 game minutes per real minute" },
    { label: "60×",   value: 60,   title: "1 game minute per second" },
    { label: "600×",  value: 600,  title: "10 game minutes per second" },
    { label: "3600×", value: 3600, title: "1 game hour per second" },
  ];

  const style = document.createElement("style");
  style.textContent = `
    #dev-bar { position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%); z-index: 20;
      display: flex; gap: 4px; align-items: center; padding: 4px 8px; border-radius: 8px;
      background: rgba(0, 0, 0, 0.75); color: white; font-size: 0.85rem; }
    #dev-bar button { padding: 4px 8px; font-size: 0.85rem; border: none; border-radius: 4px;
      background: #444; color: white; cursor: pointer; }
    #dev-bar button.active { background: #2b7de9; }`;
  document.head.appendChild(style);

  const bar = document.createElement("div");
  bar.id = "dev-bar";
  bar.innerHTML = "<span>DEV</span>";

  const buttons = SPEEDS.map(speed => {
    const button = document.createElement("button");
    button.textContent = speed.label;
    button.title = speed.title;
    button.addEventListener("click", () => {
      gameSpeed = speed.value;
      refresh();
    });
    bar.appendChild(button);
    return { speed, button };
  });

  function refresh() {
    buttons.forEach(({ speed, button }) => {
      button.classList.toggle("active", speed.value === gameSpeed);
    });
  }

  // Sets the game clock back to the real date and time
  const sync = document.createElement("button");
  sync.textContent = "🕒";
  sync.title = "Set the game clock back to the real date and time";
  sync.addEventListener("click", () => {
    state.clockMs = Date.now();
    render();
  });
  bar.appendChild(sync);

  // Delivers everything that is on order right now
  const deliver = document.createElement("button");
  deliver.textContent = "📦";
  deliver.title = "Deliver all ordered aircraft now";
  deliver.addEventListener("click", deliverAllNow);
  bar.appendChild(deliver);

  // While on, new orders arrive immediately
  const instant = document.createElement("button");
  instant.textContent = "⚡";
  instant.title = "Instant delivery for new orders (on/off)";
  instant.addEventListener("click", () => {
    instantDelivery = !instantDelivery;
    instant.classList.toggle("active", instantDelivery);
  });
  bar.appendChild(instant);

  document.body.appendChild(bar);
  refresh();
})();
