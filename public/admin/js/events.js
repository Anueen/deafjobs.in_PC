import {
  animateDashboard,
  animateCounter,
  animateRows,
  animateRefresh,
} from "./dashboard-animation.js";
import { db } from "../../js/firebase-config.js";
import { eventUrl, getEventStatus as scheduleStatus } from "../../js/events-api.js";
import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  doc,
  getDocsFromServer,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const PAGE_SIZE = 8;

const state = {
  events: [],
  search: "",
  category: "all",
  status: "all",
  page: 1,
  loading: false,
  busy: false,
  failed: false,
};

let currentUser = null;

const categoryIcons = {
  "Job Fair": "briefcase-business",
  "Skill Training": "graduation-cap",
  Workshop: "presentation",
  Webinar: "video",
  "Community Event": "users",
  "Government Programme": "landmark",
};

const statusStyles = {
  upcoming: "bg-emerald-50 text-emerald-700",
  ongoing: "bg-blue-50 text-blue-700",
  completed: "bg-slate-100 text-slate-600",
  published: "bg-emerald-50 text-emerald-700",
  draft: "bg-amber-50 text-amber-700",
  archived: "bg-slate-100 text-slate-600",
};

// ==========================================
// DOM HELPERS
// ==========================================

function element(tag, classes = "", text = "") {
  const node = document.createElement(tag);

  node.className = classes;
  node.textContent = text;

  return node;
}

function icon(name, classes = "h-4 w-4") {
  const node = element("i", classes);

  node.dataset.lucide = name;
  node.setAttribute("aria-hidden", "true");

  return node;
}

function setVisible(node, visible, display = "") {
  node.classList.toggle("hidden", !visible);

  if (display) {
    node.classList.toggle(display, visible);
  }
}

function showMessage(text, error = false) {
  const node = $("pageMessage");

  node.className = `
    shrink-0 rounded-lg border p-3 text-sm
    ${
      error
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-700"
    }
  `;

  node.textContent = text;
}

function clearMessage() {
  $("pageMessage").classList.add("hidden");
}

