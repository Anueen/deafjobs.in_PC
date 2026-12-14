import { auth, db } from "../../js/firebase-config.js";
import { protectPage } from "./guard.js";
import { initializeLayout, renderIcons } from "./layout.js";
import { refreshSystemHealth } from "./dashboard-health.js";
import { animateDashboard } from "./dashboard-animation.js";
import {
  doc,
  getDocFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
const $ = (id) => document.getElementById(id);
const set = (id, value) => {
  $(id).textContent = value;
};
const productionOrigin = ["https://deafjobs.in", "https://www.deafjobs.in"].includes(
  location.origin,
);
let uid,
  busy = false,
  generation = 0;
const active = (g) =>
  g === generation && auth.currentUser?.uid === uid && !$("adminApp").classList.contains("hidden");
function clear() {
  generation++;
  for (const id of [
    "session",
    "database",
    "origin",
    "privacy",
    "health-contact",
    "health-registration",
    "health-media",
    "health-seo",
    "health-sitemap",
    "health-zoho",
    "health-turnstile",
    "healthChecked",
    "checkStatus",
  ])
    set(id, "Not checked");
}
async function refresh() {
  if (busy || !active(generation)) return;
  clear();
  const g = generation;
  busy = true;
  $("refresh").disabled = true;
  set("checkStatus", "Checking…");
  try {
    const snapshot = await getDocFromServer(doc(db, "admins", uid));
    if (!active(g)) return;
    const admin = snapshot.data();
    if (!snapshot.exists() || admin?.active !== true || admin?.role !== "superadmin") {
      set("session", "Access not verified");
      return;
    }
    set("session", "Active superadmin");
    set("database", "Own record readable");
    set("origin", productionOrigin ? "Production origin" : "Local / other origin");
    set("privacy", "Manual review");
    await refreshSystemHealth();
    if (!active(g)) {
      clear();
      return;
    }
    set(
      "checkStatus",
      "Last check attempt: " +
        new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
        " IST",
    );
  } catch {
    if (active(g)) set("checkStatus", "Unable to complete checks. Refresh to retry.");
  } finally {
    busy = false;
    $("refresh").disabled = !active(g);
  }
}
protectPage(async (user, admin) => {
  uid = user.uid;
  initializeLayout(user, admin);
  renderIcons();
  animateDashboard();
  $("refresh").addEventListener("click", refresh);
  new MutationObserver(() => {
    if ($("adminApp").classList.contains("hidden")) clear();
  }).observe($("adminApp"), { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("pagehide", clear);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  await refresh();
});
