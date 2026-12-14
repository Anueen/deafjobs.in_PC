import { auth, db } from "../../js/firebase-config.js";
import { protectPage } from "./guard.js";
import { CANDIDATE_CONFIG } from "./candidate-config.js";
import { initializeLayout, renderIcons } from "./layout.js";
import {
  animateDashboard,
  animateCounter,
  animateChart,
  animateRefresh,
} from "./dashboard-animation.js";
import {
  collection,
  query,
  where,
  getCountFromServer,
  Timestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
function setText(id, value) {
  const element = document.getElementById(id);

  if (element) {
    element.textContent = String(value);
  }
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-IN");
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

function renderRegistrationChart() {
  const container = document.getElementById("registrationChart");
  const select = document.getElementById("period");
  if (!container || !select) return;
  const data = registrationHistory;
  container.replaceChildren();
  if (!data.length) {
    container.textContent = "Registration data is unavailable.";
    return;
  }

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const width = data.length > 30 ? 1800 : data.length > 7 ? 900 : 560;
  const left = 42,
    right = width - 24,
    top = 18,
    bottom = 115;
  const step = Math.max(1, Math.ceil(Math.max(0, ...data.map((d) => d.count ?? 0)) / 4));
  const max = step * 4;
  const x = (i) => left + (i * (right - left)) / Math.max(1, data.length - 1);
  const y = (count) => bottom - (count / max) * (bottom - top);
  const date = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });
  svg.setAttribute("viewBox", `0 0 ${width} 149`);
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    data.map((d) => `${date.format(new Date(d.start))}: ${d.count ?? "unavailable"}`).join("; "),
  );
  svg.style.width = "100%";
  svg.style.minWidth = data.length > 7 ? "720px" : "320px";
  svg.style.display = "block";
  function add(tag, attrs, text, parent = svg) {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  for (let i = 0; i <= 4; i++) {
    const value = i * step;
    add("line", { x1: left, x2: right, y1: y(value), y2: y(value), stroke: "#e2e8f0" });
    add(
      "text",
      { x: left - 8, y: y(value) + 4, "text-anchor": "end", fill: "#64748b", "font-size": 11 },
      formatNumber(value),
    );
  }
  const segments = [];
  let segment = [];
  data.forEach((day, i) => {
    if (day.count === null) {
      if (segment.length) segments.push(segment);
      segment = [];
    } else segment.push([x(i), y(day.count)]);
  });
  if (segment.length) segments.push(segment);
  const paths = segments
    .filter((s) => s.length > 1)
    .map((s) => "M" + s.map((p) => p.join(",")).join(" L"));
  if (paths.length) {
    const area = segments
      .filter((s) => s.length > 1)
      .map((s, i) => `${paths[i]} L${s.at(-1)[0]},${bottom} L${s[0][0]},${bottom} Z`)
      .join(" ");
    add("path", { d: area, fill: "#dbeafe", "fill-opacity": 0.65, "data-chart-area": "" });
    add("path", {
      d: paths.join(" "),
      fill: "none",
      stroke: "#2563eb",
      "stroke-width": 2.5,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "data-chart-line": "",
    });
  }
  data.forEach((day, i) => {
    const label = date.format(new Date(day.start));
    if (data.length <= 7 || i % (data.length > 30 ? 10 : 5) === 0 || i === data.length - 1) {
      add(
        "text",
        { x: x(i), y: bottom + 23, "text-anchor": "middle", fill: "#64748b", "font-size": 11 },
        label,
      );
    }
    if (day.count === null) return;
    const point = add("circle", {
      cx: x(i),
      cy: y(day.count),
      r: 3.5,
      fill: "#2563eb",
      stroke: "white",
      "stroke-width": 1.5,
      "data-chart-point": "",
    });
    add("title", {}, `${label}: ${formatNumber(day.count)} registrations`, point);
  });
  container.append(svg);
  if (data.every((d) => d.count === 0)) {
    container.append(
      createElement("p", "text-center text-xs text-slate-500", "No registrations in this period."),
    );
  } else if (data.some((d) => d.count === null)) {
    container.append(
      createElement("p", "text-center text-xs text-slate-500", "Missing data is shown as gaps."),
    );
  }
  animateChart(container);
}

