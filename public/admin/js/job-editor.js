import { auth, db } from "../../js/firebase-config.js";
import {
  renderJobMedia,
  renderJobMediaReview,
  isMediaProcessing,
  hasPendingMedia,
  loadJobMedia,
  uploadJobMedia,
  markMediaSaved,
  setMediaLocked,
} from "./job-media.js";

import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  doc,
  getDocFromServer,
  runTransaction,
  setDoc,
  updateDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const SEO_AUTOMATION_URL = "https://deafjobs-seo-automation.deafinjobs.workers.dev/publish";
// ==========================================
// RESERVED SEO CATEGORY SLUGS
// ==========================================

const RESERVED_JOB_SLUGS = new Set([
  "government",
  "private",
  "work-from-home",
  "internships",
  "apprenticeships",
  "part-time",
]);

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
const params = new URLSearchParams(location.search);

const TOTAL_STEPS = 10;

let jobId = params.get("id");

let currentStep = 0;
let currentUser = null;
let originalStatus = "draft";
let busy = false;
let dirty = false;
let ready = false;

const completedSteps = new Set();

const initialData = {
  title: "",
  organization: "",
  sector: "private",

  employmentType: "full-time",
  location: "",
  locationCity: "",
  locationState: "",
  locationCountry: "",
  remoteApplicantCountry: "",
  workMode: "on-site",

  qualification: "",
  experience: "",
  ageLimit: "",

  // Disability eligibility
  deafEligible: null,
  hhEligible: null,
  pwbdReservation: null,

  // Accessibility support
  writtenInterview: null,
  islSupport: null,
  textCommunication: null,

  // Disability certificate requirements
  disabilityCertificateRequired: null,
  minimumDisabilityPercentage: "",

  // Reserved vacancies
  pwbdVacancies: "",
  deafHhVacancies: "",

  // Accessibility information
  accessibilityNotes: "",

  // Accessibility schema version
  accessibilitySchemaVersion: 2,

  description: "",
  responsibilities: "",
  skills: "",

  seoTitle: "",
  seoDescription: "",

  // Salary information
  salary: "",
  salaryType: "",
  salaryAmount: "",
  salaryMin: "",
  salaryMax: "",
  salaryPeriod: "",
  salaryPayLevel: "",

  // Vacancy information
  vacancies: "",
  postVacancies: [],
  // Application fee
  applicationFee: "",

  // Application information
  applicationMode: "",

  applicationStartDate: "",
  deadline: "",
  deadlineTime: "",

  // Application links
  applyUrl: "",
  officialWebsiteUrl: "",
  notificationUrl: "",
  applicationFormUrl: "",
  sourceUrl: "",

  // Offline application
  applicationAddress: "",
  applicationInstructions: "",

  // Walk-in interview
  walkInDate: "",
  walkInTime: "",
  walkInVenue: "",
  walkInDocuments: "",
  walkInSchedules: [],

  // Official verification
  sourceVerified: false,
};

let data = { ...initialData };

const SALARY_TYPES = [
  ["", "Not Specified"],
  ["fixed", "Fixed Salary"],
  ["range", "Salary Range"],
  ["pay-level", "Government Pay Level"],
  ["stipend", "Stipend"],
  ["negotiable", "Negotiable"],
  ["not-disclosed", "Not Disclosed"],
];

const SALARY_PERIODS = [
  ["", "Not Specified"],
  ["hourly", "Per Hour"],
  ["daily", "Per Day"],
  ["weekly", "Per Week"],
  ["monthly", "Per Month"],
  ["yearly", "Per Year"],
];

const APPLICATION_MODES = [
  ["", "Not Specified"],
  ["online", "Online"],
  ["offline", "Offline"],
  ["walk-in", "Walk-in Interview"],
  ["online-offline", "Online & Offline"],
];
const ACCESSIBILITY_OPTIONS = [
  ["", "Not Specified"],
  ["true", "Yes"],
  ["false", "No"],
];

const ACCESSIBILITY_BOOLEAN_FIELDS = [
  "deafEligible",
  "hhEligible",
  "pwbdReservation",
  "writtenInterview",
  "islSupport",
  "textCommunication",
  "disabilityCertificateRequired",
];

const ACCESSIBILITY_NUMBER_FIELDS = [
  "minimumDisabilityPercentage",
  "pwbdVacancies",
  "deafHhVacancies",
];
// ==========================================
// STEP CONFIGURATION
// ==========================================

const steps = [
  {
    label: "Basic information",
    icon: "briefcase-business",
    description: "Enter the job title, organization and sector.",
  },

  {
    label: "Work information",
    icon: "map-pin",
    description: "Where and how will the candidate work?",
  },

  {
    label: "Qualifications",
    icon: "graduation-cap",
    description: "Specify education, experience and age requirements.",
  },

  {
    label: "Accessibility",
    icon: "accessibility",
    description: "Select only confirmed eligibility and accessibility options.",
  },

  {
    label: "Job description",
    icon: "file-text",
    description: "Explain the opportunity, responsibilities and skills.",
  },

  {
    label: "Salary & vacancies",
    icon: "wallet",
    description: "Specify salary structure, vacancy details and application fees.",
  },

  {
    label: "Application",
    icon: "external-link",
    description: "Add official recruitment links and application deadline.",
  },

  {
    label: "Media & Branding",
    icon: "images",
    description: "Add company logo and job thumbnail.",
  },

  {
    label: "SEO",
    icon: "search",
    description: "Customize search engine titles and descriptions.",
  },

  {
    label: "Review & publish",
    icon: "clipboard-check",
    description: "Review the vacancy before publishing.",
  },
];

// ==========================================
// STYLES
// ==========================================

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-50";

// ==========================================
// HELPERS
// ==========================================

function element(tag, classes = "", text) {
  const node = document.createElement(tag);

  if (classes) {
    node.className = classes;
  }

  if (text !== undefined) {
    node.textContent = String(text);
  }

  return node;
}

function icon(name, classes = "h-5 w-5") {
  const node = element("i", classes);

  node.setAttribute("data-lucide", name);

  return node;
}

function capitalize(value) {
  if (!value) return "Not specified";

  return value.charAt(0).toUpperCase() + value.slice(1);
}

function syncCompletedSteps() {
  // Remove completion from sections that are no longer valid.
  for (const index of completedSteps) {
    if (index === TOTAL_STEPS - 1) {
      continue;
    }

    if (validateStep(index, true)) {
      completedSteps.delete(index);
    }
  }

  // Review completion requires every preceding section
  // to remain valid.
  if (completedSteps.size < TOTAL_STEPS || dirty) {
    completedSteps.delete(TOTAL_STEPS - 1);
  }
}

function hasUnsavedChanges() {
  return dirty || hasPendingMedia();
}

function markDirty() {
  dirty = true;

  completedSteps.delete(currentStep);
  completedSteps.delete(TOTAL_STEPS - 1);

  syncCompletedSteps();

  updateSaveIndicator("Unsaved changes");

  renderProgress();
  renderNavigation();
}

function updateSaveIndicator(message) {
  $("saveIndicatorText").textContent = message;

  const badge = $("unsavedBadge");

  if (badge) {
    badge.classList.toggle("hidden", !dirty && !hasPendingMedia());
  }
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

// ==========================================
// INPUT FIELD
// ==========================================

function getFieldValidationError(config, value) {
  const text = String(value ?? "").trim();

  if (!text) {
    return config.required ? `${config.label} is required.` : "";
  }

  if (config.maxLength && text.length > config.maxLength) {
    return `Maximum ${config.maxLength} characters allowed.`;
  }

  if (config.type === "url" && !validUrl(text)) {
    return "Enter a valid HTTPS URL.";
  }

  if (config.type === "number") {
    const number = Number(text);

    if (!Number.isInteger(number)) {
      return "Enter a valid whole number.";
    }

    if (config.min !== undefined && number < config.min) {
      return `Minimum allowed value is ${config.min}.`;
    }

    if (config.max !== undefined && number > config.max) {
      return `Maximum allowed value is ${config.max}.`;
    }
  }

  if (config.type === "date" && !validDate(text)) {
    return "Enter a valid date.";
  }

  if (config.type === "time" && !validDeadlineTime(text)) {
    return "Enter a valid time.";
  }

  return "";
}

function field(config) {
  const wrapper = element(
    "div",

    config.full ? "min-w-0 sm:col-span-2" : "min-w-0",
  );

  const label = element(
    "label",

    "mb-1.5 block text-xs font-semibold text-slate-700 sm:text-sm",

    config.label,
  );

  label.htmlFor = `field-${config.key}`;

  if (config.required) {
    label.append(element("span", "ml-2 text-[10px] font-medium text-red-600", "(Required)"));
  } else {
    label.append(element("span", "ml-2 text-[10px] font-normal text-slate-500", "(Optional)"));
  }

  let control;

  if (config.type === "select") {
    control = element("select", inputClass);

    config.options.forEach(([value, text]) => {
      const option = element("option", "", text);

      option.value = value;

      control.append(option);
    });
  } else if (config.type === "textarea") {
    control = element(
      "textarea",

      inputClass + " resize-y",
    );

    control.rows = config.rows || 2;
  } else {
    control = element("input", inputClass);

    control.type = config.type || "text";
  }

  control.id = `field-${config.key}`;
  control.name = config.key;
  control.value = data[config.key] ?? "";

  if (config.placeholder) {
    control.placeholder = config.placeholder;
  }

  if (config.maxLength) {
    control.maxLength = config.maxLength;
  }

  if (config.required) {
    control.required = true;
  }

  if (config.min !== undefined) {
    control.min = config.min;
  }

  if (config.max !== undefined) {
    control.max = config.max;
  }

  const errorMessage = element("p", "mt-1 hidden text-xs font-medium text-red-600");

  errorMessage.id = `error-${config.key}`;
  errorMessage.setAttribute("aria-live", "polite");

  let touched = false;

  function validateControl() {
    const error = control.validity.badInput
      ? "Enter a valid value."
      : getFieldValidationError(config, control.value);

    errorMessage.textContent = error;
    errorMessage.classList.toggle("hidden", !error);

    control.classList.toggle("border-red-500", Boolean(error));
    control.classList.toggle("border-slate-200", !error);

    if (error) {
      control.setAttribute("aria-invalid", "true");
    } else {
      control.removeAttribute("aria-invalid");
    }

    return !error;
  }

  control.addEventListener("blur", () => {
    touched = true;
    validateControl();
  });

  control.addEventListener("input", () => {
    data[config.key] = control.value;

    if (touched) {
      validateControl();
    }

    markDirty();
  });

  control.setAttribute("aria-describedby", errorMessage.id);

  wrapper.append(label, control, errorMessage);

  if (config.help) {
    const helpMessage = element("p", "mt-1 text-[11px] leading-4 text-slate-500", config.help);

    helpMessage.id = `help-${config.key}`;

    control.setAttribute("aria-describedby", `${helpMessage.id} ${errorMessage.id}`);

    wrapper.append(helpMessage);
  }

  return wrapper;
}

// ==========================================
// VISUAL RADIO CARDS
// ==========================================

// ==========================================
// AI WRITING ASSISTANT
// ==========================================

const AI_ENDPOINT = "https://deafjobs-ai-dev.deafinjobs.workers.dev/generate";

let aiRequestRunning = false;

function createAiAssistant(config, control) {
  const panel = element("div", "mt-2 space-y-2");

  // Development only.
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) {
    return panel;
  }

  const generate = element(
    "button",
    "inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 transition hover:bg-violet-100 disabled:opacity-50",
  );

  generate.type = "button";

  generate.append(icon("sparkles", "h-4 w-4"), document.createTextNode("Fix grammar"));

  const status = element("p", "hidden text-xs leading-5 text-slate-600");

  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const preview = element(
    "div",
    "hidden space-y-3 rounded-xl border border-violet-200 bg-violet-50 p-3",
  );

  const heading = element("p", "text-xs font-bold text-violet-700", "AI suggestion");

  const output = element(
    "p",
    "max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 text-sm leading-6 text-slate-800",
  );

  const notice = element(
    "p",
    "text-[11px] leading-5 text-slate-500",
    "Review carefully. AI may make mistakes. Confirm all recruitment information before accepting.",
  );

  const actions = element("div", "flex flex-wrap justify-end gap-2");

  const discard = element(
    "button",
    "rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700",
    "Discard",
  );

  discard.type = "button";

  const accept = element(
    "button",
    "rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-700",
    "Accept changes",
  );

  accept.type = "button";

  let suggestion = "";
  let originalText = "";
  let requestUid = "";

  function showStatus(message, error = false) {
    status.className = error
      ? "text-xs leading-5 text-red-600"
      : "text-xs leading-5 text-slate-600";

    status.textContent = message;
  }

  function clearPreview() {
    suggestion = "";
    originalText = "";
    requestUid = "";

    output.textContent = "";
    preview.classList.add("hidden");
  }

  function validSession(uid) {
    return Boolean(
      ready &&
      uid &&
      auth.currentUser?.uid === uid &&
      currentUser?.uid === uid &&
      !$("adminApp").classList.contains("hidden") &&
      control.isConnected,
    );
  }

  generate.addEventListener("click", async () => {
    if (busy || !ready || aiRequestRunning) return;

    clearPreview();

    const user = auth.currentUser;

    if (!validSession(user?.uid)) {
      showStatus("Administrator session unavailable.", true);
      return;
    }

    const source = control.value;

    if (!source.trim()) {
      showStatus("Enter some text first.", true);
      control.focus();
      return;
    }

    if (source.length > 3000) {
      showStatus("Please use a shorter section of up to 3,000 characters.", true);
      return;
    }

    aiRequestRunning = true;
    generate.disabled = true;

    generate.textContent = "Improving grammar...";

    showStatus("Generating suggestion. Please wait...");

    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, 30000);

    try {
      const token = await user.getIdToken();

      if (!validSession(user.uid)) return;

      const response = await fetch(AI_ENDPOINT, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },

        body: JSON.stringify({
          action: "grammar",
          context: "job",
          text: source,
        }),

        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });

      const result = await response.json();

      if (!validSession(user.uid)) return;

      if (
        !response.ok ||
        result.success !== true ||
        result.action !== "grammar" ||
        result.context !== "job" ||
        result.requiresReview !== true ||
        typeof result.text !== "string" ||
        !result.text.trim()
      ) {
        showStatus("AI assistant unavailable. Please try again later.", true);

        return;
      }

      if (control.value !== source) {
        showStatus("Your text changed. Generate a new suggestion.", true);

        return;
      }

      if (config.maxLength && result.text.trim().length > config.maxLength) {
        showStatus("AI suggestion exceeds the field character limit.", true);

        return;
      }

      originalText = source;
      requestUid = user.uid;
      suggestion = result.text.trim();

      output.textContent = suggestion;

      preview.classList.remove("hidden");

      showStatus("Suggestion ready for your review.");
    } catch {
      showStatus("Unable to generate a suggestion. Please try again.", true);
    } finally {
      clearTimeout(timeout);

      aiRequestRunning = false;
      generate.disabled = busy;

      generate.replaceChildren(icon("sparkles", "h-4 w-4"), document.createTextNode("Fix grammar"));

      renderIcons();
    }
  });

  discard.addEventListener("click", () => {
    clearPreview();

    showStatus("Suggestion discarded.");
  });

  accept.addEventListener("click", () => {
    if (busy || !suggestion) return;

    if (!validSession(requestUid)) {
      clearPreview();
      return;
    }

    if (control.value !== originalText) {
      clearPreview();

      showStatus("Your text changed. Generate a new suggestion.", true);

      return;
    }

    control.value = suggestion;

    control.dispatchEvent(new Event("input", { bubbles: true }));

    clearPreview();

    showStatus("Changes accepted. Not saved yet.");
  });

  control.addEventListener("input", () => {
    if (suggestion) {
      clearPreview();

      showStatus("Text changed. Generate a new suggestion.");
    }
  });

  actions.append(discard, accept);

  preview.append(heading, output, notice, actions);

  panel.append(generate, status, preview);

  return panel;
}

// ==========================================
// VISUAL RADIO CARDS
// ==========================================

