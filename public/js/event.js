import {
  loadEventById,
  loadEventBySlug,
  validEventSlug,
  eventUrl,
  CATEGORY_ICONS,
  formatDate,
  formatEventDates,
  formatTime,
  watchEventSchedule,
  getEventStatus,
  registrationClosed,
} from "./events-api.js";

const $ = (id) => document.getElementById(id);

let currentEvent = null;

// ==========================================
// DOM HELPERS
// ==========================================

function element(tag, classes = "", text = "") {
  const node = document.createElement(tag);

  node.className = classes;
  node.textContent = text;

  return node;
}

function icon(name, classes = "h-5 w-5") {
  const node = element("i", classes);

  node.dataset.lucide = name;
  node.setAttribute("aria-hidden", "true");

  return node;
}

function refreshIcons() {
  window.lucide?.createIcons();
}

function setMeta(selector, value) {
  document.querySelector(selector)?.setAttribute("content", value);
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// ==========================================
// SEO
// ==========================================

function updateSEO(event) {
  const title =
    event.seoTitle?.trim() ||
    `${event.title} | DeafJobs.in`;

  const description = (
    event.seoDescription?.trim() ||
    event.description
  ).replace(/\s+/g, " ").trim().slice(0, 160);
  const canonical = new URL(
    eventUrl(event),
    "https://deafjobs.in/",
  ).href;

  document.title = title;

  $("eventCanonical").href = canonical;

  setMeta('meta[name="description"]', description);
  setMeta('meta[property="og:title"]', title);
  setMeta('meta[property="og:description"]', description);
  setMeta('meta[property="og:url"]', canonical);

  setMeta('meta[property="og:image"]', event.image || "https://deafjobs.in/img/logo.png");

  // AUTOMATIC EVENT SEO
  document.getElementById("eventSchema")?.remove();

  const validVenue =
    Boolean(event.venueName) &&
    Boolean(event.streetAddress) &&
    Boolean(event.venueCity) &&
    Boolean(event.venueState) &&
    event.venueCountry === "IN";

  if (
    event.status !== "published" ||
    !event.sourceVerified ||
    getEventStatus(event) === "completed" ||
    event.mode !== "offline" ||
    !validVenue
  ) {
    return;
  }

  const startDate = formatTime(event.startTime)
    ? `${event.startDate}T${event.startTime}:00+05:30`
    : event.startDate;

  const endDate = formatTime(event.endTime)
    ? `${event.endDate}T${event.endTime}:00+05:30`
    : event.endDate;

  const schema = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: event.description,
    url: canonical,
    startDate,
    endDate,

    eventAttendanceMode:
      "https://schema.org/OfflineEventAttendanceMode",

    location: {
      "@type": "Place",
      name: event.venueName,
      address: {
        "@type": "PostalAddress",
        streetAddress: event.streetAddress,
        addressLocality: event.venueCity,
        addressRegion: event.venueState,
        addressCountry: event.venueCountry,

        ...(/^[1-9]\d{5}$/.test(event.venuePostalCode)
          ? { postalCode: event.venuePostalCode }
          : {}),
      },
    },

    organizer: {
      "@type": "Organization",
      name: event.organizer,
    },

    ...(event.image ? { image: [event.image] } : {}),
  };

  const script = document.createElement("script");
  script.id = "eventSchema";
  script.type = "application/ld+json";
  script.textContent = JSON.stringify(schema);

  document.head.append(script);
}
// ==========================================
// EVENT COVER
// ==========================================

function renderCover(event) {
  const cover = $("eventCover");

  cover.replaceChildren();

  const illustration = element(
    "div",
    "flex h-28 w-28 items-center justify-center rounded-3xl bg-white shadow-sm sm:h-36 sm:w-36",
  );

  illustration.append(
    icon(CATEGORY_ICONS[event.category] || "calendar-days", "h-14 w-14 sm:h-20 sm:w-20"),
  );

  cover.append(illustration);

  if (!event.image) return;

  const image = element("img", "absolute inset-0 h-full w-full object-contain");

  image.alt = `${event.title} cover`;
  image.decoding = "async";

  image.addEventListener("error", () => image.remove());

  image.src = event.image;

  cover.append(image);
}

