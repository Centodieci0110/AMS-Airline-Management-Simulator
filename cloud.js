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

// At the start: takes the newest save from the cloud, if it is newer than the one on this device
async function syncFromCloud(user) {
  try {
    cloudDoc = firebase.firestore().collection("saves").doc(user.uid);
    const snap = await withTimeout(cloudDoc.get(), CLOUD_TIMEOUT_MS);
    if (!snap.exists) return "empty";

    const remote = snap.data();
    const localText = localStorage.getItem(SAVE_KEY);
    if (remote.data && (remote.savedAt || 0) > savedAtOf(localText || "")) {
      if (localText) localStorage.setItem(SAVE_KEY + "-backup", localText);   // just in case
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
  if (!cloudDoc || cloudBusy || saveBlocked) return;
  const text = localStorage.getItem(SAVE_KEY);
  if (!text) return;
  if (text.length > CLOUD_MAX_CHARS) {
    if (!cloudError) toastError("Save too big for the cloud", "The game save is too large to copy to the cloud.");
    cloudError = "the save is too large";
    setCloudStatus();
    return;
  }

  cloudBusy = true;
  lastCloudTryMs = Date.now();   // if it fails, the next try is after the normal interval
  const claiming = !cloudClaimed;
  try {
    await firebase.firestore().runTransaction(async tx => {
      const snap = await tx.get(cloudDoc);
      if (!claiming && snap.exists && snap.data().sessionId !== SESSION_ID) throw new Error("taken");
      tx.set(cloudDoc, {
        data: text,
        savedAt: savedAtOf(text) || Date.now(),
        sessionId: SESSION_ID,
        version: SAVE_VERSION,
      });
    });
    cloudClaimed = true;
    lastCloudOkMs = Date.now();
    cloudError = "";
    if (claiming) toastSuccess("Cloud save on", "Your game is saved to your account and opens on your other devices.");
  } catch (error) {
    if (error.message === "taken") blockGame();
    else {
      console.error("Cloud save failed:", error);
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
  let cover = document.getElementById("auth-cover");
  if (!cover) {
    cover = document.createElement("div");
    cover.id = "auth-cover";
    document.body.appendChild(cover);
  }
  cover.innerHTML = "";
  const text = document.createElement("div");
  text.textContent = "This game was opened on another device. Only one device can play at a time.";
  const button = document.createElement("button");
  button.textContent = "Play here instead";
  button.addEventListener("click", () => location.reload());
  cover.append(text, button);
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
  if (!cloudDoc || saveBlocked) return;
  saveGame();
  cloudSaveNow();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveOnLeave();
});
window.addEventListener("pagehide", saveOnLeave);