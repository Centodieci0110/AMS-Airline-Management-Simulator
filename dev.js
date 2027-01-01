// ---------- DEV TOOLS: game speed, time travel and deliveries ----------
// Temporary, for development only.
// Shown only when DEV_MODE is true: on your own computer (Live Server), or on the
// live site for the accounts listed in DEV_UIDS in config.js. main.js calls buildDevBar().
// To remove them for the release: delete this file, its <script> line in index.html
// and the buildDevBar() line in main.js.
function buildDevBar() {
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
    #dev-bar button.active { background: #2b7de9; }
    #dev-toggle { display: none; }
    /* Phones and tablets: only a small DEV button. Tap it to open or close the tools. */
    @media ${PHONE_QUERY}, ${TABLET_QUERY} {
      #dev-bar { bottom: calc(var(--phone-bar-h) + 8px); left: calc(var(--sidebar-w) + 8px + env(safe-area-inset-left)); transform: none;
        flex-wrap: wrap; max-width: calc(100vw - var(--sidebar-w) - 32px); }
      #dev-bar button { min-height: 32px; min-width: 36px; }
      #dev-bar #dev-toggle { display: block; }
      #dev-bar span, #dev-bar:not(.open) button:not(#dev-toggle) { display: none; }
    }`;
  document.head.appendChild(style);

  const bar = document.createElement("div");
  bar.id = "dev-bar";
  bar.innerHTML = "<span>DEV</span><button id='dev-toggle'>DEV</button>";
  bar.querySelector("#dev-toggle").addEventListener("click", () => bar.classList.toggle("open"));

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
    gameSpeed = 1;
    refresh();
    render();
  });
  bar.appendChild(sync);

  // Time travel: jumps the game forward, playing out everything in between
  const JUMPS = [
    { label: "+1h", ms: 3600000,     title: "Jump 1 hour ahead" },
    { label: "+1d", ms: 86400000,    title: "Jump 1 day ahead" },
    { label: "+7d", ms: 7 * 86400000, title: "Jump 7 days ahead" },
  ];
  JUMPS.forEach(jump => {
    const button = document.createElement("button");
    button.textContent = jump.label;
    button.title = jump.title;
    button.addEventListener("click", () => {
      if (gameSpeed === 1) {   // like time away: in pieces, with the progress bar
        state.lastRealMs -= jump.ms;
        tick();
        return;
      }
      advanceGame(jump.ms);
      render();
      saveGame();
    });
    bar.appendChild(button);
  });

  // Delivers everything that is on order right now
  const deliver = document.createElement("button");
  deliver.textContent = "📦";
  deliver.title = "Deliver all ordered aircraft now, and let hired staff start";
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
}