function capitalize(value) {
  const text = String(value || "");

  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ==========================================
// DATE HELPERS
// ==========================================

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function formatDate(value) {
  if (!validDate(value)) {
    return "Date not set";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(`${value}T00:00:00+05:30`));
}

function formatEventDates(event) {
  if (!validDate(event.startDate)) {
    return "Date not set";
  }

  if (validDate(event.endDate) && event.endDate !== event.startDate) {
    return `${formatDate(event.startDate)} – ${formatDate(event.endDate)}`;
  }

  return formatDate(event.startDate);
}

// ==========================================
// EVENT STATUS
// ==========================================

function getEventStatus(event) {
  if (event.status === "draft") {
    return "draft";
  }

  if (event.status === "archived") {
    return "archived";
  }

  if (event.status !== "published") {
    return "unknown";
  }

  if (!validDate(event.startDate)) {
    return "published";
  }

  return scheduleStatus(event);
}

// ==========================================
// IMAGE VALIDATION
// ==========================================

function safeImage(value) {
  if (typeof value !== "string" || !value) {
    return "";
  }

  try {
    const url = new URL(value);

    if (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/") &&
      !url.username &&
      !url.password
    ) {
      return url.href;
    }
  } catch {
    return "";
  }

  return "";
}

// ==========================================
// STATISTICS
// ==========================================

function renderStatistics() {
  const events = state.events;

  animateCounter("totalCount", events.length);
  animateCounter(
    "upcomingCount",
    events.filter((event) => ["upcoming", "ongoing"].includes(getEventStatus(event))).length,
  );
  animateCounter("draftCount", events.filter((event) => event.status === "draft").length);
  animateCounter(
    "completedCount",
    events.filter((event) => getEventStatus(event) === "completed").length,
  );
  animateCounter("archivedCount", events.filter((event) => event.status === "archived").length);
}

// ==========================================
// EVENT FILTERS
// ==========================================

function getFilteredEvents() {
  const search = state.search.toLowerCase().trim();

  return state.events.filter((event) => {
    const text = [
      event.title,
      event.organizer,
      event.category,
      event.location,
      event.mode,
      event.description,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const searchMatches = search.split(/\s+/).every((word) => text.includes(word));

    const categoryMatches = state.category === "all" || event.category === state.category;

    const statusMatches =
      state.status === "all" ||
      (state.status === "published"
        ? event.status === "published"
        : getEventStatus(event) === state.status);

    return searchMatches && categoryMatches && statusMatches;
  });
}

// ==========================================
// EVENT THUMBNAIL
// ==========================================

function createThumbnail(event) {
  const container = element(
    "div",
    "relative flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-blue-50 text-blue-600 sm:h-20 sm:w-28",
  );

  container.append(icon(categoryIcons[event.category] || "calendar-days", "h-7 w-7"));

  const url = safeImage(event.image);

  if (url) {
    const image = element("img", "absolute inset-0 h-full w-full object-cover");

    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";

    image.addEventListener("error", () => image.remove());

    image.src = url;

    container.append(image);
  }

  return container;
}

// ==========================================
// STATUS LABEL
// ==========================================

function createStatus(event) {
  const status = getEventStatus(event);

  return element(
    "span",
    `inline-flex rounded-md px-2 py-1 text-[11px] font-bold ${
      statusStyles[status] || "bg-slate-100 text-slate-600"
    }`,
    capitalize(status),
  );
}

// ==========================================
// METADATA
// ==========================================

function createMetadata(symbol, text) {
  const node = element("span", "inline-flex items-center gap-1.5");

  node.append(icon(symbol, "h-3.5 w-3.5 shrink-0"), element("span", "", text));

  return node;
}

// ==========================================
// ACTION BUTTONS
// ==========================================

function actionButton(label, symbol, handler, danger = false) {
  const button = element(
    "button",
    `inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${
      danger
        ? "border-red-200 text-red-600 hover:bg-red-50"
        : "border-slate-200 text-slate-600 hover:bg-slate-50"
    }`,
  );

  button.type = "button";
  button.disabled = state.busy || state.loading;

  button.append(icon(symbol, "h-3.5 w-3.5"), element("span", "", label));

  button.addEventListener("click", handler);

  return button;
}

// ==========================================
// EVENT ROW
// ==========================================

function createEventRow(event) {
  const row = element(
    "article",
    "flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 xl:flex-row xl:items-center",
  );

  const content = element("div", "flex min-w-0 flex-1 items-start gap-3");

  const information = element("div", "min-w-0 flex-1");

  const title = element(
    "a",
    "block break-words text-sm font-bold leading-snug hover:text-blue-600",
    event.title || "Untitled event",
  );

  title.href = `event-editor.html?id=${encodeURIComponent(event.id)}`;

  const organizer = element(
    "p",
    "mt-1 text-xs text-slate-500",
    event.organizer || "Organizer not specified",
  );

  const labels = element("div", "mt-2 flex flex-wrap items-center gap-2");

  labels.append(
    element(
      "span",
      "rounded-md bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700",
      event.category || "Uncategorized",
    ),
    createStatus(event),
  );

  const metadata = element(
    "div",
    "mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500",
  );

  metadata.append(
    createMetadata("calendar-days", formatEventDates(event)),

    createMetadata(
      "map-pin",
      event.mode === "online" ? "Online" : event.location || "Location not set",
    ),
  );

  if (event.mode) {
    metadata.append(createMetadata("monitor", capitalize(event.mode)));
  }

  information.append(title, organizer, labels, metadata);

  content.append(createThumbnail(event), information);

  const actions = element("div", "flex shrink-0 flex-wrap items-center gap-2 xl:justify-end");

  const edit = element(
    "a",
    "inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50",
  );

  edit.href = `event-editor.html?id=${encodeURIComponent(event.id)}`;

  edit.append(icon("square-pen", "h-3.5 w-3.5"), element("span", "", "Edit"));

  actions.append(edit);

  if (event.status === "published") {
    actions.append(
      actionButton("View Event", "external-link", () => {
        window.open(eventUrl(event), "_blank", "noopener,noreferrer");
      }),
    );
  }

  if (event.status === "published" || event.status === "draft") {
    actions.append(actionButton("Archive", "archive", () => changeStatus(event, "archived")));
  }
  if (event.status === "archived") {
    actions.append(actionButton("Restore", "archive-restore", () => changeStatus(event, "draft")));
  }

  if (event.status === "draft") {
    const review = element(
      "a",
      "inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700",
    );

    review.href = `event-editor.html?id=${encodeURIComponent(event.id)}&step=7`;

    review.append(icon("circle-check", "h-3.5 w-3.5"), element("span", "", "Review"));

    actions.append(review);
  }

  actions.append(actionButton("Delete", "trash-2", () => removeEvent(event), true));

  row.append(content, actions);

  return row;
}

// ==========================================
// RENDER EVENTS
// ==========================================

function renderEvents() {
  if (state.loading) return;

  const list = $("eventList");

  list.replaceChildren();

  if (state.failed) {
    setVisible(list, false);
    setVisible($("emptyState"), false, "flex");

    $("resultCount").textContent = "Unable to load events";

    $("previousPage").disabled = true;
    $("nextPage").disabled = true;

    return;
  }

  const filtered = getFilteredEvents();

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  state.page = Math.max(1, Math.min(state.page, totalPages));

  const start = (state.page - 1) * PAGE_SIZE;

  const visible = filtered.slice(start, start + PAGE_SIZE);

  visible.forEach((event) => {
    list.append(createEventRow(event));
  });

  setVisible(list, visible.length > 0);

  setVisible($("emptyState"), filtered.length === 0, "flex");

  $("emptyDescription").textContent =
    state.events.length === 0
      ? "Create your first event or training opportunity."
      : "No events match your current search or filters.";

  $("resultCount").textContent = filtered.length
    ? `Showing ${start + 1}–${start + visible.length} of ${filtered.length} events`
    : "0 events";

  $("pageNumber").textContent = `${state.page} / ${totalPages}`;

  $("previousPage").disabled = state.page <= 1 || state.busy;

  $("nextPage").disabled = state.page >= totalPages || state.busy;

  renderIcons();
  if (visible.length && !state.busy) animateRows(list);
}

// ==========================================
// FIRESTORE LOADING
// ==========================================

function timestampValue(value) {
  if (value && typeof value.toMillis === "function") {
    return value.toMillis();
  }

  return 0;
}

async function loadEvents(preserveMessage = false) {
  if (state.loading) return;

  state.loading = true;
  state.failed = false;

  if (!preserveMessage) {
    clearMessage();
  }

  $("refreshButton").disabled = true;
  $("previousPage").disabled = true;
  $("nextPage").disabled = true;

  animateRefresh($("refreshButton"), true);
  setVisible($("listLoading"), true, "flex");
  setVisible($("eventList"), false);
  setVisible($("emptyState"), false, "flex");

  try {
    const snapshot = await getDocsFromServer(collection(db, "events"));

    state.events = snapshot.docs.map((item) => ({
      ...item.data(),
      id: item.id,
    }));

    state.events.sort((a, b) => {
      return timestampValue(b.updatedAt) - timestampValue(a.updatedAt);
    });

    renderStatistics();
  } catch (error) {
    console.error("Events loading failed:", error);

    state.failed = true;
    for (const id of [
      "totalCount",
      "upcomingCount",
      "draftCount",
      "completedCount",
      "archivedCount",
    ]) {
      animateCounter(id, null);
    }

    showMessage(
      "Unable to load events. Check your Firebase permissions and internet connection.",
      true,
    );
  } finally {
    animateRefresh($("refreshButton"), false);
    state.loading = false;

    $("refreshButton").disabled = state.busy;

    setVisible($("listLoading"), false, "flex");

    renderEvents();
  }
}

// ==========================================
// UPDATE EVENT STATUS
// ==========================================

async function changeStatus(event, status) {
  if (state.busy || state.loading) return;

  if (!["draft", "archived"].includes(status)) {
    return;
  }

  const message =
    status === "archived"
      ? "Archive this event? It will be hidden from the public website."
      : "Restore this event as a draft?";

  if (!confirm(message)) return;

  state.busy = true;
  $("refreshButton").disabled = true;

  clearMessage();
  renderEvents();

  try {
    await updateDoc(doc(db, "events", event.id), {
      status,
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    });

    showMessage(
      status === "archived" ? "Event archived successfully." : "Event restored as a draft.",
    );

    await loadEvents(true);
  } catch (error) {
    console.error(error);

    showMessage("Unable to update event status.", true);
  } finally {
    state.busy = false;

    $("refreshButton").disabled = false;

    renderEvents();
  }
}

// ==========================================
// DELETE EVENT
// ==========================================

async function removeEvent(event) {
  if (state.busy || state.loading) return;

  const confirmed = confirm(
    `Permanently delete "${event.title || "this event"}"?\n\n` + "This action cannot be undone.",
  );

  if (!confirmed) return;

  state.busy = true;

  $("refreshButton").disabled = true;

  clearMessage();
  renderEvents();

  try {
    await deleteDoc(doc(db, "events", event.id));

    showMessage("Event deleted successfully.");

    await loadEvents(true);
  } catch (error) {
    console.error(error);

    showMessage("Unable to delete event.", true);
  } finally {
    state.busy = false;

    $("refreshButton").disabled = false;

    renderEvents();
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function bindEvents() {
  $("clearFilters").addEventListener("click", () => {
    state.search = "";
    state.category = state.status = "all";
    state.page = 1;
    $("searchInput").value = "";
    $("categoryFilter").value = $("statusFilter").value = "all";
    renderEvents();
  });
  $("searchInput").addEventListener("input", (event) => {
    state.search = event.target.value;
    state.page = 1;

    renderEvents();
  });

  $("categoryFilter").addEventListener("change", (event) => {
    state.category = event.target.value;
    state.page = 1;

    renderEvents();
  });

  $("statusFilter").addEventListener("change", (event) => {
    state.status = event.target.value;
    state.page = 1;

    renderEvents();
  });

  $("previousPage").addEventListener("click", () => {
    if (state.page > 1) {
      state.page--;

      renderEvents();

      $("eventList").scrollTop = 0;
    }
  });

  $("nextPage").addEventListener("click", () => {
    state.page++;

    renderEvents();

    $("eventList").scrollTop = 0;
  });

  $("refreshButton").addEventListener("click", () => {
    if (!state.busy) {
      loadEvents();
    }
  });

  window.addEventListener("beforeunload", (event) => {
    if (state.busy) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

// ==========================================
// INITIALIZATION
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;

  initializeLayout(user, admin);

  bindEvents();
  requestAnimationFrame(() => animateDashboard());

  await loadEvents();

  renderIcons();
});
