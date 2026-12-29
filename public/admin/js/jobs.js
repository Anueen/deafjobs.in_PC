import { auth, db } from "../../js/firebase-config.js";

import { hasDeadlineExpired, formatDeadline } from "../../js/jobs-api.js";
import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";
import {
  animateDashboard,
  animateCounter,
  animateRows,
  animateRefresh,
} from "./dashboard-animation.js";

import {
  collection,
  doc,
  query,
  orderBy,
  limit,
  getDocsFromServer,
  getCountFromServer,
  where,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const PAGE_SIZE = 8;
const LOAD_LIMIT = 500;

const jobsCollection = collection(db, "jobs");

const params = new URLSearchParams(location.search);

const state = {
  jobs: [],
  filtered: [],
  page: 1,
  loading: false,
  busy: false,
  pendingAction: null,
};

const $ = (id) => document.getElementById(id);

const SEO_AUTOMATION_URL = "https://deafjobs-seo-automation.deafinjobs.workers.dev/publish";

async function requestSeoDeployment() {
  if (location.origin !== "https://deafjobs.in") {
    return "SEO automation runs on the live website only.";
  }

  try {
    const user = auth.currentUser;

    if (!user) throw new Error("Session unavailable");

    const token = await user.getIdToken();

    const response = await fetch(SEO_AUTOMATION_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });

    const result = await response.json();

    if (response.status !== 202 || result.success !== true || result.status !== "accepted") {
      throw new Error("SEO request rejected");
    }

    return "Automatic SEO deployment requested.";
  } catch {
    return "SEO request failed. Scheduled refresh will attempt recovery.";
  }
}
// ==========================================
// HELPERS
// ==========================================

function createElement(tag, classes, text) {
  const element = document.createElement(tag);

  if (classes) {
    element.className = classes;
  }

  if (text !== undefined) {
    element.textContent = String(text);
  }

  return element;
}

function hasValidJobSlug(job) {
  return (
    typeof job.slug === "string" &&
    job.slug.length >= 3 &&
    job.slug.length <= 120 &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(job.slug)
  );
}

function publicJobUrl(job) {
  return hasValidJobSlug(job)
    ? `/jobs/${encodeURIComponent(job.slug)}`
    : `/job?id=${encodeURIComponent(job.id)}`;
}

