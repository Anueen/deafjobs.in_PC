/**
 * DeafJobs.in
 * Candidate Registration
 * Version 3.2.0
 *
 * Desktop: Full form + sticky sidebar
 * Desktop: Optional guided mode
 * Mobile: Nine-step registration
 * Documents: Not required at registration
 */

import {
  registerCandidate,
  checkRegistrationService,
  normalizeWhatsApp,
  isValidWhatsApp,
  TURNSTILE_SITE_KEY,
} from "./registration-api.js";

// ==========================================
// ENVIRONMENT
// ==========================================

const SITE_KEY = TURNSTILE_SITE_KEY;

// ==========================================
// INITIALIZATION
// ==========================================

function initializeRegistration() {
  const $ = (id) => document.getElementById(id);

  const form = $("candidateForm");

  if (!form) return;

  const fields = $("stepFields");
  const title = $("stepTitle");
  const description = $("stepDescription");
  const icon = $("stepIcon");
  const backBtn = $("backBtn");
  const nextBtn = $("submitBtn");
  const buttonText = nextBtn.querySelector(".btn-text");
  const errorBox = $("formError");
  const status = $("candidateStatus");

  const desktopMedia = window.matchMedia("(min-width: 1024px)");

  const REVIEW_STEP = 8;

  let currentStep = 0;
  let desktopPreference = "full";
  let mode = desktopMedia.matches ? "full" : "guided";

  let submitting = false;
  let completed = false;
  let submissionUncertain = false;
  let returnToReview = false;

  let widgetId = null;
  let turnstileToken = "";
  let renderVersion = 0;

  let serviceReady = false;
  let serviceMessage = "Checking registration service...";

  let activeSection = "personal";
  let skillsReviewed = false;
  let sectionObserver = null;

  const inputClass =
    "w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-3 text-base outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100";

  // ========================================
  // SHARED CANDIDATE DATA
  // ========================================

  const data = {
    fullname: "",
    whatsapp: "",
    email: "",
    city: "",
    state: "",
    education: "",
    jobRole: "",
    experience: "",
    skills: "",
    communication: "",
    terms: false,
    adultConfirmed: false,
    website: "",
  };

  // ========================================
  // OPTIONS
  // ========================================

  const states = [
    "Andaman and Nicobar Islands",
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chandigarh",
    "Chhattisgarh",
    "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi",
    "Goa",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jammu and Kashmir",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Ladakh",
    "Lakshadweep",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Puducherry",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Telangana",
    "Tripura",
    "Uttar Pradesh",
    "Uttarakhand",
    "West Bengal",
  ];

  const educationOptions = [
    ["Below 10th", "Below 10th", "book-open"],
    ["10th Pass", "10th Pass", "book"],
    ["12th Pass", "12th Pass", "book-open-check"],
    ["ITI", "ITI", "wrench"],
    ["Diploma", "Diploma", "scroll-text"],
    ["Graduate", "Graduate", "graduation-cap"],
    ["Postgraduate", "Postgraduate", "award"],
    ["Other", "Other", "ellipsis"],
  ];

  const jobOptions = [
    ["Back Office / Data Entry", "Office / Data Entry", "monitor"],
    ["Graphic Designer / Video Editor", "Design / Video Editing", "palette"],
    ["Web / Software Developer", "IT / Software", "code-xml"],
    ["Retail / Store Executive", "Retail / Store", "shopping-bag"],
    ["Hospitality / Housekeeping", "Hospitality", "hotel"],
    ["Logistics / Warehouse Associate", "Warehouse / Logistics", "package"],
    ["Accountant / Finance Assistant", "Accounts / Finance", "calculator"],
    ["Other", "Other / Not sure", "ellipsis"],
  ];

  const experienceOptions = [
    ["Fresher", "No Fresher", "graduation-cap"],
    ["Experienced", "Yes Experienced", "briefcase-business"],
  ];

  const communicationOptions = [
    "WhatsApp / Text",
    "Indian Sign Language",
    "Email",
    "Written Communication",
    "Other",
  ];

  // ========================================
  // REGISTRATION STEPS
  // ========================================

  const steps = [
    {
      key: "fullname",
      title: "What is your full name?",
      description: "Enter your full name.",
      icon: "user-round",
    },
    {
      key: "whatsapp",
      title: "Your WhatsApp number?",
      description: "We may contact you by text about suitable jobs.",
      icon: "message-circle",
    },
    {
      key: "email",
      title: "Your email address?",
      description: "Optional. You can skip this question.",
      icon: "mail",
    },
    {
      key: "location",
      title: "Where do you live?",
      description: "Enter your current city and state.",
      icon: "map-pin",
    },
    {
      key: "education",
      title: "What is your education?",
      description: "Choose your highest completed qualification.",
      icon: "graduation-cap",
    },
    {
      key: "jobRole",
      title: "Which job do you want?",
      description: "Choose the type of work you prefer.",
      icon: "briefcase-business",
    },
    {
      key: "experience",
      title: "Have you worked before?",
      description: "Choose Yes or No. Freshers can also register.",
      icon: "briefcase",
    },
    {
      key: "skills",
      title: "What can you do?",
      description: "Skills and communication preferences are optional.",
      icon: "lightbulb",
    },
    {
      key: "review",
      title: "Ready to register?",
      description: "Check your information and complete security verification.",
      icon: "clipboard-check",
    },
  ];

  const sections = [
    {
      key: "personal",
      id: "sectionPersonal",
      title: "About you",
      indexes: [0, 1, 2, 3],
    },
    {
      key: "education",
      id: "sectionEducation",
      title: "Education",
      indexes: [4],
    },
    {
      key: "career",
      id: "sectionCareer",
      title: "Career",
      indexes: [5, 6],
    },
    {
      key: "skills",
      id: "sectionSkills",
      title: "Skills & communication",
      indexes: [7],
    },
    {
      key: "finish",
      id: "sectionFinish",
      title: "Finish",
      indexes: [8],
    },
  ];

  // ========================================
  // DOM HELPERS
  // ========================================

  function el(tag, className = "", text = "") {
    const node = document.createElement(tag);

    node.className = className;
    node.textContent = text;

    return node;
  }

  function createIcon(name, className = "h-5 w-5") {
    const node = document.createElement("i");

    node.setAttribute("data-lucide", name);
    node.setAttribute("aria-hidden", "true");
    node.className = className;

    return node;
  }

  function refreshIcons() {
    window.lucide?.createIcons();
  }

  function createButton(text, className = "") {
    const button = el("button", className, text);

    button.type = "button";

    return button;
  }

  function createLink(text, href) {
    const link = el("a", "font-semibold text-blue-700 underline underline-offset-2", text);

    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    return link;
  }

  function locked() {
    return submitting || completed || submissionUncertain;
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;

    errorBox.focus({ preventScroll: true });

    errorBox.scrollIntoView({
      block: "nearest",
    });
  }

  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = "";

    fields.querySelectorAll('[aria-invalid="true"]').forEach((node) => {
      node.removeAttribute("aria-invalid");
    });
  }

  function setStatus(message = "") {
    status.textContent = message;
  }

  function sectionForStep(index) {
    return sections.find((section) => section.indexes.includes(index));
  }

  function syncData() {
    fields.querySelectorAll("input[name], select[name], textarea[name]").forEach((control) => {
      const key = control.name;

      if (!Object.hasOwn(data, key)) return;

      if (control.type === "radio") {
        if (control.checked) {
          data[key] = control.value;
        }

        return;
      }

      if (control.type === "checkbox") {
        data[key] = control.checked;
        return;
      }

      data[key] = control.value;
    });
  }

  function clearConsent() {
    data.terms = false;
    data.adultConfirmed = false;

    ["terms", "adultConfirmed"].forEach((key) => {
      const control = $(key);

      if (control) control.checked = false;
    });
  }

  function handleChange(key, value) {
    if (locked()) return;

    const changed = data[key] !== value;

    data[key] = value;

    if (changed && !["terms", "adultConfirmed", "website"].includes(key)) {
      clearConsent();
    }

    if (["skills", "communication"].includes(key)) {
      skillsReviewed = true;
    }

    clearError();
    updateProgress();
    updateButtons();
  }

  // ========================================
  // VALIDATION
  // ========================================

  function validateStep(index) {
    switch (index) {
      case 0: {
        const name = data.fullname.trim();

        if (name.length < 2 || name.length > 150) {
          return "Enter your full name (2-150 characters).";
        }

        break;
      }

      case 1:
        if (!isValidWhatsApp(normalizeWhatsApp(data.whatsapp))) {
          return "Enter a valid 10-digit Indian WhatsApp number.";
        }

        break;

      case 2: {
        const email = data.email.trim();

        if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
          return "Enter a valid email address or leave it blank.";
        }

        break;
      }

      case 3:
        if (!data.city.trim() || data.city.trim().length > 100) {
          return "Enter your city or town.";
        }

        if (!states.includes(data.state)) {
          return "Select your state or union territory.";
        }

        break;

      case 4:
        if (!educationOptions.some((o) => o[0] === data.education)) {
          return "Select your highest qualification.";
        }

        break;

      case 5:
        if (!jobOptions.some((o) => o[0] === data.jobRole)) {
          return "Select the type of job you want.";
        }

        break;

      case 6:
        if (!["Fresher", "Experienced"].includes(data.experience)) {
          return "Tell us whether you have worked before.";
        }

        break;

      case 7:
        if (data.skills.trim().length > 2000) {
          return "Skills must be 2000 characters or fewer.";
        }

        if (data.communication && !communicationOptions.includes(data.communication)) {
          return "Select a valid communication preference.";
        }

        break;

      case 8:
        if (data.website) {
          return "Unable to validate registration.";
        }

        if (!data.adultConfirmed) {
          return "Confirm that you are 18 years old or older.";
        }

        if (!data.terms) {
          return "Please accept the Terms and Privacy Policy.";
        }

        if (!serviceReady) {
          return serviceMessage;
        }

        if (!turnstileToken) {
          return "Complete security verification.";
        }

        break;
    }

    return "";
  }

  function firstInvalidStep() {
    for (let index = 0; index < steps.length; index++) {
      if (validateStep(index)) return index;
    }

    return -1;
  }

  function normalizeData() {
    data.fullname = data.fullname.trim();
    data.whatsapp = normalizeWhatsApp(data.whatsapp);
    data.email = data.email.trim();
    data.city = data.city.trim();
    data.skills = data.skills.trim();
  }

  function focusInvalidStep(index) {
    const keys = {
      0: "fullname",
      1: "whatsapp",
      2: "email",
      3: !data.city.trim() || data.city.trim().length > 100 ? "city" : "state",
      4: "education",
      5: "jobRole",
      6: "experience",
      7: data.skills.trim().length > 2000 ? "skills" : "communication",
      8: !data.adultConfirmed ? "adultConfirmed" : !data.terms ? "terms" : "",
    };

    const key = keys[index];

    if (!key) return;

    const control = $(key) || fields.querySelector(`[name="${key}"]`);

    if (!control) return;

    control.setAttribute("aria-invalid", "true");

    control.focus({ preventScroll: true });

    control.scrollIntoView({
      block: "center",
    });
  }

  // ========================================
  // PROGRESS
  // ========================================

  function isSectionComplete(section) {
    if (completed) return true;

    if (section.key === "skills" && !skillsReviewed) {
      return false;
    }

    if (section.key === "finish") {
      return firstInvalidStep() === -1;
    }

    return section.indexes.every((index) => !validateStep(index));
  }

  function updateProgress() {
    const completedSections = sections.filter(isSectionComplete).length;

    const percentage = Math.round((completedSections / sections.length) * 100);

    $("desktopProgressText").textContent = `${percentage}%`;

    $("desktopProgressFill").style.width = `${percentage}%`;

    $("desktopProgressBar").setAttribute("aria-valuenow", String(percentage));

    sections.forEach((section) => {
      const button = document.querySelector(`[data-section-target="${section.id}"]`);

      const marker = document.querySelector(`[data-section-status="${section.key}"]`);

      if (!button || !marker) return;

      const done = isSectionComplete(section);

      button.classList.toggle("is-complete", done);

      if (activeSection === section.key && !completed) {
        button.setAttribute("aria-current", "step");
      } else {
        button.removeAttribute("aria-current");
      }

      marker.replaceChildren(
        createIcon(
          done ? "circle-check" : "circle",
          done ? "h-4 w-4 text-emerald-700" : "h-4 w-4 text-slate-400",
        ),
      );

      marker.setAttribute("aria-label", done ? "Completed" : "Not completed");

      button.disabled = locked();
    });

    const stepNumber = Math.min(currentStep + 1, steps.length);

    const guidedPercent = completed ? 100 : Math.round((currentStep / steps.length) * 100);

    $("stepCounter").textContent = `Step ${stepNumber} of ${steps.length}`;

    $("groupName").textContent = sectionForStep(currentStep)?.title || "Complete";

    $("progressText").textContent = `${guidedPercent}% complete`;

    const progressBar = $("progressBar");

    progressBar.setAttribute("aria-valuenow", String(completed ? steps.length : currentStep));

    progressBar.replaceChildren();

    steps.forEach((_, index) => {
      const segment = el(
        "div",
        `h-2 rounded-full ${
          completed || index < currentStep
            ? "bg-blue-700"
            : index === currentStep
              ? "bg-blue-300"
              : "bg-slate-200"
        }`,
      );

      segment.setAttribute("aria-hidden", "true");

      progressBar.append(segment);
    });

    refreshIcons();
  }

  // ========================================
  // BUTTON STATE
  // ========================================

  function isFinalScreen() {
    return mode === "full" || currentStep === REVIEW_STEP;
  }

  function updateButtons() {
    const finalScreen = isFinalScreen();

    backBtn.hidden = mode === "full";

    backBtn.disabled = locked() || (currentStep === 0 && !returnToReview);

    nextBtn.disabled =
      locked() ||
      (finalScreen && (!serviceReady || !turnstileToken || !data.terms || !data.adultConfirmed));

    if (submitting) {
      buttonText.textContent = "Submitting...";
    } else if (finalScreen) {
      buttonText.textContent = "Register now";
    } else if (returnToReview) {
      buttonText.textContent = "Save changes";
    } else {
      buttonText.textContent = "Continue";
    }

    nextBtn.querySelectorAll("svg, i").forEach((node) => {
      node.remove();
    });

    nextBtn.append(
      createIcon(
        submitting ? "loader-circle" : finalScreen ? "check" : "arrow-right",
        submitting ? "h-5 w-5 animate-spin" : "h-5 w-5",
      ),
    );

    $("fullFormMode").disabled = locked();
    $("guidedFormMode").disabled = locked();

    refreshIcons();
  }

  // ========================================
  // FIELD COMPONENTS
  // ========================================

  function labeledField(labelText, control, hint = "") {
    const wrapper = el("div", "min-w-0");

    const label = el("label", "field-label", labelText);

    label.htmlFor = control.id;

    wrapper.append(label, control);

    if (hint) {
      const help = el("p", "field-hint", hint);

      help.id = `${control.id}-hint`;

      control.setAttribute("aria-describedby", help.id);

      wrapper.append(help);
    }

    return wrapper;
  }

  function createInput(key, options = {}) {
    const input = el("input", inputClass);

    input.id = key;
    input.name = key;
    input.type = options.type || "text";
    input.value = data[key];
    input.placeholder = options.placeholder || "";
    input.required = Boolean(options.required);

    if (options.maxLength) {
      input.maxLength = options.maxLength;
    }

    if (options.autocomplete) {
      input.autocomplete = options.autocomplete;
    }

    if (options.inputMode) {
      input.inputMode = options.inputMode;
    }

    const change = () => {
      handleChange(key, input.value);
    };

    input.addEventListener("input", change);
    input.addEventListener("change", change);

    return input;
  }

  function createSelect(key, options, placeholder, required = false) {
    const select = el("select", inputClass);

    select.id = key;
    select.name = key;
    select.required = required;

    const first = el("option", "", placeholder);

    first.value = "";
    first.disabled = required;

    select.append(first);

    options.forEach((value) => {
      const option = el("option", "", value);

      option.value = value;

      select.append(option);
    });

    select.value = data[key];

    select.addEventListener("change", () => {
      handleChange(key, select.value);
    });

    return select;
  }

  function renderName() {
    return labeledField(
      "Full name *",
      createInput("fullname", {
        placeholder: "Enter your full name",
        autocomplete: "name",
        maxLength: 150,
        required: true,
      }),
    );
  }

  function renderWhatsApp() {
    const wrapper = el("div", "min-w-0");

    const label = el("label", "field-label", "WhatsApp number *");

    label.htmlFor = "whatsapp";

    const row = el("div", "flex items-center gap-2");

    const prefix = el(
      "span",
      "flex min-h-12 shrink-0 items-center rounded-xl border border-slate-300 bg-slate-50 px-3 font-semibold text-slate-600",
      "+91",
    );

    const input = createInput("whatsapp", {
      type: "tel",
      inputMode: "tel",
      autocomplete: "tel-national",
      placeholder: "10-digit number",
      maxLength: 20,
      required: true,
    });

    input.setAttribute("aria-describedby", "whatsapp-hint");

    const hint = el("p", "field-hint", "We may contact you by WhatsApp.");

    hint.id = "whatsapp-hint";

    row.append(prefix, input);

    wrapper.append(label, row, hint);

    return wrapper;
  }

  function renderEmail() {
    return labeledField(
      "Email (optional)",
      createInput("email", {
        type: "email",
        autocomplete: "email",
        placeholder: "you@example.com",
        maxLength: 254,
      }),
    );
  }

  function renderCity() {
    return labeledField(
      "City / Town *",
      createInput("city", {
        placeholder: "Enter your city",
        autocomplete: "address-level2",
        maxLength: 100,
        required: true,
      }),
    );
  }

  function renderState() {
    const select = createSelect("state", states, "Select state", true);

    select.autocomplete = "address-level1";

    return labeledField("State / UT *", select);
  }

  function renderLocation() {
    const grid = el("div", "field-grid");

    grid.append(renderCity(), renderState());

    return grid;
  }

  // ========================================
  // VISUAL RADIO CHOICES
  // ========================================

  function renderChoices(key, question, options) {
    const fieldset = el("fieldset", "min-w-0");

    const legend = el("legend", "mb-3 text-sm font-semibold text-slate-700", question);

    const grid = el("div", "choice-grid");

    if (key === "experience") {
      grid.className = "grid grid-cols-1 gap-3 sm:grid-cols-2";
    }

    options.forEach(([value, label, iconName], index) => {
      const card = el("label", "choice-card");

      const radio = el("input", "h-4 w-4 shrink-0");

      radio.type = "radio";
      radio.id = `${key}-${index}`;
      radio.name = key;
      radio.value = value;
      radio.required = true;
      radio.checked = data[key] === value;

      const symbol = createIcon(iconName, "h-5 w-5 shrink-0 text-blue-700");

      const text = el("span", "min-w-0 leading-snug", label);

      radio.addEventListener("change", () => {
        if (radio.checked) {
          handleChange(key, value);
        }
      });

      card.append(radio, symbol, text);

      grid.append(card);
    });

    fieldset.append(legend, grid);

    return fieldset;
  }

  // ========================================
  // SKILLS AND COMMUNICATION
  // ========================================

  function renderSkills() {
    const wrapper = el("div", "space-y-4");

    const grid = el("div", "field-grid");

    const textarea = el("textarea", inputClass);

    textarea.id = "skills";
    textarea.name = "skills";
    textarea.rows = 3;
    textarea.maxLength = 2000;
    textarea.value = data.skills;
    textarea.placeholder = "Computer, typing, design, tailoring...";

    const count = el("p", "mt-1 text-right text-xs text-slate-500", `${data.skills.length}/2000`);

    textarea.addEventListener("input", () => {
      handleChange("skills", textarea.value);

      count.textContent = `${textarea.value.length}/2000`;
    });

    const skillsField = labeledField("What can you do? (optional)", textarea);

    skillsField.append(count);

    const communication = createSelect("communication", communicationOptions, "Select preference");

    grid.append(
      skillsField,
      labeledField(
        "How do you prefer to communicate? (optional)",
        communication,
        "Choose the method that is comfortable for you.",
      ),
    );

    wrapper.append(grid);

    if (mode === "full") {
      const done = createButton(
        "Done / Skip optional questions",
        "min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50",
      );

      done.addEventListener("click", () => {
        if (locked()) return;

        syncData();

        const error = validateStep(7);

        if (error) {
          showError(error);
          return;
        }

        skillsReviewed = true;

        updateProgress();

        navigateSection("finish");
      });

      wrapper.append(done);
    }

    return wrapper;
  }

  // ========================================
  // SECTION COMPONENT
  // ========================================

  function createSection(id, number, heading, subtitle = "") {
    const section = el("section", "section-card");

    section.id = id;
    section.tabIndex = -1;

    const header = el("div", "section-heading");

    const badge = el("span", "section-number", String(number).padStart(2, "0"));

    badge.setAttribute("aria-hidden", "true");

    const text = el("div", "min-w-0");

    const title = el("h2", "section-title", heading);

    title.id = `${id}-heading`;

    section.setAttribute("aria-labelledby", title.id);

    text.append(title);

    if (subtitle) {
      text.append(el("p", "section-description", subtitle));
    }

    header.append(badge, text);

    section.append(header);

    return section;
  }

  // ========================================
  // REGISTRATION
  // ========================================

  // ========================================
  // CONSENT
  // ========================================

  function createConsent(key, text) {
    const label = el(
      "label",
      "flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm leading-relaxed text-slate-700",
    );

    const checkbox = el("input", "mt-1 h-5 w-5 shrink-0");

    checkbox.type = "checkbox";
    checkbox.id = key;
    checkbox.name = key;
    checkbox.required = true;
    checkbox.checked = data[key];

    checkbox.addEventListener("change", () => {
      handleChange(key, checkbox.checked);
    });

    label.append(checkbox, el("span", "min-w-0", text));

    return label;
  }

  function renderConsent() {
    const wrapper = el("div", "space-y-3");

    const notice = el(
      "div",
      "flex items-start gap-3 rounded-xl bg-blue-50 p-4 text-sm leading-relaxed text-slate-700",
    );

    notice.append(
      createIcon("info", "mt-0.5 h-5 w-5 shrink-0 text-blue-700"),
      el(
        "p",
        "",
        "Registration is free and does not guarantee employment. No identity documents are required at this stage.",
      ),
    );

    const age = createConsent("adultConfirmed", "I confirm that I am 18 years of age or older.");

    const terms = createConsent(
      "terms",
      "I agree to the Terms and Privacy Policy and consent to DeafJobs.in processing my registration information and contacting me about employment opportunities, including through WhatsApp.",
    );

    const links = el("div", "flex flex-wrap gap-4 px-1 text-sm");

    links.append(
      createLink("Read Terms", "terms.html"),
      createLink("Read Privacy Policy", "privacy.html"),
    );

    // Honeypot: keep this field in the API payload.

    const trap = el("div", "hidden");

    trap.setAttribute("aria-hidden", "true");

    const honeypot = el("input");

    honeypot.type = "text";
    honeypot.id = "website";
    honeypot.name = "website";
    honeypot.tabIndex = -1;
    honeypot.autocomplete = "off";
    honeypot.value = data.website;

    honeypot.addEventListener("input", () => {
      data.website = honeypot.value;
    });

    trap.append(honeypot);

    wrapper.append(notice, age, terms, links, trap);

    return wrapper;
  }

  // ========================================
  // TURNSTILE
  // ========================================

  function removeTurnstile() {
    turnstileToken = "";

    if (widgetId !== null) {
      try {
        window.turnstile?.remove(widgetId);
      } catch {
        // Widget may already have been removed.
      }
    }

    widgetId = null;
  }

  function resetTurnstile() {
    turnstileToken = "";

    if (widgetId !== null) {
      try {
        window.turnstile?.reset(widgetId);
      } catch {
        // Candidate can use the retry button.
      }
    }

    updateProgress();
    updateButtons();
  }

  async function waitForTurnstile() {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (window.turnstile?.render) {
        return true;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
    }

    return false;
  }

  function renderSecurity() {
    const box = el("div", "mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4");

    const heading = el("div", "flex items-center gap-2 font-bold text-slate-700");

    heading.append(
      createIcon("shield-check", "h-5 w-5 text-blue-700"),
      el("span", "", "Security verification"),
    );

    const widget = el("div", "w-full min-w-0");

    widget.id = "registrationTurnstile";

    const message = el("p", "text-sm text-slate-600", "Loading security verification...");

    message.setAttribute("role", "status");

    const retry = createButton(
      "Retry verification",
      "min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-blue-700",
    );

    retry.hidden = true;

    const version = renderVersion;

    let initializing = false;

    function isCurrent() {
      return (
        version === renderVersion &&
        widget.isConnected &&
        !completed &&
        !submissionUncertain &&
        isFinalScreen()
      );
    }

    function failed(text) {
      if (!isCurrent()) return;

      turnstileToken = "";

      message.textContent = text;

      retry.hidden = false;

      updateProgress();
      updateButtons();
    }

    async function initializeWidget() {
      if (initializing || locked()) return;

      initializing = true;

      retry.hidden = true;

      message.textContent = "Loading security verification...";

      try {
        const available = await waitForTurnstile();

        if (!isCurrent()) return;

        if (!available || !SITE_KEY) {
          failed("Security verification is unavailable.");
          return;
        }

        if (widgetId !== null) return;

        widgetId = window.turnstile.render(widget, {
          sitekey: SITE_KEY,
          action: "candidate_registration",
          theme: "light",
          size: "flexible",

          callback(token) {
            if (!isCurrent() || submitting) return;

            turnstileToken = token;

            message.textContent = "Security verification completed.";

            retry.hidden = true;

            updateProgress();
            updateButtons();
          },

          "error-callback"() {
            failed("Security verification failed. Please retry.");
          },

          "expired-callback"() {
            failed("Verification expired. Please verify again.");
          },

          "timeout-callback"() {
            failed("Verification timed out. Please retry.");
          },
        });
      } catch {
        failed("Unable to load security verification.");
      } finally {
        initializing = false;
      }
    }

    retry.addEventListener("click", () => {
      if (locked() || !isCurrent()) return;

      removeTurnstile();

      widget.replaceChildren();

      initializeWidget();
    });

    box.append(heading, widget, message, retry);

    // Initialize after the section is attached to the DOM.

    requestAnimationFrame(initializeWidget);

    return box;
  }

  // ========================================
  // REVIEW
  // ========================================

  function renderReview() {
    const wrapper = el("div", "space-y-4");

    const card = el("div", "surface-card divide-y divide-slate-100 p-4 sm:p-5");

    const rows = [
      ["Full name", data.fullname, 0],
      ["WhatsApp", normalizeWhatsApp(data.whatsapp), 1],
      ["Email", data.email, 2],
      ["Location", `${data.city}, ${data.state}`, 3],
      ["Education", data.education, 4],
      ["Preferred job", data.jobRole, 5],
      ["Experience", data.experience, 6],
      ["Skills", data.skills, 7],
      ["Communication", data.communication, 7],
    ];

    rows.forEach(([label, value, index]) => {
      const row = el("div", "flex items-start justify-between gap-4 py-3");

      const content = el("div", "min-w-0 flex-1");

      content.append(
        el("p", "text-xs font-semibold text-slate-500", label),
        el(
          "p",
          "mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-slate-800",
          value || "Not provided",
        ),
      );

      const edit = createButton(
        "Edit",
        "min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50",
      );

      edit.setAttribute("aria-label", `Edit ${label}`);

      edit.addEventListener("click", () => {
        if (locked()) return;

        syncData();
        clearConsent();

        returnToReview = true;
        currentStep = index;

        render();
      });

      row.append(content, edit);

      card.append(row);
    });

    const finish = el("div", "surface-card p-4 sm:p-5");

    finish.append(renderConsent(), renderSecurity());

    wrapper.append(card, finish);

    return wrapper;
  }

  // ========================================
  // DESKTOP FULL FORM
  // ========================================

  function renderFullForm() {
    currentStep = REVIEW_STEP;

    $("questionHeader").hidden = true;
    $("progressHeader").hidden = true;
    $("registrationNextInfo").hidden = false;
    $("desktopSubmitInfo").hidden = false;

    // 01 About you

    const personal = createSection(
      "sectionPersonal",
      1,
      "About you",
      "Enter your name, contact details and location.",
    );

    const personalGrid = el("div", "field-grid personal-grid");

    personalGrid.append(renderName(), renderWhatsApp(), renderEmail(), renderCity(), renderState());

    personal.append(personalGrid);

    // 02 Education

    const education = createSection("sectionEducation", 2, "Your education");

    education.append(
      renderChoices("education", "What is your highest qualification? *", educationOptions),
    );

    // 03 Career

    const career = createSection("sectionCareer", 3, "Your career");

    const careerFields = el("div", "space-y-5");

    careerFields.append(
      renderChoices("jobRole", "Which job do you want? *", jobOptions),
      renderChoices("experience", "Have you worked before? *", experienceOptions),
    );

    career.append(careerFields);

    // 04 Skills

    const skills = createSection(
      "sectionSkills",
      4,
      "Skills & communication",
      "Optional. You can leave these questions blank.",
    );

    skills.append(renderSkills());

    // 05 Finish

    const finish = createSection(
      "sectionFinish",
      5,
      "Finish registration",
      "Check your information before registering.",
    );

    finish.append(renderConsent(), renderSecurity());

    fields.append(personal, education, career, skills, finish);

    setStatus(serviceMessage);

    observeSections();
  }

  // ========================================
  // MOBILE / DESKTOP GUIDED FORM
  // ========================================

  function renderGuidedForm() {
    const step = steps[currentStep];

    $("questionHeader").hidden = false;
    $("progressHeader").hidden = false;
    $("registrationNextInfo").hidden = true;
    $("desktopSubmitInfo").hidden = true;

    title.textContent = step.title;
    description.textContent = step.description;

    icon.replaceChildren(createIcon(step.icon, "h-6 w-6"));

    activeSection = sectionForStep(currentStep)?.key || "personal";

    if (currentStep === REVIEW_STEP) {
      fields.append(renderReview());

      setStatus(serviceMessage);

      return;
    }

    const card = el("div", "surface-card p-5 sm:p-6");

    switch (currentStep) {
      case 0:
        card.append(renderName());
        break;

      case 1:
        card.append(renderWhatsApp());
        break;

      case 2:
        card.append(renderEmail());
        break;

      case 3:
        card.append(renderLocation());
        break;

      case 4:
        card.append(renderChoices("education", "Choose one option", educationOptions));
        break;

      case 5:
        card.append(renderChoices("jobRole", "Choose one job type", jobOptions));
        break;

      case 6:
        card.append(renderChoices("experience", "Choose Yes or No", experienceOptions));
        break;

      case 7:
        card.append(renderSkills());
        break;
    }

    if (currentStep === 2 || currentStep === 7) {
      const skip = createButton(
        "Skip for now",
        "mt-4 min-h-11 rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50",
      );

      skip.addEventListener("click", () => {
        if (locked()) return;

        if (currentStep === 2) {
          data.email = "";
        } else {
          data.skills = "";
          data.communication = "";
          skillsReviewed = true;
        }

        clearConsent();
        advance();
      });

      card.append(skip);
    }

    fields.append(card);

    setStatus("");
  }

  // ========================================
  // MAIN RENDERER
  // ========================================

  function render(moveFocus = true) {
    if (completed || submitting || submissionUncertain) {
      return;
    }

    renderVersion++;

    removeTurnstile();

    sectionObserver?.disconnect();

    clearError();

    fields.replaceChildren();

    document.body.dataset.registrationMode = mode;

    $("fullFormMode").setAttribute("aria-pressed", String(mode === "full"));

    $("guidedFormMode").setAttribute("aria-pressed", String(mode === "guided"));

    if (mode === "full") {
      renderFullForm();
    } else {
      renderGuidedForm();
    }

    updateProgress();
    updateButtons();
    refreshIcons();

    if (moveFocus && mode === "guided") {
      title.focus({ preventScroll: true });

      $("questionHeader").scrollIntoView({
        block: "start",
      });
    }
  }

  // ========================================
  // SIDEBAR NAVIGATION
  // ========================================

  function navigateSection(key) {
    if (locked()) return;

    const section = sections.find((item) => item.key === key);

    if (!section) return;

    syncData();

    activeSection = key;

    if (mode === "full") {
      const target = $(section.id);

      if (target) {
        target.focus({ preventScroll: true });

        target.scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        });
      }

      updateProgress();

      return;
    }

    // Guided mode cannot skip invalid required questions.

    const targetIndex = section.indexes[0];

    for (let index = 0; index < targetIndex; index++) {
      const error = validateStep(index);

      if (error) {
        currentStep = index;
        returnToReview = false;

        render();
        showError(error);
        focusInvalidStep(index);

        return;
      }
    }

    if (targetIndex > 7) {
      skillsReviewed = true;
    }

    currentStep = targetIndex;
    returnToReview = false;

    render();
  }

  function observeSections() {
    if (!("IntersectionObserver" in window)) return;

    sectionObserver = new IntersectionObserver(
      (entries) => {
        if (mode !== "full" || locked()) return;

        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (!visible.length) return;

        const section = sections.find((item) => item.id === visible[0].target.id);

        if (section && activeSection !== section.key) {
          activeSection = section.key;

          updateProgress();
        }
      },
      {
        rootMargin: "-110px 0px -45% 0px",
        threshold: 0,
      },
    );

    sections.forEach((section) => {
      const node = $(section.id);

      if (node) sectionObserver.observe(node);
    });
  }

  document.querySelectorAll("[data-section-target]").forEach((button) => {
    button.addEventListener("click", () => {
      const section = sections.find((item) => item.id === button.dataset.sectionTarget);

      if (section) {
        navigateSection(section.key);
      }
    });
  });

  // ========================================
  // FORM MODE SWITCHING
  // ========================================

  function switchMode(nextMode) {
    if (locked() || nextMode === mode) return;

    syncData();
    clearConsent();

    mode = nextMode;
    returnToReview = false;

    if (mode === "guided") {
      const firstInvalid = steps.slice(0, REVIEW_STEP).findIndex((_, index) => validateStep(index));

      currentStep = firstInvalid === -1 ? REVIEW_STEP : firstInvalid;
    } else {
      activeSection = "personal";
    }

    render();

    if (mode === "full") {
      $("registrationWorkspace").scrollIntoView({
        block: "start",
      });
    }
  }

  $("fullFormMode").addEventListener("click", () => {
    if (locked() || !desktopMedia.matches) return;

    desktopPreference = "full";

    switchMode("full");
  });

  $("guidedFormMode").addEventListener("click", () => {
    if (locked()) return;

    desktopPreference = "guided";

    switchMode("guided");
  });

  function applyResponsiveMode() {
    if (locked()) return;

    switchMode(desktopMedia.matches ? desktopPreference : "guided");
  }

  desktopMedia.addEventListener("change", applyResponsiveMode);

  // ========================================
  // GUIDED NAVIGATION
  // ========================================

  function advance() {
    if (locked()) return;

    if (currentStep === 7) {
      skillsReviewed = true;
    }

    if (returnToReview) {
      returnToReview = false;
      currentStep = REVIEW_STEP;
    } else {
      currentStep = Math.min(currentStep + 1, REVIEW_STEP);
    }

    render();
  }

  backBtn.addEventListener("click", () => {
    if (locked() || mode !== "guided") return;

    syncData();

    if (returnToReview) {
      const error = validateStep(currentStep);

      if (error) {
        showError(error);
        focusInvalidStep(currentStep);
        return;
      }

      returnToReview = false;
      currentStep = REVIEW_STEP;
    } else {
      currentStep = Math.max(0, currentStep - 1);
    }

    render();
  });

  // ========================================
  // REGISTRATION SERVICE HEALTH
  // ========================================

  async function initializeService() {
    try {
      const result = await checkRegistrationService();

      serviceReady =
        result.success === true &&
        result.configured === true &&
        result.registrationEnabled === true;

      serviceMessage = serviceReady
        ? "Registration service is ready."
        : "Registration is temporarily closed. Please check again later.";
    } catch {
      serviceReady = false;

      serviceMessage = "Registration service is unavailable. Please refresh and try again.";
    }

    if (completed || submissionUncertain) return;

    if (isFinalScreen()) {
      setStatus(serviceMessage);
    }

    updateProgress();
    updateButtons();
  }

  // ========================================
  // REGISTRATION SERVICE
  // ========================================

  // ========================================
  // SUBMISSION STATE
  // ========================================

  function setSubmitting(value) {
    submitting = value;

    form.setAttribute("aria-busy", String(value));

    fields.querySelectorAll("button, input, select, textarea").forEach((control) => {
      control.disabled = value || submissionUncertain;
    });

    updateProgress();
    updateButtons();
  }

  // ========================================
  // SUBMIT REGISTRATION
  // ========================================

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (locked()) return;

    syncData();
    clearError();

    if (mode === "guided" && currentStep < REVIEW_STEP) {
      const error = validateStep(currentStep);

      if (error) {
        showError(error);
        focusInvalidStep(currentStep);
        return;
      }

      advance();

      return;
    }

    // Revalidate all candidate fields.

    const invalid = firstInvalidStep();

    if (invalid !== -1) {
      const error = validateStep(invalid);

      if (mode === "guided" && invalid !== currentStep) {
        currentStep = invalid;
        returnToReview = false;

        render();
      } else if (mode === "full") {
        activeSection = sectionForStep(invalid)?.key || "personal";

        updateProgress();
      }

      showError(error);
      focusInvalidStep(invalid);

      return;
    }

    normalizeData();

    const token = turnstileToken;

    turnstileToken = "";

    setSubmitting(true);

    setStatus("Submitting your registration. Please keep this page open.");

    try {
      const result = await registerCandidate({ ...data }, token);

      if (
        result.success !== true ||
        typeof result.registrationId !== "string" ||
        !result.registrationId.trim()
      ) {
        throw new Error("Registration could not be confirmed.");
      }

      if (result.testOnly === true) {
        throw new Error("Unexpected test registration response.");
      }

      completed = true;

      showSuccess(result);
    } catch (error) {
      console.error("Registration failed:", error.message);

      // Never automatically retry an unconfirmed submission.

      submissionUncertain = true;

      removeTurnstile();

      showError(
        "We could not confirm your registration. Please contact DeafJobs.in before submitting again.",
      );

      setStatus("Submission could not be confirmed.");
    } finally {
      setSubmitting(false);
    }
  });

  // ========================================
  // SUCCESS SCREEN
  // ========================================

  function showSuccess(result) {
    renderVersion++;

    removeTurnstile();

    sectionObserver?.disconnect();

    form.classList.add("hidden");

    $("progressHeader").hidden = true;
    $("registrationSidebar").hidden = true;
    $("registrationIntro").hidden = true;
    $("mobileRegistrationIntro").hidden = true;

    $("registrationLayout").style.gridTemplateColumns = "minmax(0, 1fr)";

    $("registrationWorkspace").style.maxWidth = "800px";
    $("registrationWorkspace").style.marginInline = "auto";

    $("successCard").classList.remove("hidden");

    $("registrationId").textContent = result.registrationId;

    $("registrationIdCard").classList.remove("hidden");

    {
      $("successTitle").textContent = "Registration successful!";

      $("successDescription").textContent =
        "Thank you for registering with DeafJobs.in. Your information has been received.";

      $("successNext").textContent =
        "Keep your registration ID. Our team may contact you through WhatsApp about suitable job opportunities.";
    }

    currentStep = steps.length;

    // Remove candidate information from page memory.

    Object.keys(data).forEach((key) => {
      data[key] = typeof data[key] === "boolean" ? false : "";
    });

    fields.replaceChildren();

    $("successTitle").focus({
      preventScroll: true,
    });

    $("successCard").scrollIntoView({
      block: "start",
    });

    refreshIcons();
  }

  // ========================================
  // COPY REGISTRATION ID
  // ========================================

  $("copyRegistrationId").addEventListener("click", async () => {
    const registrationId = $("registrationId").textContent;

    if (!registrationId) return;

    try {
      await navigator.clipboard.writeText(registrationId);

      $("copyStatus").textContent = "Registration ID copied.";
    } catch {
      $("copyStatus").textContent = "Please select and copy the ID manually.";
    }
  });

  // ========================================
  // UNSAVED INFORMATION
  // ========================================

  function hasUnsavedData() {
    syncData();

    return Object.values(data).some((value) => Boolean(value));
  }

  window.addEventListener("beforeunload", (event) => {
    if (!completed && (submitting || submissionUncertain || hasUnsavedData())) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  // ========================================
  // START REGISTRATION
  // ========================================

  window.addEventListener("load", refreshIcons);

  render(false);

  initializeService();
}

// ==========================================
// DOM READY
// ==========================================

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeRegistration, { once: true });
} else {
  initializeRegistration();
}
