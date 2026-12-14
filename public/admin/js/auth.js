import { auth, db } from "../../js/firebase-config.js";
import { auditAdminSession } from "./security-audit.js";
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  getDocFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// Elements
const form = document.getElementById("loginForm");
const email = document.getElementById("email");
const password = document.getElementById("password");
const rememberMe = document.getElementById("rememberMe");

const loginButton = document.getElementById("loginButton");
const loginButtonText = document.getElementById("loginButtonText");

const togglePassword = document.getElementById("togglePassword");
const forgotPassword = document.getElementById("forgotPassword");

const errorBox = document.getElementById("loginError");
const statusBox = document.getElementById("loginStatus");
const sessionLoading = document.getElementById("sessionLoading");

let busy = false;

// Initialize icons
function refreshIcons() {
  window.lucide?.createIcons();
}

window.addEventListener("load", refreshIcons);

// Messages
function clearMessages() {
  errorBox.textContent = "";
  statusBox.textContent = "";

  errorBox.classList.add("hidden");
  statusBox.classList.add("hidden");
}

function showError(message) {
  clearMessages();

  errorBox.textContent = message;
  errorBox.classList.remove("hidden");
}

function showStatus(message) {
  clearMessages();

  statusBox.textContent = message;
  statusBox.classList.remove("hidden");
}

// Loading state
function setBusy(value, text = "Signing in...") {
  busy = value;

  loginButton.disabled = value;
  forgotPassword.disabled = value;

  loginButtonText.textContent = value ? text : "Sign in";
}

function showLogin() {
  sessionLoading.classList.add("hidden");
  form.classList.remove("hidden");

  refreshIcons();
}

// Check administrator permission directly from server
async function isAuthorizedAdmin(user) {
  if (!user) return false;

  const reference = doc(db, "admins", user.uid);

  const snapshot = await getDocFromServer(reference);

  if (!snapshot.exists()) {
    return false;
  }

  const data = snapshot.data();

  return data.active === true && data.role === "superadmin";
}

// Login error messages
function getErrorMessage(error) {
  switch (error?.code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";

    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Incorrect email or password.";

    case "auth/user-disabled":
      return "This account has been disabled.";

    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";

    case "auth/network-request-failed":
      return "Network error. Check your internet connection.";

    case "permission-denied":
      return "Administrator permission could not be verified.";

    case "unavailable":
      return "The database is currently unavailable.";

    default:
      return "Unable to sign in. Please try again.";
  }
}

// Check existing session
onAuthStateChanged(auth, async (user) => {
  if (busy) return;

  if (!user) {
    showLogin();
    return;
  }

  try {
    const allowed = await isAuthorizedAdmin(user);

    if (allowed) {
      window.location.replace("/admin/dashboard.html");
      return;
    }

    await signOut(auth);

    showLogin();
    showError("This account is not authorized.");
  } catch (error) {
    try {
      await signOut(auth);
    } catch {
      // Keep dashboard access blocked.
    }

    showLogin();
    showError(getErrorMessage(error));
  }
});

// Login submission
form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (busy) return;

  clearMessages();

  const emailValue = email.value.trim();
  const passwordValue = password.value;

  if (!emailValue || !passwordValue) {
    showError("Enter your email and password.");
    return;
  }

  setBusy(true);

  try {
    await setPersistence(
      auth,
      rememberMe.checked ? browserLocalPersistence : browserSessionPersistence,
    );

    const credential = await signInWithEmailAndPassword(auth, emailValue, passwordValue);

    const allowed = await isAuthorizedAdmin(credential.user);

    if (!allowed) {
      await signOut(auth);

      showError("This account is not authorized.");
      return;
    }

    showStatus("Login successful. Opening dashboard...");

    await auditAdminSession(credential.user);

    window.location.replace("/admin/dashboard.html");
  } catch (error) {
    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch {
        // Do not navigate to dashboard.
      }
    }

    showError(getErrorMessage(error));
  } finally {
    password.value = "";
    setBusy(false);
  }
});

// Show / hide password
togglePassword.addEventListener("click", () => {
  const visible = password.type === "password";

  password.type = visible ? "text" : "password";

  togglePassword.setAttribute("aria-label", visible ? "Hide password" : "Show password");

  togglePassword.setAttribute("aria-pressed", String(visible));

  togglePassword.innerHTML = visible
    ? '<i data-lucide="eye-off" class="h-5 w-5"></i>'
    : '<i data-lucide="eye" class="h-5 w-5"></i>';

  refreshIcons();
});

// Password reset
forgotPassword.addEventListener("click", async () => {
  if (busy) return;

  clearMessages();

  const emailValue = email.value.trim();

  if (!emailValue || !email.checkValidity()) {
    showError("Enter your email address first.");
    email.focus();
    return;
  }

  setBusy(true, "Please wait...");

  try {
    await sendPasswordResetEmail(auth, emailValue);

    showStatus(
      "If an account exists for this email, " + "password reset instructions will be sent.",
    );
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      showStatus(
        "If an account exists for this email, " + "password reset instructions will be sent."
      );
    } else {
      showError(getErrorMessage(error));
    }
  } finally {
    setBusy(false);
  }
});