function choiceCards(key, title, options) {
  const wrapper = element(
    "fieldset",

    "min-w-0 sm:col-span-2",
  );

  wrapper.append(
    element(
      "legend",

      "mb-2 text-sm font-semibold text-slate-700",

      title,
    ),
  );

  const grid = element(
    "div",

    options.length === 2 ? "grid grid-cols-2 gap-2.5" : "grid grid-cols-3 gap-2",
  );

  options.forEach((option) => {
    const label = element(
      "label",

      "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 p-3 text-center transition hover:border-blue-300 has-checked:border-blue-500 has-checked:bg-blue-50 has-focus-visible:ring-2 has-focus-visible:ring-blue-500",
    );

    const input = element("input", "sr-only");

    input.type = "radio";
    input.name = key;
    input.value = option.value;

    input.checked = data[key] === option.value;

    input.addEventListener("change", () => {
      if (input.checked) {
        data[key] = input.value;

        markDirty();
      }
    });

    const iconBox = element(
      "div",

      "rounded-lg bg-slate-100 p-2 text-blue-600",
    );

    iconBox.append(icon(option.icon));

    label.append(
      input,

      iconBox,

      element(
        "span",

        "text-xs font-semibold sm:text-sm",

        option.label,
      ),
    );

    grid.append(label);
  });

  wrapper.append(grid);

  return wrapper;
}

// ==========================================
// CHECKBOX CARD
// ==========================================

function checkboxCard(key, title, description = "") {
  const label = element(
    "label",

    "flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-2.5 transition hover:border-blue-300 has-checked:border-blue-500 has-checked:bg-blue-50",
  );

  const checkbox = element(
    "input",

    "mt-0.5 h-4 w-4 shrink-0 accent-blue-600",
  );

  checkbox.type = "checkbox";

  checkbox.checked = data[key] === true;

  checkbox.addEventListener("change", () => {
    data[key] = checkbox.checked;

    markDirty();
  });

  const content = element("div", "min-w-0");

  content.append(element("p", "text-xs font-semibold sm:text-sm", title));

  if (description) {
    content.append(
      element(
        "p",

        "mt-0.5 text-[11px] leading-4 text-slate-500",

        description,
      ),
    );
  }

  label.append(checkbox, content);

  return label;
}

// ==========================================
// STEP 1: BASIC INFORMATION
// ==========================================

function updateJobUrlPreview() {
  const preview = $("jobUrlPreview");

  if (!preview) return;

  const slug = savedJobSlug || (data.title.trim() ? generateJobSlug(data.title) : "");

  preview.value = slug ? `https://deafjobs.in/jobs/${slug}` : "";

  $("jobUrlNote").textContent = savedJobSlug
    ? "Permanent URL — locked after first save."
    : "Suggested URL — finalized when you save.";

  $("copyJobUrl").hidden = !savedJobSlug;
}

