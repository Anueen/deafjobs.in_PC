import { refreshSystemHealth } from "./dashboard-health.js";
import {
  animateDashboard,
  animateCounter,
  animateRows,
  animateRefresh,
  animateChart,
} from "./dashboard-animation.js";
import { db } from "../../js/firebase-config.js";
import { hasDeadlineExpired } from "../../js/jobs-api.js";
import { protectPage } from "./guard.js";

import { CANDIDATE_CONFIG } from "./candidate-config.js";

import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocsFromServer,
  getCountFromServer,
  Timestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// FIRESTORE COLLECTION
// ==========================================

const jobsCollection = collection(db, "jobs");

const candidatesCollection = collection(db, CANDIDATE_CONFIG.collection);
// ==========================================
// HELPERS
// ==========================================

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

// ==========================================
// DATABASE STATISTICS
// ==========================================

async function countJobs(...constraints) {
  const reference = query(jobsCollection, ...constraints);

  const snapshot = await getCountFromServer(reference);

  return snapshot.data().count;
}

async function countCollection(name, ...constraints) {
  const reference = query(collection(db, name), ...constraints);

  const snapshot = await getCountFromServer(reference);

  return snapshot.data().count;
}
// ==========================================
// CANDIDATE ANALYTICS
// ==========================================

async function countCandidates(...constraints) {
  const environmentFilter = CANDIDATE_CONFIG.isDevelopment
    ? where("testOnly", "==", true)
    : where("source", "==", "website");

  const reference = query(candidatesCollection, environmentFilter, ...constraints);

  const snapshot = await getCountFromServer(reference);

  return snapshot.data().count;
}
// Draw data-driven doughnuts using native SVG: no extra chart library.
function renderStatusDoughnut(id, parts, centerLabel) {
  const container = document.getElementById(id);
  if (!container) return;
  container.replaceChildren();

  const valid = parts.every((part) => Number.isSafeInteger(part.value) && part.value >= 0);
  const total = valid ? parts.reduce((sum, part) => sum + part.value, 0) : 0;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 200 200");
  svg.setAttribute("class", "block h-auto w-full");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    valid
      ? `${centerLabel}: ${formatNumber(total)}. ${parts.map((p) => `${p.label}: ${formatNumber(p.value)}`).join("; ")}`
      : `${centerLabel}: statistics unavailable`,
  );

  const add = (tag, attrs, text) => {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (text !== undefined) node.textContent = text;
    svg.append(node);
    return node;
  };

  const radius = 77;
  const circumference = 2 * Math.PI * radius;
  const ring = { cx: 100, cy: 100, r: radius, fill: "none", "stroke-width": 22 };
  add("circle", { ...ring, stroke: "#e2e8f0" });

  if (valid && total > 0) {
    let offset = 0;
    const positive = parts.filter((part) => part.value > 0);
    for (const part of positive) {
      const length = (part.value / total) * circumference;
      const arc = add("circle", {
        ...ring,
        stroke: part.color,
        transform: "rotate(-90 100 100)",
        ...(positive.length > 1
          ? {
              "stroke-dasharray": `${length} ${circumference - length}`,
              "stroke-dashoffset": -offset,
            }
          : {}),
      });
      const title = document.createElementNS(ns, "title");
      title.textContent = `${part.label}: ${formatNumber(part.value)}`;
      arc.append(title);
      offset += length;
    }
  }
  add(
    "text",
    {
      x: 100,
      y: 98,
      "text-anchor": "middle",
      "font-size": 29,
      "font-weight": 800,
      fill: "#0f172a",
    },
    valid ? formatNumber(total) : "—",
  );
  add(
    "text",
    { x: 100, y: 119, "text-anchor": "middle", "font-size": 11, fill: "#64748b" },
    valid ? centerLabel : "Unavailable",
  );
  container.append(svg);
}

