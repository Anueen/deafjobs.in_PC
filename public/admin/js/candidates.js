import { auth, db } from "../../js/firebase-config.js";
import {
  animateDashboard,
  animateCounter,
  animateRows,
  animateRefresh,
} from "./dashboard-animation.js";
import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import { CANDIDATE_CONFIG } from "./candidate-config.js";

import {
  collection,
  getDocsFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// STATE
// ==========================================

const $ = (id) => document.getElementById(id);

let candidates = [];
let filteredCandidates = [];
let currentPage = 1;
let loading = false;
let currentUser = null;
let PAGE_SIZE = 10;

const TIME_ZONE = "Asia/Kolkata";

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
// ==========================================
// INITIALIZE
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;
  initializeLayout(user, admin);
  $("candidateEnvironmentNotice").textContent = CANDIDATE_CONFIG.isDevelopment
    ? "Development — fictional candidate records only."
    : "Production — confidential candidate information.";
  initializeCandidateFilters();
  initializeEvents();
  animateDashboard();

  await loadCandidates();

  renderIcons();
});

// ==========================================
// EVENTS
// ==========================================
function initializeCandidateFilters() {
  const params = new URLSearchParams(window.location.search);

  const status = params.get("status");
  const placement = params.get("placement");

  if (["new", "reviewing", "verified", "archived"].includes(status)) {
    $("statusFilter").value = status;
  }

  if (["not-placed", "shortlisted", "interviewing", "placed"].includes(placement)) {
    $("placementFilter").value = placement;
  }

  syncCandidateStatusTabs();
}
function initializeEvents() {
  $("refreshBtn").addEventListener("click", loadCandidates);

  $("exportCandidatesBtn").addEventListener("click", exportCandidatesCSV);

  $("searchInput").addEventListener("input", resetFilters);
  document.querySelectorAll("#candidateStatusTabs [data-status]").forEach((button) => {
    button.addEventListener("click", () => {
      if (loading) return;

      $("statusFilter").value = button.dataset.status;

      resetFilters();
    });
  });
  [
    "statusFilter",
    "placementFilter",
    "educationFilter",
    "experienceFilter",
    "stateFilter",
    "jobFilter",
    "dateFilter",
    "sortFilter",
  ].forEach((id) => {
    $(id).addEventListener("change", resetFilters);
  });

  $("pageSizeFilter").addEventListener("change", () => {
    const size = Number($("pageSizeFilter").value);

    PAGE_SIZE = [10, 25, 50].includes(size) ? size : 10;

    resetFilters();
  });

  $("clearFiltersBtn").addEventListener("click", () => {
    $("searchInput").value = "";

    [
      "statusFilter",
      "placementFilter",
      "educationFilter",
      "experienceFilter",
      "stateFilter",
      "jobFilter",
      "dateFilter",
    ].forEach((id) => {
      $(id).value = "";
    });

    $("sortFilter").value = "newest";
    $("pageSizeFilter").value = "10";

    PAGE_SIZE = 10;

    resetFilters();
  });
  $("prevBtn").addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage--;

      renderCandidates();
    }
  });

  $("nextBtn").addEventListener("click", () => {
    const totalPages = Math.ceil(filteredCandidates.length / PAGE_SIZE);

    if (currentPage < totalPages) {
      currentPage++;

      renderCandidates();
    }
  });
}

// ==========================================
// LOAD FIRESTORE
// ==========================================

async function loadCandidates() {
  if (loading) return;

  loading = true;
  updateExportButton();
  $("refreshBtn").disabled = true;
  animateRefresh($("refreshBtn"), true);
  $("candidateLoading").classList.remove("hidden");
  $("candidateRows").replaceChildren();
  $("candidateCards").replaceChildren();
  $("emptyState").classList.add("hidden");
  $("prevBtn").disabled = true;
  $("nextBtn").disabled = true;

  $("pageError").classList.add("hidden");

  $("resultCount").textContent = "Loading...";

  try {
    const snapshot = await getDocsFromServer(collection(db, CANDIDATE_CONFIG.collection));

    if (
      !currentUser ||
      auth.currentUser?.uid !== currentUser.uid ||
      $("adminApp").classList.contains("hidden")
    ) {
      throw new Error("Administrator session unavailable.");
    }
    candidates = snapshot.docs
      .map((document) => ({
        ...document.data(),
        id: document.id,
      }))
      .filter((candidate) =>
        CANDIDATE_CONFIG.isDevelopment
          ? candidate.testOnly === true
          : candidate.testOnly === undefined && candidate.source === "website",
      )
      .sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt));

    renderStatistics();

    populateFilters();

    currentPage = 1;
    applyFilters();
  } catch (error) {
    console.error("Candidate loading failed:", error.code);

    candidates = [];
    filteredCandidates = [];
    currentPage = 1;

    renderStatistics(true);
    populateFilters();
    renderCandidates();
    $("emptyState").classList.add("hidden");

    $("pageError").textContent =
      "Unable to load candidates. Check your connection and administrator permissions.";

    $("pageError").classList.remove("hidden");

    $("resultCount").textContent = "Loading failed";
  } finally {
    loading = false;
    updateExportButton();
    $("refreshBtn").disabled = false;
    $("candidateLoading").classList.add("hidden");
    animateRefresh($("refreshBtn"), false);

    renderIcons();
  }
}

