const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDfnuvCwO3Fi3g_vky10aNDeRLlMGFev8c",
  authDomain: "ams-airline-management-sim.firebaseapp.com",
  projectId: "ams-airline-management-sim",
  appId: "1:320463706479:web:b212c55d3436c93e81709a",
};

// Apple sign-in needs a paid Apple developer account. Keep this false until it is set up in Firebase.
const AUTH_APPLE = false;

const APPCHECK_SITE_KEY = "6LcuzkouAAAAAJjNzk34dgfzMl7S8uETz_SGgalu";

function startAppCheck() {
  if (typeof firebase.appCheck !== "function") return;
  // On your own computer, App Check uses a debug token instead of reCAPTCHA
  if (["localhost", "127.0.0.1"].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  firebase.appCheck().activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(APPCHECK_SITE_KEY), true);
}