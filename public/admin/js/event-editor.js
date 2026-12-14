import { db } from "../../js/firebase-config.js";
import { openMediaPicker } from "./media-picker.js";
import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";
import { animateDashboard } from "./dashboard-animation.js";

import { compressImage, formatBytes } from "./media.js";

import { uploadImage } from "./cloudinary.js";

import {
  collection,
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const categories = [
  "Job Fair",
  "Skill Training",
  "Workshop",
  "Webinar",
  "Community Event",
  "Government Programme",
];

const steps = [
  {
    title: "Basic information",
    icon: "file-text",
    description: "Enter the event title, organizer and category.",
  },
  {
    title: "Date & time",
    icon: "calendar-clock",
    description: "Set the event schedule and registration deadline. All times are in IST.",
  },
  {
    title: "Location & mode",
    icon: "map-pin",
    description: "Tell candidates where and how the event will take place.",
  },
  {
    title: "Accessibility",
    icon: "accessibility",
    description: "Select accessibility services confirmed by the organizer.",
  },
  {
    title: "Event details",
    icon: "notebook-pen",
    description: "Provide useful information about the event and participation requirements.",
  },
  {
    title: "Registration",
    icon: "link",
    description: "Add official registration links and verify the source.",
  },
  {
    title: "Event image",
    icon: "image",
    description: "Upload an optional event cover image. Images are automatically compressed.",
  },
  {
    title: "Review & publish",
    icon: "circle-check",
    description: "Review the complete event before publishing it.",
  },
];

const initialData = {
  title: "",
  organizer: "",
  category: "Job Fair",

  startDate: "",
  endDate: "",
  startTime: "",
  endTime: "",
  registrationDeadline: "",

  mode: "offline",
  location: "",
  venueName: "",
  streetAddress: "",
  venueCity: "",
  venueState: "",
  venuePostalCode: "",
  venueCountry: "",

  islSupport: false,
  liveCaptions: false,
  textSupport: false,
  accessibilityNotes: "",
  description: "",
  eligibility: "",
  fee: "",
  certificate: false,

  seoTitle: "",
  seoDescription: "",

  registrationUrl: "",
  sourceUrl: "",
  sourceVerified: false,

  image: "",
  imagePublicId: "",
  imageBytes: 0,
};

const data = { ...initialData };

const params = new URLSearchParams(location.search);

let eventId = params.get("id") || "";
let savedEventSlug = "";
let currentStep = 0;
let currentUser = null;
let originalStatus = "draft";

let busy = false;
let processing = false;
let dirty = false;
let ready = false;

let pendingImage = null;
let previewUrl = "";

const completedSteps = new Set();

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

function showMessage(text, error = false) {
  const node = $("editorMessage");

  node.className = `
    max-h-24 shrink-0 overflow-y-auto border-t p-3 text-sm
    ${
      error
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-700"
    }
  `;

  node.textContent = text;
}

function clearMessage() {
  $("editorMessage").classList.add("hidden");
}

function markDirty() {
  dirty = true;

  completedSteps.delete(currentStep);

  $("saveIndicatorText").textContent = "Unsaved changes";

  renderNavigation();
}

function setBusy(value) {
  busy = value;

  updateButtons();

  $("stepFields")
    .querySelectorAll("input, textarea, select, button")
    .forEach((node) => {
      node.disabled = value || processing;
    });

  renderNavigation();
}

function updateButtons() {
  const locked = busy || processing || !ready;

  $("backStep").disabled = locked || currentStep === 0;

  $("nextStep").disabled = locked;
  $("saveDraft").disabled = locked;
  $("publishEvent").disabled = locked;

  const review = currentStep === steps.length - 1;

  $("nextStep").classList.toggle("hidden", review);

  $("publishEvent").classList.toggle("hidden", !review);
  $("publishEvent").classList.toggle("inline-flex", review);

  $("publishLabel").textContent = originalStatus === "published" ? "Update event" : "Publish event";
}

function renderStatus() {
  const styles = {
    draft: "bg-amber-100 text-amber-700",
    published: "bg-emerald-100 text-emerald-700",
    archived: "bg-slate-100 text-slate-600",
  };

  const status = $("editorStatus");

  status.className = `
    rounded-md px-2 py-1 text-[11px] font-bold
    ${styles[originalStatus] || styles.draft}
  `;

  status.textContent = originalStatus.charAt(0).toUpperCase() + originalStatus.slice(1);
}

// ==========================================
// DATE & URL HELPERS
// ==========================================

function validEventSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

function generateEventSlug(title) {
  const slug = String(title || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");

  return slug.length >= 3 ? slug : "event";
}

function editorialSnapshot(event) {
  const snapshot = {};

  const excludedFields = ["imagePublicId", "imageBytes"];

  Object.keys(initialData).forEach((key) => {
    if (excludedFields.includes(key)) {
      return;
    }

    const value = event[key];

    if (typeof initialData[key] === "boolean") {
      snapshot[key] = value === true;
    } else if (typeof initialData[key] === "number") {
      snapshot[key] = Number(value) || 0;
    } else {
      snapshot[key] = String(value || "").trim();
    }
  });

  return JSON.stringify(snapshot);
}

async function saveEventWithSlug(payload) {
  const reference = eventId ? doc(db, "events", eventId) : doc(collection(db, "events"));

  savedEventSlug = await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference);

    if (eventId && !existing.exists()) {
      throw new Error("Event not found.");
    }

    if (!eventId && existing.exists()) {
      throw new Error("Event ID already exists. Please retry.");
    }

    const previousSlug = existing.exists() ? existing.data().slug : undefined;

    let slug = "";

    if (previousSlug !== undefined) {
      if (!validEventSlug(previousSlug)) {
        throw new Error("Existing event slug is invalid.");
      }

      slug = previousSlug;

      const reservation = await transaction.get(doc(db, "event_slugs", slug));

      if (!reservation.exists() || reservation.data().eventId !== reference.id) {
        throw new Error("Event slug reservation is invalid.");
      }
    } else {
      const base = generateEventSlug(payload.title);

      for (let index = 1; index <= 20; index++) {
        const candidate = index === 1 ? base : `${base}-${index}`;

        const slugReference = doc(db, "event_slugs", candidate);

        const reservation = await transaction.get(slugReference);

        if (!reservation.exists()) {
          slug = candidate;

          transaction.set(slugReference, {
            eventId: reference.id,
            createdAt: serverTimestamp(),
          });

          break;
        }
      }
    }

    if (!slug) {
      throw new Error("Unable to reserve a unique event URL.");
    }

    const previousEvent = existing.exists() ? existing.data() : null;

    const eventPayload = {
      ...payload,
      slug,
    };

    const contentChanged =
      !previousEvent || editorialSnapshot(previousEvent) !== editorialSnapshot(eventPayload);

    if (contentChanged) {
      eventPayload.contentUpdatedAt = serverTimestamp();
    }

    const firstPublication =
      eventPayload.status === "published" &&
      !previousEvent?.publishedAt &&
      previousEvent?.status !== "published";

    if (firstPublication) {
      eventPayload.publishedAt = serverTimestamp();
      eventPayload.contentUpdatedAt = serverTimestamp();
    }

    if (existing.exists()) {
      transaction.update(reference, eventPayload);
    } else {
      transaction.set(reference, eventPayload);
    }

    return slug;
  });

  eventId = reference.id;
}