function createJobUrlPreview() {
  const wrapper = element(
    "div",
    "min-w-0 rounded-xl border border-blue-100 bg-blue-50 p-3 sm:col-span-2",
  );

  const label = element("label", "mb-2 block text-sm font-bold text-slate-700", "Public job URL");

  label.htmlFor = "jobUrlPreview";

  const preview = element(
    "input",
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs text-blue-700",
  );

  preview.id = "jobUrlPreview";
  preview.type = "text";
  preview.readOnly = true;
  preview.placeholder = "Enter a job title";

  const note = element("p", "mt-2 text-xs text-slate-500");

  note.id = "jobUrlNote";
  note.setAttribute("aria-live", "polite");

  const copy = element(
    "button",
    "mt-3 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700",
    "Copy URL",
  );

  copy.id = "copyJobUrl";
  copy.type = "button";

  copy.addEventListener("click", async () => {
    if (!savedJobSlug) return;

    try {
      await navigator.clipboard.writeText(preview.value);
      note.textContent = "URL copied successfully.";
    } catch {
      preview.focus();
      preview.select();
      note.textContent = "Select and copy the URL manually.";
    }
  });

  wrapper.append(label, preview, note, copy);

  return wrapper;
}
function showJsonImportPreview(nextData, count) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;

    const changedFields = Object.keys(nextData).filter(
      (key) => JSON.stringify(nextData[key]) !== JSON.stringify(data[key]),
    );

    const dialog = document.createElement("dialog");

    dialog.className = "fixed inset-0 m-auto w-11/12 max-w-2xl rounded-xl bg-white p-0 shadow-xl";

    dialog.style.maxHeight = "90vh";
    dialog.setAttribute("aria-labelledby", "json-preview-title");

    dialog.innerHTML = `
      <div class="border-b p-5">
        <h2 id="json-preview-title"
            class="text-lg font-bold text-gray-900">
          JSON Import Preview
        </h2>
        <p class="mt-1 text-sm text-gray-500">
          Review the changes before importing.
        </p>
      </div>

      <div class="p-5">
        <div class="grid grid-cols-2 gap-3 mb-4">
          <div class="rounded-lg bg-blue-50 p-3">
            <p class="text-xs text-blue-700">Valid fields</p>
            <p class="text-xl font-bold text-blue-900">${count}</p>
          </div>

          <div class="rounded-lg bg-green-50 p-3">
            <p class="text-xs text-green-700">Changed fields</p>
            <p class="text-xl font-bold text-green-900">
              ${changedFields.length}
            </p>
          </div>
        </div>

        <div id="json-preview-fields"
             class="space-y-3 overflow-y-auto"
             style="max-height: 40vh">
        </div>

        <p class="mt-4 text-xs text-gray-500">
          Source verification will be reset.
          Changes are not saved automatically.
        </p>
      </div>

      <div class="flex justify-end gap-3 border-t p-4">
        <button type="button" id="json-preview-cancel"
          class="rounded-lg border px-4 py-2 text-sm font-semibold">
          Cancel
        </button>

        <button type="button" id="json-preview-confirm"
          class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
          Import Fields
        </button>
      </div>
    `;

    const fields = dialog.querySelector("#json-preview-fields");

    const formatValue = (value, key) => {
      if (key === "walkInSchedules") {
        if (!Array.isArray(value) || !value.length) {
          return "No schedules added";
        }

        return value
          .map(
            (schedule, index) =>
              `${index + 1}. ${schedule.postName || "Common schedule"} | ${schedule.date || "Date not specified"} | ${schedule.time ? `${schedule.time} IST` : "Time not specified"}`,
          )
          .join("\n");
      }
      if (value === "" || value == null) {
        return "Not specified";
      }

      if (Array.isArray(value)) {
        if (!value.length) return "No posts added";

        return value
          .map((post, index) => {
            return [
              `${index + 1}. ${post.postName || "Unnamed post"}`,
              `Total: ${post.vacancies || "Not specified"}`,
              `PwBD: ${post.pwbdVacancies || "Not specified"}`,
              `Deaf / HH: ${post.deafHhVacancies || "Not specified"}`,
            ].join(" | ");
          })
          .join("\n");
      }

      return String(value);
    };

    changedFields.forEach((key) => {
      const item = document.createElement("div");

      item.className = "rounded-lg border p-3";

      const label = document.createElement("p");
      label.className = "mb-2 text-sm font-bold text-gray-900";
      label.textContent = key
        .replace(/([A-Z])/g, " $1")
        .replace(/^./, (char) => char.toUpperCase());

      const oldValue = document.createElement("p");
      oldValue.className = "text-xs text-gray-500 break-words";
      oldValue.textContent = `Existing: ${formatValue(data[key], key)}`;

      const newValue = document.createElement("p");
      newValue.className = "mt-1 text-sm text-green-700 break-words";
      newValue.textContent = `New: ${formatValue(nextData[key], key)}`;

      item.append(label, oldValue, newValue);
      fields.append(item);
    });

    if (!changedFields.length) {
      fields.textContent = "No field changes detected.";
    }

    function finish(confirmed) {
      dialog.close();
      dialog.remove();
      previousFocus?.focus();
      resolve(confirmed);
    }

    dialog.querySelector("#json-preview-cancel").addEventListener("click", () => finish(false));

    dialog.querySelector("#json-preview-confirm").addEventListener("click", () => finish(true));

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });

    document.body.append(dialog);
    dialog.showModal();

    dialog.querySelector("#json-preview-cancel").focus();
  });
}
function createSmartPaste() {
  const wrapper = element(
    "div",
    "space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:col-span-2",
  );

  const heading = element("h3", "flex items-center gap-2 text-sm font-bold text-blue-800");

  heading.append(icon("clipboard-paste", "h-5 w-5"), document.createTextNode("Smart Paste Job"));

  const help = element(
    "p",
    "text-xs leading-5 text-slate-600",
    "Paste recruitment JSON to automatically fill the job editor. Review all information before publishing.",
  );

  const input = element("textarea", inputClass + " resize-y font-mono text-xs");

  input.rows = 5;
  input.maxLength = 50000;
  input.placeholder = 'Paste JSON here: {"title": "..."}';
  input.setAttribute("aria-label", "Job recruitment JSON");
  const errorBox = element("div", "hidden rounded-lg border border-red-200 bg-red-50 p-4");

  errorBox.id = "smart-paste-errors";
  errorBox.setAttribute("role", "alert");

  function clearImportErrors() {
    errorBox.replaceChildren();
    errorBox.classList.add("hidden");

    input.classList.remove("border-red-500");
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  function focusJsonField(key) {
    const fieldName = JSON.stringify(key);
    const start = input.value.indexOf(fieldName);

    if (start === -1) {
      input.focus();
      return;
    }

    const end = start + fieldName.length;

    input.focus();
    input.setSelectionRange(start, end);
  }
  function showImportErrors(errors) {
    clearImportErrors();

    const heading = element(
      "p",
      "mb-2 text-sm font-bold text-red-800",
      `Import failed — ${errors.length} error(s)`,
    );

    const list = element("ul", "space-y-2 text-xs text-red-700");

    errors.forEach((message, index) => {
      const item = element("li", "rounded border border-red-200 bg-white p-2");

      const fieldKey = Object.keys(initialData)
        .sort((a, b) => b.length - a.length)
        .find((key) => {
          const pattern = new RegExp(`\\b${key}\\b`, "i");
          return pattern.test(message);
        });

      const unsupportedField = message.match(/^Unsupported field: (.+)\.$/);

      const targetKey = unsupportedField?.[1] || fieldKey;

      if (targetKey) {
        const button = element(
          "button",
          "w-full cursor-pointer text-left text-xs text-red-700 hover:underline",
          `${index + 1}. ${message}`,
        );

        button.type = "button";

        button.addEventListener("click", () => {
          focusJsonField(targetKey);
        });

        item.append(button);
      } else {
        item.textContent = `${index + 1}. ${message}`;
      }

      list.append(item);
    });

    const hint = element(
      "p",
      "mb-3 text-xs text-red-700",
      "Click a field-specific error to locate it in the JSON.",
    );

    errorBox.append(heading, hint, list);
    errorBox.classList.remove("hidden");

    input.classList.add("border-red-500");
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", errorBox.id);

    input.focus();
  }

  input.addEventListener("input", clearImportErrors);
  const importButton = element(
    "button",
    "inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700",
  );

  importButton.type = "button";

  importButton.append(
    icon("clipboard-check", "h-4 w-4"),
    document.createTextNode("Import & Fill Fields"),
  );

  const clearButton = element(
    "button",
    "rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700",
    "Clear",
  );

  clearButton.type = "button";

  clearButton.addEventListener("click", () => {
    input.value = "";
    clearImportErrors();
    clearMessage();
  });

  importButton.addEventListener("click", async () => {
    if (busy || !ready) return;

    clearImportErrors();

    if (jobId) {
      showMessage("Smart Paste is available only for new jobs.");
      return;
    }

    try {
      const raw = input.value
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");

      if (!raw || raw.length > 50000) {
        throw new Error("Enter valid recruitment JSON.");
      }

      const imported = JSON.parse(raw);

      if (!imported || typeof imported !== "object" || Array.isArray(imported)) {
        throw new Error("JSON must contain one job object.");
      }

      const limits = {
        title: 150,
        organization: 150,
        location: 200,
        locationCity: 100,
        locationState: 100,
        qualification: 500,
        experience: 200,
        ageLimit: 200,
        accessibilityNotes: 3000,
        description: 10000,
        responsibilities: 5000,
        skills: 3000,
        seoTitle: 70,
        seoDescription: 160,
        salary: 200,
        salaryPayLevel: 200,
        applicationFee: 300,
        applyUrl: 2000,
        sourceUrl: 2000,
        notificationUrl: 2000,
        officialWebsiteUrl: 2000,
        applicationFormUrl: 2000,
        applicationAddress: 3000,
        applicationInstructions: 5000,
        walkInVenue: 3000,
        walkInDocuments: 3000,
      };

      const allowedOptions = {
        sector: ["government", "private"],
        employmentType: ["full-time", "part-time", "internship", "apprenticeship", "contract"],
        workMode: ["on-site", "remote", "hybrid"],
        locationCountry: ["", "IN"],
        remoteApplicantCountry: ["", "IN"],
        applicationMode: APPLICATION_MODES.map(([value]) => value),
        salaryType: SALARY_TYPES.map(([value]) => value),
        salaryPeriod: SALARY_PERIODS.map(([value]) => value),
      };

      const nextData = { ...data };
      const errors = [];

      let count = 0;

      // ==========================================
      // JSON IMPORT FIELD ALIASES
      // ==========================================

      const fieldAliases = {
        applicationUrl: "applyUrl",
        officialWebsite: "officialWebsiteUrl",
      };

      for (const [alias, canonical] of Object.entries(fieldAliases)) {
        if (!Object.hasOwn(imported, alias)) {
          continue;
        }

        if (Object.hasOwn(imported, canonical)) {
          const aliasValue = imported[alias];
          const canonicalValue = imported[canonical];

          const normalizeValue = (value) => (typeof value === "string" ? value.trim() : value);

          if (normalizeValue(aliasValue) !== normalizeValue(canonicalValue)) {
            errors.push(`Conflicting values: ${alias} and ${canonical}. Use only ${canonical}.`);
          }
        } else {
          imported[canonical] = imported[alias];
        }

        // Remove the alias before schema validation.
        delete imported[alias];
      }

      for (const key of Object.keys(imported)) {
        if (!Object.hasOwn(initialData, key)) {
          errors.push(`Unsupported field: ${key}.`);
        }
      }

      for (const key of Object.keys(initialData)) {
        if (!Object.hasOwn(imported, key)) continue;

        if (key === "sourceVerified") {
          errors.push("sourceVerified cannot be imported. Verify the official source manually.");
          continue;
        }

        if (key === "accessibilitySchemaVersion") {
          errors.push(
            "accessibilitySchemaVersion is managed automatically and cannot be imported.",
          );
          continue;
        }

        const value = imported[key];

        try {
          // Structured salary amounts
          if (["salaryAmount", "salaryMin", "salaryMax"].includes(key)) {
            if (value === null || value === "") {
              nextData[key] = "";
            } else {
              if (
                typeof value !== "number" ||
                !Number.isInteger(value) ||
                value < 1 ||
                value > 100000000
              ) {
                throw new Error(`${key} must be an integer between 1 and 100000000, or null.`);
              }

              nextData[key] = String(value);
            }
          }
          // Multiple walk-in schedules
          else if (key === "walkInSchedules") {
            const scheduleError = validateWalkInSchedules(value, true);

            if (scheduleError) {
              throw new Error(scheduleError);
            }

            nextData[key] = buildWalkInSchedulesPayload(value);
          }
          // Post-wise vacancies
          else if (key === "postVacancies") {
            if (value === null) {
              nextData[key] = [];
            } else {
              if (!Array.isArray(value)) {
                throw new Error("postVacancies must be an array.");
              }

              if (value.length > 50) {
                throw new Error("postVacancies cannot contain more than 50 posts.");
              }

              nextData[key] = value.map((post, index) => {
                const label = `postVacancies[${index}]`;

                if (!post || typeof post !== "object" || Array.isArray(post)) {
                  throw new Error(`${label} must be an object.`);
                }

                const allowedKeys = ["postName", "vacancies", "pwbdVacancies", "deafHhVacancies"];

                for (const field of Object.keys(post)) {
                  if (!allowedKeys.includes(field)) {
                    throw new Error(`${label}: Unsupported field ${field}.`);
                  }
                }

                if (
                  typeof post.postName !== "string" ||
                  !post.postName.trim() ||
                  post.postName.trim().length > 150
                ) {
                  throw new Error(`${label}.postName must contain 1 to 150 characters.`);
                }

                const normalized = {
                  postName: post.postName.trim(),
                };

                for (const field of ["vacancies", "pwbdVacancies", "deafHhVacancies"]) {
                  const count = post[field];

                  if (count == null || count === "") {
                    normalized[field] = "";
                    continue;
                  }

                  if (
                    typeof count !== "number" ||
                    !Number.isInteger(count) ||
                    count < 1 ||
                    count > 1000000
                  ) {
                    throw new Error(
                      `${label}.${field} must be an integer between 1 and 1000000, or null.`,
                    );
                  }

                  normalized[field] = String(count);
                }

                return normalized;
              });
            }
          }

          // Three-state accessibility fields
          else if (ACCESSIBILITY_BOOLEAN_FIELDS.includes(key)) {
            if (![true, false, null].includes(value)) {
              throw new Error(`${key} must be true, false or null.`);
            }

            nextData[key] = value;
          }

          // Accessibility numbers and total vacancies
          else if (ACCESSIBILITY_NUMBER_FIELDS.includes(key) || key === "vacancies") {
            const max = key === "minimumDisabilityPercentage" ? 100 : 1000000;

            if (value === null || value === "") {
              nextData[key] = "";
            } else {
              if (
                typeof value !== "number" ||
                !Number.isInteger(value) ||
                value < 1 ||
                value > max
              ) {
                throw new Error(`${key} must be an integer between 1 and ${max}, or null.`);
              }

              nextData[key] = String(value);
            }
          }

          // Text and dropdown fields
          else {
            const nonNullableFields = [
              "title",
              "organization",
              "sector",
              "employmentType",
              "workMode",
            ];

            if (value === null && !nonNullableFields.includes(key)) {
              nextData[key] = "";
              count++;
              continue;
            }

            if (typeof value !== "string") {
              throw new Error(`${key} must be text.`);
            }

            let text = value.trim();

            if (
              [
                "sector",
                "employmentType",
                "workMode",
                "applicationMode",
                "salaryType",
                "salaryPeriod",
              ].includes(key)
            ) {
              text = text.toLowerCase();
            }

            if (["locationCountry", "remoteApplicantCountry"].includes(key)) {
              text = text.toUpperCase();
            }

            if (limits[key] && text.length > limits[key]) {
              throw new Error(`${key} exceeds ${limits[key]} characters.`);
            }

            if (allowedOptions[key] && !allowedOptions[key].includes(text)) {
              throw new Error(
                `Invalid ${key}. Allowed: ${allowedOptions[key]
                  .map((option) => option || "(empty)")
                  .join(", ")}.`,
              );
            }

            // HTTPS URL validation
            if (
              [
                "applyUrl",
                "sourceUrl",
                "notificationUrl",
                "officialWebsiteUrl",
                "applicationFormUrl",
              ].includes(key) &&
              text &&
              !validUrl(text)
            ) {
              throw new Error(`Invalid HTTPS URL: ${key}.`);
            }

            // Application date validation
            if (
              ["applicationStartDate", "deadline", "walkInDate"].includes(key) &&
              text &&
              !validDate(text)
            ) {
              throw new Error(`${key} must use YYYY-MM-DD.`);
            }

            // Application time validation
            if (["deadlineTime", "walkInTime"].includes(key) && text && !validDeadlineTime(text)) {
              throw new Error(`${key} must use HH:mm in 24-hour IST format.`);
            }

            nextData[key] = text;
          }

          count++;
        } catch (error) {
          errors.push(error.message);
        }
      }

      if (!count) {
        errors.push("No supported job fields found.");
      }

      const deadlineError = validateDeadline(nextData);

      if (deadlineError) {
        errors.push(deadlineError);
      }
      if (
        nextData.applicationStartDate &&
        nextData.deadline &&
        nextData.applicationStartDate > nextData.deadline
      ) {
        errors.push("applicationStartDate cannot be after deadline.");
      }

      if (
        !Object.hasOwn(imported, "walkInSchedules") &&
        (Object.hasOwn(imported, "walkInDate") || Object.hasOwn(imported, "walkInTime"))
      ) {
        nextData.walkInSchedules = [];
      }

      const importedScheduleError = validateWalkInSchedules(nextData.walkInSchedules, true);

      if (importedScheduleError) {
        errors.push(importedScheduleError);
      }

      if (Array.isArray(nextData.walkInSchedules) && nextData.walkInSchedules.length) {
        if (nextData.applicationMode !== "walk-in") {
          errors.push("walkInSchedules requires walk-in application mode.");
        }

        if (imported.walkInDate || imported.walkInTime) {
          errors.push("Use walkInSchedules or the single walk-in date and time, not both.");
        }

        nextData.walkInDate = "";
        nextData.walkInTime = "";
      } else if (
        nextData.applicationMode === "walk-in" &&
        nextData.walkInTime &&
        !nextData.walkInDate
      ) {
        errors.push("walkInDate is required when walkInTime is provided.");
      }
      const requiredFields = {
        title: "Job title",
        organization: "Organization",
      };

      for (const [key, label] of Object.entries(requiredFields)) {
        if (!String(nextData[key] ?? "").trim()) {
          errors.push(`${label} is required.`);
        }
      }
      const accessibilityError = validateAccessibility(nextData);

      if (accessibilityError) {
        errors.push(accessibilityError);
      }

      const salaryError = validateSalary(nextData, true);

      if (salaryError) {
        errors.push(salaryError);
      }

      const postVacancyError = validatePostVacancies(nextData, true);

      if (postVacancyError) {
        errors.push(postVacancyError);
      }

      if (
        nextData.pwbdReservation !== true &&
        nextData.postVacancies.some((post) => post.pwbdVacancies || post.deafHhVacancies)
      ) {
        errors.push("postVacancies: Reserved vacancy counts require confirmed PwBD reservation.");
      }

      if (errors.length) {
        showImportErrors([...new Set(errors)]);
        return;
      }

      const confirmed = await showJsonImportPreview(nextData, count);

      if (!confirmed) {
        return;
      }

      nextData.sourceVerified = false;

      data = nextData;

      completedSteps.clear();

      markDirty();

      renderStep(false);

      showMessage(
        `${count} fields imported successfully. Review all steps before saving or publishing.`,
        false,
      );
    } catch (error) {
      const message =
        error instanceof SyntaxError
          ? "Invalid JSON syntax. Check commas, quotation marks and brackets."
          : error.message || "Unable to import recruitment JSON.";

      showImportErrors([message]);
    }
  });

  const actions = element("div", "flex flex-wrap gap-2");

  actions.append(importButton, clearButton);

  const guide = element("details", "rounded-lg border border-blue-200 bg-white p-3");

  const guideTitle = element(
    "summary",
    "cursor-pointer text-xs font-bold text-blue-700",
    "Supported JSON values & format",
  );

  const example = {
    title: "Junior Office Assistant",
    organization: "Example Organization",

    sector: "government",
    employmentType: "full-time",

    location: "Across Himachal Pradesh",
    locationCity: "",
    locationState: "Himachal Pradesh",
    locationCountry: "IN",
    remoteApplicantCountry: "",
    workMode: "on-site",

    qualification: "12th Pass",
    experience: "Fresher",
    ageLimit: "",

    deafEligible: null,
    hhEligible: null,
    pwbdReservation: null,

    writtenInterview: null,
    islSupport: null,
    textCommunication: null,

    disabilityCertificateRequired: null,
    minimumDisabilityPercentage: null,

    pwbdVacancies: null,
    deafHhVacancies: null,

    accessibilityNotes: "",

    description: "Enter the official job description.",
    responsibilities: "",
    skills: "",

    salary: "",
    salaryType: "range",
    salaryAmount: null,
    salaryMin: 20000,
    salaryMax: 35000,
    salaryPeriod: "monthly",
    salaryPayLevel: "",

    vacancies: 15,

    postVacancies: [
      {
        postName: "Junior Office Assistant",
        vacancies: 10,
        pwbdVacancies: null,
        deafHhVacancies: null,
      },
      {
        postName: "Data Entry Operator",
        vacancies: 5,
        pwbdVacancies: null,
        deafHhVacancies: null,
      },
    ],

    applicationFee: "",

    applicationMode: "online",

    applicationStartDate: "",
    deadline: "",
    deadlineTime: "",

    applyUrl: "https://example.com/apply",
    officialWebsiteUrl: "https://example.com",
    notificationUrl: "",
    applicationFormUrl: "",
    sourceUrl: "https://example.com",

    applicationAddress: "",
    applicationInstructions: "",

    walkInDate: "",
    walkInTime: "",
    walkInVenue: "",
    walkInDocuments: "",
    walkInSchedules: [
      "Walk-in schedules: Array of up to 20 schedule objects",
      "Schedule fields: postName, date, time",
      "Schedule date: Required, YYYY-MM-DD",
      "Schedule post name and reporting time: Optional",
      "Use either walkInSchedules or walkInDate/walkInTime",
      "Stipend amount and period may be unspecified",
    ],
    seoTitle: "",
    seoDescription: "",
  };

  const guideText = element(
    "pre",
    "mt-3 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-700",
    [
      "Sector: government, private",
      "Employment: full-time, part-time, internship, apprenticeship, contract",
      "Work mode: on-site, remote, hybrid",
      "Country: IN or empty",
      "Accessibility: true, false or null (without quotes)",
      "true = Confirmed Yes",
      "false = Confirmed No",
      "null = Not Specified or Unverified",
      "PwBD vacancies: Integer from 1 to 1000000, or null",
      "Deaf / HH vacancies: Integer from 1 to 1000000, or null",
      "Minimum disability percentage: Integer from 1 to 100, or null",
      "Accessibility schema version: Managed automatically",
      "Salary type: fixed, range, pay-level, stipend, negotiable, not-disclosed or empty",
      "Salary amounts: Integer from 1 to 100000000, or null",
      "Salary period: hourly, daily, weekly, monthly, yearly or empty",
      "Salary pay level: Text up to 200 characters",
      "Post-wise vacancies: Array of post objects, maximum 50 posts",
      "Post name: Required for each imported post",
      "Post vacancy counts: Integer from 1 to 1000000, or null",
      "Reserved post vacancies require confirmed PwBD reservation",
      "Optional text fields: String, empty string or null",
      "Required import fields: title and organization",
      "Source verification: Must be completed manually",
      "Unsupported fields: Not allowed",
      "Deadline: YYYY-MM-DD",
      "Application mode: online, offline, walk-in, online-offline or empty",
      "Application dates: YYYY-MM-DD",
      "Interview time: HH:mm in 24-hour IST format",
      "Closing time: HH:mm or empty",
      "URLs: HTTPS only",
      "",
      "JSON example:",
      JSON.stringify(example, null, 2),
    ].join("\n"),
  );

  guide.append(guideTitle, guideText);
  guide.append(
    element(
      "p",
      "text-xs leading-5 text-slate-600",
      "Application URL: use applyUrl. The applicationUrl alias is also supported.",
    ),

    element(
      "p",
      "text-xs leading-5 text-slate-600",
      "Official website: use officialWebsiteUrl. The officialWebsite alias is also supported.",
    ),

    element(
      "p",
      "text-xs font-semibold leading-5 text-amber-700",
      "Do not include sourceVerified in JSON. Official source verification must be completed manually.",
    ),
  );
  wrapper.append(heading, help, input, errorBox, actions, guide);
  return wrapper;
}

function renderBasic(container) {
  if (!jobId) {
    container.append(createSmartPaste());
  }
  container.append(
    field({
      key: "title",
      label: "Job title",
      required: true,
      maxLength: 150,
      full: true,
      placeholder: "e.g. Junior Office Assistant",
    }),

    createJobUrlPreview(),

    field({
      key: "organization",
      label: "Organization / Company",
      required: true,
      maxLength: 150,
      full: true,
      placeholder: "Company or government department",
    }),

    choiceCards("sector", "Job sector", [
      {
        value: "government",
        label: "Government",
        icon: "landmark",
      },

      {
        value: "private",
        label: "Private",
        icon: "building-2",
      },
    ]),
  );
}

// ==========================================
// STEP 2: WORK INFORMATION
// ==========================================
function renderWork(container) {
  container.append(
    field({
      key: "location",
      label: "Display location",
      required: true,
      maxLength: 200,
      full: true,
      placeholder: "e.g. Chandigarh, India / Across India / Remote",
    }),

    field({
      key: "employmentType",
      label: "Employment type",
      type: "select",
      full: true,
      options: [
        ["full-time", "Full-time"],
        ["part-time", "Part-time"],
        ["internship", "Internship"],
        ["apprenticeship", "Apprenticeship"],
        ["contract", "Contract"],
      ],
    }),

    choiceCards("workMode", "Work mode", [
      {
        value: "on-site",
        label: "On-site",
        icon: "building",
      },
      {
        value: "remote",
        label: "Remote",
        icon: "laptop",
      },
      {
        value: "hybrid",
        label: "Hybrid",
        icon: "monitor-smartphone",
      },
    ]),

    element(
      "h3",
      "mt-3 text-sm font-bold text-slate-900 sm:col-span-2",
      "Structured location for Google Jobs",
    ),

    field({
      key: "locationCity",
      label: "Workplace city",
      maxLength: 100,
      placeholder: "e.g. Chandigarh",
    }),

    field({
      key: "locationState",
      label: "State / Region",
      maxLength: 100,
      placeholder: "e.g. Chandigarh",
    }),

    field({
      key: "locationCountry",
      label: "Workplace country",
      type: "select",
      full: true,
      options: [
        ["", "Select country / Not applicable"],
        ["IN", "India"],
      ],
    }),

    field({
      key: "remoteApplicantCountry",
      label: "Remote applicant country",
      type: "select",
      full: true,
      options: [
        ["", "Not applicable"],
        ["IN", "India"],
      ],
      help: "Select India only if remote applicants can work from anywhere in India.",
    }),

    element(
      "p",
      "rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-800 sm:col-span-2",
      "City-based jobs: enter the actual city and state. State-wide jobs: enter Across [State Name], select India, enter the state and leave city blank. Nationwide jobs: enter Across India and leave city and state blank. Remote jobs: select the confirmed eligible applicant country.",
    ),
  );
}

// ==========================================
// STEP 3: QUALIFICATIONS
// ==========================================

function renderQualifications(container) {
  container.append(
    field({
      key: "qualification",
      label: "Educational qualification",
      maxLength: 500,
      full: true,
      placeholder: "10th, 12th, ITI, Diploma, Graduate...",
    }),

    field({
      key: "experience",
      label: "Experience",
      maxLength: 200,
      full: true,
      placeholder: "Fresher / 1–2 years",
    }),

    field({
      key: "ageLimit",
      label: "Age limit",
      maxLength: 200,
      full: true,
      placeholder: "As per official notification",
    }),
  );

  const note = element(
    "div",

    "flex items-start gap-2 rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-800 sm:col-span-2",
  );

  note.append(
    icon("info", "mt-0.5 h-4 w-4 shrink-0"),

    element(
      "p",

      "",

      "Use the exact qualification and age requirements from the employer or official recruitment notification.",
    ),
  );

  container.append(note);
}

function accessibilityField(key, label, help = "", onChange = null) {
  const wrapper = element("div", "min-w-0 rounded-xl border border-slate-200 bg-white p-4");

  const labelElement = element("label", "mb-2 block text-sm font-semibold text-slate-800", label);

  labelElement.htmlFor = `field-${key}`;
  labelElement.append(element("span", "ml-2 text-[10px] font-normal text-slate-500", "(Optional)"));
  const select = element(
    "select",
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200",
  );

  select.id = `field-${key}`;
  select.name = key;

  ACCESSIBILITY_OPTIONS.forEach(([value, text]) => {
    const option = document.createElement("option");

    option.value = value;
    option.textContent = text;

    select.append(option);
  });

  // Preserve Boolean and null data types
  select.value = data[key] === true ? "true" : data[key] === false ? "false" : "";

  select.addEventListener("change", () => {
    data[key] = select.value === "true" ? true : select.value === "false" ? false : null;

    markDirty();

    if (typeof onChange === "function") {
      onChange(data[key]);
    }
  });
  wrapper.append(labelElement, select);

  if (help) {
    const helpElement = element("p", "mt-2 text-xs leading-5 text-slate-500", help);

    helpElement.id = `help-${key}`;

    select.setAttribute("aria-describedby", helpElement.id);

    wrapper.append(helpElement);
  }

  return wrapper;
}

// ==========================================
// STEP 4: ACCESSIBILITY
// ==========================================

const reservationFields = element(
  "div",
  "grid min-w-0 grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2",
);
function renderAccessibility(container) {
  // Accessibility guidance
  const notice = element("div", "rounded-xl border border-blue-200 bg-blue-50 p-4 sm:col-span-2");

  notice.append(
    element("h3", "mb-1 text-sm font-bold text-blue-900", "Confirmed accessibility information"),

    element(
      "p",
      "text-xs leading-6 text-blue-800",
      "Select Yes or No only when confirmed by a reliable official source. Otherwise, select Not Specified. PwBD reservation is not mandatory for Deaf or Hard of Hearing candidates to be eligible.",
    ),
  );

  container.append(notice);

  // Disability eligibility
  container.append(
    element("h3", "mt-2 text-sm font-bold text-slate-900 sm:col-span-2", "Disability eligibility"),

    accessibilityField(
      "deafEligible",
      "Deaf candidates eligible",
      "Whether Deaf candidates are confirmed to be eligible.",
    ),

    accessibilityField(
      "hhEligible",
      "Hard of Hearing candidates eligible",
      "Whether Hard of Hearing candidates are confirmed to be eligible.",
    ),

    accessibilityField(
      "pwbdReservation",
      "PwBD reservation available",
      "Whether the recruitment includes PwBD reservation.",
      renderReservationFields,
    ),
  );

  // Accessibility support
  container.append(reservationFields);

  renderReservationFields();
  container.append(
    element(
      "h3",
      "mt-3 border-t border-slate-200 pt-4 text-sm font-bold text-slate-900 sm:col-span-2",
      "Accessibility support",
    ),

    accessibilityField(
      "writtenInterview",
      "Written interview available",
      "Whether a written interview alternative is confirmed.",
    ),

    accessibilityField(
      "islSupport",
      "Indian Sign Language support",
      "Whether ISL interpretation or communication support is confirmed.",
    ),

    accessibilityField(
      "textCommunication",
      "Text-based communication",
      "Whether communication through text is supported.",
    ),
  );

  // Certificate requirements

  const certificateFields = element(
    "div",
    "grid min-w-0 grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2",
  );

  function renderCertificateFields() {
    certificateFields.replaceChildren();

    certificateFields.classList.toggle("hidden", data.disabilityCertificateRequired !== true);

    if (data.disabilityCertificateRequired !== true) {
      return;
    }

    certificateFields.append(
      field({
        key: "minimumDisabilityPercentage",
        label: "Minimum disability percentage (%)",
        type: "number",
        min: 1,
        max: 100,
        placeholder: "Optional",
        help: "Enter the minimum percentage specified in the official recruitment notification. Leave blank if unknown.",
      }),
    );
  }

  container.append(
    element(
      "h3",
      "mt-3 border-t border-slate-200 pt-4 text-sm font-bold text-slate-900 sm:col-span-2",
      "Disability certificate requirements",
    ),

    accessibilityField(
      "disabilityCertificateRequired",
      "Disability certificate required",
      "Whether a disability certificate is required for the relevant eligibility or reservation.",
      renderCertificateFields,
    ),
  );
  container.append(certificateFields);

  renderCertificateFields();
  // Additional accessibility information
  container.append(
    field({
      key: "accessibilityNotes",
      label: "Accessibility notes",
      type: "textarea",
      full: true,
      rows: 4,
      maxLength: 3000,
      placeholder:
        "Enter additional confirmed eligibility, accessibility or accommodation information...",
    }),
  );
}
function renderReservationFields() {
  reservationFields.replaceChildren();

  reservationFields.classList.toggle("hidden", data.pwbdReservation !== true);

  if (data.pwbdReservation !== true) {
    return;
  }

  reservationFields.append(
    field({
      key: "pwbdVacancies",
      label: "Total PwBD reserved vacancies",
      type: "number",
      min: 1,
      max: 1000000,
      placeholder: "Optional",
      help: "Leave blank if the reserved vacancy count is unknown.",
    }),

    field({
      key: "deafHhVacancies",
      label: "Deaf / HH reserved vacancies",
      type: "number",
      min: 1,
      max: 1000000,
      placeholder: "Optional",
      help: "Enter only the confirmed Deaf or Hard of Hearing reserved vacancy count.",
    }),
  );
}

// ==========================================
// STEP 5: JOB DESCRIPTION
// ==========================================

function renderDescription(container) {
  container.append(
    field({
      key: "description",
      label: "Job description",
      type: "textarea",
      required: true,
      rows: 3,
      maxLength: 10000,
      full: true,
      placeholder: "Describe the employment opportunity...",
    }),

    field({
      key: "responsibilities",
      label: "Responsibilities",
      type: "textarea",
      rows: 3,
      maxLength: 5000,
      placeholder: "Main duties and responsibilities...",
    }),

    field({
      key: "skills",
      label: "Required skills",
      type: "textarea",
      rows: 3,
      maxLength: 3000,
      placeholder: "Computer skills, MS Office...",
    }),
  );
}

// ==========================================
// STEP 6: SALARY & VACANCIES
// ==========================================

function renderPostVacancies(container) {
  container.replaceChildren();

  const header = element("div", "flex flex-wrap items-center justify-between gap-2");

  const addButton = element(
    "button",
    "inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700",
  );

  addButton.type = "button";

  addButton.append(icon("plus", "h-4 w-4"), document.createTextNode("Add Post"));

  addButton.addEventListener("click", () => {
    if (busy || data.postVacancies.length >= 50) return;

    data.postVacancies = [
      ...data.postVacancies,
      {
        postName: "",
        vacancies: "",
        pwbdVacancies: "",
        deafHhVacancies: "",
      },
    ];

    markDirty();
    renderPostVacancies(container);

    container.querySelector(`#post-${data.postVacancies.length - 1}-postName`)?.focus();
  });

  addButton.disabled = data.postVacancies.length >= 50;

  header.append(
    element("h3", "text-sm font-bold text-slate-900", "Post-wise vacancies"),
    addButton,
  );

  container.append(
    header,
    element(
      "p",
      "text-xs leading-5 text-slate-500",
      "Optional. Add individual posts only when details are available in the official notification.",
    ),
  );

  if (!data.postVacancies.length) {
    container.append(
      element(
        "p",
        "rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500",
        "No individual posts added.",
      ),
    );
  }

  data.postVacancies.forEach((post, index) => {
    const card = element("div", "space-y-3 rounded-xl border border-slate-200 bg-white p-4");

    const top = element("div", "flex items-center justify-between gap-2");

    const removeButton = element(
      "button",
      "inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline",
    );

    removeButton.type = "button";

    removeButton.setAttribute("aria-label", `Remove post ${index + 1}`);

    removeButton.append(icon("trash-2", "h-4 w-4"), document.createTextNode("Remove"));

    removeButton.addEventListener("click", () => {
      if (busy) return;

      data.postVacancies = data.postVacancies.filter((_, position) => position !== index);

      markDirty();
      renderPostVacancies(container);
      container.querySelector("button")?.focus();
    });

    top.append(
      element("h4", "text-xs font-bold text-slate-800", `Post ${index + 1}`),
      removeButton,
    );

    const fields = element("div", "grid grid-cols-1 gap-3 sm:grid-cols-2");

    function postField(key, label, type = "text") {
      const wrapper = element("div", key === "postName" ? "min-w-0 sm:col-span-2" : "min-w-0");

      const fieldId = `post-${index}-${key}`;

      const labelElement = element(
        "label",
        "mb-1.5 block text-xs font-semibold text-slate-700",
        label,
      );

      labelElement.htmlFor = fieldId;

      const input = element("input", inputClass);

      input.id = fieldId;
      input.type = type;
      input.value = post[key] ?? "";

      if (type === "number") {
        input.min = "1";
        input.max = "1000000";
        input.step = "1";
      } else {
        input.maxLength = 150;
        input.required = true;
      }

      input.addEventListener("input", () => {
        post[key] = input.value;
        markDirty();
      });

      wrapper.append(labelElement, input);

      return wrapper;
    }

    fields.append(
      postField("postName", "Post name (Required)"),
      postField("vacancies", "Total vacancies (Optional)", "number"),
    );

    if (data.pwbdReservation === true) {
      fields.append(
        postField("pwbdVacancies", "PwBD vacancies (Optional)", "number"),
        postField("deafHhVacancies", "Deaf / HH vacancies (Optional)", "number"),
      );
    }

    card.append(top, fields);
    container.append(card);
  });

  renderIcons();
}

function renderVacancySummary(container) {
  container.replaceChildren();

  const total = normalizeAccessibilityNumber(data.vacancies, 1000000);

  const pwbd = normalizeAccessibilityNumber(data.pwbdVacancies, 1000000);

  const deafHh = normalizeAccessibilityNumber(data.deafHhVacancies, 1000000);

  const items = [
    ["Total vacancies", total || "Not specified"],

    [
      "PwBD vacancies",
      data.pwbdReservation === true
        ? pwbd || "Not specified"
        : data.pwbdReservation === false
          ? "No reservation"
          : "Not specified",
    ],

    [
      "Deaf / HH vacancies",
      data.pwbdReservation === true ? deafHh || "Not specified" : "Not specified",
    ],
  ];

  items.forEach(([label, value]) => {
    const card = element("div", "min-w-0 rounded-xl border border-slate-200 bg-white p-3");

    card.append(
      element("p", "text-xs font-medium text-slate-500", label),

      element("p", "mt-2 break-words text-lg font-bold text-slate-900", value),
    );

    container.append(card);
  });
}

function renderSalaryFields(container) {
  container.replaceChildren();

  const type = data.salaryType;

  if (type === "fixed" || type === "stipend") {
    container.append(
      field({
        key: "salaryAmount",
        label: type === "stipend" ? "Stipend amount (₹)" : "Salary amount (₹)",
        type: "number",
        min: 1,
        max: 100000000,
        required: type === "fixed",
        placeholder: type === "stipend" ? "Leave empty if not disclosed" : "e.g. 25000",
        help:
          type === "stipend"
            ? "Enter the amount only if disclosed in the official notification."
            : "",
      }),
    );
  }

  if (type === "range") {
    container.append(
      field({
        key: "salaryMin",
        label: "Minimum salary (₹)",
        type: "number",
        min: 1,
        max: 100000000,
        required: true,
        placeholder: "e.g. 20000",
      }),

      field({
        key: "salaryMax",
        label: "Maximum salary (₹)",
        type: "number",
        min: 1,
        max: 100000000,
        required: true,
        placeholder: "e.g. 35000",
      }),
    );
  }

  if (["fixed", "range", "stipend"].includes(type)) {
    container.append(
      field({
        key: "salaryPeriod",
        label: type === "stipend" ? "Stipend period" : "Salary period",
        type: "select",
        options: SALARY_PERIODS,
        required: type !== "stipend",
        full: true,
        help:
          type === "stipend"
            ? "Select a period only if confirmed by the official notification."
            : "",
      }),
    );
  }

  if (type === "pay-level") {
    container.append(
      field({
        key: "salaryPayLevel",
        label: "Government pay level / Pay scale",
        required: true,
        maxLength: 200,
        full: true,
        placeholder: "e.g. Pay Level 6 (₹35,400–₹1,12,400)",
      }),
    );
  }

  if (!type) {
    container.append(
      field({
        key: "salary",
        label: "Salary / Pay scale",
        maxLength: 200,
        full: true,
        placeholder: "Enter existing salary information, if available",
        help: "Leave empty if salary information is unavailable.",
      }),
    );
  }

  if (["negotiable", "not-disclosed"].includes(type)) {
    container.append(
      element(
        "p",
        "rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600 sm:col-span-2",
        type === "negotiable"
          ? "The employer has confirmed that salary is negotiable."
          : "The employer has not disclosed salary information.",
      ),
    );
  }
}

function renderSalary(container) {
  container.append(
    element("h3", "text-sm font-bold text-slate-900 sm:col-span-2", "Salary information"),
  );

  const salaryTypeField = field({
    key: "salaryType",
    label: "Salary type",
    type: "select",
    options: SALARY_TYPES,
    full: true,
    help: "Select the salary structure confirmed by the employer or official notification.",
  });

  const salaryFields = element(
    "div",
    "grid min-w-0 grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2",
  );

  salaryTypeField.querySelector("select").addEventListener("change", () => {
    renderSalaryFields(salaryFields);
  });

  container.append(salaryTypeField, salaryFields);

  renderSalaryFields(salaryFields);

  container.append(
    element(
      "h3",
      "mt-3 border-t border-slate-200 pt-4 text-sm font-bold text-slate-900 sm:col-span-2",
      "Vacancy information",
    ),
  );

  const vacancySummary = element(
    "div",
    "grid min-w-0 grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3",
  );

  container.append(vacancySummary);

  const totalVacanciesField = field({
    key: "vacancies",
    label: "Total vacancies",
    type: "number",
    min: 1,
    max: 1000000,
    full: true,
    placeholder: "e.g. 150",
    help: "Leave empty if the total number of vacancies is unknown.",
  });

  totalVacanciesField.querySelector("input").addEventListener("input", () => {
    renderVacancySummary(vacancySummary);
  });

  container.append(totalVacanciesField);

  if (data.pwbdReservation === true) {
    const pwbdField = field({
      key: "pwbdVacancies",
      label: "PwBD reserved vacancies",
      type: "number",
      min: 1,
      max: 1000000,
      placeholder: "e.g. 10",
    });

    const deafHhField = field({
      key: "deafHhVacancies",
      label: "Deaf / HH reserved vacancies",
      type: "number",
      min: 1,
      max: 1000000,
      placeholder: "e.g. 4",
    });

    [pwbdField, deafHhField].forEach((wrapper) => {
      wrapper.querySelector("input").addEventListener("input", () => {
        renderVacancySummary(vacancySummary);
      });
    });

    container.append(pwbdField, deafHhField);
  }

  const reservationNotice = element(
    "div",
    "rounded-xl border border-blue-100 bg-blue-50 p-3 sm:col-span-2",
  );

  reservationNotice.append(
    element(
      "p",
      "text-xs leading-5 text-blue-800",
      data.pwbdReservation === true
        ? "Enter reserved vacancy counts only when confirmed by the official notification."
        : "PwBD reservation is not mandatory. Deaf and Hard of Hearing candidates may still be eligible for general vacancies.",
    ),
  );

  const editAccessibility = element(
    "button",
    "mt-2 text-xs font-semibold text-blue-700 hover:underline",
    "Edit accessibility and reservation information",
  );

  editAccessibility.type = "button";

  editAccessibility.addEventListener("click", () => {
    goToStep(3);
  });

  reservationNotice.append(editAccessibility);

  container.append(reservationNotice);

  renderVacancySummary(vacancySummary);

  const postVacancySection = element(
    "div",
    "space-y-3 border-t border-slate-200 pt-4 sm:col-span-2",
  );

  container.append(postVacancySection);

  renderPostVacancies(postVacancySection);

  container.append(
    element(
      "h3",
      "mt-3 border-t border-slate-200 pt-4 text-sm font-bold text-slate-900 sm:col-span-2",
      "Application fee",
    ),

    field({
      key: "applicationFee",
      label: "Application fee",
      maxLength: 300,
      full: true,
      placeholder: "e.g. ₹500 / Free",
      help: "Enter the fee information from the official notification.",
    }),
  );
}

// ==========================================
// STEP 7: APPLICATION
// ==========================================
function renderWalkInSchedules(container, refresh) {
  const section = element(
    "div",
    "space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2",
  );

  const header = element("div", "flex flex-wrap items-center justify-between gap-2");

  const addButton = element(
    "button",
    "rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50",
    "+ Add schedule",
  );

  addButton.type = "button";
  addButton.disabled = data.walkInSchedules.length >= 10;

  addButton.addEventListener("click", () => {
    if (busy || data.walkInSchedules.length >= 10) return;

    let schedules = [...data.walkInSchedules];

    if (!schedules.length && (data.walkInDate || data.walkInTime)) {
      schedules.push({
        postName: "",
        date: data.walkInDate,
        time: data.walkInTime,
      });

      data.walkInDate = "";
      data.walkInTime = "";
    }

    data.walkInSchedules = [
      ...schedules,
      {
        postName: "",
        date: "",
        time: "",
      },
    ];

    markDirty();
    refresh();

    container.querySelector(`#walk-in-${data.walkInSchedules.length - 1}-postName`)?.focus();
  });

  header.append(element("h3", "text-sm font-bold", "Walk-in schedules"), addButton);

  section.append(
    header,
    element(
      "p",
      "text-xs leading-5 text-slate-500",
      "Add separate schedules for different posts. Leave the reporting time empty if it is not specified.",
    ),
  );

  data.walkInSchedules.forEach((schedule, index) => {
    const card = element("div", "space-y-3 rounded-xl border border-slate-200 bg-white p-4");

    const top = element("div", "flex items-center justify-between gap-2");

    const removeButton = element(
      "button",
      "text-xs font-semibold text-red-600 hover:underline",
      "Remove",
    );

    removeButton.type = "button";
    removeButton.setAttribute("aria-label", `Remove schedule ${index + 1}`);

    removeButton.addEventListener("click", () => {
      if (busy) return;

      data.walkInSchedules = data.walkInSchedules.filter((_, position) => position !== index);

      markDirty();
      refresh();

      container.querySelector("button")?.focus();
    });

    top.append(element("h4", "text-sm font-bold", `Schedule ${index + 1}`), removeButton);

    const fields = element("div", "grid grid-cols-1 gap-3 sm:grid-cols-2");

    function scheduleField(key, label, type = "text") {
      const wrapper = element("div", key === "postName" ? "sm:col-span-2" : "min-w-0");

      const input = element("input", inputClass);

      input.id = `walk-in-${index}-${key}`;
      input.type = type;
      input.value = schedule[key] || "";

      if (key === "postName") {
        input.maxLength = 150;
        input.placeholder = "Leave empty for a common schedule";
      }

      if (key === "date") {
        input.required = true;
      }

      const fieldLabel = element(
        "label",
        "mb-1.5 block text-xs font-semibold text-slate-700",
        label,
      );

      fieldLabel.htmlFor = input.id;

      input.addEventListener("input", () => {
        schedule[key] = input.value;
        markDirty();
      });

      wrapper.append(fieldLabel, input);

      return wrapper;
    }

    fields.append(
      scheduleField("postName", "Post name (Optional)"),
      scheduleField("date", "Interview date (Required)", "date"),
      scheduleField("time", "Reporting time (IST)", "time"),
    );

    card.append(top, fields);
    section.append(card);
  });

  container.append(section);
}
function renderApplication(container) {
  // Application mode selector
  container.append(
    field({
      key: "applicationMode",
      label: "Application mode",
      type: "select",
      full: true,
      options: APPLICATION_MODES,
      help: "Select the confirmed application method.",
    }),
  );

  const dynamicFields = element(
    "div",
    "grid min-w-0 grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2",
  );

  function renderApplicationFields() {
    dynamicFields.replaceChildren();

    const mode = data.applicationMode;

    const isOnline = mode === "online" || mode === "online-offline";

    const isOffline = mode === "offline" || mode === "online-offline";

    const isWalkIn = mode === "walk-in";

    // Online application
    if (isOnline || (!mode && data.applyUrl)) {
      dynamicFields.append(
        field({
          key: "applyUrl",
          label: "Application URL",
          type: "url",
          required: isOnline,
          full: true,
          maxLength: 2000,
          placeholder: "https://...",
        }),
      );
    }

    // Offline application
    if (isOffline) {
      dynamicFields.append(
        field({
          key: "applicationFormUrl",
          label: "Application form URL",
          type: "url",
          full: true,
          maxLength: 2000,
          placeholder: "https://...",
        }),

        field({
          key: "applicationAddress",
          label: "Application address",
          type: "textarea",
          required: true,
          full: true,
          rows: 3,
          maxLength: 3000,
          placeholder: "Enter the official postal address...",
        }),
      );
    }

    // Walk-in interview
    if (isWalkIn) {
      if (!data.walkInSchedules.length) {
        dynamicFields.append(
          field({
            key: "walkInDate",
            label: "Interview date",
            type: "date",
            required: true,
          }),

          field({
            key: "walkInTime",
            label: "Interview time (IST)",
            type: "time",
          }),
        );
      }

      renderWalkInSchedules(dynamicFields, renderApplicationFields);

      dynamicFields.append(
        field({
          key: "walkInVenue",
          label: "Interview venue",
          type: "textarea",
          required: true,
          full: true,
          rows: 3,
          maxLength: 3000,
          placeholder: "Enter the official interview venue...",
        }),

        field({
          key: "walkInDocuments",
          label: "Required documents",
          type: "textarea",
          full: true,
          rows: 3,
          maxLength: 3000,
          placeholder: "Resume, certificates, ID proof...",
        }),
      );
    }
    // Unspecified application mode
    if (!mode) {
      dynamicFields.append(
        element(
          "p",
          "rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-800 sm:col-span-2",
          "Application mode is not specified. Select a mode only when confirmed by the official recruitment source.",
        ),
      );
    }
  }

  container.append(dynamicFields);

  renderApplicationFields();

  const modeSelect = container.querySelector("#field-applicationMode");

  modeSelect.addEventListener("change", renderApplicationFields);

  // Common application fields
  container.append(
    field({
      key: "applicationStartDate",
      label: "Application start date",
      type: "date",
    }),

    field({
      key: "deadline",
      label: "Application deadline",
      type: "date",
      help: "Leave blank if no deadline is confirmed.",
    }),

    field({
      key: "deadlineTime",
      label: "Closing time (IST)",
      type: "time",
      help: "Optional. Leave blank for end-of-day expiry.",
    }),

    field({
      key: "officialWebsiteUrl",
      label: "Official website URL",
      type: "url",
      maxLength: 2000,
      placeholder: "https://...",
    }),

    field({
      key: "notificationUrl",
      label: "Official notification / PDF URL",
      type: "url",
      maxLength: 2000,
      placeholder: "https://...",
    }),

    field({
      key: "sourceUrl",
      label: "Official recruitment source",
      type: "url",
      required: true,
      maxLength: 2000,
      placeholder: "https://...",
    }),

    field({
      key: "applicationInstructions",
      label: "Application instructions",
      type: "textarea",
      full: true,
      rows: 4,
      maxLength: 5000,
      placeholder: "Explain how candidates should apply...",
    }),
  );

  // Official source verification
  const verification = checkboxCard(
    "sourceVerified",
    "Official source verified",
    "I checked the vacancy, eligibility, deadline and application information.",
  );

  verification.classList.add("sm:col-span-2");

  container.append(verification);
}

// ==========================================
// STEP 8: COMPACT REVIEW
// ==========================================

function reviewSection(title, summary, stepIndex) {
  const button = element(
    "button",

    "flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:border-blue-300 hover:bg-blue-50",
  );

  button.type = "button";

  const iconBox = element(
    "div",

    "shrink-0 rounded-lg bg-slate-100 p-2 text-blue-600",
  );

  iconBox.append(icon(steps[stepIndex].icon, "h-4 w-4"));

  const content = element("div", "min-w-0 flex-1");

  content.append(
    element("p", "text-xs font-bold", title),

    element(
      "p",

      "mt-1 truncate text-[11px] text-slate-500",

      summary || "Not specified",
    ),
  );

  button.append(
    iconBox,

    content,

    icon("pencil", "h-3.5 w-3.5 shrink-0 text-slate-400"),
  );

  button.addEventListener("click", () => {
    goToStep(stepIndex);
  });

  return button;
}

function renderApplicationReview(container) {
  const mode = data.applicationMode || "";

  const modeLabel = APPLICATION_MODES.find(([value]) => value === mode)?.[1] || "Not Specified";

  const isOnline = mode === "online" || mode === "online-offline";

  const isOffline = mode === "offline" || mode === "online-offline";

  const isWalkIn = mode === "walk-in";

  const card = element("div", "rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2");

  const heading = element("h3", "mb-3 text-sm font-bold text-slate-900", "Application details");

  const details = element("dl", "grid grid-cols-1 gap-3 sm:grid-cols-2");

  function addDetail(label, value) {
    const text = String(value ?? "").trim();

    if (!text) return;

    const row = element("div", "min-w-0 rounded-lg bg-slate-50 p-3");

    row.append(
      element("dt", "mb-1 text-xs font-semibold text-slate-500", label),
      element("dd", "whitespace-pre-wrap break-all text-sm text-slate-800", text),
    );

    details.append(row);
  }

  // Common application information
  addDetail("Application mode", modeLabel);

  addDetail("Application start date", data.applicationStartDate);

  addDetail("Application deadline", data.deadline || "Not specified");

  if (data.deadline) {
    addDetail("Closing time", data.deadlineTime ? `${data.deadlineTime} IST` : "End of day (IST)");
  }

  // Online application
  if (isOnline || (!mode && data.applyUrl)) {
    addDetail("Application URL", data.applyUrl);
  }

  // Offline application
  if (isOffline) {
    addDetail("Application form URL", data.applicationFormUrl);

    addDetail("Application address", data.applicationAddress);
  }

  // Walk-in interview
  if (isWalkIn) {
    if (data.walkInSchedules.length) {
      data.walkInSchedules.forEach((schedule, index) => {
        addDetail(
          `Schedule ${index + 1} — ${schedule.postName || "Common interview"}`,
          [
            schedule.date || "Date not specified",
            schedule.time ? `${schedule.time} IST` : "Reporting time not specified",
          ].join("\n"),
        );
      });
    } else {
      addDetail("Interview date", data.walkInDate);

      addDetail("Interview time", data.walkInTime ? `${data.walkInTime} IST` : "");
    }

    addDetail("Interview venue", data.walkInVenue);

    addDetail("Required documents", data.walkInDocuments);
  }

  // Official links
  addDetail("Official website", data.officialWebsiteUrl);
  addDetail("Official notification", data.notificationUrl);
  addDetail("Official source", data.sourceUrl);

  addDetail("Application instructions", data.applicationInstructions);

  card.append(heading, details);

  container.append(card);
}
function getAccessibilityLabel(value) {
  if (value === true) return "Yes";
  if (value === false) return "No";

  return "Not Specified";
}

function renderAccessibilityReview(container) {
  const card = element(
    "div",
    "space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2",
  );

  card.append(
    element("h3", "text-sm font-bold text-slate-900", "Disability & Accessibility Details"),
  );

  function addGroup(title) {
    card.append(
      element("h4", "border-b border-slate-100 pb-2 text-xs font-bold text-slate-500", title),
    );
  }

  function addRow(label, value, isStatus = false) {
    const row = element("div", "flex flex-wrap items-center justify-between gap-2");

    row.append(element("span", "text-sm text-slate-700", label));

    let classes = "text-xs font-semibold";

    if (isStatus) {
      classes +=
        value === true
          ? " rounded-full bg-emerald-50 px-3 py-1 text-emerald-700"
          : value === false
            ? " rounded-full bg-slate-100 px-3 py-1 text-slate-700"
            : " rounded-full bg-amber-50 px-3 py-1 text-amber-700";
    }

    row.append(element("span", classes, isStatus ? getAccessibilityLabel(value) : String(value)));

    card.append(row);
  }

  // Disability eligibility
  addGroup("Disability eligibility");

  addRow("Deaf candidates eligible", data.deafEligible, true);
  addRow("Hard of Hearing candidates eligible", data.hhEligible, true);
  addRow("PwBD reservation available", data.pwbdReservation, true);

  // Reserved vacancies
  if (data.pwbdReservation === true) {
    if (data.pwbdVacancies) {
      addRow("PwBD reserved vacancies", data.pwbdVacancies);
    }

    if (data.deafHhVacancies) {
      addRow("Deaf / HH reserved vacancies", data.deafHhVacancies);
    }
  }

  // Accessibility support
  addGroup("Accessibility support");

  addRow("Written interview", data.writtenInterview, true);
  addRow("Indian Sign Language support", data.islSupport, true);
  addRow("Text-based communication", data.textCommunication, true);

  // Certificate requirements
  addGroup("Disability certificate requirements");

  addRow("Disability certificate required", data.disabilityCertificateRequired, true);

  if (data.disabilityCertificateRequired === true && data.minimumDisabilityPercentage) {
    addRow("Minimum disability percentage", `${data.minimumDisabilityPercentage}%`);
  }

  // Accessibility notes
  if (data.accessibilityNotes.trim()) {
    addGroup("Accessibility notes");

    card.append(
      element(
        "p",
        "whitespace-pre-wrap break-words text-sm leading-6 text-slate-700",
        data.accessibilityNotes,
      ),
    );
  }

  card.append(
    element(
      "p",
      "rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-800",
      "Not Specified means the information has not been confirmed. Absence of PwBD reservation does not automatically mean Deaf or Hard of Hearing candidates are ineligible.",
    ),
  );

  container.append(card);
}

// ==========================================
// STEP 9: SEARCH ENGINE OPTIMIZATION
// ==========================================

function renderSEO(container) {
  container.append(
    element(
      "div",
      "rounded-xl border border-blue-200 bg-blue-50 p-4 sm:col-span-2",
      "SEO information is optional. Leave these fields empty to use automatically generated search engine information.",
    ),

    field({
      key: "seoTitle",
      label: "SEO title",
      maxLength: 70,
      full: true,
      placeholder: "Automatically generated if empty",
      help: "Maximum 70 characters.",
    }),

    field({
      key: "seoDescription",
      label: "SEO description",
      type: "textarea",
      rows: 4,
      maxLength: 160,
      full: true,
      placeholder: "Automatically generated if empty",
      help: "Maximum 160 characters.",
    }),

    element(
      "p",
      "rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600 sm:col-span-2",
      "Use accurate recruitment information. Avoid misleading claims, unnecessary keywords and unverified accessibility details.",
    ),
  );
}

function renderPublishingChecklist(container) {
  const checklist = element("div", "rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2");

  const results = steps.slice(0, TOTAL_STEPS - 1).map((step, index) => ({
    label: step.label,
    index,
    error: validateStep(index, true),
  }));

  const pending = results.filter((item) => item.error);

  checklist.append(
    element("h3", "text-sm font-bold text-slate-900", "Publishing readiness"),

    element(
      "p",
      "mt-1 mb-4 text-xs text-slate-500",
      pending.length
        ? `${pending.length} section(s) require attention before publishing.`
        : "All section validation checks passed.",
    ),
  );

  results.forEach((item) => {
    const button = element(
      "button",
      "mb-2 flex w-full items-start gap-3 rounded-lg border border-slate-200 p-3 text-left hover:bg-slate-50",
    );

    button.type = "button";

    const indicator = icon(
      item.error ? "alert-circle" : "check-circle",
      item.error ? "h-5 w-5 shrink-0 text-amber-600" : "h-5 w-5 shrink-0 text-emerald-600",
    );

    const content = element("div", "min-w-0 flex-1");

    content.append(
      element("p", "text-xs font-semibold text-slate-800", item.label),

      element(
        "p",
        item.error ? "mt-1 text-xs text-amber-700" : "mt-1 text-xs text-slate-500",
        item.error || "Validation passed",
      ),
    );

    button.append(indicator, content, icon("pencil", "h-4 w-4 shrink-0 text-slate-400"));

    button.addEventListener("click", () => {
      goToStep(item.index);
    });

    checklist.append(button);
  });

  container.append(checklist);
}

function renderSalaryVacancyReview(container) {
  const section = element(
    "div",
    "space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2",
  );

  section.append(element("h3", "text-sm font-bold text-slate-900", "Salary & vacancy information"));

  const salaryType =
    SALARY_TYPES.find(([value]) => value === data.salaryType)?.[1] || "Not Specified";

  const items = [
    ["Salary type", salaryType],
    ["Salary / Pay scale", formatSalaryText(data) || "Not specified"],
    ["Total vacancies", data.vacancies || "Not specified"],
  ];

  if (data.pwbdReservation === true) {
    items.push(
      ["PwBD vacancies", data.pwbdVacancies || "Not specified"],
      ["Deaf / HH vacancies", data.deafHhVacancies || "Not specified"],
    );
  }

  const summary = element("div", "grid grid-cols-1 gap-3 sm:grid-cols-2");

  items.forEach(([label, value]) => {
    const item = element("div", "min-w-0 rounded-lg bg-slate-50 p-3");

    item.append(
      element("p", "text-xs text-slate-500", label),
      element("p", "mt-1 break-words text-sm font-semibold text-slate-900", value),
    );

    summary.append(item);
  });

  section.append(summary);

  if (Array.isArray(data.postVacancies) && data.postVacancies.length) {
    section.append(
      element(
        "h4",
        "border-t border-slate-200 pt-3 text-xs font-bold text-slate-800",
        "Post-wise vacancies",
      ),
    );

    data.postVacancies.forEach((post, index) => {
      const card = element("div", "space-y-2 rounded-lg border border-slate-200 p-3");

      card.append(
        element(
          "p",
          "break-words text-sm font-semibold text-slate-900",
          `${index + 1}. ${post.postName || "Unnamed post"}`,
        ),
        element(
          "p",
          "text-xs text-slate-600",
          `Total vacancies: ${post.vacancies || "Not specified"}`,
        ),
      );

      if (data.pwbdReservation === true) {
        card.append(
          element(
            "p",
            "text-xs text-slate-600",
            `PwBD vacancies: ${post.pwbdVacancies || "Not specified"}`,
          ),
          element(
            "p",
            "text-xs text-slate-600",
            `Deaf / HH vacancies: ${post.deafHhVacancies || "Not specified"}`,
          ),
        );
      }

      section.append(card);
    });
  }

  const editButton = element(
    "button",
    "inline-flex items-center gap-2 text-xs font-semibold text-blue-600 hover:underline",
  );

  editButton.type = "button";

  editButton.append(icon("pencil", "h-4 w-4"), document.createTextNode("Edit salary & vacancies"));

  editButton.addEventListener("click", () => {
    goToStep(5);
  });

  section.append(editButton);
  container.append(section);
}

function renderReview(container) {
  const header = element(
    "div",

    "rounded-xl border border-blue-100 bg-blue-50 p-3 sm:col-span-2",
  );

  header.append(
    element(
      "p",

      "text-[10px] font-bold uppercase tracking-wider text-blue-600",

      `${capitalize(data.sector)} job`,
    ),

    element(
      "h3",

      "mt-1 break-words text-lg font-extrabold",

      data.title || "Untitled vacancy",
    ),

    element(
      "p",

      "mt-1 break-words text-xs text-slate-600",

      data.organization || "Organization not entered",
    ),
  );

  container.append(header);
  renderPublishingChecklist(container);
  renderSalaryVacancyReview(container);
  // GOOGLE SEARCH PREVIEW
  const seoPreview = element(
    "div",
    "rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2",
  );

  const seoTitle = data.seoTitle.trim() || `${data.title} | ${data.organization} | DeafJobs.in`;

  const seoDescription = (
    data.seoDescription.trim() ||
    data.description.trim() ||
    `${data.title} at ${data.organization}`
  )
    .replace(/\s+/g, " ")
    .slice(0, 160);

  seoPreview.append(
    element("p", "mb-3 text-xs font-bold text-slate-500", "GOOGLE SEARCH PREVIEW"),

    element(
      "p",
      "text-xs text-slate-600",
      `https://deafjobs.in/jobs/${savedJobSlug || generateJobSlug(data.title)}`,
    ),

    element("h3", "mt-1 break-words text-lg font-medium text-blue-800", seoTitle),

    element("p", "mt-1 break-words text-sm leading-6 text-slate-600", seoDescription),

    element("p", "mt-3 text-xs text-slate-400", "Preview only. Google may display different text."),
  );

  container.append(seoPreview);

  renderJobMediaReview(container);
  const accessibilityCount = ACCESSIBILITY_BOOLEAN_FIELDS.filter(
    (key) => data[key] === true || data[key] === false,
  ).length;

  const accessibilityUnknownCount = ACCESSIBILITY_BOOLEAN_FIELDS.length - accessibilityCount;

  container.append(
    reviewSection(
      "Basic information",

      data.organization,

      0,
    ),

    reviewSection(
      "Work information",

      `${data.location || "No location"} · ${data.employmentType}`,

      1,
    ),

    reviewSection(
      "Qualifications",

      data.qualification,

      2,
    ),

    reviewSection(
      "Accessibility",
      `${accessibilityCount} specified · ${accessibilityUnknownCount} not specified`,
      3,
    ),

    reviewSection(
      "Job description",

      data.description || "Description missing",

      4,
    ),

    reviewSection(
      "Salary & vacancies",

      data.salary || "Salary not specified",

      5,
    ),

    reviewSection(
      "Application",

      APPLICATION_MODES.find(([value]) => value === data.applicationMode)?.[1] || "Not Specified",

      6,
    ),
  );
  renderAccessibilityReview(container);
  renderApplicationReview(container);
  const verification = element(
    "div",

    data.sourceVerified
      ? "flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-700"
      : "flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-700",
  );

  verification.append(
    icon(
      data.sourceVerified ? "shield-check" : "alert-circle",

      "h-5 w-5 shrink-0",
    ),

    element(
      "p",

      "text-xs font-semibold",

      data.sourceVerified ? "Official source verified" : "Source verification required",
    ),
  );

  container.append(verification);
}
function renderMedia(container) {
  renderJobMedia(container, () => {
    markDirty();
  });
}
// ==========================================
// VALIDATION HELPERS
// ==========================================

function validUrl(value) {
  try {
    const url = new URL(value.trim());

    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validDeadlineTime(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validateDeadline(job, publishing = false) {
  if (job.deadline && !validDate(job.deadline)) {
    return "Enter a valid application deadline.";
  }

  if (job.deadlineTime) {
    if (!job.deadline) {
      return "Select a deadline date before entering the closing time.";
    }

    if (!validDeadlineTime(job.deadlineTime)) {
      return "Enter a valid closing time in IST.";
    }
  }

  if (publishing && job.deadline) {
    const time = job.deadlineTime ? `${job.deadlineTime}:00` : "23:59:59";

    const deadline = Date.parse(`${job.deadline}T${time}+05:30`);

    if (!Number.isFinite(deadline) || Date.now() >= deadline) {
      return "The application deadline has already passed.";
    }
  }

  return "";
}

function validVacancies() {
  if (data.vacancies === "") return true;

  const number = Number(data.vacancies);

  return Number.isInteger(number) && number >= 1 && number <= 1000000;
}

// ==========================================
// STEP VALIDATION
// ==========================================
function validateWalkInSchedules(schedules, requireDate = true) {
  if (!Array.isArray(schedules) || schedules.length > 10) {
    return "walkInSchedules must be an array of up to 10 schedules.";
  }

  for (const [index, schedule] of schedules.entries()) {
    const label = `walkInSchedules[${index}]`;

    if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) {
      return `${label} must be an object.`;
    }

    for (const key of Object.keys(schedule)) {
      if (!["postName", "date", "time"].includes(key)) {
        return `${label}: Unsupported field ${key}.`;
      }

      if (typeof schedule[key] !== "string") {
        return `${label}.${key} must be text.`;
      }
    }

    const postName = (schedule.postName ?? "").trim();
    const date = (schedule.date ?? "").trim();
    const time = (schedule.time ?? "").trim();

    if (postName.length > 150) {
      return `${label}.postName cannot exceed 150 characters.`;
    }

    if ((requireDate || date || time) && !validDate(date)) {
      return `${label}.date must be a valid YYYY-MM-DD date.`;
    }

    if (time && !validDeadlineTime(time)) {
      return `${label}.time must use HH:mm in IST.`;
    }
  }

  return "";
}

function buildWalkInSchedulesPayload(schedules) {
  return schedules.map((schedule) => ({
    postName: (schedule.postName ?? "").trim(),
    date: (schedule.date ?? "").trim(),
    time: (schedule.time ?? "").trim(),
  }));
}
function validateApplication(job, publishing = false) {
  const mode = job.applicationMode || "";

  const validModes = APPLICATION_MODES.map(([value]) => value);

  if (!validModes.includes(mode)) {
    return "Select a valid application mode.";
  }

  const isOnline = mode === "online" || mode === "online-offline";

  const isOffline = mode === "offline" || mode === "online-offline";

  const isWalkIn = mode === "walk-in";

  // Online application validation
  if (isOnline && !validUrl(job.applyUrl)) {
    return "Enter a valid HTTPS application URL.";
  }

  // Offline application validation
  if (isOffline && !job.applicationAddress.trim()) {
    return "Enter the offline application address.";
  }
  // Walk-in interview validation
  if (isWalkIn) {
    const scheduleError = validateWalkInSchedules(job.walkInSchedules, true);

    if (scheduleError) {
      return scheduleError;
    }

    const schedules = job.walkInSchedules.length
      ? job.walkInSchedules
      : [
          {
            date: job.walkInDate,
            time: job.walkInTime,
          },
        ];

    if (!job.walkInVenue.trim()) {
      return "Enter the walk-in interview venue.";
    }

    for (const schedule of schedules) {
      if (!validDate(schedule.date)) {
        return "Enter a valid walk-in interview date.";
      }

      if (schedule.time && !validDeadlineTime(schedule.time)) {
        return "Enter a valid walk-in interview time.";
      }
    }

    if (publishing) {
      const hasUpcomingSchedule = schedules.some((schedule) => {
        const time = schedule.time ? `${schedule.time}:00` : "23:59:59";

        const interviewDate = Date.parse(`${schedule.date}T${time}+05:30`);

        return Number.isFinite(interviewDate) && interviewDate > Date.now();
      });

      if (!hasUpcomingSchedule) {
        return "All walk-in interview schedules have already passed.";
      }
    }
  }
  // Official recruitment source
  if (!validUrl(job.sourceUrl)) {
    return "Enter a valid HTTPS official source URL.";
  }

  // Optional URL validation
  const optionalUrls = [
    ["officialWebsiteUrl", "official website"],
    ["notificationUrl", "notification"],
  ];

  if (isOnline || !mode) {
    optionalUrls.push(["applyUrl", "application"]);
  }

  if (isOffline) {
    optionalUrls.push(["applicationFormUrl", "application form"]);
  }

  for (const [key, label] of optionalUrls) {
    const value = String(job[key] ?? "").trim();

    if (value && !validUrl(value)) {
      return `Enter a valid HTTPS ${label} URL.`;
    }
  }

  // Application start date validation
  if (job.applicationStartDate && !validDate(job.applicationStartDate)) {
    return "Enter a valid application start date.";
  }

  // Existing deadline validation
  const deadlineError = validateDeadline(job, publishing);

  if (deadlineError) {
    return deadlineError;
  }

  // Date relationship validation
  if (job.applicationStartDate && job.deadline && job.applicationStartDate > job.deadline) {
    return "Application start date cannot be after the deadline.";
  }

  // Official verification
  if (publishing && !job.sourceVerified) {
    return "Verify the official source before publishing.";
  }

  return "";
}

function validateAccessibility(job) {
  // Validate three-state accessibility values
  for (const key of ACCESSIBILITY_BOOLEAN_FIELDS) {
    if (![true, false, null].includes(job[key])) {
      return `${key} must be Yes, No or Not Specified.`;
    }
  }

  function validOptionalInteger(value, min, max) {
    if (value === "" || value === null) {
      return true;
    }

    const text = String(value).trim();

    if (!/^\d+$/.test(text)) {
      return false;
    }

    const number = Number(text);

    return Number.isInteger(number) && number >= min && number <= max;
  }

  // Reserved vacancy validation
  if (job.pwbdReservation === true) {
    if (!validOptionalInteger(job.pwbdVacancies, 1, 1000000)) {
      return "PwBD vacancies must be an integer between 1 and 1000000.";
    }

    if (!validOptionalInteger(job.deafHhVacancies, 1, 1000000)) {
      return "Deaf / HH vacancies must be an integer between 1 and 1000000.";
    }

    const total = Number(job.vacancies);
    const pwbd = Number(job.pwbdVacancies);
    const deafHh = Number(job.deafHhVacancies);

    // PwBD vacancies cannot exceed total vacancies
    if (total > 0 && pwbd > total) {
      return "PwBD vacancies cannot exceed total vacancies.";
    }

    // Deaf / HH vacancies cannot exceed total vacancies
    if (total > 0 && deafHh > total) {
      return "Deaf / HH vacancies cannot exceed total vacancies.";
    }

    // Deaf / HH vacancies cannot exceed PwBD vacancies
    if (pwbd > 0 && deafHh > pwbd) {
      return "Deaf / HH vacancies cannot exceed PwBD vacancies.";
    }
  }

  // Disability percentage validation
  if (job.disabilityCertificateRequired === true) {
    if (!validOptionalInteger(job.minimumDisabilityPercentage, 1, 100)) {
      return "Minimum disability percentage must be an integer between 1 and 100.";
    }
  }

  return "";
}

function validateSalary(job, publishing = true) {
  const type = job.salaryType || "";

  if (!SALARY_TYPES.some(([value]) => value === type)) {
    return "Invalid salary type.";
  }

  const hasValue = (value) => String(value ?? "").trim() !== "";

  function validAmount(value) {
    const text = String(value ?? "").trim();

    if (!/^\d+$/.test(text)) {
      return false;
    }

    const number = Number(text);

    return Number.isInteger(number) && number >= 1 && number <= 100000000;
  }

  // Fixed salary requires an amount when publishing.
  if (type === "fixed") {
    if ((publishing || hasValue(job.salaryAmount)) && !validAmount(job.salaryAmount)) {
      return "Enter a valid salary amount.";
    }
  }

  // Stipend amount is optional.
  if (type === "stipend") {
    if (hasValue(job.salaryAmount) && !validAmount(job.salaryAmount)) {
      return "Enter a valid stipend amount or leave it empty.";
    }
  }

  // Salary range validation.
  if (type === "range") {
    if ((publishing || hasValue(job.salaryMin)) && !validAmount(job.salaryMin)) {
      return "Enter a valid minimum salary.";
    }

    if ((publishing || hasValue(job.salaryMax)) && !validAmount(job.salaryMax)) {
      return "Enter a valid maximum salary.";
    }

    if (
      hasValue(job.salaryMin) &&
      hasValue(job.salaryMax) &&
      Number(job.salaryMin) > Number(job.salaryMax)
    ) {
      return "Minimum salary cannot exceed maximum salary.";
    }
  }

  // Validate salary period.
  if (["fixed", "range", "stipend"].includes(type)) {
    const validPeriod = SALARY_PERIODS.some(([value]) => value && value === job.salaryPeriod);

    const periodRequired = publishing && type !== "stipend";

    if ((periodRequired || hasValue(job.salaryPeriod)) && !validPeriod) {
      return "Select a valid salary period.";
    }
  }

  // Government pay scale validation.
  if (type === "pay-level") {
    const payLevel = String(job.salaryPayLevel ?? "").trim();

    if (publishing && !payLevel) {
      return "Enter the government pay level or pay scale.";
    }

    if (payLevel.length > 200) {
      return "Pay scale cannot exceed 200 characters.";
    }
  }

  return "";
}

function validatePostVacancies(job, publishing = true) {
  const posts = job.postVacancies;

  if (!Array.isArray(posts)) {
    return "Post-wise vacancies must be an array.";
  }

  if (posts.length > 50) {
    return "A maximum of 50 posts is allowed.";
  }

  const hasValue = (value) => String(value ?? "").trim() !== "";

  function validCount(value) {
    if (!hasValue(value)) return true;

    if (!["string", "number"].includes(typeof value)) {
      return false;
    }

    const number = Number(value);

    return Number.isInteger(number) && number >= 1 && number <= 1000000;
  }

  let totalSum = 0;
  let pwbdSum = 0;
  let deafHhSum = 0;

  for (let index = 0; index < posts.length; index++) {
    const post = posts[index];
    const label = `Post ${index + 1}`;

    if (!post || typeof post !== "object" || Array.isArray(post)) {
      return `${label}: Invalid post information.`;
    }

    const name = String(post.postName ?? "").trim();

    if (publishing && !name) {
      return `${label}: Post name is required.`;
    }

    if (name.length > 150) {
      return `${label}: Post name exceeds 150 characters.`;
    }

    const keys = ["vacancies"];

    if (job.pwbdReservation === true) {
      keys.push("pwbdVacancies", "deafHhVacancies");
    }

    for (const key of keys) {
      if (!validCount(post[key])) {
        return `${label}: ${key} must be a whole number between 1 and 1000000.`;
      }
    }

    const total = Number(post.vacancies || 0);

    totalSum += total;

    if (job.pwbdReservation === true) {
      const pwbd = Number(post.pwbdVacancies || 0);
      const deafHh = Number(post.deafHhVacancies || 0);

      if (hasValue(post.vacancies) && pwbd > total) {
        return `${label}: PwBD vacancies cannot exceed total vacancies.`;
      }

      if (hasValue(post.vacancies) && deafHh > total) {
        return `${label}: Deaf / HH vacancies cannot exceed total vacancies.`;
      }

      if (hasValue(post.pwbdVacancies) && deafHh > pwbd) {
        return `${label}: Deaf / HH vacancies cannot exceed PwBD vacancies.`;
      }

      pwbdSum += pwbd;
      deafHhSum += deafHh;
    }
  }

  if (hasValue(job.vacancies) && totalSum > Number(job.vacancies)) {
    return "Combined post-wise vacancies cannot exceed total vacancies.";
  }

  if (job.pwbdReservation === true) {
    if (hasValue(job.pwbdVacancies) && pwbdSum > Number(job.pwbdVacancies)) {
      return "Combined post-wise PwBD vacancies cannot exceed total PwBD vacancies.";
    }

    if (hasValue(job.deafHhVacancies) && deafHhSum > Number(job.deafHhVacancies)) {
      return "Combined post-wise Deaf / HH vacancies cannot exceed total Deaf / HH vacancies.";
    }

    if (hasValue(job.vacancies) && Math.max(pwbdSum, deafHhSum) > Number(job.vacancies)) {
      return "Combined reserved vacancies cannot exceed total vacancies.";
    }

    if (hasValue(job.pwbdVacancies) && deafHhSum > Number(job.pwbdVacancies)) {
      return "Combined Deaf / HH vacancies cannot exceed total PwBD vacancies.";
    }
  }

  return "";
}

function validateStep(index, publishing = false) {
  switch (index) {
    case 0:
      if (!data.title.trim()) {
        return "Please enter the job title.";
      }

      if (!data.organization.trim()) {
        return "Please enter the organization name.";
      }

      if (!["government", "private"].includes(data.sector)) {
        return "Select a valid job sector.";
      }

      break;

    case 1:
      if (!data.location.trim()) {
        return "Please enter the job location.";
      }

      if (
        !["full-time", "part-time", "internship", "apprenticeship", "contract"].includes(
          data.employmentType,
        )
      ) {
        return "Select a valid employment type.";
      }

      if (!["on-site", "remote", "hybrid"].includes(data.workMode)) {
        return "Select a valid work mode.";
      }

      if (publishing) {
        if (data.workMode === "remote") {
          if (data.remoteApplicantCountry !== "IN") {
            return "Confirm the eligible remote applicant country.";
          }
        } else {
          if (data.locationCountry !== "IN") {
            return "Select the workplace country.";
          }

          const nationwide =
            data.workMode === "on-site" &&
            data.location.trim().toLowerCase() === "across india" &&
            !data.locationCity.trim() &&
            !data.locationState.trim();

          const statewide =
            data.workMode === "on-site" &&
            !data.locationCity.trim() &&
            Boolean(data.locationState.trim()) &&
            data.location.trim().toLowerCase() ===
              `across ${data.locationState.trim().toLowerCase()}`;

          if (!nationwide && !statewide) {
            if (!data.locationCity.trim()) {
              return "Enter the actual workplace city.";
            }

            if (!data.locationState.trim()) {
              return "Enter the workplace state or region.";
            }
          }
        }
      }

      break;

    case 3: {
      const accessibilityError = validateAccessibility(data);

      if (accessibilityError) {
        return accessibilityError;
      }

      break;
    }
    case 4:
      if (!data.description.trim()) {
        return "Please enter the job description.";
      }

      break;

    case 5:
      if (!validVacancies()) {
        return "Enter a valid number of vacancies.";
      }
      {
        const accessibilityError = validateAccessibility(data);

        if (accessibilityError) {
          return accessibilityError;
        }
      }

      const salaryError = validateSalary(data, true);

      if (salaryError) {
        return salaryError;
      }

      const postVacancyError = validatePostVacancies(data, true);

      if (postVacancyError) {
        return postVacancyError;
      }

      break;

    case 6: {
      const applicationError = validateApplication(data, publishing);

      if (applicationError) {
        return applicationError;
      }

      break;
    }

    case 8: {
      if (String(data.seoTitle ?? "").trim().length > 70) {
        return "SEO title cannot exceed 70 characters.";
      }

      if (String(data.seoDescription ?? "").trim().length > 160) {
        return "SEO description cannot exceed 160 characters.";
      }

      break;
    }
  }

  return "";
}

function validatePublish() {
  for (let index = 0; index < TOTAL_STEPS - 1; index++) {
    const error = validateStep(index, true);

    if (error) {
      currentStep = index;

      renderStep();

      showMessage(`Publishing blocked: ${steps[index].label}\n${error}`);

      return false;
    }
  }

  return true;
}

// ==========================================
// PROGRESS BAR
// ==========================================

function renderProgress() {
  const bar = $("progressBar");

  bar.replaceChildren();

  steps.forEach((step, index) => {
    const button = element(
      "button",

      "h-2 rounded-full transition focus-visible:outline-2 focus-visible:outline-blue-600 " +
        (index === currentStep
          ? "bg-blue-600"
          : completedSteps.has(index)
            ? "bg-emerald-500"
            : "bg-slate-200 hover:bg-slate-300"),
    );

    button.type = "button";

    button.title = step.label;

    button.setAttribute(
      "aria-label",

      `Step ${index + 1}: ${step.label}`,
    );

    if (index === currentStep) {
      button.setAttribute("aria-current", "step");
    }

    button.addEventListener("click", () => {
      goToStep(index);
    });

    bar.append(button);
  });

  $("stepCounter").textContent = `Step ${currentStep + 1} of ${TOTAL_STEPS}`;

  const percentage = Math.round((completedSteps.size / TOTAL_STEPS) * 100);

  $("progressText").textContent = `${percentage}% completed`;

  bar.setAttribute(
    "aria-valuenow",

    String(completedSteps.size),
  );
}

// ==========================================
// DESKTOP CHECKLIST
// ==========================================

function renderNavigation() {
  const navigation = $("stepNavigation");

  navigation.replaceChildren();

  steps.forEach((step, index) => {
    const active = index === currentStep;

    const complete = completedSteps.has(index);
    const invalid = index < TOTAL_STEPS - 1 && Boolean(validateStep(index, true));
    const button = element(
      "button",

      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition " +
        (active ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"),
    );

    button.type = "button";

    const statusText = complete ? "Completed" : invalid ? "Needs information" : "Not reviewed";

    button.setAttribute("aria-label", `Step ${index + 1}: ${step.label}. ${statusText}`);

    button.title = statusText;

    if (active) {
      button.setAttribute("aria-current", "step");
    }

    const marker = element(
      "span",

      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold " +
        (active
          ? "bg-blue-600 text-white"
          : complete
            ? "bg-emerald-100 text-emerald-700"
            : "bg-slate-200 text-slate-600"),
    );

    if (complete && !active) {
      marker.append(icon("check", "h-3.5 w-3.5"));
    } else {
      marker.textContent = index + 1;
    }

    button.append(
      marker,

      element(
        "span",

        "min-w-0 flex-1 text-xs font-semibold",

        step.label,
      ),
    );

    button.addEventListener("click", () => {
      goToStep(index);
    });

    button.append(
      element(
        "span",
        complete
          ? "shrink-0 text-[10px] font-medium text-emerald-700"
          : invalid
            ? "shrink-0 text-[10px] font-medium text-amber-700"
            : "shrink-0 text-[10px] text-slate-500",
        complete ? "Done" : invalid ? "Pending" : "Review",
      ),
    );

    navigation.append(button);
  });

  renderIcons();
}

// ==========================================
// STEP NAVIGATION
// ==========================================

function goToStep(index) {
  if (busy || !ready) return;

  if (isMediaProcessing()) {
    showMessage("Please wait until image compression is complete.");

    return;
  }

  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_STEPS) {
    return;
  }

  if (index === currentStep) return;

  // Mark the current section as complete only
  // when it passes publishing validation.
  if (currentStep < TOTAL_STEPS - 1) {
    const error = validateStep(currentStep, true);

    if (!error) {
      completedSteps.add(currentStep);
    } else {
      completedSteps.delete(currentStep);
    }
  }

  syncCompletedSteps();

  currentStep = index;

  renderStep();
}

function renderStep(focus = true) {
  const step = steps[currentStep];

  $("stepTitle").textContent = step.label;

  $("stepDescription").textContent = step.description;

  $("stepIcon").replaceChildren(icon(step.icon, "h-5 w-5"));

  const container = $("stepFields");

  container.replaceChildren();

  const renderers = [
    renderBasic,
    renderWork,
    renderQualifications,
    renderAccessibility,
    renderDescription,
    renderSalary,
    renderApplication,
    renderMedia,
    renderSEO,
    renderReview,
  ];

  renderers[currentStep](container);

  if (currentStep === 0) {
    updateJobUrlPreview();

    $("field-title")?.addEventListener("input", updateJobUrlPreview);
  }
  $("backStep").disabled = currentStep === 0;

  const finalStep = currentStep === TOTAL_STEPS - 1;

  $("nextStep").classList.toggle("hidden", finalStep);

  $("nextStep").classList.toggle("inline-flex", !finalStep);

  $("publishJob").classList.toggle("hidden", !finalStep);

  $("publishJob").classList.toggle("inline-flex", finalStep);

  $("editorContent").scrollTop = 0;

  clearMessage();

  renderProgress();

  renderNavigation();

  renderIcons();

  if (focus) {
    $("stepTitle").focus({
      preventScroll: true,
    });
  }
}

// ==========================================
// FEEDBACK
// ==========================================

function showMessage(message, error = true) {
  const box = $("editorMessage");

  box.className = error
    ? "mx-4 mb-2 max-h-24 shrink-0 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700"
    : "mx-4 mb-2 max-h-24 shrink-0 overflow-y-auto rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-700";

  box.classList.add("whitespace-pre-wrap");

  box.textContent = message;
}

function clearMessage() {
  $("editorMessage").classList.add("hidden");

  $("editorMessage").textContent = "";
}

// ==========================================
// BUSY STATE
// ==========================================

function setBusy(value) {
  busy = value;

  setMediaLocked(value);

  document
    .querySelectorAll(
      "#jobForm input, " +
        "#jobForm textarea, " +
        "#jobForm select, " +
        "#jobForm button, " +
        "#stepNavigation button, " +
        "#progressBar button",
    )
    .forEach((control) => {
      control.disabled = value;
    });

  if (!value) {
    $("backStep").disabled = currentStep === 0;
  }
}

// ==========================================
// STATUS LABEL
// ==========================================

function updateStatusLabel() {
  const label = $("editorStatus");

  const styles = {
    draft: "bg-amber-100 text-amber-700",

    published: "bg-emerald-100 text-emerald-700",

    archived: "bg-slate-100 text-slate-600",

    expired: "bg-red-100 text-red-700",
  };

  label.className =
    "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold " +
    (styles[originalStatus] || styles.draft);

  label.textContent = capitalize(originalStatus);

  $("publishJob").replaceChildren(
    icon("check-circle", "h-4 w-4"),

    document.createTextNode(originalStatus === "published" ? "Update job" : "Publish job"),
  );

  renderIcons();
}

function validateApplicationDraft(job) {
  const mode = job.applicationMode || "";

  const validModes = APPLICATION_MODES.map(([value]) => value);

  if (!validModes.includes(mode)) {
    return "Select a valid application mode.";
  }
  if (mode === "walk-in") {
    const scheduleError = validateWalkInSchedules(job.walkInSchedules, false);

    if (scheduleError) {
      return scheduleError;
    }
  }
  // Validate provided URLs
  const urlFields = [
    ["applyUrl", "Application URL"],
    ["officialWebsiteUrl", "Official website URL"],
    ["notificationUrl", "Notification URL"],
    ["applicationFormUrl", "Application form URL"],
    ["sourceUrl", "Official source URL"],
  ];

  for (const [key, label] of urlFields) {
    const value = String(job[key] ?? "").trim();

    if (value && !validUrl(value)) {
      return `${label} must be a valid HTTPS URL.`;
    }
  }

  // Validate provided dates
  const dateFields = [
    ["applicationStartDate", "Application start date"],
    ["walkInDate", "Walk-in interview date"],
  ];

  for (const [key, label] of dateFields) {
    if (job[key] && !validDate(job[key])) {
      return `${label} is invalid.`;
    }
  }

  if (job.walkInTime && !validDeadlineTime(job.walkInTime)) {
    return "Enter a valid walk-in interview time.";
  }

  if (job.applicationStartDate && job.deadline && job.applicationStartDate > job.deadline) {
    return "Application start date cannot be after the deadline.";
  }

  return "";
}

// ==========================================
// FIRESTORE PAYLOAD
// ==========================================
function accessibilityNumberPayload(value, max = 1000000) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }

  const text = String(value).trim();

  if (!/^\d+$/.test(text)) {
    throw new Error("Invalid accessibility numeric value.");
  }

  const number = Number(text);

  if (!Number.isInteger(number) || number < 1 || number > max) {
    throw new Error(`Accessibility value must be between 1 and ${max}.`);
  }

  return number;
}

function formatSalaryText(job) {
  const type = job.salaryType || "";

  const formatAmount = (value) => `₹${Number(value).toLocaleString("en-IN")}`;

  const periodLabels = {
    hourly: "per hour",
    daily: "per day",
    weekly: "per week",
    monthly: "per month",
    yearly: "per year",
  };

  const period = periodLabels[job.salaryPeriod] || "";
  const suffix = period ? ` ${period}` : "";

  switch (type) {
    case "fixed":
      return job.salaryAmount ? `${formatAmount(job.salaryAmount)}${suffix}` : "";

    case "range":
      return job.salaryMin && job.salaryMax
        ? `${formatAmount(job.salaryMin)}–${formatAmount(job.salaryMax)}${suffix}`
        : "";

    case "stipend": {
      const amount = Number(job.salaryAmount);

      if (Number.isInteger(amount) && amount >= 1 && amount <= 100000000) {
        return `${formatAmount(amount)}${suffix} (Stipend)`;
      }

      return "Stipend — amount not disclosed";
    }

    case "pay-level":
      return String(job.salaryPayLevel ?? "").trim();

    case "negotiable":
      return "Negotiable";

    case "not-disclosed":
      return "Not disclosed";

    default:
      return String(job.salary ?? "").trim();
  }
}

function buildPostVacanciesPayload(job) {
  return job.postVacancies.map((post) => ({
    postName: String(post.postName ?? "").trim(),

    vacancies: accessibilityNumberPayload(post.vacancies),

    pwbdVacancies:
      job.pwbdReservation === true ? accessibilityNumberPayload(post.pwbdVacancies) : null,

    deafHhVacancies:
      job.pwbdReservation === true ? accessibilityNumberPayload(post.deafHhVacancies) : null,
  }));
}

function buildPayload(status) {
  const payload = {};

  for (const key of Object.keys(initialData)) {
    if (key === "salary") {
      payload[key] = formatSalaryText(data);
      continue;
    }

    if (key === "salaryAmount") {
      payload[key] = ["fixed", "stipend"].includes(data.salaryType)
        ? accessibilityNumberPayload(data[key], 100000000)
        : null;

      continue;
    }

    if (["salaryMin", "salaryMax"].includes(key)) {
      payload[key] =
        data.salaryType === "range" ? accessibilityNumberPayload(data[key], 100000000) : null;

      continue;
    }

    if (key === "salaryPeriod") {
      payload[key] = ["fixed", "range", "stipend"].includes(data.salaryType) ? data[key] : "";

      continue;
    }

    if (key === "salaryPayLevel") {
      payload[key] = data.salaryType === "pay-level" ? String(data[key] ?? "").trim() : "";

      continue;
    }

    if (key === "postVacancies") {
      payload[key] = buildPostVacanciesPayload(data);
      continue;
    }

    // Accessibility schema version
    if (key === "accessibilitySchemaVersion") {
      payload[key] = 2;
      continue;
    }

    // Three-state accessibility values
    if (ACCESSIBILITY_BOOLEAN_FIELDS.includes(key)) {
      payload[key] = data[key] === true ? true : data[key] === false ? false : null;

      continue;
    }

    // Reserved vacancies
    if (key === "pwbdVacancies" || key === "deafHhVacancies") {
      payload[key] = data.pwbdReservation === true ? accessibilityNumberPayload(data[key]) : null;

      continue;
    }

    // Minimum disability percentage
    if (key === "minimumDisabilityPercentage") {
      payload[key] =
        data.disabilityCertificateRequired === true
          ? accessibilityNumberPayload(data[key], 100)
          : null;

      continue;
    }

    // Total vacancies
    if (key === "vacancies") {
      payload[key] = data[key] === "" || data[key] == null ? null : Number(data[key]);

      continue;
    }
    if (key === "walkInSchedules") {
      payload[key] =
        data.applicationMode === "walk-in" ? buildWalkInSchedulesPayload(data.walkInSchedules) : [];

      continue;
    }

    if (
      ["walkInDate", "walkInTime"].includes(key) &&
      data.applicationMode === "walk-in" &&
      data.walkInSchedules.length
    ) {
      payload[key] = "";
      continue;
    }
    // Remaining fields
    payload[key] = typeof data[key] === "string" ? data[key].trim() : data[key];
  }

  payload.status = status;
  payload.updatedAt = serverTimestamp();
  payload.updatedBy = currentUser.uid;

  return payload;
}

// ==========================================
// SAVE JOB
// ==========================================

let savedJobSlug = "";

function generateJobSlug(title) {
  const slug = String(title || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");

  const normalized = slug.length >= 3 ? slug : "job-opportunity";

  // Protect permanent SEO category routes.
  if (RESERVED_JOB_SLUGS.has(normalized)) {
    return `${normalized}-job`;
  }

  return normalized;
}

async function saveJobWithSlug(payload) {
  const existingId = jobId;

  const reference = existingId ? doc(db, "jobs", existingId) : doc(collection(db, "jobs"));

  const baseSlug = generateJobSlug(payload.title);

  savedJobSlug = await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference);

    if (existingId && !existing.exists()) {
      throw new Error("Job no longer exists.");
    }

    let slug = existing.exists() ? existing.data().slug : "";

    if (!slug) {
      let available = false;

      for (let attempt = 0; attempt < 20; attempt++) {
        const candidateSlug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;

        if (RESERVED_JOB_SLUGS.has(candidateSlug)) {
          continue;
        }

        const reservation = doc(db, "job_slugs", candidateSlug);

        const reserved = await transaction.get(reservation);

        if (!reserved.exists()) {
          slug = candidateSlug;

          transaction.set(reservation, {
            jobId: reference.id,
            createdAt: serverTimestamp(),
          });

          available = true;
          break;
        }
      }

      if (!available) {
        throw new Error("Unable to reserve a unique job URL.");
      }
    }

    const jobPayload = {
      ...payload,
      slug,
    };

    if (existing.exists()) {
      transaction.update(reference, jobPayload);
    } else {
      transaction.set(reference, {
        ...jobPayload,
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid,
      });
    }

    return slug;
  });

  jobId = reference.id;

  updateJobUrlPreview();
}