function renderDashboardDoughnuts(counts) {
  const { publishedCount, draftCount, expiredCount, candidateCount, verifiedCandidateCount } =
    counts;
  const remaining = candidateCount - verifiedCandidateCount;
  const verificationValid =
    Number.isSafeInteger(candidateCount) &&
    Number.isSafeInteger(verifiedCandidateCount) &&
    remaining >= 0;
  setText(
    "chartPublishedCount",
    Number.isFinite(publishedCount) ? formatNumber(publishedCount) : "—",
  );
  setText("unverifiedCandidateCount", verificationValid ? formatNumber(remaining) : "—");
  renderStatusDoughnut(
    "jobStatusChart",
    [
      { label: "Active", value: publishedCount, color: "#3b82f6" },
      { label: "Draft", value: draftCount, color: "#f59e0b" },
      { label: "Expired", value: expiredCount, color: "#64748b" },
    ],
    "Tracked jobs",
  );
  renderStatusDoughnut(
    "candidateStatusChart",
    [
      {
        label: "Verified",
        value: verificationValid ? verifiedCandidateCount : NaN,
        color: "#10b981",
      },
      {
        label: "Not marked verified",
        value: verificationValid ? remaining : NaN,
        color: "#3b82f6",
      },
    ],
    "Candidates",
  );
}
function setAdminAttentionCount(count) {
  const badge = $("adminAttentionBadge");
  const link = $("adminAttentionLink");

  if (!badge || !link) return;

  const valid = Number.isSafeInteger(count) && count >= 0;

  badge.textContent = valid ? (count > 99 ? "99+" : String(count)) : "";

  badge.classList.toggle("hidden", !valid || count === 0);

  link.setAttribute(
    "aria-label",
    valid
      ? `Open action center: ${count} items need attention`
      : "Open action center: count unavailable",
  );
}
async function loadStatistics() {
  const deadlineStats = loadDeadlineStatistics();

  const counters = [
    ["publishedCount", deadlineStats.then((stats) => stats.activeCount)],
    ["draftCount", countJobs(where("status", "==", "draft"))],
    ["governmentCount", countJobs(where("sector", "==", "government"))],
    ["privateCount", countJobs(where("sector", "==", "private"))],
    ["internshipCount", countJobs(where("employmentType", "==", "internship"))],
    [
      "expiredCount",
      Promise.all([countJobs(where("status", "==", "expired")), deadlineStats]).then(
        ([storedExpired, stats]) => storedExpired + stats.deadlinePassed,
      ),
    ],
    ["candidateCount", countCandidates()],
    ["messageCount", countCollection("contact_messages")],
    ["newCandidateCount", countCandidates(where("status", "==", "new"))],
    ["reviewingCandidateCount", countCandidates(where("status", "==", "reviewing"))],
    ["verifiedCandidateCount", countCandidates(where("verified", "==", true))],
    ["archivedCandidateCount", countCandidates(where("status", "==", "archived"))],
  ];

  const results = await Promise.allSettled(counters.map(([, request]) => request));

  const counts = Object.fromEntries(
    results.map((result, index) => [
      counters[index][0],
      result.status === "fulfilled" ? result.value : NaN,
    ]),
  );
  renderDashboardDoughnuts(counts);
  const attentionDeadlines = await deadlineStats.catch(() => null);

  const attentionCounts = [
    counts.newCandidateCount,
    counts.reviewingCandidateCount,
    counts.draftCount,
    attentionDeadlines?.closingSoon,
    attentionDeadlines?.deadlinePassed,
  ];

  const validAttentionCounts = attentionCounts.every(
    (value) => Number.isSafeInteger(value) && value >= 0,
  );

  setAdminAttentionCount(
    validAttentionCounts ? attentionCounts.reduce((total, value) => total + value, 0) : NaN,
  );
  results.forEach((result, index) => {
    const [id] = counters[index];

    const value = result.status === "fulfilled" ? result.value : NaN;
    animateCounter(id, value);
    if (id === "newCandidateCount") {
      animateCounter("actionNewCandidateCount", value);
    }
    if (id === "draftCount") {
      animateCounter("actionDraftCount", value);
    }
    if (id === "reviewingCandidateCount") {
      animateCounter("pipelineReviewCount", value);
      animateCounter("actionReviewCount", value);
      setText(
        "actionReviewLabel",
        value === 1 ? "candidate under review" : "candidates under review",
      );
    }
  });

  if (results.some((result) => result.status === "rejected")) {
    throw new Error("Some dashboard statistics could not be loaded.");
  }
}

// ==========================================
// EMPTY STATE
// ==========================================

function showEmptyJobs(container) {
  container.innerHTML = `

    <div class="flex min-h-52 flex-col items-center justify-center px-5 py-8 text-center">

      <div class="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">

        <i data-lucide="folder-open"
           class="h-7 w-7"></i>

      </div>

      <h3 class="text-sm font-bold text-slate-900">

        No jobs yet

      </h3>

      <p class="mt-1.5 text-xs leading-5 text-slate-500">

        Create your first job opportunity.

      </p>

      <a href="job-editor.html"
         class="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-blue-700">

        <i data-lucide="plus"
           class="h-4 w-4"></i>

        Create job

      </a>

    </div>

  `;

  renderIcons();
}

