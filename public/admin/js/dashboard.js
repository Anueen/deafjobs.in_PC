import { db } from "../../js/firebase-config.js";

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
async function loadStatistics() {
  const counters = [
    ["publishedCount", countJobs(where("status", "==", "published"))],
    ["draftCount", countJobs(where("status", "==", "draft"))],
    ["governmentCount", countJobs(where("sector", "==", "government"))],
    ["privateCount", countJobs(where("sector", "==", "private"))],
    ["internshipCount", countJobs(where("employmentType", "==", "internship"))],
    ["expiredCount", countJobs(where("status", "==", "expired"))],
    ["candidateCount", countCandidates()],
    ["messageCount", countCollection("contact_messages")],
    ["newCandidateCount", countCandidates(where("status", "==", "new"))],
    ["reviewingCandidateCount", countCandidates(where("status", "==", "reviewing"))],
    ["verifiedCandidateCount", countCandidates(where("verified", "==", true))],
    ["archivedCandidateCount", countCandidates(where("status", "==", "archived"))],
  ];

  const results = await Promise.allSettled(counters.map(([, request]) => request));

  results.forEach((result, index) => {
    const [id] = counters[index];

    setText(id, result.status === "fulfilled" ? formatNumber(result.value) : "—");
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
}

// ==========================================
// ERROR HANDLING
// ==========================================

// ==========================================
// DEADLINE MONITORING
// ==========================================

async function loadDeadlineStatistics() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const nextWeek = new Date(`${today}T00:00:00Z`);

  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);

  const endDate = nextWeek.toISOString().slice(0, 10);

  const snapshot = await getDocsFromServer(
    query(jobsCollection, where("status", "==", "published")),
  );

  let closingSoon = 0;
  let deadlinePassed = 0;

  snapshot.forEach((document) => {
    const deadline = document.data().deadline;

    if (typeof deadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      return;
    }

    const date = new Date(`${deadline}T00:00:00Z`);

    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== deadline) {
      return;
    }

    if (deadline < today) {
      deadlinePassed++;
    } else if (deadline <= endDate) {
      closingSoon++;
    }
  });

  setText("closingSoonCount", formatNumber(closingSoon));

  setText("deadlinePassedCount", formatNumber(deadlinePassed));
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

  const period = select.value === "30" ? 30 : 7;

  const data = registrationHistory.slice(-period);

  container.replaceChildren();

  if (!data.length) {
    container.textContent = "Registration data is unavailable.";

    return;
  }

  const maximum = Math.max(1, ...data.map((day) => day.count ?? 0));

  const formatter = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });

  const chart = createElement("div", "flex items-end gap-2 px-2 pb-2");

  chart.style.minWidth = period === 30 ? "900px" : "280px";

  data.forEach((day) => {
    const column = createElement("div", "flex min-w-0 flex-1 flex-col items-center");

    const label = formatter.format(new Date(day.start));

    const value = day.count === null ? "\u2014" : formatNumber(day.count);

    const number = createElement("span", "mb-2 text-xs font-bold text-slate-700", value);

    const track = createElement("div", "flex w-full items-end justify-center");

    track.style.height = "140px";

    const bar = createElement("div", "w-full max-w-10 rounded-t-md bg-blue-600 transition-all");

    bar.style.height = day.count === null ? "0px" : `${(day.count / maximum) * 140}px`;

    bar.title = `${label}: ${value}`;

    track.append(bar);

    const baseline = createElement("div", "w-full border-t border-slate-200");

    const date = createElement("span", "mt-2 whitespace-nowrap text-xs text-slate-500", label);

    column.setAttribute("aria-label", `${label}: ${value} registrations`);

    column.append(number, track, baseline, date);

    chart.append(column);
  });

  container.append(chart);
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
  const app =
    document.getElementById("adminApp");

  const button =
    document.getElementById("refreshDashboardBtn");

  const errorBox =
    document.getElementById("dashboardError");

  if (!app || app.classList.contains("hidden")) {
    return;
  }

  if (dashboardLoading) return;

  if (
    Date.now() - dashboardLastRefresh <
    DASHBOARD_REFRESH_COOLDOWN
  ) {
    return;
  }

  dashboardLoading = true;

  dashboardLastRefresh = Date.now();

  if (button) button.disabled = true;

  errorBox?.classList.add("hidden");

  setText(
    "dashboardLastUpdated",
    "Refreshing dashboard..."
  );

  setText(
    "databaseStatus",
    "Checking database..."
  );

  try {
    const results = await Promise.allSettled([
      loadStatistics(),
      loadRecentJobs(),
      loadDeadlineStatistics(),
      loadRegistrationActivity(),
    ]);

    if (app.classList.contains("hidden")) {
      return;
    }

    const failures = results.filter(
      (result) => result.status === "rejected"
    );

    if (results[1].status === "rejected") {
      setText(
        "recentJobs",
        "Unable to load recent jobs."
      );
    }

    if (failures.length > 0) {
      if (errorBox) {
        errorBox.textContent =
          "Some dashboard sections could not be loaded. " +
          "Please check your connection and permissions.";

        errorBox.classList.remove("hidden");
      }

      setText(
        "databaseStatus",
        "Some data unavailable"
      );
    } else {
      setText(
        "databaseStatus",
        "Dashboard queries completed"
      );
    }

    const hasPartialActivity =
      registrationHistory.some(
        (day) => day.count === null
      );

    if (hasPartialActivity) {
      setText(
        "databaseStatus",
        "Some data unavailable"
      );
    }

    const updatedAt = new Date().toLocaleString(
      "en-IN",
      {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }
    );

    setText(
      "dashboardLastUpdated",

      failures.length > 0 || hasPartialActivity
        ? `Last refresh attempt: ${updatedAt} IST — Partial data`
        : `Last updated: ${updatedAt} IST`
    );

  } catch (error) {
    showDashboardError(error);

    setText(
      "dashboardLastUpdated",
      "Dashboard refresh failed."
    );

  } finally {
    dashboardLoading = false;

    if (button) button.disabled = false;

    renderIcons();
  }
}

// ==========================================
// INITIALIZE DASHBOARD
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  setText(
    "welcomeName",
    admin.name || "Administrator"
  );

  setText(
    "dashboardEnvironment",

    CANDIDATE_CONFIG.isDevelopment
      ? "Development — Test candidate data"
      : "Production — Live candidate data"
  );

  document
    .getElementById("refreshDashboardBtn")
    ?.addEventListener(
      "click",
      refreshDashboard
    );

  document
    .getElementById("registrationPeriod")
    ?.addEventListener(
      "change",
      renderRegistrationChart
    );

  document
    .getElementById("loadCandidateInsights")
    ?.addEventListener(
      "click",
      loadCandidateInsights
    );
  await refreshDashboard();
  renderIcons();
});