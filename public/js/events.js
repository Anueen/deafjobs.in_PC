import {
  loadPublishedEvents,
  EVENT_CATEGORIES,
  CATEGORY_ICONS,
  formatEventDates,
  watchEventSchedule,
  getEventStatus,
  registrationClosed,
  eventUrl,
} from "./events-api.js";

const $ = (id) => document.getElementById(id);

const PAGE_SIZE = 9;

const state = {
  events: [],
  search: "",
  category: "all",
  mode: "all",
  status: "active",
  visible: PAGE_SIZE,
  loading: false,
};

const categoryStyles = {
  "Job Fair": "bg-blue-50 text-blue-700",
  "Skill Training": "bg-emerald-50 text-emerald-700",
  Workshop: "bg-violet-50 text-violet-700",
  Webinar: "bg-cyan-50 text-cyan-700",
  "Community Event": "bg-rose-50 text-rose-700",
  "Government Programme": "bg-amber-50 text-amber-700",
};

const statusStyles = {
  upcoming: "bg-emerald-100 text-emerald-800",
  ongoing: "bg-blue-100 text-blue-800",
  completed: "bg-slate-200 text-slate-700",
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

function refreshIcons() {
  window.lucide?.createIcons();
}

function visible(id, show) {
  $(id).classList.toggle("hidden", !show);
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function metadata(symbol, text) {
  const node = element("div", "flex items-start gap-2 text-sm text-slate-600");

  node.append(
    icon(symbol, "mt-0.5 h-4 w-4 shrink-0 text-slate-400"),
    element("span", "break-words", text),
  );

  return node;
}

// ==========================================
// CATEGORY FILTERS
// ==========================================

function renderCategories() {
  const container = $("categoryFilters");

  container.replaceChildren();

  const categories = ["all", ...EVENT_CATEGORIES];

  categories.forEach((category) => {
    const active = state.category === category;

    const button = element(
      "button",
      `inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
        active
          ? "border-blue-600 bg-blue-600 text-white"
          : "border-slate-200 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700"
      }`,
    );

    button.type = "button";

    button.setAttribute("aria-pressed", String(active));

    button.append(
      icon(category === "all" ? "layout-grid" : CATEGORY_ICONS[category]),

      element("span", "", category === "all" ? "All events" : category),
    );

    button.addEventListener("click", () => {
      state.category = category;
      state.visible = PAGE_SIZE;

      renderCategories();
      renderEvents();

      container.querySelector('[aria-pressed="true"]')?.focus();
    });

    container.append(button);
  });

  refreshIcons();
}

// ==========================================
// EVENT COVER
// ==========================================

function createCover(event) {
  const cover = element(
    "div",
    `relative flex aspect-video items-center justify-center overflow-hidden ${
      categoryStyles[event.category] || "bg-slate-100 text-slate-600"
    }`,
  );

  const decoration = element(
    "div",
    "absolute -top-10 -right-10 h-36 w-36 rounded-full border-24 border-current opacity-5",
  );

  const illustration = element(
    "div",
    "flex h-24 w-24 items-center justify-center rounded-3xl bg-white/80 shadow-sm",
  );

  illustration.append(icon(CATEGORY_ICONS[event.category] || "calendar-days", "h-12 w-12"));

  cover.append(decoration, illustration);

  if (event.image) {
    const image = element("img", "absolute inset-0 h-full w-full object-cover");

    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";

    image.addEventListener("error", () => image.remove());

    image.src = event.image;

    cover.append(image);
  }

  const status = getEventStatus(event);

  cover.append(
    element(
      "span",
      `absolute top-3 right-3 rounded-lg px-3 py-1.5 text-xs font-bold ${statusStyles[status]}`,
      capitalize(status),
    ),
  );

  return cover;
}

// ==========================================
// ACCESSIBILITY LABELS
// ==========================================

function createAccessibility(event) {
  const container = element("div", "flex flex-wrap gap-1.5");

  const features = [
    [event.islSupport, "hand", "ISL support"],
    [event.liveCaptions, "captions", "Captions"],
    [event.textSupport, "message-square-text", "Text support"],
  ];

  features.forEach(([enabled, symbol, label]) => {
    if (!enabled) return;

    const badge = element(
      "span",
      "inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1.5 text-[11px] font-semibold text-emerald-700",
    );

    badge.append(icon(symbol, "h-3.5 w-3.5"), element("span", "", label));

    container.append(badge);
  });

  if (!container.children.length) {
    container.append(
      element("span", "text-xs text-slate-500", "Accessibility services not confirmed"),
    );
  }

  return container;
}

// ==========================================
// EVENT CARD
// ==========================================

function createEventCard(event) {
  const card = element(
    "article",
    "flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-300 hover:shadow-md",
  );

  const coverLink = element("a", "block");

  coverLink.href = eventUrl(event);

  coverLink.setAttribute("aria-label", `View ${event.title}`);

  coverLink.append(createCover(event));

  const body = element("div", "flex flex-1 flex-col gap-3 p-5");

  const category = element(
    "span",
    `self-start rounded-lg px-3 py-1.5 text-xs font-bold ${
      categoryStyles[event.category] || "bg-slate-100 text-slate-600"
    }`,
    event.category,
  );

  const title = element("h3", "text-lg font-extrabold leading-snug");

  const link = element("a", "hover:text-blue-700", event.title);

  link.href = eventUrl(event);

  title.append(link);

  const organizer = element("p", "text-xs font-medium text-slate-500", `By ${event.organizer}`);

  const description = element(
    "p",
    "line-clamp-3 text-sm leading-relaxed text-slate-600",
    event.description,
  );

  const details = element("div", "space-y-2 rounded-xl bg-slate-50 p-3");

  details.append(
    metadata("calendar-days", formatEventDates(event)),

    metadata(
      event.mode === "online" ? "monitor" : "map-pin",
      event.mode === "online" ? "Online" : event.location || capitalize(event.mode),
    ),

    metadata("wallet", event.fee || "Fee not specified"),
  );

  const footer = element(
    "div",
    "mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4",
  );

  const read = element(
    "a",
    "inline-flex min-h-10 items-center gap-2 text-sm font-bold text-blue-700 hover:underline",
    "View details",
  );

  read.href = eventUrl(event);

  read.append(icon("arrow-right"));

  footer.append(read);

  if (registrationClosed(event)) {
    footer.append(element("span", "text-xs font-semibold text-slate-500", "Registration closed"));
  }

  body.append(category, title, organizer, description, details, createAccessibility(event), footer);

  card.append(coverLink, body);

  return card;
}

// ==========================================
// FILTER EVENTS
// ==========================================

function filteredEvents() {
  const words = state.search.toLowerCase().trim().split(/\s+/);

  return state.events
    .filter((event) => {
      const text = [
        event.title,
        event.organizer,
        event.category,
        event.location,
        event.description,
        event.eligibility,
      ]
        .join(" ")
        .toLowerCase();

      const searchMatches = words.every((word) => text.includes(word));

      const categoryMatches = state.category === "all" || event.category === state.category;

      const modeMatches = state.mode === "all" || event.mode === state.mode;

      const status = getEventStatus(event);

      const statusMatches =
        state.status === "all" ||
        (state.status === "active" ? status !== "completed" : status === state.status);

      return searchMatches && categoryMatches && modeMatches && statusMatches;
    })
    .sort((a, b) => {
      const aCompleted = getEventStatus(a) === "completed";

      const bCompleted = getEventStatus(b) === "completed";

      if (aCompleted !== bCompleted) {
        return Number(aCompleted) - Number(bCompleted);
      }

      return aCompleted
        ? b.startDate.localeCompare(a.startDate)
        : a.startDate.localeCompare(b.startDate);
    });
}

// ==========================================
// RENDER EVENTS
// ==========================================

function renderEvents() {
  const events = filteredEvents();

  const grid = $("eventGrid");

  grid.replaceChildren();

  const headings = {
    active: "Upcoming & ongoing events",
    upcoming: "Upcoming events",
    ongoing: "Ongoing events",
    completed: "Completed events",
    all: "All events",
  };

  $("eventsHeading").textContent = state.search.trim()
    ? "Search results"
    : state.category !== "all"
      ? state.category
      : headings[state.status];

  $("eventCount").textContent = `${events.length} event${events.length === 1 ? "" : "s"} found`;

  events.slice(0, state.visible).forEach((event) => {
    grid.append(createEventCard(event));
  });

  visible("eventsEmpty", events.length === 0);

  visible("loadMore", events.length > state.visible);

  refreshIcons();
}

// ==========================================
// FIREBASE LOADING
// ==========================================

let stopWatching;

async function loadEvents() {
  if (state.loading) return;

  state.loading = true;

  visible("eventsLoading", true);
  visible("eventsError", false);
  visible("eventsSection", false);

  try {
    state.events = await loadPublishedEvents();
    stopWatching?.();
    stopWatching = watchEventSchedule(state.events, renderEvents);

    state.visible = PAGE_SIZE;

    visible("eventsSection", true);

    renderEvents();
  } catch (error) {
    console.error("Events loading failed:", error);

    visible("eventsError", true);
  } finally {
    state.loading = false;

    visible("eventsLoading", false);

    refreshIcons();
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function initialize() {
  $("eventSearch").addEventListener("input", (event) => {
    state.search = event.target.value;
    state.visible = PAGE_SIZE;

    renderEvents();
  });

  $("modeFilter").addEventListener("change", (event) => {
    state.mode = event.target.value;
    state.visible = PAGE_SIZE;

    renderEvents();
  });

  $("statusFilter").addEventListener("change", (event) => {
    state.status = event.target.value;
    state.visible = PAGE_SIZE;

    renderEvents();
  });

  $("clearFilters").addEventListener("click", () => {
    state.search = "";
    state.category = "all";
    state.mode = "all";
    state.status = "active";
    state.visible = PAGE_SIZE;

    $("eventSearch").value = "";
    $("modeFilter").value = "all";
    $("statusFilter").value = "active";

    renderCategories();
    renderEvents();

    $("eventSearch").focus();
  });

  $("loadMore").addEventListener("click", () => {
    const previousCount = $("eventGrid").children.length;

    state.visible += PAGE_SIZE;

    renderEvents();

    $("eventGrid").children[previousCount]?.querySelector("a")?.focus();
  });

  $("retryEvents").addEventListener("click", loadEvents);

  renderCategories();

  loadEvents();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize, { once: true });
} else {
  initialize();
}

window.addEventListener("load", refreshIcons);