function todayIndia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function eventDateTimeIndia(date, time) {
  if (!validDate(date) || !validTime(time)) {
    return null;
  }

  const timestamp = Date.parse(`${date}T${time}:00+05:30`);

  return Number.isFinite(timestamp) ? timestamp : null;
}

function validHttps(value) {
  try {
    const url = new URL(value);

    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function safeImage(value) {
  if (!value) return "";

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
// FIELD BUILDERS
// ==========================================

const inputClass =
  "min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50";

function createField(key, label, options = {}) {
  const wrapper = element("div", options.full ? "sm:col-span-2" : "");

  const fieldLabel = element(
    "label",
    "mb-1.5 block text-sm font-semibold",
    label + (options.required ? " *" : ""),
  );

  fieldLabel.htmlFor = `field-${key}`;

  let input;

  if (options.type === "textarea") {
    input = element("textarea", `${inputClass} resize-y`);

    input.rows = options.rows || 5;
  } else if (options.type === "select") {
    input = element("select", inputClass);

    options.items.forEach((item) => {
      const value = typeof item === "string" ? item : item.value;

      const text = typeof item === "string" ? item : item.label;

      const option = element("option", "", text);

      option.value = value;

      input.append(option);
    });
  } else {
    input = element("input", inputClass);

    input.type = options.type || "text";
  }

  input.id = `field-${key}`;
  input.name = key;
  input.value = data[key] || "";

  if (options.placeholder) {
    input.placeholder = options.placeholder;
  }

  if (options.maxLength) {
    input.maxLength = options.maxLength;
  }

  if (options.required) {
    input.required = true;
  }

  if (options.min) {
    input.min = options.min;
  }

  input.addEventListener("input", () => {
    const previousValue = data[key];

    data[key] = input.value;

    if (key === "title") {
      updateEventUrlPreview();
    }

    if (["sourceUrl", "registrationUrl"].includes(key) && previousValue !== input.value) {
      data.sourceVerified = false;

      const verification = $("checkbox-sourceVerified");

      if (verification) {
        verification.checked = false;
      }

      completedSteps.delete(5);
    }

    markDirty();
  });
  wrapper.append(fieldLabel, input);

  if (options.help) {
    wrapper.append(element("p", "mt-1.5 text-xs leading-relaxed text-slate-500", options.help));
  }

  return wrapper;
}

function createCheckbox(key, label, description = "") {
  const wrapper = element(
    "label",
    "flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-blue-300",
  );

  const checkbox = element("input", "mt-0.5 h-5 w-5 shrink-0 accent-blue-600");
  checkbox.type = "checkbox";
  checkbox.id = `checkbox-${key}`;
  checkbox.name = key;
  checkbox.checked = data[key] === true;
  checkbox.addEventListener("change", () => {
    data[key] = checkbox.checked;

    markDirty();
  });

  const information = element("div", "min-w-0");

  information.append(element("p", "text-sm font-bold", label));

  if (description) {
    information.append(element("p", "mt-1 text-xs leading-relaxed text-slate-500", description));
  }

  wrapper.append(checkbox, information);

  return wrapper;
}

function notice(text) {
  const node = element(
    "div",
    "flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm leading-relaxed text-blue-800 sm:col-span-2",
  );

  node.append(icon("info", "mt-0.5 h-5 w-5 shrink-0"), element("p", "", text));

  return node;
}

// ==========================================
// STEP 1 — BASIC INFORMATION
// ==========================================
function updateEventUrlPreview() {
  const input = $("eventUrlPreview");

  if (!input) return;

  const slug = savedEventSlug || generateEventSlug(data.title);

  input.value = `https://deafjobs.in/events/${slug}`;
}

function createEventUrlPreview() {
  const wrapper = element("div", "sm:col-span-2");

  const label = element("label", "mb-1.5 block text-sm font-semibold", "Permanent event URL");

  label.htmlFor = "eventUrlPreview";

  const row = element("div", "flex items-center gap-2");

  const input = element("input", `${inputClass} min-w-0 flex-1 bg-slate-50 text-slate-600`);

  input.id = "eventUrlPreview";
  input.type = "text";
  input.readOnly = true;

  const copy = element(
    "button",
    "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-semibold hover:bg-slate-100",
  );

  copy.type = "button";

  copy.append(icon("copy", "h-4 w-4"), element("span", "", "Copy"));

  copy.classList.toggle("hidden", !savedEventSlug);

  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(input.value);
      showMessage("Event URL copied successfully.");
    } catch {
      input.focus();
      input.select();
      showMessage("Press Ctrl+C to copy the event URL.");
    }
  });

  const help = element(
    "p",
    "mt-1.5 text-xs leading-relaxed text-slate-500",
    savedEventSlug
      ? "This permanent URL is locked."
      : "Suggested URL. It becomes permanent after the first successful save.",
  );

  row.append(input, copy);

  wrapper.append(label, row, help);

  input.value = `https://deafjobs.in/events/${savedEventSlug || generateEventSlug(data.title)}`;

  return wrapper;
}

