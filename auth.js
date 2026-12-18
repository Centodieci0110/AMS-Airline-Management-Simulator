// ---------- Accounts (used by the game page) ----------
// authReady resolves with the logged-in user, or null if nobody is logged in.
const authReady = new Promise(resolve => {
  const cover = document.getElementById("auth-cover");
  if (typeof firebase === "undefined") {
    if (cover) cover.textContent = "Could not load the login service. Check your internet connection and reload.";
    return;
  }
  if (FIREBASE_CONFIG.apiKey.startsWith("PASTE")) {
    if (cover) cover.textContent = "Login is not set up yet: fill in firebase-config.js.";
    return;
  }
  firebase.initializeApp(FIREBASE_CONFIG);
  startAppCheck();
  const stop = firebase.auth().onAuthStateChanged(user => {
    stop();
    resolve(user);
  });
});

function logOut() {
  return firebase.auth().signOut().then(() => location.replace("login.html"));
}

// The first account on this device takes over the old save from before there were accounts
function adoptOldSave(user) {
  const mine = "airline-sim-save-" + user.uid;
  if (localStorage.getItem(mine)) return;
  if (localStorage.getItem("airline-sim-save-claimed")) return;
  const old = localStorage.getItem("airline-sim-save");
  if (!old) return;
  localStorage.setItem(mine, old);
  localStorage.setItem("airline-sim-save-claimed", user.uid);
}