// ==========================================
// EVENT STATUS
// ==========================================

function renderStatus(event) {
  const status = getEventStatus(event);

  const styles = {
    upcoming: "bg-emerald-100 text-emerald-800",
    ongoing: "bg-blue-100 text-blue-800",
    completed: "bg-slate-100 text-slate-600",
  };

  $("eventStatus").className = `rounded-lg px-3 py-1.5 text-xs font-bold ${styles[status]}`;

  $("eventStatus").textContent = capitalize(status);
}

// ==========================================
// EVENT FACTS
// ==========================================

function fact(symbol, label, value) {
  const container = element("div", "flex items-start gap-3 rounded-xl border border-slate-200 p-4");

  const symbolBox = element("div", "rounded-lg bg-blue-50 p-2.5 text-blue-600");

  symbolBox.append(icon(symbol));

  const text = element("div", "min-w-0");

  text.append(
    element("p", "text-xs text-slate-500", label),

    element("p", "mt-1 break-words text-sm font-bold", value),
  );

  container.append(symbolBox, text);

  return container;
}

function renderFacts(event) {
  const container = $("eventFacts");

  container.replaceChildren();

  const start = formatTime(event.startTime);
  const end = formatTime(event.endTime);

  let time = "Time not specified";

  if (start && end) {
    time = `${start} – ${end} IST`;
  } else if (start) {
    time = `Starts ${start} IST`;
  } else if (end) {
    time = `Ends ${end} IST`;
  }

  const modes = {
    online: "Online",
    offline: "In person",
    hybrid: "Hybrid",
  };

  container.append(
    fact("calendar-days", "Event date", formatEventDates(event)),

    fact("clock", "Event time", time),

    fact("monitor", "Event mode", modes[event.mode] || event.mode),

    fact(
      "map-pin",
      "Location",
      event.mode === "online"
        ? event.location || "Online"
        : [
          event.venueName,
          event.streetAddress,
          event.venueCity,
          event.venueState,
          event.venuePostalCode,
          event.venueCountry === "IN" ? "India" : "",
        ].filter(Boolean).join(", ") ||
        event.location ||
        "Contact organizer",),

    fact("wallet", "Registration fee", event.fee || "Not specified"),
  );
}

// ==========================================
// ACCESSIBILITY
// ==========================================

function accessibilityItem(enabled, label) {
  const row = element(
    "div",
    "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3",
  );

  const title = element("div", "flex items-center gap-2 text-sm font-semibold");

  title.append(
    icon(
      enabled ? "circle-check" : "circle-help",
      `h-5 w-5 shrink-0 ${enabled ? "text-emerald-600" : "text-slate-400"}`,
    ),

    element("span", "", label),
  );

  const status = element(
    "span",
    `rounded-md px-2 py-1 text-xs font-semibold ${enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
    }`,
    enabled ? "Confirmed" : "Not confirmed",
  );

  row.append(title, status);

  return row;
}

function renderAccessibility(event) {
  $("accessibilityList").replaceChildren(
    accessibilityItem(event.islSupport, "Indian Sign Language support"),

    accessibilityItem(event.liveCaptions, "Live captions"),

    accessibilityItem(event.textSupport, "Text communication"),
  );

  const notes = $("accessibilityNotes");

  notes.textContent = event.accessibilityNotes;

  notes.classList.toggle("hidden", !event.accessibilityNotes);
}

// ==========================================
// REGISTRATION
// ==========================================

function renderRegistration(event) {
  $("registrationDeadline").textContent = event.registrationDeadline
    ? formatDate(event.registrationDeadline)
    : "Contact organizer";

  $("registrationFee").textContent = event.fee || "Not specified";

  $("officialSource").href = event.sourceUrl;

  const closed = registrationClosed(event);

  const link = $("registrationLink");

  const closedMessage = $("registrationClosed");

  link.classList.add("hidden");
  link.classList.remove("flex");
  link.removeAttribute("href");

  closedMessage.classList.toggle("hidden", !closed);

  if (closed) {
    $("registrationNote").textContent =
      "This event has ended or its registration deadline has passed.";

    return;
  }

  if (event.registrationUrl) {
    link.href = event.registrationUrl;

    link.classList.remove("hidden");
    link.classList.add("flex");

    $("registrationNote").textContent =
      "Registration takes place on the organizer's official website.";
  } else {
    $("registrationNote").textContent =
      "A separate registration link is not available. Visit the official source for participation instructions.";
  }
}