function renderBasic() {
  $("stepFields").append(
    createField("title", "Event title", {
      required: true,
      full: true,
      maxLength: 150,
      placeholder: "e.g. Accessible Career Development Workshop",
    }),

    createEventUrlPreview(),

    createField("organizer", "Organizer", {
      required: true,
      maxLength: 150,
      placeholder: "Organization or institution name",
    }),

    createField("category", "Event category", {
      type: "select",
      required: true,
      items: categories,
    }),
  );
}

// ==========================================
// STEP 2 — DATE & TIME
// ==========================================

function renderDates() {
  $("stepFields").append(
    createField("startDate", "Start date", {
      type: "date",
      required: true,
    }),

    createField("endDate", "End date", {
      type: "date",
      help: "Leave empty for a single-day event.",
    }),

    createField("startTime", "Start time (IST)", {
      type: "time",
    }),

    createField("endTime", "End time (IST)", {
      type: "time",
      help: "Optional. Enter a start time first. For overnight events, select the correct end date.",
    }),

    createField("registrationDeadline", "Registration deadline", {
      type: "date",
      full: true,
      help: "Leave empty if the organizer has not specified a deadline.",
    }),

    notice("All event dates and times use Indian Standard Time (Asia/Kolkata)."),
  );
}

// ==========================================
// STEP 3 — LOCATION & MODE
// ==========================================

function renderLocation() {
  $("stepFields").append(
    createField("mode", "Event mode", {
      type: "select",
      required: true,
      full: true,
      items: [
        { value: "offline", label: "Offline / In person" },
        { value: "online", label: "Online" },
        { value: "hybrid", label: "Hybrid" },
      ],
    }),

    createField("location", "Venue / Location", {
      full: true,
      type: "textarea",
      rows: 3,
      maxLength: 500,
      placeholder: "Venue, city, state or online platform",
      help: "A physical location is required for offline and hybrid events.",
    }),

    createField("venueName", "Venue name", {
      full: true,
      maxLength: 150,
    }),

    createField("streetAddress", "Street address", {
      full: true,
      maxLength: 250,
    }),

    createField("venueCity", "City", {
      maxLength: 100,
    }),

    createField("venueState", "State", {
      maxLength: 100,
    }),

    createField("venuePostalCode", "PIN code", {
      maxLength: 6,
    }),

    createField("venueCountry", "Country", {
      type: "select",
      items: [
        { value: "", label: "Select country" },
        { value: "IN", label: "India" },
      ],
    }),

    notice(
      "Offline and hybrid events require a verified venue name, street address, city, state and country. PIN code is optional. For online-only events, leave the physical address fields empty. Never publish private meeting passwords or restricted joining links.",
    ),
  );
}

// ==========================================
// STEP 4 — ACCESSIBILITY
// ==========================================

function renderAccessibility() {
  $("stepFields").append(
    createCheckbox(
      "islSupport",
      "Indian Sign Language support",
      "An ISL interpreter or ISL-accessible session is confirmed.",
    ),

    createCheckbox(
      "liveCaptions",
      "Live captions",
      "Real-time captions or subtitles are confirmed.",
    ),

    createCheckbox(
      "textSupport",
      "Text communication",
      "Text chat, written instructions or other text support is available.",
    ),

    createField("accessibilityNotes", "Additional accessibility information", {
      type: "textarea",
      full: true,
      rows: 5,
      maxLength: 2000,
      placeholder: "Describe confirmed accommodations or accessibility contact information.",
    }),

    notice(
      "Only select confirmed accessibility services. An unchecked option means the service is not confirmed.",
    ),
  );
}

