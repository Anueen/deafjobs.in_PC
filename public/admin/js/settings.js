import { auth, db } from "../../js/firebase-config.js";
import { protectPage } from "./guard.js";
import { initializeLayout } from "./layout.js";
import { animateDashboard } from "./dashboard-animation.js";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc,
  getDocFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
const $ = (id) => document.getElementById(id);
const set = (id, value) => {
  $(id).textContent = value;
};
const production = ["https://deafjobs.in", "https://www.deafjobs.in"].includes(location.origin);
let uid,
  busy = false,
  revoked = false;
const active = () =>
  !revoked && auth.currentUser?.uid === uid && !$("adminApp").classList.contains("hidden");
function clear() {
  revoked = true;
  $("passwordForm").reset();
  $("passwordFields").disabled = true;
  for (const id of [
    "accountName",
    "accountEmail",
    "accountRole",
    "accountStatus",
    "emailStatus",
    "passwordStatus",
  ])
    set(id, "");
}
async function verify() {
  if (!active()) throw new Error("access");
  const snap = await getDocFromServer(doc(db, "admins", uid));
  if (
    !active() ||
    !snap.exists() ||
    snap.data()?.active !== true ||
    snap.data()?.role !== "superadmin"
  )
    throw new Error("access");
}
protectPage((user, admin) => {
  uid = user.uid;
  initializeLayout(user, admin);
  set("accountName", typeof admin.name === "string" ? admin.name : "Administrator");
  set("accountEmail", user.email || "Unavailable");
  set("accountRole", "Super administrator");
  set("accountStatus", "Active");
  set("emailStatus", user.emailVerified ? "Verified" : "Not verified");
  set(
    "environment",
    production ? "Production website" : "Local / other origin — live Firebase may be connected",
  );
  set("project", auth.app.options.projectId || "Unavailable");
  const enabled =
    production && !!user.email && user.providerData.some((p) => p.providerId === "password");
  $("passwordFields").disabled = !enabled;
  if (enabled)
    set(
      "passwordHint",
      "Use at least 12 characters. Your current password is required. You will be signed out after a successful change.",
    );
  else if (production)
    set("passwordHint", "Password changes are unavailable for this sign-in provider.");
  $("passwordForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!enabled || busy || !active()) return;
    const current = $("currentPassword").value,
      next = $("newPassword").value;
    if (next.length < 12 || next !== $("confirmPassword").value || next === current) {
      set(
        "passwordStatus",
        "Use a different password of at least 12 characters and confirm it correctly.",
      );
      return;
    }
    busy = true;
    $("passwordFields").disabled = true;
    let changed = false;
    try {
      await verify();
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
      await verify();
      await updatePassword(user, next);
      changed = true;
      $("passwordForm").reset();
      await signOut(auth);
      location.replace("index.html");
    } catch {
      if (active())
        set(
          "passwordStatus",
          changed
            ? "Password changed. Please sign out manually."
            : "Unable to confirm password change. Check your credentials and connection before retrying.",
        );
    } finally {
      $("passwordForm").reset();
      busy = false;
      $("passwordFields").disabled = changed || !active() || !enabled;
    }
  });
  new MutationObserver(() => {
    if ($("adminApp").classList.contains("hidden")) clear();
  }).observe($("adminApp"), { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("pagehide", clear);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  animateDashboard();
});
