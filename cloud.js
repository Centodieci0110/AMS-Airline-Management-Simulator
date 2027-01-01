// ---------- Cloud save (Firestore): the same game on every device ----------
const CLOUD_SAVE_SECONDS = 180;    // how often the game is copied to the cloud while you play
const CLOUD_TIMEOUT_MS = 8000;     // how long to wait for the cloud when the game starts
const CLOUD_MAX_CHARS = 950000;    // a Firestore document can hold about 1 MB
const SESSION_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

let cloudDoc = null;        // this account's save in the cloud (null = cloud saving is off)
let cloudError = "";
let cloudBusy = false;
let cloudClaimed = false;   // true once this device has taken over the cloud save
let lastCloudTryMs = 0;
let lastCloudOkMs = 0;
let saveBlocked = false;    // true when another device took over the game

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve, reject) => setTimeout(() => reject(new Error("The cloud did not answer in time")), ms)),
  ]);
}

function savedAtOf(text) {
  try { return JSON.parse(text).savedAt || 0; } catch (error) { return 0; }
}

// ---------- Smaller cloud saves ----------
// The save is packed (gzip) before it goes to the cloud, which makes it several times smaller.
const PACKED_PREFIX = "gz1:";   // marks a packed save; older cloud saves are plain text

async function packSave(text) {
  if (typeof CompressionStream === "undefined") return text;   // very old browser: save it unpacked
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return PACKED_PREFIX + btoa(binary);
}

