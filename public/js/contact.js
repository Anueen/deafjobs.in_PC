// ==================================================
// DEAFJOBS.IN — CONTACT PAGE
// File: js/contact.js
// Version: 2.0.4
// Stage: 8A.9.12 - Production Frontend
// Environment: Production
//
// Features:
// - Compact Contact page compatibility
// - Client-side form validation
// - Accessible validation messages
// - Live character counter
// - Privacy consent validation
// - Production submission switch
//
// Production submissions enabled on approved website origins.
// No browser storage or automatic retries.
// ==================================================

(() => {
  "use strict";

  // ==================================================
  // 1. CONFIGURATION
  // ==================================================

  const CONFIG = Object.freeze({
    version: "2.0.4",

    environment: "production",

    submissionsEnabled: true,

    apiBaseUrl: "https://deafjobs-contact-prod.deafinjobs.workers.dev",

    submitEndpoint: "/contact/submit",

    healthEndpoint: "/health",

    requestTimeoutMs: 90000,

    turnstileSiteKey: "0x4AAAAAAGfPv55LdgZkJ8Ql",

    turnstileAction: "contact_submit",

    allowedProductionOrigins: Object.freeze(["https://deafjobs.in", "https://www.deafjobs.in"]),

    minNameLength: 2,

    maxNameLength: 150,

    maxEmailLength: 254,

    minMessageLength: 10,

    maxMessageLength: 3000,

    allowedRoles: Object.freeze(["Job Candidate", "Employer", "Other"]),

    allowedSubjects: Object.freeze([
      "Registration Help",
      "Document Upload Issue",
      "Job Enquiry",
      "Employer Hiring Enquiry",
      "Share a Job Vacancy",
      "Website Issue",
      "Feedback",
      "Other",
    ]),
  });

  // ==================================================
  // 2. REQUIRED HTML ELEMENTS
  // ==================================================

  const REQUIRED_IDS = Object.freeze({
    form: "contactForm",

    fields: "contactFields",

    name: "contact_name",

    email: "contact_email",

    whatsapp: "contact_whatsapp",

    subject: "contact_subject",

    message: "contact_message",

    consent: "contactConsent",

    counter: "contactMessageCounter",

    error: "contactError",

    status: "contactStatus",

    submit: "contactSubmitBtn",

    success: "contactSuccessCard",

    reset: "contactResetBtn",

    developmentNotice: "contactDevelopmentNotice",

    turnstile: "contactTurnstile",
  });

  // ==================================================
  // 3. INITIALIZATION
  // ==================================================

  function initializeContactPage() {
    const form = document.getElementById(REQUIRED_IDS.form);

    // Ignore pages without the Contact form.

    if (!form) return;

    // Prevent duplicate initialization.

    if (form.dataset.contactInitialized === "true") {
      return;
    }

    // Prevent native submission immediately.

    form.addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
      },
      true,
    );

    // ==================================================
    // 4. COLLECT DOM ELEMENTS
    // ==================================================

    const elements = {};

    const missingElements = [];

    Object.entries(REQUIRED_IDS).forEach(([key, id]) => {
      const matches = document.querySelectorAll(`[id="${id}"]`);

      if (matches.length !== 1) {
        missingElements.push(id);

        return;
      }

      elements[key] = matches[0];
    });

    // Fail closed if required elements are missing.

    if (missingElements.length > 0) {
      const fields = document.getElementById(REQUIRED_IDS.fields);

      const submit = document.getElementById(REQUIRED_IDS.submit);

      if (fields) fields.disabled = true;

      if (submit) submit.disabled = true;

      console.error("[DeafJobs Contact] Missing or duplicate elements:", missingElements);

      return;
    }

    // ==================================================
    // 5. ROLE AND SUBJECT CONFIGURATION
    // ==================================================

    const roleInputs = Array.from(
      elements.form.querySelectorAll('input[type="radio"][name="user_role"]'),
    );

    const subjectValues = Array.from(
      elements.subject.options,

      (option) => option.value,
    ).filter(Boolean);

    const rolesValid =
      roleInputs.length === CONFIG.allowedRoles.length &&
      new Set(roleInputs.map((input) => input.value)).size === CONFIG.allowedRoles.length &&
      roleInputs.every((input) => CONFIG.allowedRoles.includes(input.value));

    const subjectsValid =
      subjectValues.length === CONFIG.allowedSubjects.length &&
      new Set(subjectValues).size === CONFIG.allowedSubjects.length &&
      subjectValues.every((value) => CONFIG.allowedSubjects.includes(value));

    if (!rolesValid || !subjectsValid) {
      elements.fields.disabled = true;

      elements.submit.disabled = true;

      elements.error.textContent =
        "The contact form is temporarily unavailable. " + "Please contact us by email.";

      elements.error.hidden = false;

      elements.error.classList.remove("hidden");

      console.error("[DeafJobs Contact] Invalid role or subject configuration.");

      return;
    }

    // ==================================================
    // 6. FORM STATE
    // ==================================================

    let isValidating = false;

    const validationFields = [
      elements.name,

      elements.email,

      elements.whatsapp,

      elements.subject,

      elements.message,

      elements.consent,

      ...roleInputs,
    ];

    // ==================================================
    // 7. TEXT NORMALIZATION
    // ==================================================

    function normalizeText(value) {
      return String(value ?? "").trim();
    }

    function normalizeName(value) {
      return normalizeText(value).replace(/\s+/g, " ");
    }

    function normalizeEmail(value) {
      return normalizeText(value);
    }

    // ==================================================
    // 8. EMAIL VALIDATION
    // ==================================================

    function isValidEmail(value) {
      if (!value || value.length < 5 || /[\u0000-\u001F\u007F]/.test(value)) return false;

      if (value.length > CONFIG.maxEmailLength) {
        return false;
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      return emailPattern.test(value);
    }

    // ==================================================
    // 9. WHATSAPP VALIDATION
    // ==================================================

    function isValidWhatsApp(value) {
      // WhatsApp is optional.

      if (value === "") return true;

      // Indian mobile number:
      // 10 digits, beginning with 6, 7, 8 or 9.

      return /^[6-9][0-9]{9}$/.test(value);
    }

    // ==================================================
    // 10. SELECTED ROLE
    // ==================================================

    function getSelectedRole() {
      const selected = roleInputs.find((input) => input.checked);

      return selected ? selected.value : "";
    }
    // EMPLOYER ENQUIRY EXPERIENCE

    function updateRoleExperience() {
      const isEmployer = getSelectedRole() === "Employer";

      elements.message.placeholder = isEmployer
        ? [
            "Company name:",
            "Job role:",
            "Job location:",
            "Number of vacancies:",
            "Hiring requirements:",
          ].join("\n")
        : "Tell us how we can help you...";
    }

    function initializeEmployerEnquiry() {
      const params = new URLSearchParams(window.location.search);

      if (params.get("role") === "employer") {
        const employerInput = roleInputs.find((input) => input.value === "Employer");

        if (employerInput) {
          employerInput.checked = true;
          elements.subject.value = "Employer Hiring Enquiry";
        }
      }

      updateRoleExperience();
    }
    // ==================================================
    // 11. CHARACTER COUNTER
    // ==================================================

    function updateMessageCounter() {
      const length = elements.message.value.length;

      elements.counter.textContent = `${length} / ${CONFIG.maxMessageLength}`;

      elements.counter.classList.remove(
        "text-slate-500",

        "text-amber-700",

        "text-red-700",

        "font-semibold",
      );

      if (length >= CONFIG.maxMessageLength) {
        elements.counter.classList.add(
          "text-red-700",

          "font-semibold",
        );
      } else if (length >= CONFIG.maxMessageLength * 0.9) {
        elements.counter.classList.add(
          "text-amber-700",

          "font-semibold",
        );
      } else {
        elements.counter.classList.add("text-slate-500");
      }
    }

    // ==================================================
    // 12. CLEAR STATUS MESSAGE
    // ==================================================

    function clearStatus() {
      elements.status.textContent = "";

      elements.status.hidden = true;

      elements.status.classList.add("hidden");
    }

    // ==================================================
    // 13. SHOW STATUS
    // ==================================================

    function showStatus(message) {
      elements.status.className =
        "empty:hidden rounded-xl " +
        "border border-blue-200 " +
        "bg-blue-50 p-3 text-sm " +
        "font-medium leading-relaxed " +
        "text-blue-800";

      elements.status.hidden = false;

      elements.status.textContent = message;
    }

    // ==================================================
    // 14. CLEAR ERROR MESSAGE
    // ==================================================

    function clearError() {
      elements.error.textContent = "";

      elements.error.hidden = true;

      elements.error.classList.add("hidden");
    }

    // ==================================================
    // 15. SHOW ERROR MESSAGE
    // ==================================================

    function showError(message) {
      elements.error.className =
        "rounded-xl border border-red-200 " +
        "bg-red-50 p-3 text-sm " +
        "font-medium leading-relaxed " +
        "text-red-700";

      elements.error.hidden = false;

      elements.error.textContent = message;
    }

    // ==================================================
    // 16. ACCESSIBLE FIELD ERROR
    // ==================================================

    function markInvalid(field) {
      if (!field) return;

      field.setAttribute("aria-invalid", "true");

      // Preserve existing accessibility descriptions.

      const descriptions = new Set(
        (field.getAttribute("aria-describedby") || "")

          .split(/\s+/)

          .filter(Boolean),
      );

      descriptions.add(REQUIRED_IDS.error);

      field.setAttribute(
        "aria-describedby",

        Array.from(descriptions).join(" "),
      );

      // Radio cards already use peer styling.

      if (field.type !== "radio") {
        field.classList.add(
          "ring-2",

          "ring-red-200",

          "border-red-500",
        );
      }
    }

    // ==================================================
    // 17. CLEAR FIELD ERROR
    // ==================================================

    function clearFieldError(field) {
      if (!field) return;

      field.removeAttribute("aria-invalid");

      const descriptions = (field.getAttribute("aria-describedby") || "")

        .split(/\s+/)

        .filter(Boolean)

        .filter((id) => id !== REQUIRED_IDS.error);

      if (descriptions.length > 0) {
        field.setAttribute(
          "aria-describedby",

          descriptions.join(" "),
        );
      } else {
        field.removeAttribute("aria-describedby");
      }

      field.classList.remove(
        "ring-2",

        "ring-red-200",

        "border-red-500",
      );
    }

    // ==================================================
    // 18. CLEAR ALL FIELD ERRORS
    // ==================================================

    function clearAllFieldErrors() {
      validationFields.forEach(clearFieldError);
    }

    // ==================================================
    // 19. FOCUS INVALID FIELD
    // ==================================================

    function focusInvalidField(field) {
      if (!field) return;

      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const scrollTarget = field.type === "radio" ? field.closest("label") || field : field;

      scrollTarget.scrollIntoView({
        behavior: reduceMotion ? "instant" : "smooth",

        block: "center",

        inline: "nearest",
      });

      field.focus({
        preventScroll: true,
      });
    }

    // ==================================================
    // 20. VALIDATION FAILURE
    // ==================================================

    function validationFailure(field, message) {
      markInvalid(field);

      showError(message);

      focusInvalidField(field);

      return false;
    }

    // ==================================================
    // 21. VALIDATE CONTACT FORM
    // ==================================================

    function validateContactForm() {
      clearError();

      clearStatus();

      clearAllFieldErrors();

      // Read values without changing the original fields.

      const role = getSelectedRole();

      const name = normalizeName(elements.name.value);

      const email = normalizeEmail(elements.email.value);

      const whatsapp = normalizeText(elements.whatsapp.value);

      const subject = normalizeText(elements.subject.value);

      const message = normalizeText(elements.message.value);

      const consent = elements.consent.checked;

      // ----------------------------------------------
      // ROLE
      // ----------------------------------------------

      if (!CONFIG.allowedRoles.includes(role)) {
        return validationFailure(
          roleInputs[0],

          "Please select Job Candidate, Employer or Other.",
        );
      }

      // ----------------------------------------------
      // FULL NAME
      // ----------------------------------------------

      if (!name) {
        return validationFailure(
          elements.name,

          "Please enter your full name.",
        );
      }

      if (name.length < CONFIG.minNameLength) {
        return validationFailure(
          elements.name,

          "Your name must contain at least 2 characters.",
        );
      }

      if (name.length > CONFIG.maxNameLength || elements.name.value.length > CONFIG.maxNameLength) {
        return validationFailure(
          elements.name,

          "Your name must not exceed 150 characters.",
        );
      }

      // Require at least one Unicode letter.
      // Supports Indian and international names.

      if (!/\p{L}/u.test(name)) {
        return validationFailure(
          elements.name,

          "Please enter a valid name.",
        );
      }

      // Reject invisible control characters.

      if (/[\u0000-\u001F\u007F]/.test(elements.name.value)) {
        return validationFailure(
          elements.name,

          "Please remove invalid characters from your name.",
        );
      }

      // ----------------------------------------------
      // EMAIL ADDRESS
      // ----------------------------------------------

      if (!email) {
        return validationFailure(
          elements.email,

          "Please enter your email address.",
        );
      }

      if (!isValidEmail(email) || elements.email.validity.typeMismatch) {
        return validationFailure(
          elements.email,

          "Please enter a valid email address.",
        );
      }

      // ----------------------------------------------
      // OPTIONAL WHATSAPP NUMBER
      // ----------------------------------------------

      if (!isValidWhatsApp(whatsapp)) {
        return validationFailure(
          elements.whatsapp,

          "Enter a valid 10-digit Indian mobile number " +
            "without +91 or spaces, or leave this field empty.",
        );
      }

      // ----------------------------------------------
      // SUBJECT
      // ----------------------------------------------

      if (!CONFIG.allowedSubjects.includes(subject)) {
        return validationFailure(
          elements.subject,

          "Please choose a valid subject.",
        );
      }

      // ----------------------------------------------
      // MESSAGE
      // ----------------------------------------------

      if (!message) {
        return validationFailure(
          elements.message,

          "Please enter your message.",
        );
      }

      if (message.length < CONFIG.minMessageLength) {
        return validationFailure(
          elements.message,

          "Your message must contain at least 10 characters.",
        );
      }

      if (elements.message.value.length > CONFIG.maxMessageLength) {
        return validationFailure(
          elements.message,

          "Your message must not exceed 3000 characters.",
        );
      }

      // ----------------------------------------------
      // PRIVACY CONSENT
      // ----------------------------------------------

      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(message)) {
        return validationFailure(
          elements.message,
          "Please remove invalid characters from your message.",
        );
      }

      if (consent !== true) {
        return validationFailure(
          elements.consent,

          "Please agree to the Privacy Policy before continuing.",
        );
      }

      return true;
    }

    // ==================================================
    // 22. UPDATE SUBMIT BUTTON
    // ==================================================

    function updateSubmitButton() {
      elements.submit.disabled = isValidating;

      elements.submit.setAttribute(
        "aria-busy",

        String(isValidating),
      );

      const buttonText = elements.submit.querySelector(".btn-text");

      if (buttonText) {
        buttonText.textContent = isValidating
          ? "Sending..."
          : CONFIG.submissionsEnabled
            ? "Send Message"
            : "Validate Message";
      }
    }

    // ==================================================
    // 23. PRODUCTION SUBMISSION
    // ==================================================

    let turnstileWidgetId = null;
    let turnstileToken = null;

    function removeContactTurnstile() {
      turnstileToken = null;
      if (turnstileWidgetId !== null) {
        try {
          window.turnstile?.remove(turnstileWidgetId);
        } catch {}
        turnstileWidgetId = null;
      }
      elements.turnstile.hidden = true;
      elements.turnstile.classList.add("hidden");
    }

    function resetContactTurnstile() {
      turnstileToken = null;

      if (turnstileWidgetId !== null && typeof window.turnstile?.reset === "function") {
        window.turnstile.reset(turnstileWidgetId);
      }
    }

    function renderContactTurnstile() {
      if (
        CONFIG.environment !== "production" ||
        !CONFIG.allowedProductionOrigins.includes(location.origin)
      ) {
        return false;
      }

      if (typeof window.turnstile?.render !== "function") {
        showError("Security verification is unavailable. Please refresh the page.");
        return false;
      }

      elements.turnstile.hidden = false;
      elements.turnstile.classList.remove("hidden");

      if (turnstileWidgetId !== null) {
        return true;
      }

      try {
        turnstileWidgetId = window.turnstile.render(elements.turnstile, {
          sitekey: CONFIG.turnstileSiteKey,
          action: CONFIG.turnstileAction,
          theme: "auto",

          callback: (token) => {
            turnstileToken = token;
            // Preserve submission errors until the next deliberate action.
          },

          "expired-callback": () => {
            turnstileToken = null;
            showError("Security verification expired. Please verify again.");
          },

          "error-callback": () => {
            turnstileToken = null;
            showError("Security verification failed. Please try again.");
          },

          "timeout-callback": () => {
            turnstileToken = null;
            showError("Security verification timed out. Please try again.");
          },
        });

        return true;
      } catch {
        turnstileToken = null;
        showError("Unable to initialize security verification.");
        return false;
      }
    }

    async function handleContactSubmit(event) {
      event.preventDefault();

      if (isValidating) return;

      if (!validateContactForm()) return;

      if (
        CONFIG.environment !== "production" ||
        !CONFIG.allowedProductionOrigins.includes(location.origin)
      ) {
        showError("Contact submission is unavailable on this website.");
        return;
      }

      if (CONFIG.submissionsEnabled !== true) {
        showStatus(
          "Validation successful. Contact submissions are temporarily disabled. " +
            "Your message has not been sent or stored.",
        );
        return;
      }

      if (!renderContactTurnstile()) return;

      if (!turnstileToken) {
        showStatus("Please complete security verification, then press Send Message again.");
        return;
      }

      const payload = {
        role: getSelectedRole(),
        name: normalizeName(elements.name.value),
        email: normalizeEmail(elements.email.value),
        whatsapp: normalizeText(elements.whatsapp.value),
        subject: normalizeText(elements.subject.value),
        message: normalizeText(elements.message.value),
        consent: elements.consent.checked,
        token: turnstileToken,
      };

      turnstileToken = null;

      isValidating = true;

      updateSubmitButton();

      elements.fields.disabled = true;

      const controller = new AbortController();

      const timeout = setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);

      try {
        const response = await fetch(CONFIG.apiBaseUrl + CONFIG.submitEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
        });

        const data = await response.json();

        const confirmed =
          response.status === 201 &&
          data.success === true &&
          ["2.0.0", "2.0.1", "2.1.0", "2.1.1", "2.1.2", "2.1.3"].includes(data.version) &&
          data.environment === "production" &&
          data.turnstileVerified === true &&
          data.submitted === true &&
          data.stored === true &&
          data.testOnly === false &&
          data.productionWritesEnabled === true &&
          typeof data.messageId === "string" &&
          data.messageId.length > 0;

        if (confirmed) {
          removeContactTurnstile();
          clearError();
          clearStatus();

          elements.form.reset();

          updateMessageCounter();

          elements.form.hidden = true;
          elements.form.classList.add("hidden");

          elements.success.hidden = false;
          elements.success.classList.remove("hidden");

          elements.success.querySelector("h3")?.focus({
            preventScroll: true,
          });

          elements.success.scrollIntoView({
            block: "nearest",
          });

          return;
        }

        switch (data.code) {
          case "SUBMISSIONS_DISABLED":
            showError("Contact submissions are temporarily disabled.");
            break;

          case "RATE_LIMIT_EXCEEDED":
            showError("Too many requests. Please wait at least 60 seconds.");
            break;

          case "TURNSTILE_EXPIRED_OR_REUSED":
          case "TURNSTILE_REJECTED":
            showError("Security verification expired or failed. Please verify again.");
            break;

          case "VALIDATION_FAILED":
            showError("Please review your contact information and try again.");
            break;

          default:
            showError("Submission could not be confirmed. Please do not immediately resend.");
        }
      } catch {
        showError("Unable to confirm submission. Please do not immediately resend.");
      } finally {
        clearTimeout(timeout);

        isValidating = false;

        elements.fields.disabled = false;

        updateSubmitButton();

        try {
          if (turnstileWidgetId !== null) resetContactTurnstile();
        } catch {
          turnstileToken = null;
        }
      }
    }

    // ==================================================
    // 24. HANDLE FIELD CHANGES
    // ==================================================

    function handleFieldChange(event) {
      const field = event.target;

      if (!validationFields.includes(field)) {
        return;
      }
      if (roleInputs.includes(field)) {
        if (getSelectedRole() === "Employer") {
          elements.subject.value = "Employer Hiring Enquiry";
        } else if (
          ["Employer Hiring Enquiry", "Share a Job Vacancy"].includes(elements.subject.value)
        ) {
          elements.subject.value = "";
        }

        updateRoleExperience();
      }
      // Previous validation results are no longer current.

      clearStatus();

      clearError();

      clearAllFieldErrors();

      if (field === elements.message) {
        updateMessageCounter();
      }
    }

    // ==================================================
    // 25. RESET CONTACT FORM
    // ==================================================

    function resetContactForm() {
      if (isValidating) return;

      removeContactTurnstile();

      elements.form.reset();

      clearError();

      clearStatus();

      clearAllFieldErrors();

      elements.success.classList.add("hidden");

      elements.form.classList.remove("hidden");

      elements.form.hidden = false;

      elements.turnstile.hidden = true;

      elements.turnstile.classList.add("hidden");

      elements.fields.disabled = false;

      updateMessageCounter();

      updateSubmitButton();

      elements.name.focus({
        preventScroll: true,
      });
    }

    // ==================================================
    // 26. ATTACH EVENT LISTENERS
    // ==================================================

    elements.form.addEventListener(
      "submit",

      handleContactSubmit,
    );

    elements.form.addEventListener(
      "input",

      handleFieldChange,
    );

    elements.form.addEventListener(
      "change",

      handleFieldChange,
    );

    elements.reset.addEventListener(
      "click",

      resetContactForm,
    );

    elements.form.addEventListener(
      "reset",

      () => {
        // Native reset completes after the reset event.

        queueMicrotask(() => {
          clearError();

          clearStatus();

          clearAllFieldErrors();
          updateRoleExperience();
          updateMessageCounter();
        });
      },
    );

    // ==================================================
    // 27. INITIAL PRODUCTION STATE
    // ==================================================

    elements.form.noValidate = true;

    elements.success.classList.add("hidden");

    elements.turnstile.hidden = true;

    elements.turnstile.classList.add("hidden");

    const canSubmit =
      CONFIG.environment === "production" &&
      CONFIG.submissionsEnabled === true &&
      CONFIG.allowedProductionOrigins.includes(location.origin);

    elements.developmentNotice.hidden = canSubmit;

    elements.developmentNotice.classList.toggle("hidden", canSubmit);

    elements.message.minLength = CONFIG.minMessageLength;

    elements.message.maxLength = CONFIG.maxMessageLength;

    elements.name.maxLength = CONFIG.maxNameLength;

    elements.email.maxLength = CONFIG.maxEmailLength;

    clearError();

    clearStatus();

    clearAllFieldErrors();

    updateMessageCounter();
    initializeEmployerEnquiry();
    // Enable only after successful initialization.

    elements.fields.disabled = !canSubmit;

    updateSubmitButton();

    if (!canSubmit) {
      elements.submit.disabled = true;
    }
    // ==================================================
    // 28. INITIALIZATION MARKERS
    // ==================================================

    elements.form.dataset.contactInitialized = "true";

    elements.form.dataset.contactVersion = CONFIG.version;

    elements.form.dataset.contactEnvironment = CONFIG.environment;

    elements.form.dataset.submissionsEnabled = String(CONFIG.submissionsEnabled);

    // Initialization diagnostics only.
    // No personal information is logged.

    console.info(
      "[DeafJobs Contact] Ready",

      {
        version: CONFIG.version,

        environment: CONFIG.environment,

        submissionsEnabled: CONFIG.submissionsEnabled,

        requiredElements: Object.keys(REQUIRED_IDS).length,

        roleCount: roleInputs.length,

        subjectCount: subjectValues.length,
      },
    );
  }

  // ==================================================
  // 29. DOM READY
  // ==================================================

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",

      initializeContactPage,

      { once: true },
    );
  } else {
    initializeContactPage();
  }
})();