async function saveJob(status) {
  if (busy || !ready) return;

  if (isMediaProcessing()) {
    showMessage("Please wait until image processing is complete.");

    return;
  }

  clearMessage();

  // ========================================
  // VALIDATION
  // ========================================
  const accessibilityError = validateAccessibility(data);

  if (accessibilityError) {
    goToStep(3);
    showMessage(accessibilityError);
    return;
  }
  const applicationDraftError = validateApplicationDraft(data);

  if (applicationDraftError) {
    goToStep(6);
    showMessage(applicationDraftError);
    return;
  }
  const salaryError = validateSalary(data, false);

  if (salaryError) {
    goToStep(5);
    showMessage(salaryError);
    return;
  }

  const postVacancyError = validatePostVacancies(data, false);

  if (postVacancyError) {
    goToStep(5);
    showMessage(postVacancyError);
    return;
  }
  const deadlineError = validateDeadline(data, status === "published");

  if (deadlineError) {
    goToStep(6);
    showMessage(deadlineError);
    return;
  }

  if (status === "published") {
    if (!validatePublish()) return;
  } else {
    if (!data.title.trim()) {
      goToStep(0);

      showMessage("Enter a job title before saving your draft.");

      return;
    }

    if (!validVacancies()) {
      goToStep(5);

      showMessage("Enter a valid number of vacancies.");

      return;
    }

    if (originalStatus === "published") {
      const confirmed = window.confirm("Saving as draft will unpublish this vacancy. Continue?");

      if (!confirmed) return;
    }
  }

  // ========================================
  // START SAVING
  // ========================================

  setBusy(true);

  const button = status === "published" ? $("publishJob") : $("saveDraft");

  const originalButton = Array.from(button.childNodes, (node) => node.cloneNode(true));
  button.textContent = "Saving...";

  updateSaveIndicator("Preparing job...");

  let saveStage = "media";
  let saved = false;

  try {
    // ======================================
    // UPLOAD IMAGES TO CLOUDINARY
    // ======================================

    const mediaPayload = await uploadJobMedia((message) => {
      updateSaveIndicator(message);

      button.textContent = "Uploading...";

      showMessage(message, false);
    });

    // ======================================
    // BUILD FIRESTORE PAYLOAD
    // ======================================

    saveStage = "firestore";

    button.textContent = status === "published" ? "Publishing..." : "Saving...";

    updateSaveIndicator("Saving to Firebase...");

    showMessage("Saving job details...", false);

    const payload = {
      ...buildPayload(status),
      ...mediaPayload,
    };

    if (status === "published" && originalStatus !== "published") {
      payload.publishedAt = serverTimestamp();
    }

    // ======================================
    // CREATE OR UPDATE JOB
    // ======================================

    const requiresSeo = status === "published" || originalStatus === "published";

    await saveJobWithSlug(payload);
    // ======================================
    // SUCCESS
    // ======================================

    originalStatus = status;

    dirty = false;
    saved = true;

    markMediaSaved();

    $("editorTitle").textContent = "Edit job";

    if (status === "published") {
      steps.forEach((step, index) => {
        completedSteps.add(index);
      });
    }

    const url = new URL(location.href);

    url.search = "";

    url.searchParams.set("id", jobId);

    history.replaceState(null, "", url);

    updateSaveIndicator("Saved to Firebase");

    const savedMessage =
      status === "published" ? "Job published successfully." : "Draft saved successfully.";

    showMessage(savedMessage, false);

    if (requiresSeo) {
      updateSaveIndicator("Requesting SEO deployment...");

      const seoMessage = await requestSeoDeployment();

      updateSaveIndicator("Saved to Firebase");

      showMessage(`${savedMessage} ${seoMessage}`, false);
    }
  } catch (error) {
    console.error("Save job error:", error);

    updateSaveIndicator("Save failed");

    if (saveStage === "media") {
      showMessage("Image upload failed: " + (error.message || "Please try again."));
    } else {
      showMessage(
        "Unable to save job details. " +
          "Check your connection and Firestore permissions. " +
          "You can retry without reselecting uploaded images.",
      );
    }
  } finally {
    button.replaceChildren(...originalButton);

    setBusy(false);

    updateStatusLabel();

    if (currentStep === 7 || currentStep === TOTAL_STEPS - 1) {
      const message = $("editorMessage").textContent;
      const scrollTop = $("editorContent").scrollTop;

      renderStep(false);

      $("editorContent").scrollTop = scrollTop;

      if (message) {
        showMessage(message, !saved);
      }
    } else {
      renderProgress();
      renderNavigation();
      renderIcons();
    }
  }
}