// ==========================================
// STEP 5 — EVENT DETAILS
// ==========================================

function renderDetails() {
  $("stepFields").append(
    createField("description", "Event description", {
      type: "textarea",
      required: true,
      full: true,
      rows: 7,
      maxLength: 20000,
      placeholder: "Explain the event, programme, activities and expected benefits.",
    }),

    createField("eligibility", "Eligibility", {
      type: "textarea",
      full: true,
      rows: 3,
      maxLength: 2000,
      placeholder: "Who can participate?",
    }),

    createField("fee", "Registration fee", {
      maxLength: 150,
      placeholder: "Free / ₹500 / Not specified",
    }),

    createCheckbox(
      "certificate",
      "Certificate available",
      "The organizer has confirmed a participation or completion certificate.",
    ),

    element(
      "h3",
      "mt-4 text-sm font-bold text-slate-900 sm:col-span-2",
      "Search Engine Optimization (SEO)",
    ),

    createField("seoTitle", "SEO title (optional)", {
      full: true,
      maxLength: 70,
      placeholder: "Automatically generated if empty",
    }),

    createField("seoDescription", "SEO description (optional)", {
      type: "textarea",
      full: true,
      rows: 3,
      maxLength: 160,
      placeholder: "Automatically generated if empty",
    }),

    notice("SEO is automatic. Enter custom SEO text only when needed."),
  );
}

// ==========================================
// STEP 6 — REGISTRATION
// ==========================================

function renderRegistration() {
  $("stepFields").append(
    createField("registrationUrl", "Official registration URL", {
      type: "url",
      full: true,
      maxLength: 2000,
      placeholder: "https://...",
      help: "Optional if no separate registration link is available.",
    }),

    createField("sourceUrl", "Official source URL", {
      type: "url",
      required: true,
      full: true,
      maxLength: 2000,
      placeholder: "https://...",
      help: "Official organizer website or event announcement.",
    }),

    createCheckbox(
      "sourceVerified",
      "I have verified the official event source",
      "I checked the organizer, event dates, location, fees, accessibility information and registration links against the official announcement.",
    ),

    notice(
      "Candidates will register through the organizer's official website. DeafJobs does not collect event registration payments.",
    ),
  );
}

// ==========================================
// STEP 7 — EVENT IMAGE
// ==========================================

function releasePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);

    previewUrl = "";
  }
}

function currentImage() {
  return previewUrl || safeImage(data.image);
}

async function selectImage(file) {
  if (!file || busy || processing) return;

  processing = true;

  clearMessage();
  renderStep(false);

  try {
    const result = await compressImage(file, {
      preset: "event",
    });

    if (result.file.size > 512 * 1024) {
      throw new Error("Compressed image exceeds 512 KB. Please choose a smaller image.");
    }

    releasePreview();

    pendingImage = result;

    previewUrl = URL.createObjectURL(result.file);

    markDirty();

    showMessage(
      `Image optimized: ${formatBytes(result.originalSize)} → ${formatBytes(result.compressedSize)}.`,
    );
  } catch (error) {
    console.error(error);

    showMessage(error.message || "Unable to process image.", true);
  } finally {
    processing = false;

    renderStep(false);
  }
}

function removeImage() {
  if (busy || processing) return;

  if (!confirm("Remove the event cover image?")) {
    return;
  }

  releasePreview();

  pendingImage = null;

  data.image = "";
  data.imagePublicId = "";
  data.imageBytes = 0;

  markDirty();

  renderStep(false);
}