// ==========================================
// SHARE EVENT
// ==========================================

async function shareEvent() {
  if (!currentEvent) return;

  const url = new URL(
    eventUrl(currentEvent),
    "https://deafjobs.in/",
  ).href;

  $("shareStatus").textContent = "";

  try {
    if (typeof navigator.share === "function") {
      await navigator.share({
        title: currentEvent.title,
        text: currentEvent.description.slice(0, 160),
        url,
      });

      return;
    }

    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);

      $("shareStatus").textContent = "Event link copied!";

      return;
    }

    $("shareStatus").textContent = `Copy this link: ${url}`;
  } catch (error) {
    if (error.name === "AbortError") return;

    $("shareStatus").textContent = `Copy this link: ${url}`;
  }
}

// ==========================================
// ERROR STATE
// ==========================================

function showError(title, message) {
  $("eventLoading").classList.add("hidden");

  $("eventLayout").classList.add("hidden");
  $("eventLayout").classList.remove("grid");

  $("errorTitle").textContent = title;
  $("errorMessage").textContent = message;

  $("eventError").classList.remove("hidden");

  document.title = `${title} | DeafJobs.in`;

  setMeta('meta[name="robots"]', "noindex, follow");

  document.getElementById("eventSchema")?.remove();

  refreshIcons();
}

// ==========================================
// RENDER EVENT
// ==========================================

function renderEvent(event) {
  currentEvent = event;

  $("breadcrumbCategory").textContent = event.category;

  $("eventCategory").textContent = event.category;

  $("eventTitle").textContent = event.title;

  $("eventOrganizer").textContent = `Organized by ${event.organizer}`;

  $("eventDescription").textContent = event.description;

  $("eventEligibility").textContent =
    event.eligibility || "Eligibility has not been specified. Please contact the organizer.";

  $("certificateInfo").replaceChildren(
    icon("award", `h-5 w-5 shrink-0 ${event.certificate ? "text-emerald-600" : "text-slate-400"}`),

    element(
      "span",
      "leading-relaxed",
      event.certificate
        ? "Certificate availability confirmed by the organizer."
        : "Certificate availability has not been confirmed.",
    ),
  );

  updateSEO(event);

  renderCover(event);
  renderStatus(event);
  renderFacts(event);
  renderAccessibility(event);
  renderRegistration(event);

  $("eventLoading").classList.add("hidden");

  $("eventError").classList.add("hidden");

  $("eventLayout").classList.remove("hidden");
  $("eventLayout").classList.add("grid");

  refreshIcons();
}

// ==========================================
// LOAD EVENT
// ==========================================

async function initialize() {
  $("shareEvent").addEventListener("click", shareEvent);

  const params = new URLSearchParams(location.search);

  const pathMatch = location.pathname.match(
    /^\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/,
  );

  const slug = pathMatch?.[1] || "";
  const id = params.get("id");

  if (
    pathMatch
      ? !validEventSlug(slug)
      : !id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)
  ) {
    showError("Event not found", "Please select an event from our Events & Training page.");

    return;
  }

  try {
    const event = pathMatch
      ? await loadEventBySlug(slug)
      : await loadEventById(id);
    if (!event) {
      showError("Event unavailable", "This event is unavailable, unpublished or has been removed.");

      return;
    }

    watchEventSchedule([event], () => {
      renderStatus(event);
      renderRegistration(event);
      updateSEO(event);
    });
    renderEvent(event);
  } catch (error) {
    console.error("Event loading failed:", error);

    showError("Unable to load event", "Please check your internet connection and try again.");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize, { once: true });
} else {
  initialize();
}

window.addEventListener("load", refreshIcons);