// ==========================================
// LOAD EXISTING JOB
// ==========================================

function normalizeAccessibilityValue(value, schemaVersion) {
  // Confirmed Yes remains valid for existing jobs.
  if (value === true) {
    return true;
  }

  // Confirmed No is supported by the new schema.
  if (schemaVersion === 2 && value === false) {
    return false;
  }

  // Legacy false, missing or invalid values are unconfirmed.
  return null;
}

function normalizeAccessibilityNumber(value, max) {
  if (value === null || value === undefined || value === "") {
    return "";
  }

  if (typeof value !== "number" && typeof value !== "string") {
    return "";
  }

  const text = String(value).trim();

  if (!/^\d+$/.test(text)) {
    return "";
  }

  const number = Number(text);

  if (!Number.isInteger(number) || number < 1 || number > max) {
    return "";
  }

  return String(number);
}

function normalizePostVacancies(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((post) => post && typeof post === "object" && !Array.isArray(post))
    .map((post) => ({
      postName: typeof post.postName === "string" ? post.postName : "",

      vacancies: normalizeAccessibilityNumber(post.vacancies, 1000000),

      pwbdVacancies: normalizeAccessibilityNumber(post.pwbdVacancies, 1000000),

      deafHhVacancies: normalizeAccessibilityNumber(post.deafHhVacancies, 1000000),
    }));
}