function renderMedia() {
  const wrapper = element("div", "space-y-4 sm:col-span-2");

  const imageUrl = currentImage();

  if (imageUrl) {
    const preview = element(
      "div",
      "relative mx-auto aspect-video w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-slate-100",
    );

    const image = element("img", "h-full w-full object-contain");

    image.src = imageUrl;
    image.alt = "Event cover preview";

    preview.append(image);

    wrapper.append(preview);

    const information = element(
      "div",
      "flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3",
    );

    const text = element("div", "");

    text.append(
      element("p", "text-sm font-bold", pendingImage ? "Optimized image" : "Saved cover image"),
    );

    if (pendingImage) {
      text.append(
        element(
          "p",
          "mt-1 text-xs text-slate-500",
          `${formatBytes(pendingImage.originalSize)} → ${formatBytes(pendingImage.compressedSize)}`,
        ),

        element(
          "p",
          "mt-1 text-xs text-emerald-600",
          `${pendingImage.reduction.toFixed(1)}% size reduction`,
        ),
      );
    } else if (data.imageBytes) {
      text.append(element("p", "mt-1 text-xs text-slate-500", formatBytes(data.imageBytes)));
    }

    const remove = element(
      "button",
      "inline-flex items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50",
      "Remove",
    );

    remove.type = "button";

    remove.prepend(icon("trash-2", "h-4 w-4"));

    remove.addEventListener("click", removeImage);

    information.append(text, remove);

    wrapper.append(information);
  }

  const upload = element(
    "label",
    "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center transition hover:border-blue-400",
  );

  const input = element("input", "sr-only");

  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";

  input.disabled = processing || busy;

  input.addEventListener("change", () => {
    selectImage(input.files?.[0]);
  });

  upload.append(
    input,

    icon(
      processing ? "loader-circle" : "image-plus",
      `h-9 w-9 text-blue-600 ${processing ? "animate-spin" : ""}`,
    ),

    element(
      "p",
      "text-sm font-bold",
      processing ? "Optimizing image..." : imageUrl ? "Replace event image" : "Choose event image",
    ),

    element("p", "text-xs text-slate-500", "JPG, PNG or WebP • Click or drag and drop"),
  );

  upload.addEventListener("dragover", (event) => {
    event.preventDefault();

    if (!busy && !processing) {
      upload.classList.add("border-blue-500");
    }
  });

  upload.addEventListener("dragleave", () => {
    upload.classList.remove("border-blue-500");
  });

  upload.addEventListener("drop", (event) => {
    event.preventDefault();

    upload.classList.remove("border-blue-500");

    selectImage(event.dataTransfer.files?.[0]);
  });

  const library = element(
    "button",
    "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50",
  );

  library.type = "button";

  library.disabled = busy || processing;

  library.append(icon("images", "h-5 w-5"), document.createTextNode("Choose from Media Library"));

  library.addEventListener("click", async () => {
    if (busy || processing) return;

    setBusy(true);

    let message = "";
    let failed = false;

    try {
      const selected = await openMediaPicker({
        category: "event",
        title: "Select event cover",
      });

      if (!selected) return;

      const url = safeImage(selected.url);

      if (!url) {
        throw new Error("Invalid media image.");
      }

      releasePreview();

      pendingImage = null;

      data.image = url;
      data.imagePublicId = selected.publicId || "";
      data.imageBytes = selected.bytes || 0;

      markDirty();

      message = "Event cover selected from Media Library. No new upload required.";
    } catch (error) {
      console.error(error);

      failed = true;

      message = error.message || "Unable to select event image.";
    } finally {
      setBusy(false);

      renderStep(false);

      if (message) {
        showMessage(message, failed);
      }
    }
  });

  wrapper.append(upload, library);

  wrapper.append(
    notice(
      "Upload a new optimized image or select an existing image from Media Library. Cover images are optional and publicly accessible.",
    ),
  );

  $("stepFields").append(wrapper);
}

// ==========================================
// STEP 8 — REVIEW
// ==========================================

function reviewSection(title, entries, stepIndex) {
  const section = element(
    "section",
    "overflow-hidden rounded-xl border border-slate-200 sm:col-span-2",
  );

  const header = element(
    "div",
    "flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3",
  );

  const edit = element("button", "text-xs font-bold text-blue-600 hover:underline", "Edit");

  edit.type = "button";

  edit.addEventListener("click", () => {
    goToStep(stepIndex);
  });

  header.append(element("h3", "text-sm font-bold", title), edit);

  const content = element("div", "grid grid-cols-1 gap-4 p-4 sm:grid-cols-2");

  entries.forEach(([label, value]) => {
    const field = element("div", "min-w-0");

    field.append(
      element("p", "mb-1 text-xs text-slate-500", label),

      element(
        "p",
        "whitespace-pre-wrap break-words text-sm font-medium",
        String(value || "Not specified"),
      ),
    );

    content.append(field);
  });

  section.append(header, content);

  return section;
}

