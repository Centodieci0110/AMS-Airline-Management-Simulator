// The test game (test.airlinemanagementsimulator.com) has its own Firebase project, with its own
// accounts and saves, so nothing that goes wrong there can reach the real players.
const IS_TEST_SITE = location.hostname.startsWith("test.");

// The game moved from GitHub Pages to its own address. At the old address, the newest save is copied
// to the cloud and the player is sent on (see moveToNewAddress in cloud.js).
const NEW_ADDRESS = "https://airlinemanagementsimulator.com/";
const IS_OLD_ADDRESS = location.hostname.endsWith(".github.io");

const LIVE_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDfnuvCwO3Fi3g_vky10aNDeRLlMGFev8c",
  authDomain: "ams-airline-management-sim.firebaseapp.com",
  projectId: "ams-airline-management-sim",
  appId: "1:320463706479:web:b212c55d3436c93e81709a",
};

const TEST_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDBKSDgQxGca6cUnDFw1cz65tlsHkOM8vA",
  authDomain: "ams-staging-54163.firebaseapp.com",
  projectId: "ams-staging-54163",
  appId: "1:308585472874:web:8f206e00dad3407ac6bb13",
};

const FIREBASE_CONFIG = IS_TEST_SITE ? TEST_FIREBASE_CONFIG : LIVE_FIREBASE_CONFIG;

// Apple sign-in needs a paid Apple developer account. Keep this false until it is set up in Firebase.
const AUTH_APPLE = false;

const APPCHECK_SITE_KEY = "6LcuzkouAAAAAJjNzk34dgfzMl7S8uETz_SGgalu";

function startAppCheck() {
  if (IS_TEST_SITE) return;   // the key above belongs to the real game
  if (typeof firebase.appCheck !== "function") return;
  // On your own computer, App Check uses a debug token instead of reCAPTCHA
  if (["localhost", "127.0.0.1"].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  firebase.appCheck().activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(APPCHECK_SITE_KEY), true);
}

// A label on the test game, so it can't be mistaken for the real one
if (IS_TEST_SITE) {
  document.title = "TEST: " + document.title;
  const badge = document.createElement("div");
  badge.id = "test-badge";   // moved down on phones (phone.css)
  badge.textContent = "TEST GAME";
  badge.style.cssText = "position:fixed; top:0; left:50%; transform:translateX(-50%); z-index:100000; " +
    "padding:2px 12px; border-radius:0 0 8px 8px; background:#e08a00; color:#000; " +
    "font:bold 12px sans-serif; pointer-events:none;";
  document.body.appendChild(badge);
}
