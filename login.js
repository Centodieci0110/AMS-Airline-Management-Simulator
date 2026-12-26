// ---------- Login page ----------
const USERNAME_DOMAIN = "players.airline-sim.example";   // a username is stored as a made-up email address
const USERNAME_RULE = /^[a-z0-9_]{3,20}$/i;
const $ = id => document.getElementById(id);

let mode = "login";    // "login" or "signup"
let kind = "email";    // while signing up: "email" or "username"
let auth = null;

function setMessage(text, good) {
  $("message").textContent = text;
  $("message").classList.toggle("good", Boolean(good));
}

function usernameToEmail(name) {
  return `${name.toLowerCase()}@${USERNAME_DOMAIN}`;
}

function goToGame() {
  location.replace("index.html");
}

function busy(on) {
  document.querySelectorAll("button").forEach(button => { button.disabled = on; });
}

function friendlyError(error) {
  const messages = {
    "auth/invalid-email": "That email address doesn't look right.",
    "auth/email-already-in-use": kind === "username" && mode === "signup"
      ? "That username is taken." : "That email is already registered. Try logging in.",
    "auth/weak-password": "Choose a longer password (at least 8 characters).",
    "auth/user-not-found": "Wrong name or password.",
    "auth/wrong-password": "Wrong name or password.",
    "auth/invalid-credential": "Wrong name or password.",
    "auth/too-many-requests": "Too many tries. Wait a few minutes and try again.",
    "auth/popup-closed-by-user": "The sign-in window was closed.",
    "auth/network-request-failed": "No connection. Check your internet.",
    "auth/unauthorized-domain": "This web address isn't allowed yet. Add it under Authentication > Settings > Authorized domains in Firebase.",
    "auth/operation-not-allowed": "This sign-in method isn't turned on in Firebase.",
  };
  return messages[error.code] || `Something went wrong (${error.code || error.message}).`;
}

function refresh() {
  const signup = mode === "signup";
  $("tab-login").classList.toggle("active", !signup);
  $("tab-signup").classList.toggle("active", signup);
  $("signup-kind").classList.toggle("hidden", !signup);
  $("kind-email").classList.toggle("active", kind === "email");
  $("kind-username").classList.toggle("active", kind === "username");
  $("password-hint").classList.toggle("hidden", !signup);
  $("forgot").parentElement.classList.toggle("hidden", signup);
  $("submit").textContent = signup ? "Create account" : "Log in";
  $("password").autocomplete = signup ? "new-password" : "current-password";
  $("id-label-text").textContent = !signup ? "Email or username" : (kind === "email" ? "Email" : "Username");
  setMessage("");
}

async function submit() {
  const identifier = $("identifier").value.trim();
  const password = $("password").value;
  if (!identifier || !password) { setMessage("Fill in both fields."); return; }

  busy(true);
  try {
    if (mode === "login") {
      const email = identifier.includes("@") ? identifier : usernameToEmail(identifier);
      await auth.signInWithEmailAndPassword(email, password);
    } else if (kind === "email") {
      if (!identifier.includes("@")) { setMessage("That email address doesn't look right."); return; }
      if (password.length < 8) { setMessage("Use at least 8 characters for the password."); return; }
      await auth.createUserWithEmailAndPassword(identifier, password);
    } else {
      if (!USERNAME_RULE.test(identifier)) {
        setMessage("A username has 3 to 20 letters, numbers or underscores.");
        return;
      }
      if (password.length < 8) { setMessage("Use at least 8 characters for the password."); return; }
      const result = await auth.createUserWithEmailAndPassword(usernameToEmail(identifier), password);
      await result.user.updateProfile({ displayName: identifier });
    }
    goToGame();
  } catch (error) {
    setMessage(friendlyError(error));
  } finally {
    busy(false);
  }
}

async function signInWith(provider) {
  busy(true);
  try {
    await auth.signInWithPopup(provider);
    goToGame();
  } catch (error) {
    setMessage(friendlyError(error));
  } finally {
    busy(false);
  }
}

if (typeof firebase === "undefined") {
  setMessage("Could not load the login service. Check your internet connection and reload.");
  busy(true);
} else if (FIREBASE_CONFIG.apiKey.startsWith("PASTE")) {
  setMessage("Login is not set up yet: fill in firebase-config.js.");
  busy(true);
} else {
  firebase.initializeApp(FIREBASE_CONFIG);
  startAppCheck();
  auth = firebase.auth();

  // Already logged in? Go straight to the game.
  const stop = auth.onAuthStateChanged(user => {
    stop();
    if (user) goToGame();
    else if (IS_OLD_ADDRESS) location.replace(NEW_ADDRESS);   // nothing to save here first
  });

  $("tab-login").addEventListener("click", () => { mode = "login"; refresh(); });
  $("tab-signup").addEventListener("click", () => { mode = "signup"; refresh(); });
  $("kind-email").addEventListener("click", () => { kind = "email"; refresh(); });
  $("kind-username").addEventListener("click", () => { kind = "username"; refresh(); });
  $("submit").addEventListener("click", submit);
  [$("identifier"), $("password")].forEach(input => {
    input.addEventListener("keydown", event => { if (event.key === "Enter") submit(); });
  });

  $("google").addEventListener("click", () => signInWith(new firebase.auth.GoogleAuthProvider()));
  if (AUTH_APPLE) {
    $("apple").classList.remove("hidden");
    $("apple").addEventListener("click", () => {
      const provider = new firebase.auth.OAuthProvider("apple.com");
      provider.addScope("email");
      provider.addScope("name");
      signInWith(provider);
    });
  }

  $("forgot").addEventListener("click", async event => {
    event.preventDefault();
    const email = $("identifier").value.trim();
    if (!email.includes("@")) {
      setMessage("Type your email address above first. Username accounts can't be reset.");
      return;
    }
    try {
      await auth.sendPasswordResetEmail(email);
      setMessage("If that email has an account, a reset link is on its way.", true);
    } catch (error) {
      setMessage(friendlyError(error));
    }
  });

  refresh();
}