function renderReview() {
  const fields = $("stepFields");

  const imageUrl = currentImage();

  if (imageUrl) {
    const image = element(
      "img",
      "aspect-video w-full rounded-xl bg-slate-100 object-contain sm:col-span-2",
    );

    image.src = imageUrl;
    image.alt = "Event cover preview";

    fields.append(image);
  }

  const summary = element("div", "rounded-xl border border-blue-200 bg-blue-50 p-5 sm:col-span-2");

  summary.append(
    element("p", "mb-2 text-xs font-bold text-blue-700", data.category),

    element("h3", "break-words text-xl font-extrabold", data.title || "Untitled event"),

    element("p", "mt-2 text-sm text-slate-600", data.organizer || "Organizer not specified"),
  );

  const seoPreview = element(
    "div",
    "rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2",
  );

  const seoTitle = data.seoTitle.trim() || `${data.title} | DeafJobs.in`;

  const seoDescription = (data.seoDescription.trim() || data.description.trim())
    .replace(/\s+/g, " ")
    .slice(0, 160);

  seoPreview.append(
    element("p", "mb-3 text-xs font-bold text-slate-500", "GOOGLE SEARCH PREVIEW"),

    element(
      "p",
      "break-all text-xs text-slate-600",
      `https://deafjobs.in/events/${savedEventSlug || generateEventSlug(data.title)}`,
    ),
    element("h3", "mt-1 break-words text-lg font-medium text-blue-800", seoTitle),

    element(
      "p",
      "mt-1 break-words text-sm leading-6 text-slate-600",
      seoDescription || "Event description not entered.",
    ),

    element(
      "p",
      "mt-3 text-xs text-slate-500",
      savedEventSlug
        ? "Permanent URL locked. Changing the event title will not change this URL."
        : "Suggested URL. The final URL is reserved when you save and may include a number if already taken.",
    ),
  );

  fields.append(
    summary,
    seoPreview,

    reviewSection(
      "Basic information",
      [
        ["Title", data.title],
        ["Organizer", data.organizer],
        ["Category", data.category],
      ],
      0,
    ),

    reviewSection(
      "Date & time",
      [
        ["Start date", data.startDate],
        ["End date", data.endDate || data.startDate],
        ["Start time (IST)", data.startTime],
        ["End time (IST)", data.endTime],
        ["Registration deadline", data.registrationDeadline],
      ],
      1,
    ),

    reviewSection(
      "Location & mode",
      [
        [
          "Mode",
          {
            online: "Online",
            offline: "Offline / In person",
            hybrid: "Hybrid",
          }[data.mode] || "Not specified",
        ],
        ["Location", data.location],
        ...(data.mode !== "online"
          ? [
              ["Venue name", data.venueName],
              ["Street address", data.streetAddress],
              ["City", data.venueCity],
              ["State", data.venueState],
              ["PIN code", data.venuePostalCode],
              ["Country", data.venueCountry === "IN" ? "India" : ""],
            ]
          : []),
      ],
      2,
    ),

    reviewSection(
      "Accessibility",
      [
        ["ISL support", data.islSupport ? "Confirmed" : "Not confirmed"],
        ["Live captions", data.liveCaptions ? "Confirmed" : "Not confirmed"],
        ["Text support", data.textSupport ? "Confirmed" : "Not confirmed"],
        ["Additional information", data.accessibilityNotes],
      ],
      3,
    ),

    reviewSection(
      "Event details",
      [
        ["Description", data.description],
        ["Eligibility", data.eligibility],
        ["Fee", data.fee],
        ["Certificate", data.certificate ? "Confirmed" : "Not confirmed"],
      ],
      4,
    ),

    reviewSection(
      "Registration",
      [
        ["Registration URL", data.registrationUrl],
        ["Official source", data.sourceUrl],
        ["Source verification", data.sourceVerified ? "Verified by administrator" : "Not verified"],
      ],
      5,
    ),
  );

  const errors = [];

  for (let index = 0; index < 7; index++) {
    const error = validateStep(index);

    if (error) {
      errors.push({
        step: index,
        message: error,
      });
    }
  }

  const checklist = element(
    "div",
    `rounded-xl border p-4 sm:col-span-2 ${
      errors.length ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"
    }`,
  );

  checklist.append(
    element(
      "p",
      "mb-2 text-sm font-bold",
      errors.length ? "Complete the following before publishing" : "Ready to publish",
    ),
  );

  errors.forEach((error) => {
    const button = element(
      "button",
      "block py-1 text-left text-xs text-amber-800 underline",
      error.message,
    );

    button.type = "button";

    button.addEventListener("click", () => {
      goToStep(error.step);
    });

    checklist.append(button);
  });

  if (!errors.length) {
    checklist.append(
      element(
        "p",
        "text-xs text-emerald-700",
        "All required event information has passed validation.",
      ),
    );
  }

  fields.append(checklist);
}

// ==========================================
// VALIDATION
// ==========================================

function validateStep(index) {
  switch (index) {
    case 0:
      if (!data.title.trim()) {
        return "Enter an event title.";
      }

      if (!data.organizer.trim()) {
        return "Enter the organizer name.";
      }

      if (!categories.includes(data.category)) {
        return "Select a valid event category.";
      }

      return "";

    case 1: {
      if (!validDate(data.startDate)) {
        return "Select a valid event start date.";
      }

      if (data.endDate && !validDate(data.endDate)) {
        return "Select a valid event end date.";
      }

      const endDate = data.endDate || data.startDate;

      if (endDate < data.startDate) {
        return "End date cannot be before the start date.";
      }

      if (data.startTime && !validTime(data.startTime)) {
        return "Enter a valid start time.";
      }

      if (data.endTime && !validTime(data.endTime)) {
        return "Enter a valid end time.";
      }

      if (data.endTime && !data.startTime) {
        return "Enter the start time before adding an end time.";
      }

      if (
        endDate === data.startDate &&
        data.startTime &&
        data.endTime &&
        data.endTime <= data.startTime
      ) {
        return "End time must be after the start time.";
      }

      if (originalStatus !== "published") {
        if (endDate < todayIndia()) {
          return "A new event cannot end in the past.";
        }

        if (data.endTime) {
          const endTimestamp = eventDateTimeIndia(endDate, data.endTime);

          if (endTimestamp !== null && endTimestamp <= Date.now()) {
            return "This event has already ended.";
          }
        }
      }

      if (data.registrationDeadline) {
        if (!validDate(data.registrationDeadline)) {
          return "Enter a valid registration deadline.";
        }

        if (data.registrationDeadline > endDate) {
          return "Registration deadline cannot be after the event ends.";
        }
      }

      return "";
    }

    case 2: {
      if (!["online", "offline", "hybrid"].includes(data.mode)) {
        return "Select a valid event mode.";
      }

      const physicalFields = [
        data.venueName,
        data.streetAddress,
        data.venueCity,
        data.venueState,
        data.venuePostalCode,
        data.venueCountry,
      ];

      if (data.mode === "online") {
        if (physicalFields.some((value) => value.trim())) {
          return "Clear the physical venue address for an online-only event.";
        }

        return "";
      }

      if (!data.location.trim()) {
        return "Enter the physical event location.";
      }

      if (!data.venueName.trim()) {
        return "Enter the venue name.";
      }

      if (!data.streetAddress.trim()) {
        return "Enter the street address.";
      }

      if (!data.venueCity.trim()) {
        return "Enter the venue city.";
      }

      if (!data.venueState.trim()) {
        return "Enter the venue state.";
      }

      if (data.venuePostalCode.trim() && !/^[1-9]\d{5}$/.test(data.venuePostalCode.trim())) {
        return "Enter a valid six-digit Indian PIN code.";
      }

      if (data.venueCountry !== "IN") {
        return "Select India as the venue country.";
      }

      return "";
    }

    case 3:
      return "";

    case 4:
      if (data.description.trim().length < 30) {
        return "Enter an event description of at least 30 characters.";
      }

      return "";

    case 5:
      if (!validHttps(data.sourceUrl.trim())) {
        return "Enter a valid HTTPS official source URL.";
      }

      if (data.registrationUrl.trim() && !validHttps(data.registrationUrl.trim())) {
        return "Enter a valid HTTPS registration URL.";
      }

      if (!data.sourceVerified) {
        return "Verify the official event source.";
      }

      return "";

    case 6:
      if (processing) {
        return "Please wait for image processing.";
      }

      if (pendingImage && pendingImage.file.size > 512 * 1024) {
        return "The event image exceeds 512 KB.";
      }

      return "";

    default:
      return "";
  }
}

