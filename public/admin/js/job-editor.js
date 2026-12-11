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

const TOTAL_STEPS = 9;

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

  deafEligible: false,
  hhEligible: false,
  pwbdReservation: false,
  writtenInterview: false,
  islSupport: false,
  textCommunication: false,
  accessibilityNotes: "",

  description: "",
  responsibilities: "",
  skills: "",

  seoTitle: "",
  seoDescription: "",

  salary: "",
  vacancies: "",
  applicationFee: "",

  deadline: "",
  deadlineTime: "",
  applyUrl: "",
  notificationUrl: "",
  sourceUrl: "",
  sourceVerified: false,
};

let data = { ...initialData };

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
    description: "Provide salary, vacancy count and application fees.",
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

function markDirty() {
  dirty = true;

  completedSteps.delete(currentStep);

  updateSaveIndicator("Unsaved changes");

  renderProgress();
  renderNavigation();
}

function updateSaveIndicator(message) {
  $("saveIndicatorText").textContent = message;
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
    label.append(element("span", "ml-1 text-red-500", "*"));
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

  control.addEventListener("input", () => {
    data[config.key] = control.value;

    markDirty();
  });

  wrapper.append(label, control);

  if (["description", "responsibilities", "skills"].includes(config.key)) {
    wrapper.append(createAiAssistant(config, control));
  }

  if (config.help) {
    wrapper.append(
      element(
        "p",

        "mt-1 text-[11px] leading-4 text-slate-500",

        config.help,
      ),
    );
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
    clearMessage();
  });

  importButton.addEventListener("click", () => {
    if (busy || !ready) return;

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
        applicationFee: 300,
        applyUrl: 2000,
        sourceUrl: 2000,
        notificationUrl: 2000,
      };

      const allowedOptions = {
        sector: ["government", "private"],
        employmentType: ["full-time", "part-time", "internship", "apprenticeship", "contract"],
        workMode: ["on-site", "remote", "hybrid"],
        locationCountry: ["", "IN"],
        remoteApplicantCountry: ["", "IN"],
      };

      const nextData = { ...data };
      const errors = [];

      let count = 0;

      for (const key of Object.keys(imported)) {
        if (!Object.hasOwn(initialData, key)) {
          errors.push(`Unsupported field: ${key}.`);
        }
      }

      for (const key of Object.keys(initialData)) {
        if (key === "sourceVerified") continue;
        if (!Object.hasOwn(imported, key)) continue;

        const value = imported[key];

        try {
          // Boolean fields
          if (typeof initialData[key] === "boolean") {
            const normalized = typeof value === "string" ? value.trim().toLowerCase() : value;

            if (normalized === true || normalized === "true") {
              nextData[key] = true;
            } else if (normalized === false || normalized === "false") {
              nextData[key] = false;
            } else {
              throw new Error(`${key} must be true or false.`);
            }
          }

          // Vacancy count
          else if (key === "vacancies") {
            if (value === null || (typeof value === "string" && !value.trim())) {
              nextData[key] = "";
            } else {
              const number = Number(value);

              if (
                !["number", "string"].includes(typeof value) ||
                !Number.isInteger(number) ||
                number < 1 ||
                number > 1000000
              ) {
                throw new Error("Vacancies must be an integer from 1 to 1000000.");
              }

              nextData[key] = String(number);
            }
          }

          // Text and option fields
          else {
            if (typeof value !== "string") {
              throw new Error(`${key} must be text.`);
            }

            let text = value.trim();

            // Normalize dropdown values only.
            if (["sector", "employmentType", "workMode"].includes(key)) {
              text = text.toLowerCase();
            }

            // Country codes must remain uppercase.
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

            if (
              ["applyUrl", "sourceUrl", "notificationUrl"].includes(key) &&
              text &&
              !validUrl(text)
            ) {
              throw new Error(`Invalid HTTPS URL: ${key}.`);
            }

            if (key === "deadline" && text && !validDate(text)) {
              throw new Error("Deadline must use YYYY-MM-DD.");
            }

            if (key === "deadlineTime" && text && !validDeadlineTime(text)) {
              throw new Error("Closing time must use HH:mm in 24-hour IST format.");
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

      if (!nextData.title.trim()) {
        errors.push("Job title is required.");
      }

      if (errors.length) {
        throw new Error(
          "Please correct the following:\n\n" +
            [...new Set(errors)].map((message, index) => `${index + 1}. ${message}`).join("\n"),
        );
      }

      if (!window.confirm(`Import ${count} fields? Matching existing values will be replaced.`)) {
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
      showMessage(error.message || "Unable to import recruitment JSON.");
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
    sector: "government",
    employmentType: "full-time",
    workMode: "on-site",
    location: "Across Himachal Pradesh",
    locationCity: "",
    locationState: "Himachal Pradesh",
    locationCountry: "IN",
    remoteApplicantCountry: "",
    deafEligible: true,
    hhEligible: true,
    pwbdReservation: true,
    writtenInterview: false,
    islSupport: false,
    textCommunication: false,
    vacancies: "15",
    deadline: "2026-12-26",
    deadlineTime: "",
    sourceVerified: false,
  };

  const guideText = element(
    "pre",
    "mt-3 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-700",
    [
      "Sector: government, private",
      "Employment: full-time, part-time, internship, apprenticeship, contract",
      "Work mode: on-site, remote, hybrid",
      "Country: IN or empty",
      "Checkboxes: true or false",
      "Deadline: YYYY-MM-DD",
      "Closing time: HH:mm or empty",
      "URLs: HTTPS only",
      "",
      "JSON example:",
      JSON.stringify(example, null, 2),
    ].join("\n"),
  );

  guide.append(guideTitle, guideText);

  wrapper.append(heading, help, guide, input, actions);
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

// ==========================================
// STEP 4: ACCESSIBILITY
// ==========================================

function renderAccessibility(container) {
  container.append(
    checkboxCard(
      "deafEligible",

      "Deaf candidates eligible",

      "Confirmed eligibility",
    ),

    checkboxCard(
      "hhEligible",

      "Hard of Hearing eligible",

      "Confirmed eligibility",
    ),

    checkboxCard(
      "pwbdReservation",

      "PwBD reservation",

      "As per official notification",
    ),

    checkboxCard(
      "writtenInterview",

      "Written interview",

      "Confirmed interview option",
    ),

    checkboxCard(
      "islSupport",

      "ISL support",

      "Confirmed interpreter support",
    ),

    checkboxCard(
      "textCommunication",

      "Text communication",

      "Confirmed communication option",
    ),

    field({
      key: "accessibilityNotes",
      label: "Additional accessibility notes",
      type: "textarea",
      rows: 2,
      maxLength: 3000,
      full: true,
      placeholder: "Reservation details or accommodations...",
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

    element(
      "h3",
      "mt-4 text-sm font-bold text-slate-900 sm:col-span-2",
      "Search Engine Optimization (SEO)",
    ),

    field({
      key: "seoTitle",
      label: "SEO title (optional)",
      maxLength: 70,
      full: true,
      placeholder: "Automatically generated if empty",
    }),

    field({
      key: "seoDescription",
      label: "SEO description (optional)",
      type: "textarea",
      rows: 3,
      maxLength: 160,
      full: true,
      placeholder: "Automatically generated if empty",
    }),

    element(
      "p",
      "rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-800 sm:col-span-2",
      "SEO is automatic. Only enter custom SEO text when needed. Keep all information accurate.",
    ),
  );
}

// ==========================================
// STEP 6: SALARY & VACANCIES
// ==========================================

function renderSalary(container) {
  container.append(
    field({
      key: "salary",
      label: "Salary / Pay scale",
      maxLength: 200,
      full: true,
      placeholder: "e.g. ₹20,000–₹25,000 per month",
    }),

    field({
      key: "vacancies",
      label: "Number of vacancies",
      type: "number",
      min: 1,
      max: 1000000,
      placeholder: "Number",
    }),

    field({
      key: "applicationFee",
      label: "Application fee",
      maxLength: 300,
      placeholder: "Free / Official fee",
    }),
  );

  const note = element(
    "div",

    "flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600 sm:col-span-2",
  );

  note.append(
    icon("info", "mt-0.5 h-4 w-4 shrink-0"),

    element(
      "p",

      "",

      "Leave unknown salary or vacancy information blank. Never estimate or invent recruitment details.",
    ),
  );

  container.append(note);
}

// ==========================================
// STEP 7: APPLICATION
// ==========================================

function renderApplication(container) {
  container.append(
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
      key: "applyUrl",
      label: "Application URL",
      type: "url",
      required: true,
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
      key: "notificationUrl",
      label: "Notification / PDF URL",
      type: "url",
      maxLength: 2000,
      placeholder: "https://...",
    }),
  );

  const verification = checkboxCard(
    "sourceVerified",

    "Official source verified",

    "I checked the vacancy, eligibility, deadline and application links.",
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
  const accessibilityCount = [
    data.deafEligible,
    data.hhEligible,
    data.pwbdReservation,
    data.writtenInterview,
    data.islSupport,
    data.textCommunication,
  ].filter(Boolean).length;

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

      `${accessibilityCount} confirmed options`,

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

      data.deadline
        ? `${data.deadline} · ${data.deadlineTime || "End of day"} IST`
        : "No deadline specified",
      6,
    ),
  );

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

    case 3:
      if (publishing && !data.deafEligible && !data.hhEligible) {
        return "Confirm Deaf or Hard of Hearing eligibility before publishing.";
      }

      break;

    case 4:
      if (!data.description.trim()) {
        return "Please enter the job description.";
      }

      break;

    case 5:
      if (!validVacancies()) {
        return "Enter a valid number of vacancies.";
      }

      break;

    case 6:
      if (!validUrl(data.applyUrl)) {
        return "Enter a valid HTTPS application URL.";
      }

      if (!validUrl(data.sourceUrl)) {
        return "Enter a valid HTTPS official source URL.";
      }

      if (data.notificationUrl.trim() && !validUrl(data.notificationUrl)) {
        return "Enter a valid HTTPS notification URL.";
      }

      const deadlineError = validateDeadline(data, publishing);

      if (deadlineError) {
        return deadlineError;
      }
      if (publishing && !data.sourceVerified) {
        return "Verify the official source before publishing.";
      }

      break;
  }

  return "";
}

function validatePublish() {
  for (let index = 0; index < TOTAL_STEPS - 1; index++) {
    const error = validateStep(index, true);

    if (error) {
      currentStep = index;

      renderStep();

      showMessage(error);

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

    const button = element(
      "button",

      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition " +
        (active ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"),
    );

    button.type = "button";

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

  if (index < 0 || index >= TOTAL_STEPS) return;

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

// ==========================================
// FIRESTORE PAYLOAD
// ==========================================

function buildPayload(status) {
  const payload = {};

  Object.keys(initialData).forEach((key) => {
    const value = data[key];

    payload[key] = typeof value === "string" ? value.trim() : value;
  });

  payload.vacancies = data.vacancies === "" ? null : Number(data.vacancies);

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
  Object.keys(initialData).forEach((key) => {
    if (typeof initialData[key] === "boolean") {
      data[key] = job[key] === true;
    } else {
      data[key] = job[key] == null ? initialData[key] : String(job[key]);
    }
  });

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

  $("nextStep").addEventListener("click", () => {
    if (busy || !ready) return;

    if (isMediaProcessing()) {
      showMessage("Please wait until image compression is complete.");

      return;
    }

    const error = validateStep(currentStep);

    if (error) {
      showMessage(error);

      return;
    }

    completedSteps.add(currentStep);

    goToStep(currentStep + 1);
  });

  $("saveDraft").addEventListener("click", () => {
    saveJob("draft");
  });

  $("publishJob").addEventListener("click", () => {
    saveJob("published");
  });
});
