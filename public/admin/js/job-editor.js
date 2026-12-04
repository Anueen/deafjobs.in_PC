import { db } from "../../js/firebase-config.js";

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
  setDoc,
  updateDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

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

  salary: "",
  vacancies: "",
  applicationFee: "",

  deadline: "",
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

function renderBasic(container) {
  container.append(
    field({
      key: "title",
      label: "Job title",
      required: true,
      maxLength: 150,
      full: true,
      placeholder: "e.g. Junior Office Assistant",
    }),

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
      label: "Job location",
      required: true,
      maxLength: 200,
      full: true,
      placeholder: "e.g. Chandigarh, India",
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

      data.deadline || "No deadline specified",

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

      if (data.deadline && !validDate(data.deadline)) {
        return "Enter a valid application deadline.";
      }

      if (publishing && data.deadline && data.deadline < todayIndia()) {
        return "The application deadline has already passed.";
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

  const originalButton = button.innerHTML;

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

    if (jobId) {
      await updateDoc(doc(db, "jobs", jobId), payload);
    } else {
      const reference = doc(collection(db, "jobs"));

      payload.createdAt = serverTimestamp();
      payload.createdBy = currentUser.uid;

      await setDoc(reference, payload);

      jobId = reference.id;
    }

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

    showMessage(
      status === "published"
        ? "Job published in Firebase successfully."
        : "Draft saved successfully.",
      false,
    );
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
    button.innerHTML = originalButton;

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