// ==========================================
// PROGRESS & NAVIGATION
// ==========================================

function renderNavigation() {
  const navigation = $("stepNavigation");
  const progress = $("progressBar");

  navigation.replaceChildren();
  progress.replaceChildren();

  $("stepCounter").textContent = `Step ${currentStep + 1} of ${steps.length}`;

  $("progressText").textContent = `${Math.round(((currentStep + 1) / steps.length) * 100)}%`;

  steps.forEach((step, index) => {
    const active = currentStep === index;
    const complete = completedSteps.has(index);

    const segment = element(
      "button",
      `h-3 rounded-full transition focus-visible:ring-2 focus-visible:ring-blue-500 ${
        active ? "bg-blue-600" : complete ? "bg-emerald-500" : "bg-slate-200"
      }`,
    );

    segment.type = "button";
    segment.disabled = busy || processing || !ready;

    segment.setAttribute("aria-label", `Step ${index + 1}: ${step.title}`);
    if (active) segment.setAttribute("aria-current", "step");

    segment.addEventListener("click", () => {
      goToStep(index);
    });

    progress.append(segment);

    const button = element(
      "button",
      `flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-xs font-semibold transition disabled:opacity-50 ${
        active ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"
      }`,
    );

    button.type = "button";
    button.disabled = busy || processing || !ready;

    if (active) {
      button.setAttribute("aria-current", "step");
    }

    const symbol = element(
      "div",
      `flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
        complete
          ? "bg-emerald-100 text-emerald-600"
          : active
            ? "bg-white text-blue-600"
            : "bg-slate-200 text-slate-500"
      }`,
    );

    symbol.append(icon(complete ? "check" : step.icon, "h-4 w-4"));

    button.append(symbol, element("span", "flex-1", `${index + 1}. ${step.title}`));

    button.addEventListener("click", () => {
      goToStep(index);
    });

    navigation.append(button);
  });

  renderIcons();
}

function renderStep(scrollTop = true) {
  const step = steps[currentStep];

  $("stepTitle").textContent = step.title;

  $("stepDescription").textContent = step.description;

  $("stepIcon").replaceChildren(icon(step.icon, "h-6 w-6"));

  $("stepFields").replaceChildren();

  const renderers = [
    renderBasic,
    renderDates,
    renderLocation,
    renderAccessibility,
    renderDetails,
    renderRegistration,
    renderMedia,
    renderReview,
  ];

  renderers[currentStep]();

  if (scrollTop) {
    $("editorContent").scrollTop = 0;
  }

  $("stepFields")
    .querySelectorAll("input, textarea, select, button")
    .forEach((node) => {
      node.disabled = busy || processing || !ready;
    });

  renderNavigation();
  updateButtons();
  renderStatus();
  renderIcons();

  const gsap = window.gsap;
  const fields = $("stepFields");
  if (gsap && scrollTop && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    gsap.killTweensOf(fields);
    gsap.fromTo(
      fields,
      { opacity: 0, y: 8 },
      {
        opacity: 1,
        y: 0,
        duration: 0.25,
        ease: "power2.out",
        clearProps: "opacity,transform",
      },
    );
  }
}

function goToStep(index) {
  if (busy || processing || !ready) return;

  if (!Number.isInteger(index) || index < 0 || index >= steps.length) {
    return;
  }

  currentStep = index;

  clearMessage();
  renderStep();

  $("stepTitle").focus({
    preventScroll: true,
  });
}

function nextStep() {
  if (busy || processing || !ready) return;

  const error = validateStep(currentStep);

  if (error) {
    showMessage(error, true);

    return;
  }

  completedSteps.add(currentStep);

  goToStep(Math.min(currentStep + 1, steps.length - 1));
}

// ==========================================
// IMAGE UPLOAD
// ==========================================