// ==========================================
// JOB STATUS
// ==========================================

function getStatusInfo(status) {
  switch (status) {
    case "published":
      return {
        label: "Published",
        classes: "bg-emerald-50 text-emerald-700",
      };

    case "archived":
      return {
        label: "Archived",
        classes: "bg-slate-100 text-slate-600",
      };

    case "expired":
      return {
        label: "Expired",
        classes: "bg-red-50 text-red-700",
      };

    case "draft":
      return {
        label: "Draft",
        classes: "bg-amber-50 text-amber-700",
      };

    default:
      return {
        label: "Unknown",
        classes: "bg-slate-100 text-slate-600",
      };
  }
}

// ==========================================
// CREATE JOB ROW
// ==========================================

function createJobRow(snapshot) {
  const job = snapshot.data();

  const row = createElement(
    "a",

    "flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 sm:px-5",
  );

  row.href = "job-editor.html?id=" + encodeURIComponent(snapshot.id);

  // Job icon

  const icon = createElement(
    "div",

    "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600",
  );

  const iconName = job.sector === "government" ? "landmark" : "briefcase-business";

  icon.innerHTML = `
    <i data-lucide="${iconName}"
       class="h-5 w-5"></i>
  `;

  // Job information

  const details = createElement(
    "div",

    "min-w-0 flex-1",
  );

  const title = createElement(
    "p",

    "truncate text-sm font-bold text-slate-900",

    job.title || "Untitled job",
  );

  const company = createElement(
    "p",

    "mt-1 truncate text-xs text-slate-500",

    job.organization || "Organization not specified",
  );

  details.append(title, company);

  // Status

  const statusInfo = getStatusInfo(job.status);

  const status = createElement(
    "span",

    "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold " + statusInfo.classes,

    statusInfo.label,
  );

  // Arrow

  const arrow = createElement(
    "div",

    "hidden shrink-0 text-slate-400 sm:block",
  );

  arrow.innerHTML = `
    <i data-lucide="chevron-right"
       class="h-4 w-4"></i>
  `;

  row.append(icon, details, status, arrow);

  return row;
}

// ==========================================
// LOAD RECENT JOBS
// ==========================================

async function loadRecentJobs() {
  const container = document.getElementById("recentJobs");

  const reference = query(
    jobsCollection,

    orderBy("updatedAt", "desc"),

    limit(5),
  );

  const snapshot = await getDocsFromServer(reference);

  container.replaceChildren();

  if (snapshot.empty) {
    showEmptyJobs(container);

    return;
  }

  const fragment = document.createDocumentFragment();

  snapshot.forEach((job) => {
    fragment.append(createJobRow(job));
  });

  container.append(fragment);

  renderIcons();
  animateRows(container);
}

// ==========================================
// ERROR HANDLING
// ==========================================

// ==========================================
// DEADLINE MONITORING
// ==========================================

async function loadDeadlineStatistics() {
  setText("closingSoonCount", "—");
  setText("deadlinePassedCount", "—");

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  const today = `${values.year}-${values.month}-${values.day}`;

  const nextWeek = new Date(`${today}T00:00:00Z`);

  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);

  const endDate = nextWeek.toISOString().slice(0, 10);

  const snapshot = await getDocsFromServer(
    query(jobsCollection, where("status", "==", "published")),
  );

  let activeCount = 0;
  let closingSoon = 0;
  let deadlinePassed = 0;

  snapshot.forEach((document) => {
    const job = document.data();

    // Use the same expiry logic as the All Jobs page.
    if (hasDeadlineExpired(job)) {
      deadlinePassed++;
      return;
    }

    activeCount++;

    if (
      typeof job.deadline === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(job.deadline) &&
      job.deadline >= today &&
      job.deadline <= endDate
    ) {
      closingSoon++;
    }
  });

  setText("closingSoonCount", formatNumber(closingSoon));

  setText("deadlinePassedCount", formatNumber(deadlinePassed));

  return {
    activeCount,
    closingSoon,
    deadlinePassed,
  };
}

