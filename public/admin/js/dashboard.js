import { db } from "../../js/firebase-config.js";

import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocsFromServer,
  getCountFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// FIRESTORE COLLECTION
// ==========================================

const jobsCollection = collection(db, "jobs");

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
  const reference = query(
    collection(db, name),
    ...constraints,
  );

  const snapshot = await getCountFromServer(reference);

  return snapshot.data().count;
}

async function loadStatistics() {
  const counters = [
    [
      "publishedCount",
      countJobs(where("status", "==", "published")),
    ],
    [
      "draftCount",
      countJobs(where("status", "==", "draft")),
    ],
    [
      "governmentCount",
      countJobs(where("sector", "==", "government")),
    ],
    [
      "privateCount",
      countJobs(where("sector", "==", "private")),
    ],
    [
      "internshipCount",
      countJobs(where("employmentType", "==", "internship")),
    ],
    [
      "expiredCount",
      countJobs(where("status", "==", "expired")),
    ],
    [
      "candidateCount",
      countCollection(
        "candidates",
        where("source", "==", "website"),
      ),
    ],
    [
      "messageCount",
      countCollection("contact_messages"),
    ],
  ];

  const results = await Promise.allSettled(
    counters.map(([, request]) => request),
  );

  results.forEach((result, index) => {
    const [id] = counters[index];

    setText(
      id,
      result.status === "fulfilled"
        ? formatNumber(result.value)
        : "—",
    );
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
    query(
      jobsCollection,
      where("status", "==", "published"),
    ),
  );

  let closingSoon = 0;
  let deadlinePassed = 0;

  snapshot.forEach((document) => {
    const deadline = document.data().deadline;

    if (
      typeof deadline !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(deadline)
    ) {
      return;
    }

    const date = new Date(`${deadline}T00:00:00Z`);

    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== deadline
    ) {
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
// INITIALIZE DASHBOARD
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  setText(
    "welcomeName",

    admin.name || "Administrator",
  );

  const results = await Promise.allSettled([
    loadStatistics(),
    loadRecentJobs(),
    loadDeadlineStatistics(),
  ]);
  
  const failed = results.find((result) => {
    return result.status === "rejected";
  });

  if (failed) {
    showDashboardError(failed.reason);

    if (results[1].status === "rejected") {
      setText("recentJobs", "Unable to load recent jobs.");
    }

    return;
  }

  setText(
    "databaseStatus",

    "Firestore connected",
  );

  renderIcons();
});
