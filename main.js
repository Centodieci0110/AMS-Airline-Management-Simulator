// ---------- Start ----------
// Returns false if there is a save that can't be opened: then nothing is started or changed
function startGame(user) {
if (DEV_UIDS.includes(user.uid)) DEV_MODE = true;   // dev accounts get the dev bar on the live site too
adoptOldSave(user);
SAVE_KEY = "airline-sim-save-" + user.uid;   // every account has its own save
const loaded = loadGame();   // must happen before the page elements are built
if (!loaded && localStorage.getItem(SAVE_KEY)) return false;

if (!loaded) {
  // New game: add the starter routes and a free starting plane
  STARTER_ROUTES.forEach(([a, b]) => state.routes.push(makeRoute(a, b)));
  state.planes.push(createPlane(PLANE_MODELS.find(m => m.id === "A20N")));
  startNewGameTutorial();   // tutorial.js
}
gameReady = true;   // from here on the game may be saved

repriceUsedMarket();
buildShop();
buildRouteForm();
buildDelivery();
buildHubs();
buildSettings();
buildAirlinePage();
setupFuelPanel();
buildRouteLinesSetting();
buildPages();
buildRouteInfoPage();
buildSupportPages();
buildNewsPage();
buildSidebar();
buildPhoneBar();
if (!isPhone()) showPanel("fleet");   // start with the fleet panel open (on a phone: with the map)
state.planes.forEach(buildPlaneElement);

buildResetButton();
document.getElementById("account-name").textContent = user.displayName || user.email || "player";
document.getElementById("logout").addEventListener("click", () => {
  saveGame();
  cloudSaveNow().then(logOut, logOut);   // copy to the cloud first, then log out
});
document.getElementById("delete-account").addEventListener("click", async () => {
  if (!confirm("Delete your account and all your game data? This cannot be undone.")) return;
  resetting = true;   // stops auto-save while we delete
  try {
    await cloudDeleteSave();
    await deleteMyTickets();   // support messages and bug reports go too
    await deleteMyNewsComments();   // and comments on news posts
    await firebase.auth().currentUser.delete();
    localStorage.removeItem(SAVE_KEY);
    location.replace("login.html");
  } catch (error) {
    resetting = false;
    if (error.code === "auth/requires-recent-login") {
      alert("For safety, log out, log in again, and then delete your account right away.");
    } else {
      alert("Could not delete the account: " + error.message);
    }
  }
});
if (typeof L !== "undefined") {   // skip the map if Leaflet could not load
  buildMap();
  startMapAnimation();
}

if (DEV_MODE) buildDevBar();   // dev.js
render();
buildTutorial();   // tutorial.js
setInterval(tick, CONFIG.tickMs);
return true;
}

// The game starts once we know who is logged in. Nobody logged in: go to the login page.
authReady.then(async user => {
  if (!user) {
    location.replace("login.html");
    return;
  }
  try {
    SAVE_KEY = "airline-sim-save-" + user.uid;
    adoptOldSave(user);
    const cloudResult = await syncFromCloud(user);   // takes the newest save from the cloud, if there is one
    if (IS_OLD_ADDRESS) {
      await moveToNewAddress(cloudResult);
      return;
    }
    if (cloudResult === "failed" && !localStorage.getItem(SAVE_KEY)) {
      showCloudUnreachable();
      return;
    }
    if (!startGame(user)) {
      showSaveUnreadable();
      return;
    }
    document.getElementById("auth-cover").remove();
    buildCloudUi();
    if (cloudResult === "failed") {
      toastError("Cloud save unavailable", cloudError);
    } else {
      saveGame();
      cloudSaveNow();   // the first cloud save takes over the game on this device
    }
    tick();   // right away, so the time away is played out before anything can be clicked
  } catch (error) {
    const cover = document.getElementById("auth-cover");
    if (cover) cover.textContent = "The game could not start: " + error.message;
    throw error;
  }
}).catch(error => {
  const cover = document.getElementById("auth-cover");
  if (cover) cover.textContent = "Login failed: " + (error.message || error);
});