function showDashboardError(error) {
  console.error("Dashboard error:", error);

  const errorBox = document.getElementById("dashboardError");

  if (errorBox) {
    errorBox.textContent =
      "Unable to load dashboard data. " + "Check your connection and Firestore permissions.";

    errorBox.classList.remove("hidden");
  }

  setText("databaseStatus", "Database unavailable");
}

// ==========================================
// REGISTRATION ACTIVITY ANALYTICS
// ==========================================

const INDIA_OFFSET_MS = 330 * 60 * 1000;

const DAY_MS = 86400000;

let registrationHistory = [];

function getIndiaDayStart(date = new Date()) {
  const shifted = new Date(date.getTime() + INDIA_OFFSET_MS);

  return (
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
    INDIA_OFFSET_MS
  );
}

// ==========================================
// LOAD DAILY REGISTRATION COUNTS
// ==========================================

async function loadRegistrationActivity() {
  const today = getIndiaDayStart();

  const days = Array.from({ length: 30 }, (_, index) => {
    const start = today - (29 - index) * DAY_MS;

    return {
      start,
      end: start + DAY_MS,
      count: null,
    };
  });

  const now = Date.now();

  // Limit concurrent Firestore requests.

  for (let index = 0; index < days.length; index += 5) {
    const batch = days.slice(index, index + 5);

    await Promise.allSettled(
      batch.map(async (day) => {
        day.count = await countCandidates(
          where("createdAt", ">=", Timestamp.fromMillis(day.start)),

          where("createdAt", "<", Timestamp.fromMillis(Math.min(day.end, now + 1))),
        );
      }),
    );
  }

  registrationHistory = days;

  function sumDays(numberOfDays) {
    const selected = days.slice(-numberOfDays);

    if (selected.some((day) => day.count === null)) {
      return "\u2014";
    }

    return formatNumber(selected.reduce((total, day) => total + day.count, 0));
  }

  setText("todayRegistrationCount", sumDays(1));

  setText("weeklyRegistrationCount", sumDays(7));

  setText("monthlyRegistrationCount", sumDays(30));

  renderRegistrationChart();

  if (days.some((day) => day.count === null)) {
    setText(
      "registrationChartStatus",
      "Some registration statistics are unavailable. Check Firestore permissions and indexes.",
    );
  } else {
    setText(
      "registrationChartStatus",
      `Updated: ${new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      })} IST`,
    );
  }
}

// ==========================================
// RENDER LIGHTWEIGHT REGISTRATION CHART
// ==========================================