async function uploadPendingImage() {
  if (!pendingImage) return;

  $("saveIndicatorText").textContent = "Uploading event image...";

  const image = await uploadImage(pendingImage.file, "event");

  data.image = image.url;
  data.imagePublicId = image.publicId;
  data.imageBytes = image.bytes || 0;

  pendingImage = null;

  releasePreview();

  dirty = true;
}

// ==========================================
// BUILD FIRESTORE PAYLOAD
// ==========================================

function buildPayload(status) {
  const payload = {};

  Object.keys(initialData).forEach((key) => {
    const value = data[key];

    if (typeof initialData[key] === "boolean") {
      payload[key] = value === true;
    } else if (typeof initialData[key] === "number") {
      payload[key] = Number(value) || 0;
    } else {
      payload[key] = String(value || "").trim();
    }
  });

  payload.status = status;
  payload.timezone = "Asia/Kolkata";

  payload.updatedAt = serverTimestamp();
  payload.updatedBy = currentUser.uid;

  if (!eventId) {
    payload.createdAt = serverTimestamp();
    payload.createdBy = currentUser.uid;
  }

  return payload;
}

// ==========================================
// SAVE DRAFT / PUBLISH
// ==========================================

async function saveEvent(status) {
  if (busy || processing || !ready) return;

  if (!["draft", "published"].includes(status)) {
    return;
  }

  clearMessage();

  if (!data.title.trim()) {
    goToStep(0);

    showMessage("Enter an event title before saving.", true);

    return;
  }

  if (status === "published") {
    for (let index = 0; index < 7; index++) {
      const error = validateStep(index);

      if (error) {
        goToStep(index);

        showMessage(error, true);

        return;
      }
    }

    if (
      !confirm(
        originalStatus === "published"
          ? "Update this published event?"
          : "Publish this event on the public website?",
      )
    ) {
      return;
    }
  }

  if (status === "draft" && originalStatus === "published") {
    if (!confirm("Save as draft? This will hide the event from the public website.")) {
      return;
    }
  }

  setBusy(true);

  $("saveIndicatorText").textContent = "Saving event...";

  try {
    await uploadPendingImage();

    $("saveIndicatorText").textContent = "Saving to Firebase...";

    const payload = buildPayload(status);

    await saveEventWithSlug(payload);

    originalStatus = status;
    dirty = false;

    const url = new URL(location.href);

    url.searchParams.set("id", eventId);
    url.searchParams.delete("step");

    history.replaceState({}, "", url);

    $("editorTitle").textContent = "Edit event";

    $("saveIndicatorText").textContent = "All changes saved";

    if (status === "published") {
      steps.forEach((_, index) => {
        completedSteps.add(index);
      });
    }

    showMessage(
      status === "published" ? "Event published successfully." : "Event draft saved successfully.",
    );
  } catch (error) {
    console.error("Event saving failed:", error);

    $("saveIndicatorText").textContent = "Save failed — please retry";

    showMessage(error.message || "Unable to save event.", true);
  } finally {
    setBusy(false);

    renderStep(false);
  }
}

// ==========================================
// LOAD EXISTING EVENT
// ==========================================

async function loadEvent() {
  if (!eventId) {
    return;
  }

  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) {
    throw new Error("Invalid event ID.");
  }

  const snapshot = await getDocFromServer(doc(db, "events", eventId));

  if (!snapshot.exists()) {
    throw new Error("Event not found.");
  }
  const event = snapshot.data();

  savedEventSlug = validEventSlug(event.slug) ? event.slug : "";

  Object.keys(initialData).forEach((key) => {
    const value = event[key];

    if (typeof initialData[key] === "boolean") {
      data[key] = value === true;
    } else if (typeof initialData[key] === "number") {
      data[key] = Number(value) || 0;
    } else if (typeof value === "string") {
      data[key] = value;
    }
  });

  data.image = safeImage(data.image);

  originalStatus = ["draft", "published", "archived"].includes(event.status)
    ? event.status
    : "draft";

  $("editorTitle").textContent = "Edit event";

  $("saveIndicatorText").textContent = "Saved event loaded";

  if (originalStatus === "published") {
    steps.forEach((_, index) => {
      if (!validateStep(index)) {
        completedSteps.add(index);
      }
    });
  }

  const requestedStep = params.get("step");

  if (requestedStep !== null && /^[0-7]$/.test(requestedStep)) {
    currentStep = Number(requestedStep);
  }

  dirty = false;
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function bindEvents() {
  $("eventForm").addEventListener("submit", (event) => event.preventDefault());

  $("backStep").addEventListener("click", () => goToStep(currentStep - 1));

  $("nextStep").addEventListener("click", nextStep);

  $("saveDraft").addEventListener("click", () => saveEvent("draft"));

  $("publishEvent").addEventListener("click", () => saveEvent("published"));

  window.addEventListener("beforeunload", (event) => {
    if (dirty || busy || processing || pendingImage) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      releasePreview();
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

  try {
    await loadEvent();

    ready = true;

    renderStep();
    animateDashboard();
  } catch (error) {
    console.error(error);

    ready = false;

    renderStep();

    showMessage(error.message || "Unable to open event editor.", true);

    $("saveIndicatorText").textContent = "Unable to load event";
  }
});