function timestamp(value) {
  try {
    const milliseconds = typeof value?.toMillis === "function" ? value.toMillis() : 0;

    return Number.isFinite(milliseconds) && milliseconds > 0 && milliseconds <= 8640000000000000
      ? milliseconds
      : 0;
  } catch {
    return 0;
  }
}

function formatRegistrationDate(value) {
  const milliseconds = timestamp(value);

  if (!milliseconds) {
    return {
      date: "Unavailable",
      time: "—",
    };
  }

  const date = new Date(milliseconds);

  return {
    date: dateFormatter.format(date),
    time: `${timeFormatter.format(date).toUpperCase()} IST`,
  };
}

function calendarDay(value) {
  const parts = dayFormatter.formatToParts(value);

  const get = (type) => Number(parts.find((part) => part.type === type)?.value);

  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

function matchesRegistrationPeriod(value, period) {
  if (!period) return true;

  const milliseconds = timestamp(value);

  if (!milliseconds || milliseconds > Date.now()) {
    return false;
  }

  const difference = (calendarDay(Date.now()) - calendarDay(milliseconds)) / 86400000;

  if (period === "today") {
    return difference === 0;
  }

  const days = Number(period);

  return [7, 30].includes(days) && difference >= 0 && difference < days;
}

function maskPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");

  return digits.length === 10 ? `+91 ••••••${digits.slice(-4)}` : "Phone hidden";
}

// ==========================================
// STATISTICS
// ==========================================

function renderStatistics(failed = false) {
  const counts = {
    totalCount: candidates.length,
    newCount: candidates.filter((item) => item.status === "new").length,
    reviewingCount: candidates.filter((item) => item.status === "reviewing").length,
    verifiedCount: candidates.filter((item) => item.verified === true).length,
    placedCount: candidates.filter((item) => item.placementStatus === "placed").length,
    archivedCount: candidates.filter((item) => item.status === "archived").length,
  };
  Object.entries(counts).forEach(([id, value]) => animateCounter(id, failed ? null : value));
}

// ==========================================
// FILTER OPTIONS
// ==========================================

function populateFilters() {
  populateSelect("educationFilter", "education");

  populateSelect("experienceFilter", "experience");

  populateSelect("stateFilter", "state");

  populateSelect("jobFilter", "jobRole");
}

function populateSelect(id, field) {
  const select = $(id);

  const previous = select.value;

  while (select.options.length > 1) {
    select.remove(1);
  }

  const values = [
    ...new Set(
      candidates.map((item) => item[field]).filter((value) => typeof value === "string" && value),
    ),
  ].sort();

  values.forEach((value) => {
    const option = document.createElement("option");

    option.value = value;

    option.textContent = value;

    select.append(option);
  });

  if (values.includes(previous)) {
    select.value = previous;
  }
}

// ==========================================
// SEARCH AND FILTER
// ==========================================