function renderRegistrationChart() {
  const container = document.getElementById("registrationChart");
  const select = document.getElementById("registrationPeriod");
  if (!container || !select) return;
  const data = registrationHistory.slice(select.value === "30" ? -30 : -7);
  container.replaceChildren();
  if (!data.length) {
    container.textContent = "Registration data is unavailable.";
    return;
  }

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const width = data.length === 30 ? 900 : 560;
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
  svg.style.minWidth = data.length === 30 ? "720px" : "320px";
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
    .map((s) => {
      let path = `M${s[0][0]},${s[0][1]}`;
      for (let i = 1; i < s.length; i++) {
        const [x0, y0] = s[i - 1];
        const [x1, y1] = s[i];
        const midX = (x0 + x1) / 2;
        path += ` C${midX},${y0} ${midX},${y1} ${x1},${y1}`;
      }
      return path;
    });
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
    if (data.length <= 7 || i % 5 === 0 || i === data.length - 1) {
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

// ==========================================
// CANDIDATE DEMOGRAPHICS ANALYTICS
// ==========================================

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

let insightsLoading = false;

// ==========================================
// LOAD GROUP COUNTS
// ==========================================

async function countInsightGroups(field, values) {
  const results = [];

  // Limit concurrent database requests.

  for (let index = 0; index < values.length; index += 5) {
    const batch = values.slice(index, index + 5);

    const counts = await Promise.allSettled(
      batch.map(async (label) => ({
        label,

        count: await countCandidates(where(field, "==", label)),
      })),
    );

    counts.forEach((result, position) => {
      if (result.status === "fulfilled") {
        results.push(result.value);
      } else {
        results.push({
          label: batch[position],
          count: null,
        });
      }
    });
  }

  return results;
}

// ==========================================
// RENDER ANALYTICS BARS
// ==========================================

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

// ==========================================
// LOAD CANDIDATE INSIGHTS
// ==========================================

async function loadCandidateInsights() {
  if (insightsLoading) return;

  const app = document.getElementById("adminApp");

  if (!app || app.classList.contains("hidden")) {
    return;
  }

  insightsLoading = true;

  const button = document.getElementById("loadCandidateInsights");

  if (button) button.disabled = true;

  setText("candidateInsightsStatus", "Loading candidate insights...");

  try {
    const states = await countInsightGroups("state", INSIGHT_STATES);

    const education = await countInsightGroups("education", INSIGHT_EDUCATION);

    const jobs = await countInsightGroups("jobRole", INSIGHT_JOB_ROLES);

    if (app.classList.contains("hidden")) {
      return;
    }

    renderInsightBars("stateAnalytics", states, "#2563eb");

    renderInsightBars("educationAnalytics", education, "#7c3aed");

    renderInsightBars("jobPreferenceAnalytics", jobs, "#059669");

    const hasErrors = [...states, ...education, ...jobs].some((item) => item.count === null);

    setText(
      "candidateInsightsStatus",

      hasErrors
        ? "Some statistics unavailable. Check permissions and indexes."
        : `Updated: ${new Date().toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          })} IST`,
    );
  } catch {
    setText("candidateInsightsStatus", "Unable to load candidate insights.");
  } finally {
    insightsLoading = false;

    if (button) button.disabled = false;

    renderIcons();
  }
}

// ==========================================
// DASHBOARD REFRESH MANAGEMENT
// ==========================================

let dashboardLoading = false;

let dashboardLastRefresh = 0;

const DASHBOARD_REFRESH_COOLDOWN = 15000;

// ==========================================
// REFRESH DASHBOARD
// ==========================================

async function refreshDashboard() {
  const app = document.getElementById("adminApp");

  const button = document.getElementById("refreshDashboardBtn");

  const errorBox = document.getElementById("dashboardError");

  if (!app || app.classList.contains("hidden")) {
    return;
  }

  if (dashboardLoading) return;

  if (Date.now() - dashboardLastRefresh < DASHBOARD_REFRESH_COOLDOWN) {
    return;
  }

  dashboardLoading = true;
  animateRefresh(button, true);

  dashboardLastRefresh = Date.now();

  if (button) button.disabled = true;

  errorBox?.classList.add("hidden");

  setText("dashboardLastUpdated", "Refreshing dashboard...");

  setText("databaseStatus", "Checking database...");

  try {
    const results = await Promise.allSettled([
      loadStatistics(),
      loadRecentJobs(),
      loadRegistrationActivity(),
      refreshSystemHealth(),
    ]);

    if (app.classList.contains("hidden")) {
      return;
    }

    const failures = results.filter((result) => result.status === "rejected");

    if (results[1].status === "rejected") {
      setText("recentJobs", "Unable to load recent jobs.");
    }

    if (failures.length > 0) {
      if (errorBox) {
        errorBox.textContent =
          "Some dashboard sections could not be loaded. " +
          "Please check your connection and permissions.";

        errorBox.classList.remove("hidden");
      }

      setText("databaseStatus", "Some data unavailable");
    } else {
      setText("databaseStatus", "Dashboard queries completed");
    }

    const hasPartialActivity = registrationHistory.some((day) => day.count === null);

    if (hasPartialActivity) {
      setText("databaseStatus", "Some data unavailable");
    }

    const updatedAt = new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });

    setText(
      "dashboardLastUpdated",

      failures.length > 0 || hasPartialActivity
        ? `Last refresh attempt: ${updatedAt} IST — Partial data`
        : `Last updated: ${updatedAt} IST`,
    );
  } catch (error) {
    showDashboardError(error);

    setText("dashboardLastUpdated", "Dashboard refresh failed.");
  } finally {
    dashboardLoading = false;
    animateRefresh(button, false);

    if (button) button.disabled = false;

    renderIcons();
  }
}

// ==========================================
// INITIALIZE DASHBOARD
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);
  animateDashboard();

  setText("welcomeName", admin.name || "Administrator");

  setText(
    "dashboardEnvironment",

    CANDIDATE_CONFIG.isDevelopment
      ? "Development — Test candidate data"
      : "Production — Live candidate data",
  );

  document.getElementById("refreshDashboardBtn")?.addEventListener("click", refreshDashboard);

  document
    .getElementById("registrationPeriod")
    ?.addEventListener("change", renderRegistrationChart);

  document
    .getElementById("loadCandidateInsights")
    ?.addEventListener("click", loadCandidateInsights);
  await refreshDashboard();
  renderIcons();
});