function whatsappJobUrl(job) {
  const url = new URL(publicJobUrl(job), "https://deafjobs.in/").href;

  const lines = [
    `*${job.title || "Job Opportunity"}*`,
    "",
    `Organization: ${job.organization || "Not specified"}`,
    `Sector: ${capitalize(job.sector)}`,
    `Location: ${job.location || "Not specified"}`,
    `Job type: ${capitalize(job.employmentType)}`,
    `Salary: ${job.salary || "Not disclosed"}`,
    `Qualification: ${job.qualification || "Check requirements"}`,
    "",
  ];

  if (job.deafEligible === true && job.hhEligible === true) {
    lines.push("Deaf & Hard-of-Hearing candidates eligible");
  } else if (job.deafEligible === true) {
    lines.push("Deaf candidates eligible");
  } else if (job.hhEligible === true) {
    lines.push("Hard-of-Hearing candidates eligible");
  } else {
    lines.push("Eligibility not confirmed");
  }

  if (job.pwbdReservation === true) {
    lines.push("PwBD reservation available");
  }

  if (job.deadline) {
    lines.push(`Last date: ${formatDeadline(job)}`);
  }

  lines.push(
    "",
    "View full job details:",
    url,
    "",
    "Always check the original notification before applying.",
    "",
    "Shared via DeafJobs.in",
  );

  return `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
}

function todayIndia() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

function isExpired(job) {
  return job.status === "published" && hasDeadlineExpired(job);
}

function effectiveStatus(job) {
  return isExpired(job) ? "expired" : job.status;
}
function isClosingSoon(job) {
  if (job.status !== "published" || isExpired(job)) {
    return false;
  }

  if (typeof job.deadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(job.deadline)) {
    return false;
  }

  const today = todayIndia();

  const end = new Date(`${today}T00:00:00Z`);

  end.setUTCDate(end.getUTCDate() + 7);

  const cutoff = end.toISOString().slice(0, 10);

  return job.deadline >= today && job.deadline <= cutoff;
}

function formatDate(value) {
  if (!value) return "Not specified";

  const date = new Date(`${value}T00:00:00+05:30`);

  if (Number.isNaN(date.getTime())) {
    return "Not specified";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function capitalize(value) {
  if (!value) return "—";

  return value.charAt(0).toUpperCase() + value.slice(1);
}

function showMessage(message, error = false) {
  const box = $("pageMessage");

  box.className = error
    ? "shrink-0 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
    : "shrink-0 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700";

  box.textContent = message;
}

function clearMessage() {
  $("pageMessage").classList.add("hidden");
  $("pageMessage").textContent = "";
}

// ==========================================
// STATISTICS
// ==========================================

async function countJobs(...constraints) {
  const snapshot = await getCountFromServer(query(jobsCollection, ...constraints));

  return snapshot.data().count;
}

async function loadStatistics() {
  const counts = await Promise.all([
    countJobs(),

    countJobs(where("status", "==", "published")),

    countJobs(where("status", "==", "draft")),

    countJobs(where("status", "==", "archived")),
  ]);

  ["totalCount", "publishedCount", "draftCount", "archivedCount"].forEach((id, index) => {
    animateCounter(id, counts[index]);
  });
}

// ==========================================
// LOAD JOBS
// ==========================================

async function loadJobs() {
  if (state.loading) return;

  state.loading = true;

  $("refreshJobs").disabled = true;
  animateRefresh($("refreshJobs"), true);
  $("jobsLoading").classList.remove("hidden");
  $("jobsEmpty").classList.add("hidden");

  $("jobsTableBody").replaceChildren();
  $("jobsMobile").replaceChildren();
  $("closingCount").textContent = "—";
  $("expiredCount").textContent = "—";

  clearMessage();

  try {
    const snapshot = await getDocsFromServer(
      query(jobsCollection, orderBy("updatedAt", "desc"), limit(LOAD_LIMIT + 1)),
    );

    state.jobs = snapshot.docs.slice(0, LOAD_LIMIT).map((item) => ({
      ...item.data(),
      id: item.id,
    }));

    state.page = 1;
    animateCounter("closingCount", state.jobs.filter(isClosingSoon).length);
    animateCounter(
      "expiredCount",
      state.jobs.filter((job) => effectiveStatus(job) === "expired").length,
    );
    applyFilters();

    if (snapshot.size > LOAD_LIMIT) {
      showMessage(
        "Showing the latest 500 jobs. Search and filters currently cover these records only.",
      );
    }
  } catch (error) {
    console.error(error);

    state.jobs = [];
    state.filtered = [];

    showMessage("Unable to load jobs. Check your connection and Firestore permissions.", true);

    state.page = 1;
    $("jobsMobile").replaceChildren();
    $("jobsEmpty").classList.add("hidden");
    $("paginationInfo").textContent = "Unable to load records";
  } finally {
    state.loading = false;

    $("jobsLoading").classList.add("hidden");
    $("refreshJobs").disabled = false;
    animateRefresh($("refreshJobs"), false);

    updatePagination();
  }

  try {
    await loadStatistics();
  } catch (error) {
    console.error(error);

    ["totalCount", "publishedCount", "draftCount", "archivedCount"].forEach((id) =>
      animateCounter(id, NaN),
    );
    showMessage("Unable to refresh job statistics.", true);
  }
}

// ==========================================
// FILTERS
// ==========================================
function syncStatusTabs() {
  const selected = $("statusFilter").value;

  document.querySelectorAll("#statusTabs [data-status]").forEach((button) => {
    const active = button.dataset.status === selected;

    button.setAttribute("aria-pressed", String(active));

    button.className = active
      ? "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
      : "rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100";
  });
}
function applyFilters(resetPage = true) {
  const search = $("jobSearch").value.trim().toLowerCase();

  const sector = $("sectorFilter").value;
  const status = $("statusFilter").value;
  const type = $("typeFilter").value;
  const deadline = $("deadlineFilter").value;
  syncStatusTabs();
  const words = search.split(/\s+/).filter(Boolean);

  state.filtered = state.jobs.filter((job) => {
    const text = [
      job.title,
      job.slug,
      job.organization,
      job.location,
      job.qualification,
      job.sector,
      job.employmentType,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesSearch = words.every((word) => text.includes(word));

    const matchesSector = sector === "all" || job.sector === sector;

    const matchesStatus = status === "all" || effectiveStatus(job) === status;

    const matchesType = type === "all" || job.employmentType === type;

    const matchesDeadline =
      deadline === "all" ||
      (deadline === "soon" && isClosingSoon(job)) ||
      (deadline === "passed" && isExpired(job));

    return matchesSearch && matchesSector && matchesStatus && matchesType && matchesDeadline;
  });

  if (resetPage) {
    state.page = 1;
  }

  renderJobs();
}

// ==========================================
// STATUS LABEL
// ==========================================

function createStatus(job) {
  const status = effectiveStatus(job);

  const colors = {
    published: "bg-emerald-50 text-emerald-700",
    draft: "bg-amber-50 text-amber-700",
    archived: "bg-slate-100 text-slate-600",
    expired: "bg-red-50 text-red-700",
  };

  return createElement(
    "span",

    "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold " +
      (colors[status] || colors.draft),

    capitalize(status),
  );
}

// ==========================================
// ACTION BUTTONS
// ==========================================

function actionButton(icon, label, callback, danger = false) {
  const button = createElement(
    "button",

    danger
      ? "rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
      : "rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-600",
  );

  button.type = "button";
  button.title = label;

  button.setAttribute("aria-label", label);

  button.innerHTML = `<i data-lucide="${icon}" class="h-4 w-4"></i>`;

  button.addEventListener("click", callback);

  return button;
}

// ==========================================
// TABLE ROW
// ==========================================

function createJobRow(job) {
  const row = createElement("tr", "transition hover:bg-slate-50");

  const jobCell = createElement("td", "px-5 py-3");

  const jobWrapper = createElement("div", "flex items-center gap-3");

  const icon = createElement("div", "shrink-0 rounded-lg bg-blue-50 p-2.5 text-blue-600");

  icon.innerHTML =
    job.sector === "government"
      ? '<i data-lucide="landmark" class="h-5 w-5"></i>'
      : '<i data-lucide="briefcase-business" class="h-5 w-5"></i>';

  const details = createElement("div", "min-w-0 max-w-64");

  const title = createElement(
    "a",
    "block truncate font-bold hover:text-blue-600",
    job.title || "Untitled job",
  );

  title.href = "job-editor.html?id=" + encodeURIComponent(job.id);

  const organization = createElement(
    "p",
    "mt-1 truncate text-xs text-slate-500",
    job.organization || "Not specified",
  );

  details.append(title, organization);
  jobWrapper.append(icon, details);
  jobCell.append(jobWrapper);

  const sectorCell = createElement("td", "px-4 py-3 text-xs font-medium", capitalize(job.sector));

  const locationCell = createElement(
    "td",
    "max-w-40 truncate px-4 py-3 text-xs text-slate-600",
    job.location || "—",
  );

  const deadlineCell = createElement(
    "td",
    "whitespace-nowrap px-4 py-3 text-xs text-slate-600",
    formatDeadline(job),
  );

  const statusCell = createElement("td", "px-4 py-3");

  statusCell.append(createStatus(job));

  const actionCell = createElement("td", "px-4 py-3");

  const actions = createElement("div", "flex items-center justify-end gap-1");

  // Edit

  actions.append(
    actionButton("pencil", "Edit job", () => {
      location.href = "job-editor.html?id=" + encodeURIComponent(job.id);
    }),
  );

  // View public job

  if (job.status === "published") {
    actions.append(
      actionButton("external-link", "View public job", () => {
        window.open(publicJobUrl(job), "_blank", "noopener,noreferrer");
      }),
    );
  }

  // Share published active jobs on WhatsApp

  if (job.status === "published" && !isExpired(job)) {
    const whatsapp = actionButton("message-circle", "Share on WhatsApp", () => {
      if (state.busy || state.loading) return;

      if (isExpired(job)) {
        showMessage("Applications for this job have closed.", true);
        return;
      }

      window.open(whatsappJobUrl(job), "_blank", "noopener,noreferrer");
    });

    whatsapp.className =
      "rounded-lg p-2 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800";

    actions.append(whatsapp);
  }

  // Unpublish or return to draft
  if (job.status !== "draft") {
    actions.append(
      actionButton("eye-off", "Return to draft", () => {
        openConfirmation(job, "draft");
      }),
    );
  } else {
    actions.append(
      actionButton("eye", "Review and publish", () => {
        location.href = "job-editor.html?id=" + encodeURIComponent(job.id) + "&step=7";
      }),
    );
  }

  // Archive

  if (job.status !== "archived") {
    actions.append(
      actionButton("archive", "Archive job", () => {
        openConfirmation(job, "archived");
      }),
    );
  }

  // Delete

  actions.append(
    actionButton(
      "trash-2",
      "Delete job",
      () => {
        openConfirmation(job, "delete");
      },
      true,
    ),
  );
  // Move secondary actions into a dropdown.
  // Keep the first button (Edit job) visible.

  const secondaryButtons = Array.from(actions.children).slice(1);

  const menu = createElement(
    "div",
    "w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl",
  );

  menu.setAttribute("popover", "auto");
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Job actions");

  menu.style.position = "fixed";
  menu.style.inset = "auto";
  menu.style.margin = "0";
  menu.style.maxHeight = "calc(100dvh - 24px)";
  menu.style.overflowY = "auto";

  secondaryButtons.forEach((button) => {
    const label = button.getAttribute("aria-label");
    const danger = label === "Delete job";

    button.className = danger
      ? "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-red-600 hover:bg-red-50"
      : "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-100";

    button.append(createElement("span", "", label));

    menu.append(button);
  });

  const moreButton = actionButton("ellipsis", "More job actions", () => {
    const rect = moreButton.getBoundingClientRect();

    const width = 224;
    const height = secondaryButtons.length * 42 + 16;

    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));

    const top = Math.max(
      12,
      rect.bottom + height + 8 > window.innerHeight ? rect.top - height - 8 : rect.bottom + 8,
    );

    menu.style.left = left + "px";
    menu.style.top = top + "px";
  });

  moreButton.popoverTargetElement = menu;
  moreButton.setAttribute("aria-expanded", "false");

  menu.addEventListener("toggle", (event) => {
    moreButton.setAttribute("aria-expanded", String(event.newState === "open"));
  });

  menu.addEventListener(
    "click",
    (event) => {
      if (event.target.closest("button")) {
        menu.hidePopover();
      }
    },
    true,
  );

  actions.append(moreButton, menu);
  actionCell.append(actions);

  row.append(jobCell, sectorCell, locationCell, deadlineCell, statusCell, actionCell);

  return row;
}

// ==========================================
// RENDER TABLE
// ==========================================

function createMobileJob(job) {
  const card = createElement("article", "min-w-0 rounded-xl border border-slate-200 bg-white p-4");
  const row = createJobRow(job);
  const cells = Array.from(row.children);
  const heading = createElement("div", "flex flex-wrap items-start justify-between gap-2");
  heading.append(cells[0].firstElementChild, createStatus(job));
  const info = createElement("div", "mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600");
  [
    ["Sector", capitalize(job.sector)],
    ["Location", job.location || "—"],
    ["Deadline", formatDeadline(job)],
    ["Type", capitalize(job.employmentType)],
  ].forEach(([label, value]) => {
    const item = createElement("div", "min-w-0 break-words");
    item.append(
      createElement("p", "font-semibold text-slate-500", label),
      createElement("p", "mt-1", value),
    );
    info.append(item);
  });
  const actions = cells[5].firstElementChild;
  actions.className = "mt-3 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2";
  card.append(heading, info, actions);
  return card;
}

function renderJobs() {
  const body = $("jobsTableBody");

  body.replaceChildren();

  const maxPage = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));

  state.page = Math.min(state.page, maxPage);

  const start = (state.page - 1) * PAGE_SIZE;

  const jobs = state.filtered.slice(start, start + PAGE_SIZE);

  $("jobsEmpty").classList.toggle("hidden", jobs.length !== 0);

  $("jobsEmpty").classList.toggle("flex", jobs.length === 0);

  const fragment = document.createDocumentFragment();

  jobs.forEach((job) => {
    fragment.append(createJobRow(job));
  });

  body.append(fragment);
  $("jobsMobile").replaceChildren(...jobs.map(createMobileJob));

  updatePagination();
  renderIcons();
  animateRows(body);
  animateRows($("jobsMobile"));
}

// ==========================================
// PAGINATION
// ==========================================

function updatePagination() {
  const total = state.filtered.length;

  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const start = total ? (state.page - 1) * PAGE_SIZE + 1 : 0;

  const end = Math.min(state.page * PAGE_SIZE, total);

  $("paginationInfo").textContent = `Showing ${start}–${end} of ${total} loaded matches`;

  $("pageNumber").textContent = `${state.page} / ${maxPage}`;

  $("previousPage").disabled = state.loading || state.page <= 1;

  $("nextPage").disabled = state.loading || state.page >= maxPage;
}

// ==========================================
// CONFIRMATION
// ==========================================

function openConfirmation(job, action) {
  if (state.busy || state.loading) return;

  if (action !== "delete" && !hasValidJobSlug(job)) {
    showMessage(
      "This older job needs a permanent URL. Open the job editor and save it before changing its status.",
      true,
    );

    return;
  }

  state.pendingAction = {
    id: job.id,
    action,
  };

  const titles = {
    delete: "Delete this job?",
    draft: "Return job to draft?",
    archived: "Archive this job?",
  };

  $("confirmTitle").textContent = titles[action];

  $("confirmMessage").textContent =
    action === "delete"
      ? `"${job.title || "Untitled job"}" will be permanently deleted. Its reserved public URL will not be reused for another job. This cannot be undone.`
      : `"${job.title || "Untitled job"}" will no longer be marked as published.`;

  $("confirmAction").textContent = action === "delete" ? "Delete job" : "Confirm";

  $("confirmAction").className =
    action === "delete"
      ? "rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
      : "rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50";

  $("confirmDialog").showModal();

  $("cancelAction").focus();
}

async function executeAction() {
  if (!state.pendingAction || state.busy) return;

  state.busy = true;

  $("confirmAction").disabled = true;
  $("cancelAction").disabled = true;

  const { id, action } = state.pendingAction;

  const previousJob = state.jobs.find((job) => job.id === id);

  const requiresSeo = !previousJob || previousJob.status === "published" || action === "published";
  try {
    const reference = doc(db, "jobs", id);

    if (action === "delete") {
      await deleteDoc(reference);
    } else {
      await updateDoc(reference, {
        status: action,
        updatedAt: serverTimestamp(),
      });
    }

    $("confirmDialog").close();

    state.pendingAction = null;

    await loadJobs();

    const savedMessage =
      action === "delete" ? "Job deleted successfully." : "Job status updated successfully.";

    showMessage(savedMessage);

    if (requiresSeo) {
      const seoMessage = await requestSeoDeployment();

      showMessage(`${savedMessage} ${seoMessage}`);
    }
  } catch (error) {
    console.error(error);

    $("confirmDialog").close();

    showMessage("Unable to complete this action. Please try again.", true);
  } finally {
    state.busy = false;

    $("confirmAction").disabled = false;
    $("cancelAction").disabled = false;
  }
}

// ==========================================
// INITIALIZE
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);
  animateDashboard();

  const sector = params.get("sector");
  const type = params.get("type");
  const status = params.get("status");
  const deadline = params.get("deadline");

  if (["all", "published", "draft", "expired", "archived"].includes(status)) {
    $("statusFilter").value = status;
  }

  if (["all", "soon", "passed"].includes(deadline)) {
    $("deadlineFilter").value = deadline;
  }

  syncStatusTabs();
  if (["government", "private"].includes(sector)) {
    $("sectorFilter").value = sector;

    $("pageTitle").textContent = capitalize(sector) + " Jobs";

    $("createJobLink").href = "job-editor.html?sector=" + sector;
  }

  if (type === "internship") {
    $("typeFilter").value = type;
    $("pageTitle").textContent = "Internships";

    $("createJobLink").href = "job-editor.html?type=internship";
  }
  document.querySelectorAll("#statusTabs [data-status]").forEach((button) => {
    button.addEventListener("click", () => {
      if (state.loading) return;

      $("statusFilter").value = button.dataset.status;

      applyFilters();
    });
  });
  $("jobSearch").addEventListener("input", () => {
    if (!state.loading) applyFilters();
  });

  ["sectorFilter", "statusFilter", "typeFilter", "deadlineFilter"].forEach((id) => {
    $(id).addEventListener("change", () => {
      if (!state.loading) applyFilters();
    });
  });

  function resetFilters() {
    $("jobSearch").value = "";
    $("sectorFilter").value = "all";
    $("statusFilter").value = "all";
    $("typeFilter").value = "all";
    $("deadlineFilter").value = "all";
    applyFilters();
  }
  $("clearFilters").addEventListener("click", resetFilters);
  $("resetFilters").addEventListener("click", resetFilters);

  $("refreshJobs").addEventListener("click", loadJobs);

  $("previousPage").addEventListener("click", () => {
    if (state.page > 1) {
      state.page--;
      renderJobs();
    }
  });

  $("nextPage").addEventListener("click", () => {
    if (state.page * PAGE_SIZE < state.filtered.length) {
      state.page++;
      renderJobs();
    }
  });

  $("cancelAction").addEventListener("click", () => {
    if (!state.busy) {
      $("confirmDialog").close();
      state.pendingAction = null;
    }
  });

  $("confirmDialog").addEventListener("cancel", (event) => {
    if (state.busy) {
      event.preventDefault();
    }
  });

  $("confirmAction").addEventListener("click", executeAction);

  await loadJobs();
});
