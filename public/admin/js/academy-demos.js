import { auth, db } from "../../js/firebase-config.js";
import { protectPage } from "./guard.js";
import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  query,
  orderBy,
  limit,
  getDocsFromServer,
  getCountFromServer,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const COLLECTION_NAME = "englishDemoRequests";
const PAGE_SIZE = 20;
const MAX_RECORDS = 500;

const demosCollection = collection(db, COLLECTION_NAME);

const STATUS_CONFIG = {
  pending: {
    label: "Pending",
    className: "bg-amber-50 text-amber-700",
  },
  contacted: {
    label: "Contacted",
    className: "bg-blue-50 text-blue-700",
  },
  scheduled: {
    label: "Scheduled",
    className: "bg-purple-50 text-purple-700",
  },
  completed: {
    label: "Completed",
    className: "bg-emerald-50 text-emerald-700",
  },
  no_show: {
    label: "Did Not Attend",
    className: "bg-orange-50 text-orange-700",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-red-50 text-red-700",
  },
};

// ==========================================
// STATE
// ==========================================

const state = {
  records: [],
  filteredRecords: [],
  currentPage: 1,
  totalRecords: 0,
  loading: false,
  adminUid: null,
  searchTimer: null,
};

// ==========================================
// DOM HELPERS
// ==========================================

function getElement(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const element = getElement(id);

  if (element) {
    element.textContent = String(value);
  }
}

function createElement(tag, className = "", text) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== undefined) {
    element.textContent = String(text);
  }

  return element;
}

function setDisabled(id, disabled) {
  const element = getElement(id);

  if (element) {
    element.disabled = disabled;
  }
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-IN");
}