const INSIGHT_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttarakhand",
  "Uttar Pradesh",
  "West Bengal",
];

const INSIGHT_EDUCATION = [
  "Below 10th",
  "10th Pass",
  "12th Pass",
  "ITI",
  "Diploma",
  "Graduate",
  "Postgraduate",
  "Other",
];

const INSIGHT_JOB_ROLES = [
  "Back Office / Data Entry",
  "Graphic Designer / Video Editor",
  "Web / Software Developer",
  "Retail / Store Executive",
  "Hospitality / Housekeeping",
  "Logistics / Warehouse Associate",
  "Accountant / Finance Assistant",
  "Other",
];

function renderInsightBars(containerId, records, color, maximumItems = 6) {
  const container = document.getElementById(containerId);

  if (!container) return;

  container.replaceChildren();

  const hasErrors = records.some((item) => item.count === null);

  const validRecords = records.filter((item) => Number.isFinite(item.count) && item.count > 0);

  const sorted = validRecords.sort((a, b) => b.count - a.count);

  if (!sorted.length) {
    container.append(
      createElement(
        "p",
        "py-5 text-center text-xs text-slate-500",
        hasErrors ? "Statistics unavailable." : "No candidate data available.",
      ),
    );

    return;
  }

  const displayed = sorted.slice(0, maximumItems);

  const remaining = sorted.slice(maximumItems);

  if (remaining.length) {
    displayed.push({
      label: "Other categories",

      count: remaining.reduce((sum, item) => sum + item.count, 0),
    });
  }

  const maximum = Math.max(1, ...displayed.map((item) => item.count));

  displayed.forEach((item) => {
    const row = createElement("div", "space-y-1.5");

    const heading = createElement("div", "flex items-start justify-between gap-3");

    const label = createElement("span", "min-w-0 text-xs font-medium text-slate-600", item.label);

    const count = createElement(
      "span",
      "shrink-0 text-xs font-bold tabular-nums text-slate-900",
      formatNumber(item.count),
    );

    heading.append(label, count);

    const track = createElement("div", "h-2 overflow-hidden rounded-full bg-slate-100");

    const bar = createElement("div", "h-full rounded-full transition-all");

    bar.style.backgroundColor = color;

    bar.style.width = `${(item.count / maximum) * 100}%`;

    bar.setAttribute("aria-hidden", "true");

    track.append(bar);

    row.append(heading, track);

    container.append(row);
  });

  if (hasErrors) {
    container.append(
      createElement("p", "text-xs text-amber-600", "Some categories could not be loaded."),
    );
  }
}

let uid,
  busy = false,
  registrationHistory = [],
  lastRefresh = 0;
const $ = (id) => document.getElementById(id);
function active() {
  return !!uid && auth.currentUser?.uid === uid && !$("adminApp").classList.contains("hidden");
}
function requireSession() {
  if (!active()) throw new Error("Session unavailable");
}
async function count(name, ...filters) {
  requireSession();
  const result = await getCountFromServer(query(collection(db, name), ...filters));
  requireSession();
  return result.data().count;
}
function candidates(...filters) {
  return count(
    CANDIDATE_CONFIG.collection,
    CANDIDATE_CONFIG.isDevelopment
      ? where("testOnly", "==", true)
      : where("source", "==", "website"),
    ...filters,
  );
}
async function safe(fn) {
  try {
    return await fn();
  } catch {
    return null;
  }
}
async function groups(fn, field, values) {
  const result = [];
  for (let i = 0; i < values.length; i += 5) {
    requireSession();
    result.push(
      ...(await Promise.all(
        values.slice(i, i + 5).map(async ([label, value]) => ({
          label,
          count: await safe(() => fn(where(field, "==", value))),
        })),
      )),
    );
  }
  return result;
}
const pairs = (values) => values.map((v) => [v, v]);
const job = (...f) => count("jobs", ...f),
  event = (...f) => count("events", ...f),
  contact = (...f) => count("contact_messages", ...f);
