import { auth, db } from "../../js/firebase-config.js";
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
const PAGE_SIZE = CANDIDATE_CONFIG.pageSize;

// ==========================================
// INITIALIZE
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;
  initializeLayout(user, admin);
  $("candidateEnvironmentNotice").textContent = CANDIDATE_CONFIG.isDevelopment
    ? "Development — fictional candidate records only."
    : "Production — confidential candidate information.";
  initializeEvents();

  await loadCandidates();

  renderIcons();
});

// ==========================================
// EVENTS
// ==========================================

function initializeEvents() {
  $("refreshBtn").addEventListener("click", loadCandidates);

  $("searchInput").addEventListener("input", resetFilters);

  [
    "statusFilter",
    "placementFilter",
    "educationFilter",
    "experienceFilter",
    "stateFilter",
    "jobFilter",
  ].forEach((id) => {
    $(id).addEventListener("change", resetFilters);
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

  $("refreshBtn").disabled = true;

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

    resetFilters();
  } catch (error) {
    console.error("Candidate loading failed:", error.code);

    candidates = [];
    filteredCandidates = [];
    currentPage = 1;

    renderStatistics();
    populateFilters();
    renderCandidates();
    
    $("pageError").textContent =
      "Unable to load candidates. Check your connection and administrator permissions.";

    $("pageError").classList.remove("hidden");

    $("resultCount").textContent = "Loading failed";
  } finally {
    loading = false;

    $("refreshBtn").disabled = false;

    renderIcons();
  }
}

function timestamp(value) {
  return typeof value?.toMillis === "function" ? value.toMillis() : 0;
}

// ==========================================
// STATISTICS
// ==========================================

function renderStatistics() {
  $("totalCount").textContent = candidates.length;

  $("newCount").textContent = candidates.filter((item) => item.status === "new").length;

  $("verifiedCount").textContent = candidates.filter((item) => item.verified === true).length;

  $("placedCount").textContent = candidates.filter(
    (item) => item.placementStatus === "placed",
  ).length;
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
  currentPage = 1;

  applyFilters();
}

function applyFilters() {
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

    return Object.entries(filters).every(([field, value]) => !value || candidate[field] === value);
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

    formatLabel(value),
  );
}

// ==========================================
// RENDER CANDIDATE TABLE
// ==========================================

function renderCandidates() {
  const total = filteredCandidates.length;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  currentPage = Math.min(currentPage, totalPages);

  const start = (currentPage - 1) * PAGE_SIZE;

  const visibleCandidates = filteredCandidates.slice(start, start + PAGE_SIZE);

  const tbody = $("candidateRows");

  tbody.replaceChildren();

  visibleCandidates.forEach((candidate) => {
    tbody.append(createCandidateRow(candidate));
  });

  $("emptyState").classList.toggle("hidden", total > 0);

  $("emptyState").classList.toggle("flex", total === 0);

  $("resultCount").textContent = `${total} of ${candidates.length} candidates`;

  $("pageInfo").textContent = `Page ${currentPage} of ${totalPages}`;

  $("prevBtn").disabled = currentPage <= 1;

  $("nextBtn").disabled = currentPage >= totalPages;

  renderIcons();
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
      candidate.whatsapp ? `+91 ${candidate.whatsapp}` : "No phone",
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

  row.append(profileCell, educationCell, locationCell, statusCell, placementCell, actionCell);

  return row;
}
