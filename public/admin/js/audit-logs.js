import { auth } from "../../js/firebase-config.js";
import { protectPage } from "./guard.js";
import { initializeLayout } from "./layout.js";
import { animateDashboard } from "./dashboard-animation.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
const API = "https://deafjobs-audit-dev.deafinjobs.workers.dev"; // Confirm before deployment.
const $ = (id) => document.getElementById(id);
const local =
  ["localhost", "127.0.0.1"].includes(location.hostname) &&
  location.protocol === "http:" &&
  ["5000", "5500", "5501"].includes(location.port);
const keys = ["total", "success", "failed", "denied", "unconfirmed", "started"];
let uid,
  generation = 0,
  controller,
  page = 1,
  more = false,
  filters = new URLSearchParams(),
  busy = false;
const active = (g) =>
  g === generation && auth.currentUser?.uid === uid && !$("adminApp").classList.contains("hidden");
function wipe() {
  generation++;
  controller?.abort();
  busy = false;
  more = false;
  $("records").replaceChildren();
  for (const k of keys) $(k).textContent = "—";
  $("prev").disabled = $("next").disabled = true;
}
function revoke() {
  wipe();
  $("status").textContent = "Session unavailable.";
  $("refresh").disabled = true;
  $("filters").inert = true;
}
function controls() {
  $("refresh").disabled = busy;
  $("filters").inert = busy;
  $("prev").disabled = busy || page <= 1;
  $("next").disabled = busy || !more || page >= 1000;
}
async function request(path, params, token, signal) {
  const response = await fetch(`${API}${path}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal,
  });
  if (!response.ok)
    throw new Error(
      response.status === 403 ? "Administrator access denied." : "Audit API unavailable.",
    );
  const data = await response.json();
  if (data.success !== true || data.environment !== "development")
    throw new Error("Invalid audit response.");
  return data;
}
function node(tag, cls, value) {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = value;
  return el;
}
function render(records) {
  for (const r of records) {
    const item = node(
      "article",
      "rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2",
      "",
    );
    const top = node("div", "flex flex-wrap items-center justify-between gap-2", "");
    top.append(
      node("h3", "font-semibold break-all", String(r.action ?? "Unknown")),
      node(
        "span",
        "rounded-lg border bg-white px-2 py-1 text-xs font-semibold",
        String(r.result ?? "Unknown"),
      ),
    );
    item.append(top);
    const date = new Date(r.created_at);
    const time = Number.isFinite(date.getTime())
      ? date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST"
      : "Unknown time";
    item.append(
      node("p", "text-sm text-slate-600 break-words", `${r.module ?? "Unknown"} · ${time}`),
    );
    const details = node("details", "text-xs text-slate-600 break-all", "");
    details.append(node("summary", "cursor-pointer font-medium", "Record details"));
    for (const [label, key] of [
      ["Event", "event_id"],
      ["Request", "request_id"],
      ["Administrator", "administrator_uid"],
      ["Target", "target_id"],
      ["HTTP status", "http_status"],
      ["Worker version", "worker_version"],
    ])
      details.append(node("p", "mt-1", `${label}: ${r[key] ?? "—"}`));
    item.append(details);
    $("records").append(item);
  }
  if (records.length && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    window.gsap?.fromTo(
      $("records").children,
      { opacity: 0, y: 5 },
      { opacity: 1, y: 0, duration: 0.2, stagger: 0.025 },
    );
}
async function load() {
  if (!local || busy || !active(generation)) return;
  wipe();
  const g = generation;
  controller = new AbortController();
  const signal = controller.signal;
  busy = true;
  controls();
  $("status").textContent = "Loading audit records…";
  $("page").textContent = `Page ${page}`;
  const timer = setTimeout(() => controller?.abort(), 20000);
  try {
    const token = await auth.currentUser.getIdToken();
    if (!active(g)) return;
    const q = new URLSearchParams(filters);
    q.set("page", String(page));
    q.set("limit", "25");
    const [list, summary] = await Promise.all([
      request("/admin/audit-logs", q, token, signal),
      request("/admin/audit-summary", filters, token, signal),
    ]);
    if (!active(g)) return;
    if (
      !Array.isArray(list.records) ||
      list.records.length > 25 ||
      list.page !== page ||
      !summary.counts ||
      !keys.every(
        (k) =>
          Number.isSafeInteger(k === "total" ? summary.total : summary.counts[k]) &&
          (k === "total" ? summary.total : summary.counts[k]) >= 0,
      )
    )
      throw new Error("Invalid audit response.");
    for (const k of keys)
      $(k).textContent = (k === "total" ? summary.total : summary.counts[k]).toLocaleString(
        "en-IN",
      );
    render(list.records);
    more = list.hasMore === true;
    $("status").textContent = list.records.length
      ? `${list.records.length} records on this page · filtered totals above`
      : "No matching records.";
  } catch (e) {
    if (active(g)) {
      wipe();
      $("status").textContent =
        e.name === "AbortError"
          ? "Request timed out. Refresh to retry."
          : "Unable to load audit history. Check API deployment and administrator access.";
    }
  } finally {
    clearTimeout(timer);
    if (active(g)) {
      busy = false;
      controls();
    } else if (active(generation)) {
      busy = false;
      controls();
    }
  }
}
protectPage(async (user, admin) => {
  uid = user.uid;
  initializeLayout(user, admin);
  animateDashboard();
  if (!local) {
    revoke();
    $("status").textContent =
      "Audit history is available only on supported local development origins.";
    return;
  }
  $("filters").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    const q = new URLSearchParams();
    for (const k of ["module", "result", "from", "to"]) if ($(k).value) q.set(k, $(k).value);
    if (q.has("from") && q.has("to") && q.get("from") > q.get("to")) {
      $("status").textContent = "From date must not be after To date.";
      return;
    }
    filters = q;
    page = 1;
    load();
  });
  $("clear").addEventListener("click", () => {
    if (busy) return;
    $("filters").reset();
    filters = new URLSearchParams();
    page = 1;
    load();
  });
  $("refresh").addEventListener("click", load);
  $("prev").addEventListener("click", () => {
    if (!busy && page > 1) {
      page--;
      load();
    }
  });
  $("next").addEventListener("click", () => {
    if (!busy && more && page < 1000) {
      page++;
      load();
    }
  });
  onAuthStateChanged(auth, (u) => {
    if (u?.uid !== uid) revoke();
  });
  new MutationObserver(() => {
    if ($("adminApp").classList.contains("hidden")) revoke();
  }).observe($("adminApp"), { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("pagehide", revoke);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  await load();
});