async function unpackSave(data) {
  if (!data || !data.startsWith(PACKED_PREFIX)) return data;
  if (typeof DecompressionStream === "undefined") throw new Error("This browser is too old to open the cloud save. Please update it");
  const bytes = Uint8Array.from(atob(data.slice(PACKED_PREFIX.length)), char => char.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

// ---------- Which game is it? ----------
// Every new game gets its own founding time, so two saves with different times are two different games
function gameIdOf(text) {
  try { return JSON.parse(text).state.airline.foundedMs || null; } catch (error) { return null; }
}

function isOtherGame(textA, textB) {
  const a = gameIdOf(textA), b = gameIdOf(textB);
  return a !== null && b !== null && a !== b;
}

// "12 aircraft, $3,400,000, saved 22 Dec, 18:40"
function describeSave(text) {
  const save = JSON.parse(text);
  const planes = save.state.planes.length;
  return `${planes} aircraft, $${Math.round(save.state.money).toLocaleString("en-US")}, saved ${formatStamp(save.savedAt)}`;
}

// Keeps a copy of a save that is about to be replaced.
// A backup of another game is moved aside first, so it is not lost.
function keepBackup(text) {
  const key = SAVE_KEY + "-backup";
  const old = localStorage.getItem(key);
  if (old && isOtherGame(old, text)) localStorage.setItem(SAVE_KEY + "-backup-other-game", old);
  localStorage.setItem(key, text);
}

// Two different games: the player chooses. Resolves with "local" or "cloud".
function askWhichGame(localText, cloudText) {
  return new Promise(resolve => {
    const choose = result => {
      showCover("Loading…", []);
      resolve(result);
    };
    showCover("There are two different games on your account. Which one do you want to play? A copy of the other one is kept on this device.", [
      [`On this device: ${describeSave(localText)}`, () => choose("local")],
      [`In the cloud: ${describeSave(cloudText)}`, () => choose("cloud")],
    ]);
  });
}

// At the start: takes the newest save from the cloud, if it is newer than the one on this device
async function syncFromCloud(user) {
  try {
    cloudDoc = firebase.firestore().collection("saves").doc(user.uid);
    const snap = await withTimeout(cloudDoc.get(), CLOUD_TIMEOUT_MS);
    if (!snap.exists) return "empty";

    const remote = snap.data();
    remote.data = await unpackSave(remote.data);
    const localText = localStorage.getItem(SAVE_KEY);
    let useCloud = Boolean(remote.data) && (remote.savedAt || 0) > savedAtOf(localText || "");
    if (localText && remote.data && isOtherGame(localText, remote.data)) {
      useCloud = await askWhichGame(localText, remote.data) === "cloud";
      if (!useCloud) keepBackup(remote.data);
    }
    if (useCloud) {
      if (localText) keepBackup(localText);
      localStorage.setItem(SAVE_KEY, remote.data);
      return "cloud";
    }
    return "local";
  } catch (error) {
    console.error("Cloud load failed:", error);
    cloudError = error.message || String(error);
    cloudDoc = null;   // no cloud saving this time, so an old local save can't overwrite a newer cloud save
    return "failed";
  }
}

// Copies the save of this device to the cloud. The first call takes over the game on this device.
async function cloudSaveNow() {
  if (!gameReady || !cloudDoc || cloudBusy || saveBlocked) return;
  const text = localStorage.getItem(SAVE_KEY);
  if (!text) return;
  cloudBusy = true;
  lastCloudTryMs = Date.now();   // if it fails, the next try is after the normal interval
  const claiming = !cloudClaimed;
  try {
    const packed = await packSave(text);
    if (packed.length > CLOUD_MAX_CHARS) {
      if (!cloudError) toastSystem(false, "Save too big for the cloud", "The game save is too large to copy to the cloud.");
      throw new Error("the save is too large");
    }
    await firebase.firestore().runTransaction(async tx => {
      const snap = await tx.get(cloudDoc);
      if (!claiming && snap.exists && snap.data().sessionId !== SESSION_ID) throw new Error("taken");
      tx.set(cloudDoc, {
        data: packed,
        savedAt: savedAtOf(text) || Date.now(),
        sessionId: SESSION_ID,
        version: SAVE_VERSION,
      });
    });
    cloudClaimed = true;
    lastCloudOkMs = Date.now();
    if (cloudError) toastSystem(true, "Cloud save works again", "Your game is copied to your account again.");
    cloudError = "";
    if (claiming) toastSystem(true, "Cloud save on", "Your game is saved to your account and opens on your other devices.");
  } catch (error) {
    if (error.message === "taken") blockGame();
    else {
      console.error("Cloud save failed:", error);
      if (!cloudError && error.message !== "the save is too large") {
        toastSystem(false, "Cloud save failed", "Check your internet connection. Your game is still saved on this device.");
      }
      cloudError = error.message || String(error);
    }
  } finally {
    cloudBusy = false;
    setCloudStatus();
  }
}

// Called by saveGame() every tick: copies to the cloud now and then
function cloudMaybeSave() {
  if (!cloudDoc || saveBlocked) return;
  if (Date.now() - lastCloudTryMs < CLOUD_SAVE_SECONDS * 1000) return;
  cloudSaveNow();
}

function cloudDeleteSave() {
  return cloudDoc ? cloudDoc.delete() : Promise.resolve();
}

// Another device opened the game: this one stops saving
function blockGame() {
  saveBlocked = true;
  setCloudStatus();
  showCover("This game was opened on another device. Only one device can play at a time.", [
    ["Play here instead", () => location.reload()],
  ]);
}

// Covers the whole page with a message and buttons: [[label, what it does], ...]
function showCover(message, buttons) {
  let cover = document.getElementById("auth-cover");
  if (!cover) {
    cover = document.createElement("div");
    cover.id = "auth-cover";
    document.body.appendChild(cover);
  }
  cover.innerHTML = "";
  const text = document.createElement("div");
  text.textContent = message;
  cover.append(text, ...buttons.map(([label, action]) => {
    const button = document.createElement("button");
    button.textContent = label;
    button.addEventListener("click", action);
    return button;
  }));
}

// ---------- When the save can't be opened ----------
// Never start a new game then: it would be saved over the real one, here and in the cloud.

// After an update the browser can hold a mix of old and new game files, so fetch them all again
async function reloadFresh() {
  const files = [...document.querySelectorAll("script[src]")].map(script => script.src)
    .filter(src => src.startsWith(location.origin));
  await Promise.allSettled(files.map(src => fetch(src, { cache: "reload" })));
  location.reload();
}

function showCloudUnreachable() {
  showCover("Your saved game could not be fetched from the cloud, and there is no copy on this device. " +
            "Check your internet connection and try again.", [["Try again", reloadFresh]]);
}

function showSaveUnreadable() {
  showCover("Your saved game could not be opened. It has not been changed. This can happen just after an update.", [
    ["Try again", reloadFresh],
    ["Download my save", downloadSave],
    ["Start a new game", () => {
      if (!confirm("Start a new game? A copy of the save that could not be opened is kept on this device.")) return;
      keepBackup(localStorage.getItem(SAVE_KEY));
      resetGame();
    }],
  ]);
}

function downloadSave() {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([localStorage.getItem(SAVE_KEY)], { type: "application/json" }));
  link.download = "airline-save.json";
  link.click();
}

// ---------- The old address ----------
// Saves in the browser stay behind at the old address, so the newest one goes to the cloud before the
// player is sent to the new address. If that fails, the player stays here and nothing is lost.
async function moveToNewAddress(cloudResult) {
  const localText = localStorage.getItem(SAVE_KEY);
  if (localText && cloudResult !== "cloud") {   // "cloud" means the cloud already had the newest save
    if (!savedAtOf(localText)) {
      showSaveUnreadable();
      return;
    }
    showCover("The game has a new address. Saving your airline first…", []);
    resetting = true;   // the game is not loaded here, so saveGame must never write its empty game over the save
    gameReady = true;   // allows cloudSaveNow
    await cloudSaveNow();
    if (!lastCloudOkMs) {
      showCover("The game has moved to airlinemanagementsimulator.com, but your airline could not be copied to your " +
                "account yet. Please try again before you go there.", [
        ["Try again", () => location.reload()],
        ["Download my save", downloadSave],
      ]);
      return;
    }
  }
  location.replace(NEW_ADDRESS);
}

// ---------- The cloud line in Settings ----------
function setCloudStatus() {
  const el = document.getElementById("cloud-status");
  if (!el) return;
  if (saveBlocked) el.textContent = "Cloud save stopped: the game was opened on another device.";
  else if (!cloudDoc) el.textContent = `Cloud save is off${cloudError ? ": " + cloudError : ""}.`;
  else if (cloudError) el.textContent = `Last cloud save failed: ${cloudError}`;
  else if (lastCloudOkMs) {
    el.textContent = "Last saved to the cloud: " +
      new Date(lastCloudOkMs).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } else el.textContent = "Saving to the cloud soon…";
}

function buildCloudUi() {
  const button = document.getElementById("cloud-save-now");
  if (button) {
    button.addEventListener("click", async () => {
      saveGame();
      await cloudSaveNow();
    });
  }
  setCloudStatus();
}

// Phone locked, app switched or tab closed: copy to the cloud right away
function saveOnLeave() {
  saveGame();   // on this device, also when the cloud can't be reached
  cloudSaveNow();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveOnLeave();
});
window.addEventListener("pagehide", saveOnLeave);