function resetFilters() {
  if (loading) return;
  currentPage = 1;

  applyFilters();
}
function syncCandidateStatusTabs() {
  const selected = $("statusFilter").value;

  document.querySelectorAll("#candidateStatusTabs [data-status]").forEach((button) => {
    const active = button.dataset.status === selected;

    button.setAttribute("aria-pressed", String(active));

    button.className = active
      ? "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
      : "rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100";
  });
}
function syncAdvancedFilterCount() {
  const ids = ["educationFilter", "experienceFilter", "stateFilter", "jobFilter", "dateFilter"];

  const count = ids.filter((id) => $(id).value !== "").length;

  const badge = $("advancedFilterCount");

  if (!badge) return;

  badge.textContent = `${count} active`;

  badge.classList.toggle("hidden", count === 0);
}
function applyFilters() {
  syncCandidateStatusTabs();
  syncAdvancedFilterCount();
  const search = $("searchInput").value.trim().toLowerCase();

  const filters = {
    status: $("statusFilter").value,

    placementStatus: $("placementFilter").value,

    education: $("educationFilter").value,

    experience: $("experienceFilter").value,

    state: $("stateFilter").value,

    jobRole: $("jobFilter").value,
  };

  filteredCandidates = candidates.filter((candidate) => {
    const searchable = [
      candidate.fullname,
      candidate.registrationId,
      candidate.whatsapp,
      candidate.email,
      candidate.city,
      candidate.state,
      candidate.jobRole,
    ]
      .join(" ")
      .toLowerCase();

    if (search && !searchable.includes(search)) {
      return false;
    }

    if (!matchesRegistrationPeriod(candidate.createdAt, $("dateFilter").value)) {
      return false;
    }

    return Object.entries(filters).every(([field, value]) => {
      if (!value) return true;

      if (field === "status" && value === "verified") {
        return candidate.verified === true;
      }

      return candidate[field] === value;
    });
  });

  const sort = $("sortFilter").value;

  filteredCandidates.sort((a, b) => {
    if (sort === "name") {
      return String(a.fullname || "").localeCompare(String(b.fullname || ""), "en-IN", {
        sensitivity: "base",
      });
    }

    const first = timestamp(a.createdAt);
    const second = timestamp(b.createdAt);

    // Missing timestamps always appear last.
    if (!first && second) return 1;
    if (first && !second) return -1;

    return sort === "oldest" ? first - second : second - first;
  });

  renderCandidates();
}

// ==========================================
// SAFE DOM HELPERS
// ==========================================

function element(tag, classes, content = "") {
  const node = document.createElement(tag);

  node.className = classes;

  node.textContent = content;

  return node;
}