async function loadExistingJob() {
  if (!jobId) return;

  if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
    throw new Error("Invalid job ID");
  }

  const snapshot = await getDocFromServer(doc(db, "jobs", jobId));

  if (!snapshot.exists()) {
    throw new Error("Job not found");
  }

  const job = snapshot.data();

  savedJobSlug = typeof job.slug === "string" ? job.slug : "";

  loadJobMedia(job);

  for (const key of Object.keys(initialData)) {
    // Current accessibility schema
    if (key === "accessibilitySchemaVersion") {
      data[key] = 2;
      continue;
    }

    if (key === "postVacancies") {
      data[key] = normalizePostVacancies(job[key]);
      continue;
    }
    if (key === "walkInSchedules") {
      data[key] = Array.isArray(job[key])
        ? job[key]
            .filter((item) => item && typeof item === "object" && !Array.isArray(item))
            .map((item) => ({
              postName: typeof item.postName === "string" ? item.postName : "",
              date: typeof item.date === "string" ? item.date : "",
              time: typeof item.time === "string" ? item.time : "",
            }))
        : [];

      continue;
    }
    if (key === "salaryType") {
      const value = String(job[key] ?? "")
        .trim()
        .toLowerCase();

      data[key] = SALARY_TYPES.some(([option]) => option === value) ? value : "";

      continue;
    }

    if (key === "salaryPeriod") {
      const value = String(job[key] ?? "")
        .trim()
        .toLowerCase();

      data[key] = SALARY_PERIODS.some(([option]) => option === value) ? value : "";

      continue;
    }

    if (["salaryAmount", "salaryMin", "salaryMax"].includes(key)) {
      data[key] = normalizeAccessibilityNumber(job[key], 100000000);

      continue;
    }

    // Preserve three-state accessibility values
    if (ACCESSIBILITY_BOOLEAN_FIELDS.includes(key)) {
      data[key] = normalizeAccessibilityValue(job[key], job.accessibilitySchemaVersion);

      continue;
    }

    // Optional accessibility numbers
    if (ACCESSIBILITY_NUMBER_FIELDS.includes(key)) {
      const max = key === "minimumDisabilityPercentage" ? 100 : 1000000;

      data[key] = normalizeAccessibilityNumber(job[key], max);

      continue;
    }

    // Normalize existing application modes
    if (key === "applicationMode") {
      const mode = typeof job[key] === "string" ? job[key].trim().toLowerCase() : "";

      const validModes = APPLICATION_MODES.map(([value]) => value);

      data[key] = validModes.includes(mode) ? mode : "";

      continue;
    }

    // Existing Boolean fields
    if (typeof initialData[key] === "boolean") {
      data[key] = job[key] === true;
      continue;
    }

    // Remaining existing fields
    data[key] = job[key] === null || job[key] === undefined ? initialData[key] : String(job[key]);
  }

  originalStatus = ["draft", "published", "archived", "expired"].includes(job.status)
    ? job.status
    : "draft";

  $("editorTitle").textContent = "Edit job";

  updateStatusLabel();

  updateSaveIndicator("Saved to Firebase");

  if (originalStatus === "published") {
    for (let index = 0; index < TOTAL_STEPS - 1; index++) {
      if (!validateStep(index, true)) {
        completedSteps.add(index);
      }
    }

    if (completedSteps.size === TOTAL_STEPS - 1) {
      completedSteps.add(TOTAL_STEPS - 1);
    }
  }
}