async function overview() {
  let partial = false;
  for (const [id, fn] of [
    ["candidateTotal", () => candidates()],
    ["jobTotal", () => job(where("status", "==", "published"))],
    ["eventTotal", () => event()],
    ["contactTotal", () => contact()],
  ]) {
    const n = await safe(fn);
    requireSession();
    animateCounter(id, n);
    partial ||= n === null;
  }
  for (const [id, fn, field, values] of [
    ["pipeline", candidates, "status", CANDIDATE_CONFIG.statuses],
    ["placement", candidates, "placementStatus", CANDIDATE_CONFIG.placementStatuses],
    ["jobs", job, "sector", ["government", "private"]],
    ["jobStatus", job, "status", ["draft", "published", "archived", "expired"]],
    ["events", event, "status", ["draft", "published", "archived"]],
    ["contacts", contact, "status", ["new", "read", "replied", "resolved"]],
  ]) {
    const rows = await groups(fn, field, pairs(values));
    requireSession();
    renderInsightBars(id, rows, "#2563eb", 10);
    partial ||= rows.some((r) => r.count === null);
  }
  return partial;
}
async function activity() {
  const days = Number($("period").value);
  if (![7, 30, 90].includes(days)) return true;
  const now = Date.now(),
    offset = 19800000,
    day = 86400000,
    today = Math.floor((now + offset) / day) * day - offset;
  registrationHistory = [];
  $("registrationChart").replaceChildren();
  setText("registrationChartStatus", "Loading registration counts…");
  const records = Array.from({ length: days }, (_, i) => ({
    start: today - (days - 1 - i) * day,
    count: null,
  }));
  for (let i = 0; i < days; i += 5) {
    requireSession();
    await Promise.all(
      records.slice(i, i + 5).map(async (r) => {
        r.count = await safe(() =>
          candidates(
            where("createdAt", ">=", Timestamp.fromMillis(r.start)),
            where("createdAt", "<", Timestamp.fromMillis(Math.min(r.start + day, now + 1))),
          ),
        );
      }),
    );
  }
  requireSession();
  registrationHistory = records;
  renderRegistrationChart();
  const partial = records.some((r) => r.count === null);
  setText(
    "registrationChartStatus",
    partial
      ? "Some counts unavailable. Check permissions and indexes."
      : "Registration counts loaded.",
  );
  return partial;
}
async function run(task) {
  if (busy || !active()) return;
  busy = true;
  for (const id of ["refresh", "period", "insights"]) $(id).disabled = true;
  animateRefresh($("refresh"), true);
  try {
    await task();
  } catch {
    if (active()) setText("status", "Unable to complete analytics queries.");
  } finally {
    busy = false;
    animateRefresh($("refresh"), false);
    if (active()) for (const id of ["refresh", "period", "insights"]) $(id).disabled = false;
  }
}
function refresh() {
  if (Date.now() - lastRefresh < 15000) return;
  return run(async () => {
    lastRefresh = Date.now();
    setText("status", "Loading overview…");
    const a = await overview(),
      b = await activity();
    requireSession();
    setText(
      "status",
      (a || b ? "Partial data · " : "Updated · ") +
        new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
        " IST",
    );
  });
}
protectPage(async (user, admin) => {
  uid = user.uid;
  initializeLayout(user, admin);
  renderIcons();
  animateDashboard();
  setText(
    "environment",
    CANDIDATE_CONFIG.isDevelopment
      ? "Development — Test candidates only; other collections follow Firebase configuration"
      : "Production — Website candidates",
  );
  $("refresh").addEventListener("click", refresh);
  $("period").addEventListener("change", () => run(activity));
  $("insights").addEventListener("click", () =>
    run(async () => {
      setText("insightStatus", "Loading…");
      let partial = false;
      for (const [id, field, values] of [
        ["stateAnalytics", "state", INSIGHT_STATES],
        ["educationAnalytics", "education", INSIGHT_EDUCATION],
        ["jobPreferenceAnalytics", "jobRole", INSIGHT_JOB_ROLES],
      ]) {
        const rows = await groups(candidates, field, pairs(values));
        requireSession();
        renderInsightBars(id, rows, "#2563eb");
        partial ||= rows.some((r) => r.count === null);
      }
      setText("insightStatus", partial ? "Some categories unavailable." : "Demographics loaded.");
    }),
  );
  await refresh();
});