function formatLabel(value) {
  return String(value || "Unknown")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function initials(name) {
  return String(name || "Candidate")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
}

function statusBadge(value) {
  const colors = {
    new: "bg-blue-50 text-blue-700",

    reviewing: "bg-amber-50 text-amber-700",

    verified: "bg-emerald-50 text-emerald-700",

    archived: "bg-slate-100 text-slate-600",

    "not-placed": "bg-slate-100 text-slate-600",

    shortlisted: "bg-violet-50 text-violet-700",

    interviewing: "bg-amber-50 text-amber-700",

    placed: "bg-emerald-50 text-emerald-700",
  };

  return element(
    "span",

    "inline-flex whitespace-nowrap rounded-full " +
      "px-2.5 py-1 text-xs font-medium " +
      (colors[value] || "bg-slate-100 text-slate-600"),

    value === "reviewing" ? "Under review" : formatLabel(value),
  );
}

// ==========================================
// RENDER CANDIDATE TABLE
// ==========================================
function renderCandidates() {
  updateExportButton();

  const total = filteredCandidates.length;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  currentPage = Math.min(currentPage, totalPages);

  const start = (currentPage - 1) * PAGE_SIZE;

  const visibleCandidates = filteredCandidates.slice(start, start + PAGE_SIZE);

  const tbody = $("candidateRows");

  tbody.replaceChildren();
  const cards = $("candidateCards");
  cards.replaceChildren();

  visibleCandidates.forEach((candidate) => {
    tbody.append(createCandidateRow(candidate));
    cards.append(createCandidateCard(candidate));
  });

  $("emptyState").classList.toggle("hidden", total > 0);

  $("emptyState").classList.toggle("flex", total === 0);

  $("resultCount").textContent = `${total} of ${candidates.length} candidates`;

  $("pageInfo").textContent = `Page ${currentPage} of ${totalPages}`;

  $("prevBtn").disabled = currentPage <= 1;

  $("nextBtn").disabled = currentPage >= totalPages;

  renderIcons();
  if (visibleCandidates.length) {
    animateRows(tbody);
    animateRows(cards);
  }
}

// ==========================================
// CREATE CANDIDATE ROW
// ==========================================

function createCandidateRow(candidate) {
  const row = element("tr", "hover:bg-slate-50");

  const profileCell = element("td", "px-4 py-3");

  const profile = element("div", "flex items-center gap-3");

  const avatar = element(
    "div",

    "flex h-10 w-10 shrink-0 items-center " +
      "justify-center rounded-full bg-blue-100 " +
      "text-xs font-bold text-blue-700",

    initials(candidate.fullname),
  );

  const details = element("div", "min-w-0");

  details.append(
    element("p", "font-semibold text-slate-900", candidate.fullname || "Unnamed candidate"),

    element(
      "p",
      "mt-0.5 text-xs text-slate-500",
      candidate.whatsapp ? maskPhone(candidate.whatsapp) : "No phone",
    ),
  );

  profile.append(avatar, details);

  profileCell.append(profile);

  const educationCell = element("td", "px-4 py-3");

  educationCell.append(
    element("p", "font-medium", candidate.education || "—"),

    element("p", "text-xs text-slate-500", candidate.experience || "—"),
  );

  const locationCell = element(
    "td",
    "px-4 py-3 text-slate-600",
    [candidate.city, candidate.state].filter(Boolean).join(", ") || "—",
  );

  const registeredCell = element("td", "whitespace-nowrap px-4 py-3");

  const registered = formatRegistrationDate(candidate.createdAt);

  registeredCell.append(
    element("p", "font-medium text-slate-700", registered.date),
    element("p", "mt-0.5 text-xs tabular-nums text-slate-500", registered.time),
  );

  const statusCell = element("td", "px-4 py-3");
  statusCell.append(statusBadge(candidate.status));

  const placementCell = element("td", "px-4 py-3");

  placementCell.append(statusBadge(candidate.placementStatus));

  const actionCell = element("td", "px-4 py-3");

  const link = element(
    "a",

    "inline-flex items-center gap-2 rounded-lg " +
      "border border-slate-200 px-3 py-2 " +
      "text-xs font-medium hover:bg-blue-50 " +
      "hover:text-blue-700",

    "View profile",
  );

  link.href = "candidate.html?id=" + encodeURIComponent(candidate.id);

  actionCell.append(link);

  row.append(
    profileCell,
    educationCell,
    locationCell,
    registeredCell,
    statusCell,
    placementCell,
    actionCell,
  );
  return row;
}

function createCandidateCard(candidate) {
  const card = element(
    "article",
    "min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm",
  );
  const row = createCandidateRow(candidate);
  const cells = Array.from(row.children);
  const header = element("div", "mb-3 flex flex-wrap items-center justify-between gap-2");
  header.append(cells[0].firstElementChild, statusBadge(candidate.status));
  card.append(header);
  const details = element("dl", "grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-sm");
  const registered = formatRegistrationDate(candidate.createdAt);
  for (const [label, value] of [
    ["Education", candidate.education || "—"],
    ["Experience", candidate.experience || "—"],
    ["Location", [candidate.city, candidate.state].filter(Boolean).join(", ") || "—"],
    ["Registered (IST)", `${registered.date} ${registered.time}`],
  ]) {
    const group = element("div", "min-w-0 break-words");
    group.append(
      element("dt", "text-xs text-slate-500", label),
      element("dd", "mt-1 font-medium text-slate-700", value),
    );
    details.append(group);
  }
  card.append(details);
  const footer = element(
    "div",
    "mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3",
  );
  footer.append(statusBadge(candidate.placementStatus), cells[6].firstElementChild);
  card.append(footer);
  return card;
}
// ==========================================
// CANDIDATE CSV EXPORT
// ==========================================

function updateExportButton() {
  $("exportCandidatesBtn").disabled =
    loading ||
    filteredCandidates.length === 0 ||
    !currentUser ||
    auth.currentUser?.uid !== currentUser.uid ||
    $("adminApp").classList.contains("hidden");
}

function escapeCSV(value) {
  let text = String(value ?? "");

  // Remove control characters to keep fields single-line.
  text = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

  // Protect against spreadsheet formula injection.
  if (/^[\s\u200b-\u200f\ufeff]*[=+\-@]/u.test(text.normalize("NFKC"))) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function exportCandidatesCSV() {
  if (
    loading ||
    !filteredCandidates.length ||
    !currentUser ||
    auth.currentUser?.uid !== currentUser.uid ||
    $("adminApp").classList.contains("hidden")
  ) {
    return;
  }

  const headers = [
    "Candidate Name",
    "Education",
    "Experience",
    "City",
    "State",
    "Job Preference",
    "Review Status",
    "Profile Verified",
    "Placement Status",
    "Registration Date (IST)",
  ];

  const rows = filteredCandidates.map((candidate) => [
    candidate.fullname,
    candidate.education,
    candidate.experience,
    candidate.city,
    candidate.state,
    candidate.jobRole,
    candidate.status === "reviewing" ? "Under review" : formatLabel(candidate.status),
    candidate.verified === true ? "Yes" : "No",
    formatLabel(candidate.placementStatus),
    formatRegistrationDate(candidate.createdAt).date,
  ]);

  const csv = [headers, ...rows].map((row) => row.map(escapeCSV).join(",")).join("\r\n");

  const blob = new Blob(["\uFEFF", csv], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);

  const date = dayFormatter.format(new Date());

  const link = document.createElement("a");

  link.href = url;
  link.download = `deafjobs-candidates-${date}.csv`;

  document.body.append(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