function formatDate(value) {
  if (!value || typeof value.toDate !== "function") {
    return "—";
  }

  const date = value.toDate();

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function safeText(value, fallback = "—") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function hasActiveSession() {
  return (
    auth.currentUser?.uid === state.adminUid &&
    !getElement("adminApp")?.classList.contains("hidden")
  );
}

// ==========================================
// ERROR HANDLING
// ==========================================

function showError(message) {
  const element = getElement("demoRequestsError");

  if (!element) return;

  element.textContent = message;
  element.classList.remove("hidden");
}

function clearError() {
  const element = getElement("demoRequestsError");

  if (!element) return;

  element.textContent = "";
  element.classList.add("hidden");
}

function getErrorMessage(error) {
  switch (error?.code) {
    case "permission-denied":
      return "You do not have permission to access demo requests.";

    case "unauthenticated":
      return "Your session has expired. Please sign in again.";

    case "unavailable":
      return "The database is temporarily unavailable. Please try again.";

    default:
      return "Unable to load demo requests. Please refresh and try again.";
  }
}

// ==========================================
// TABLE MESSAGES
// ==========================================

function renderTableMessage(title, description, iconName = "video") {
  const tbody = getElement("demoRequestsTableBody");

  if (!tbody) return;

  tbody.replaceChildren();

  const row = createElement("tr");
  const cell = createElement("td");

  cell.colSpan = 7;

  const wrapper = createElement(
    "div",
    "flex min-h-72 flex-col items-center justify-center px-5 py-10 text-center",
  );

  const iconWrapper = createElement("div", "rounded-2xl bg-slate-100 p-5 text-slate-400");

  const icon = createElement("i", "h-9 w-9");

  icon.setAttribute("data-lucide", iconName);
  icon.setAttribute("aria-hidden", "true");

  iconWrapper.append(icon);

  wrapper.append(
    iconWrapper,
    createElement("h3", "mt-4 text-sm font-bold", title),
    createElement("p", "mt-2 max-w-sm text-xs leading-relaxed text-slate-500", description),
  );

  cell.append(wrapper);
  row.append(cell);
  tbody.append(row);

  renderIcons();
}

// ==========================================
// LOADING STATE
// ==========================================

function setLoading(loading) {
  state.loading = loading;

  setDisabled("refreshDemoRequests", loading);
  setDisabled("demoFilters", loading);

  if (loading) {
    setDisabled("previousDemoPage", true);
    setDisabled("nextDemoPage", true);

    setText("demoRequestCount", "Loading demo requests...");

    renderTableMessage(
      "Loading demo requests",
      "Retrieving records securely from Firestore.",
      "loader-circle",
    );
  }
}

// ==========================================
// DATABASE STATISTICS
// ==========================================

async function countRequests(...constraints) {
  const reference = query(demosCollection, ...constraints);

  const snapshot = await getCountFromServer(reference);

  return snapshot.data().count;
}

async function loadStatistics() {
  const [total, pending, scheduled, completed] = await Promise.all([
    countRequests(),
    countRequests(where("status", "==", "pending")),
    countRequests(where("status", "==", "scheduled")),
    countRequests(where("status", "==", "completed")),
  ]);

  if (!hasActiveSession()) return;

  state.totalRecords = total;

  setText("totalDemoRequests", formatNumber(total));
  setText("newDemoRequests", formatNumber(pending));
  setText("scheduledDemos", formatNumber(scheduled));
  setText("attendedDemos", formatNumber(completed));
}

// ==========================================
// LOAD DEMO REQUESTS
// ==========================================

async function loadDemoRequests() {
  if (state.loading || !hasActiveSession()) return;

  clearError();
  setLoading(true);

  try {
    const reference = query(demosCollection, orderBy("createdAt", "desc"), limit(MAX_RECORDS));

    const snapshot = await getDocsFromServer(reference);

    if (!hasActiveSession()) return;

    state.records = snapshot.docs.map((document) => ({
      ...document.data(),
      id: document.id,
    }));

    await loadStatistics();

    if (!hasActiveSession()) return;

    state.currentPage = 1;

    applyFilters();
  } catch (error) {
    state.records = [];
    state.filteredRecords = [];
    state.totalRecords = 0;

    if (!hasActiveSession()) return;

    ["totalDemoRequests", "newDemoRequests", "scheduledDemos", "attendedDemos"].forEach((id) =>
      setText(id, "—"),
    );

    showError(getErrorMessage(error));

    renderTableMessage(
      "Unable to load demo requests",
      "Check your connection or administrator permissions.",
      "alert-circle",
    );

    setText("demoRequestCount", "Database request failed");
    setText("demoPageNumber", "—");
  } finally {
    if (hasActiveSession()) {
      setLoading(false);
      updatePaginationButtons();
    }
  }
}

// ==========================================
// SEARCH AND FILTERS
// ==========================================

function normalizeSearch(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function normalizePhoneSearch(value) {
  return String(value ?? "").replace(/\D/g, "");
}

function applyFilters() {
  if (!hasActiveSession()) return;

  const search = normalizeSearch(getElement("demoSearch")?.value);

  const level = getElement("demoLevelFilter")?.value || "all";

  const status = getElement("demoStatusFilter")?.value || "all";

  const timing = getElement("demoTimingFilter")?.value || "all";

  const phoneSearch = normalizePhoneSearch(search);

  state.filteredRecords = state.records.filter((record) => {
    const searchableFields = [
      record.fullName,
      record.email,
      record.whatsapp,
      record.demoId,
      record.id,
    ];

    const matchesText =
      !search || searchableFields.some((value) => normalizeSearch(value).includes(search));

    const matchesPhone =
      phoneSearch.length >= 3 &&
      /^[+\d\s()-]+$/.test(search) &&
      normalizePhoneSearch(record.whatsapp).includes(phoneSearch);

    const matchesLevel = level === "all" || record.englishLevel === level;

    const matchesStatus = status === "all" || record.status === status;

    const matchesTiming = timing === "all" || record.classTiming === timing;

    return (matchesText || matchesPhone) && matchesLevel && matchesStatus && matchesTiming;
  });

  state.currentPage = 1;

  renderDemoTable();
}

function resetFilters() {
  const search = getElement("demoSearch");

  if (search) {
    search.value = "";
  }

  ["demoLevelFilter", "demoStatusFilter", "demoTimingFilter"].forEach((id) => {
    const element = getElement(id);

    if (element) {
      element.value = "all";
    }
  });

  applyFilters();
}

// ==========================================
// STATUS BADGE
// ==========================================

function createStatusBadge(status) {
  const config = Object.hasOwn(STATUS_CONFIG, status)
    ? STATUS_CONFIG[status]
    : {
        label: "Unknown",
        className: "bg-slate-100 text-slate-600",
      };

  return createElement(
    "span",
    `inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${config.className}`,
    config.label,
  );
}

// ==========================================
// WHATSAPP CONTACT
// ==========================================

function createWhatsAppLink(record) {
  const phone = safeText(record.whatsapp, "");

  // Accept only the expected Indian E.164 format.
  if (!/^\+91[6-9]\d{9}$/.test(phone)) {
    return createElement("span", "text-xs text-slate-400", "Invalid number");
  }

  const message =
    "Hello! Thank you for requesting an English demo class " +
    "with Deaf English Learning Academy. " +
    "We would like to discuss your preferred class timing.";

  const url = new URL(`https://wa.me/${phone.slice(1)}`);

  url.searchParams.set("text", message);

  const link = createElement(
    "a",
    "inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100",
  );

  link.href = url.toString();
  link.target = "_blank";
  link.rel = "noopener noreferrer";

  const icon = createElement("i", "h-4 w-4");

  icon.setAttribute("data-lucide", "message-circle");
  icon.setAttribute("aria-hidden", "true");

  link.append(icon, document.createTextNode("WhatsApp"));

  return link;
}

// ==========================================
// TABLE ROW
// ==========================================

function createDemoRow(record) {
  const row = createElement("tr", "transition hover:bg-slate-50");

  // Applicant
  const applicantCell = createElement("td", "px-5 py-4");

  applicantCell.append(
    createElement("p", "text-sm font-bold text-slate-900", safeText(record.fullName)),
    createElement(
      "p",
      "mt-1 max-w-xs break-all text-xs text-slate-500",
      safeText(record.demoId, record.id),
    ),
  );

  // Contact
  const contactCell = createElement("td", "px-5 py-4");

  contactCell.append(
    createElement(
      "p",
      "whitespace-nowrap text-sm font-medium text-slate-700",
      safeText(record.whatsapp),
    ),
    createElement(
      "p",
      "mt-1 max-w-xs break-all text-xs text-slate-500",
      safeText(record.email, "No email provided"),
    ),
  );

  // English level
  const levelCell = createElement(
    "td",
    "px-5 py-4 text-sm text-slate-600",
    safeText(record.englishLevel),
  );

  // Preferred timing
  const timingCell = createElement(
    "td",
    "px-5 py-4 text-sm text-slate-600",
    safeText(record.classTiming),
  );

  // Status
  const statusCell = createElement("td", "px-5 py-4");

  statusCell.append(createStatusBadge(record.status));

  // Requested date
  const dateCell = createElement(
    "td",
    "whitespace-nowrap px-5 py-4 text-xs text-slate-600",
    formatDate(record.createdAt),
  );

  // Actions
  const actionCell = createElement("td", "px-5 py-4 text-right");

  actionCell.append(createWhatsAppLink(record));

  row.append(applicantCell, contactCell, levelCell, timingCell, statusCell, dateCell, actionCell);

  return row;
}

// ==========================================
// RENDER TABLE
// ==========================================

function renderDemoTable() {
  if (!hasActiveSession()) return;

  const tbody = getElement("demoRequestsTableBody");

  if (!tbody) return;

  tbody.replaceChildren();

  if (!state.filteredRecords.length) {
    if (!state.records.length) {
      renderTableMessage(
        "No demo requests yet",
        "New English Academy demo requests will appear here.",
        "video",
      );
    } else {
      renderTableMessage(
        "No matching requests",
        "Try changing your search or resetting the filters.",
        "search",
      );
    }

    renderPagination();

    return;
  }

  const start = (state.currentPage - 1) * PAGE_SIZE;

  const records = state.filteredRecords.slice(start, start + PAGE_SIZE);

  const fragment = document.createDocumentFragment();

  records.forEach((record) => {
    fragment.append(createDemoRow(record));
  });

  tbody.append(fragment);

  renderPagination();
  renderIcons();
}

// ==========================================
// PAGINATION
// ==========================================

function getTotalPages() {
  return Math.max(1, Math.ceil(state.filteredRecords.length / PAGE_SIZE));
}

function updatePaginationButtons() {
  setDisabled("previousDemoPage", state.loading || state.currentPage <= 1);

  setDisabled("nextDemoPage", state.loading || state.currentPage >= getTotalPages());
}

function renderPagination() {
  const total = state.filteredRecords.length;

  const start = total === 0 ? 0 : (state.currentPage - 1) * PAGE_SIZE + 1;

  const end = Math.min(state.currentPage * PAGE_SIZE, total);

  const scopeNotice =
    state.totalRecords > state.records.length
      ? ` · Search limited to latest ${formatNumber(MAX_RECORDS)} requests`
      : "";

  setText(
    "demoRequestCount",
    `Showing ${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(total)} matching requests${scopeNotice}`,
  );

  setText("demoPageNumber", `${state.currentPage} / ${getTotalPages()}`);

  updatePaginationButtons();
}

// ==========================================
// DEFERRED FEATURES
// ==========================================

function initializeDeferredFeatures() {
  setDisabled("scheduleDemoButton", true);

  setText("conversionAttended", "—");
  setText("conversionApplied", "—");
  setText("demoConversionRate", "—");

  const conversionBar = getElement("demoConversionBar");

  if (conversionBar) {
    conversionBar.style.width = "0%";
  }

  const upcoming = getElement("upcomingDemoClasses");

  if (upcoming) {
    upcoming.replaceChildren(
      createElement("h3", "text-sm font-bold text-slate-700", "Demo scheduling coming soon"),
      createElement(
        "p",
        "mt-2 max-w-xs text-xs leading-relaxed text-slate-500",
        "Contact applicants manually through WhatsApp during the initial release.",
      ),
    );
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function initializeEvents() {
  getElement("refreshDemoRequests")?.addEventListener("click", loadDemoRequests);

  getElement("demoSearch")?.addEventListener("input", () => {
    clearTimeout(state.searchTimer);

    state.searchTimer = setTimeout(() => {
      if (!state.loading) {
        applyFilters();
      }
    }, 350);
  });

  ["demoLevelFilter", "demoStatusFilter", "demoTimingFilter"].forEach((id) => {
    getElement(id)?.addEventListener("change", () => {
      if (!state.loading) {
        applyFilters();
      }
    });
  });

  getElement("resetDemoFilters")?.addEventListener("click", resetFilters);

  getElement("previousDemoPage")?.addEventListener("click", () => {
    if (!state.loading && state.currentPage > 1) {
      state.currentPage--;

      renderDemoTable();
    }
  });

  getElement("nextDemoPage")?.addEventListener("click", () => {
    if (!state.loading && state.currentPage < getTotalPages()) {
      state.currentPage++;

      renderDemoTable();
    }
  });
}

// ==========================================
// INITIALIZE DEMO MANAGEMENT
// ==========================================

protectPage(async (user, admin) => {
  state.adminUid = user.uid;

  initializeLayout(user, admin);

  initializeEvents();
  initializeDeferredFeatures();

  renderIcons();

  await loadDemoRequests();
});