// ==========================================
// UNSAVED CHANGES
// ==========================================

window.addEventListener("beforeunload", (event) => {
  if (dirty || busy || isMediaProcessing() || hasPendingMedia()) {
    event.preventDefault();

    event.returnValue = "";
  }
});

// ==========================================
// INITIALIZATION
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;

  initializeLayout(user, admin);

  setBusy(true);

  try {
    if (jobId) {
      await loadExistingJob();
    } else {
      const sector = params.get("sector");

      const type = params.get("type");

      if (["government", "private"].includes(sector)) {
        data.sector = sector;
      }

      if (["full-time", "part-time", "internship", "apprenticeship", "contract"].includes(type)) {
        data.employmentType = type;
      }
    }

    const requestedStep = params.get("step");

    if (jobId && requestedStep !== null) {
      const index = Number(requestedStep);

      if (Number.isInteger(index) && index >= 0 && index < TOTAL_STEPS) {
        currentStep = index;
      }
    }

    ready = true;

    renderStep(false);

    setBusy(false);
  } catch (error) {
    console.error("Job editor error:", error);

    ready = false;

    showMessage(
      "Unable to open this job. It may have been deleted or you may not have permission.",
    );

    setBusy(true);

    return;
  }

  $("jobForm").addEventListener("submit", (event) => {
    event.preventDefault();
  });

  $("backStep").addEventListener("click", () => {
    goToStep(currentStep - 1);
  });

  $("backToJobs")?.addEventListener("click", (event) => {
    if (busy || isMediaProcessing()) {
      event.preventDefault();

      showMessage("Please wait until the current operation is complete.");

      return;
    }

    if (!hasUnsavedChanges()) return;

    const confirmed = window.confirm(
      "You have unsaved changes. Leave the job editor without saving?",
    );

    if (!confirmed) {
      event.preventDefault();
    }
  });

  $("nextStep").addEventListener("click", () => {
    if (busy || !ready) return;

    if (currentStep >= TOTAL_STEPS - 1) return;

    if (isMediaProcessing()) {
      showMessage("Please wait until image compression is complete.");

      return;
    }

    const error = validateStep(currentStep);

    if (error) {
      completedSteps.delete(currentStep);

      renderProgress();
      renderNavigation();

      showMessage(error);

      return;
    }

    goToStep(currentStep + 1);
  });

  $("saveDraft").addEventListener("click", () => {
    saveJob("draft");
  });

  $("publishJob").addEventListener("click", () => {
    saveJob("published");
  });
});
