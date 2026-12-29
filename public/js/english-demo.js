document.addEventListener("DOMContentLoaded", () => {
  // ==========================================
  // NEW YEAR 2027 BANNER
  // ==========================================

  const newYearBanner = document.getElementById("newYearBanner");

  const newYearStart = Date.parse("2027-01-01T00:00:00+05:30");

  const newYearEnd = Date.parse("2027-02-01T00:00:00+05:30");

  const now = Date.now();

  if (newYearBanner) {
    const showBanner = now >= newYearStart && now < newYearEnd;

    newYearBanner.classList.toggle("hidden", !showBanner);
  }
  // ==========================================
  // CONFIGURATION
  // ==========================================
  const BOOKING_ENABLED = true;
  const UI_PREVIEW_ENABLED = true;

  const hostname = window.location.hostname;

  const isLocal = ["localhost", "127.0.0.1"].includes(hostname);

  const isProduction =
    window.location.protocol === "https:" && ["deafjobs.in", "www.deafjobs.in"].includes(hostname);

  const API_URL = isLocal
    ? "http://127.0.0.1:8795/api/academy/verify-demo"
    : "https://deafjobs-academy-prod.deafinjobs.workers.dev/api/academy/demos";

  const TURNSTILE_SITE_KEY = isLocal ? "0x4AAAAAAG_hat47CF4s0ZDm" : "0x4AAAAAAG_qPcSA9xA9znUz";
  const bookingAvailable = BOOKING_ENABLED && (isLocal || isProduction);
  // ==========================================
  // DOM ELEMENTS
  // ==========================================
  const copyrightYear = document.getElementById("copyrightYear");

  if (copyrightYear) {
    copyrightYear.textContent = new Intl.DateTimeFormat("en-IN", {
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(new Date());
  }
  const form = document.getElementById("englishDemoForm");
  const formFields = document.getElementById("demoFormFields");
  const submitButton = document.getElementById("demoSubmitButton");
  const submitText = document.getElementById("demoSubmitText");
  const status = document.getElementById("demoFormStatus");

  const learningGoal = document.getElementById("learningGoal");
  const characterCount = document.getElementById("goalCharacterCount");

  const fullName = document.getElementById("fullName");
  const whatsapp = document.getElementById("whatsapp");

  const noticeText = document.getElementById("demoNoticeText");
  const securitySection = document.getElementById("demoSecuritySection");
  const securityStatus = document.getElementById("demoSecurityStatus");
  const turnstileContainer = document.getElementById("demoTurnstile");

  if (!form || !formFields || !submitButton) return;

  let turnstileToken = "";
  let widgetId = null;
  let isSubmitting = false;
  let submitted = false;
  let verificationCompleted = false;
  let submissionUncertain = false;
  // ==========================================
  // ICONS
  // ==========================================

  function renderIcons() {
    window.lucide?.createIcons();
  }

  renderIcons();

  // ==========================================
  // FORM STATUS
  // ==========================================

  function showStatus(message, type = "info") {
    if (!status) return;

    status.className = "rounded-xl border p-3 text-sm";

    const styles = {
      error: ["border-red-200", "bg-red-50", "text-red-700"],
      success: ["border-emerald-200", "bg-emerald-50", "text-emerald-700"],
      info: ["border-blue-200", "bg-blue-50", "text-blue-700"],
    };

    status.classList.add(...(styles[type] || styles.info));
    status.textContent = message;
    if (type === "success") {
      preferences.hidden = true;
      heading.textContent = submitted ? "Request sent" : "Test complete";
      status.tabIndex = -1;
      status.focus();
    }
  }

  function clearStatus() {
    if (!status || submitted || verificationCompleted || submissionUncertain) {
      return;
    }
    status.classList.add("hidden");
    status.textContent = "";
  }

  function setSecurityStatus(message) {
    if (securityStatus) {
      securityStatus.textContent = message;
    }
  }

  // ==========================================
  // SUBMIT BUTTON STATE
  // ==========================================

  function updateSubmitButton() {
    back.disabled = isSubmitting || submitted || verificationCompleted || submissionUncertain;
    submitButton.disabled =
      !bookingAvailable ||
      !turnstileToken ||
      isSubmitting ||
      submitted ||
      verificationCompleted ||
      submissionUncertain;

    if (!submitText) return;

    if (verificationCompleted) {
      submitText.textContent = "Verification Completed";
    } else if (submitted) {
      submitText.textContent = "Request Submitted";
    } else if (isSubmitting) {
      submitText.textContent = "Submitting...";
    } else if (submissionUncertain) {
      submitText.textContent = "Submission Unconfirmed";
    } else {
      submitText.textContent = "Request my free class";
    }
  }
  // ==========================================
  // CHARACTER COUNTER
  // ==========================================

  function updateCharacterCount() {
    if (!learningGoal || !characterCount) return;

    characterCount.textContent = `${learningGoal.value.length} / 500`;
  }

  learningGoal?.addEventListener("input", updateCharacterCount);

  updateCharacterCount();

  // ==========================================
  // WHATSAPP VALIDATION
  // ==========================================

  function normalizeWhatsapp(value) {
    const cleaned = value.replace(/[\s()-]/g, "");

    const match = cleaned.match(/^(?:\+91|91)?([6-9]\d{9})$/);

    return match ? `+91${match[1]}` : null;
  }

  whatsapp?.addEventListener("input", () => {
    whatsapp.setCustomValidity("");
    clearStatus();
  });

  whatsapp?.addEventListener("blur", () => {
    if (!whatsapp.value.trim()) return;

    whatsapp.setCustomValidity(
      normalizeWhatsapp(whatsapp.value) ? "" : "Please enter a valid Indian mobile number.",
    );
  });

  // ==========================================
  // NAME VALIDATION
  // ==========================================

  fullName?.addEventListener("input", () => {
    fullName.setCustomValidity("");
    clearStatus();
  });

  const details = document.getElementById("detailsStep");
  const preferences = document.getElementById("classStep");
  const finish = document.getElementById("finishStep");
  const back = document.getElementById("previousStep");
  const heading = document.getElementById("stepHeading");
  let securityStarted = false;

  function changeStep(second) {
    details.hidden = second;
    preferences.hidden = finish.hidden = !second;
    form.classList.toggle("second", second);
    heading.textContent = second ? "Step 2 of 2 · Your class" : "Step 1 of 2 · Your details";
    heading.focus();
    heading.scrollIntoView({ block: "start" });
    if (second && !securityStarted) {
      securityStarted = true;
      loadTurnstile();
    }
  }

  function validateDetails() {
    if (!fullName || !whatsapp) return false;

    fullName.setCustomValidity(
      fullName.value.trim().length < 2 ? "Please enter your full name." : "",
    );

    whatsapp.setCustomValidity(
      normalizeWhatsapp(whatsapp.value) ? "" : "Please enter a valid Indian mobile number.",
    );

    const invalid = [...details.querySelectorAll("input")].find((input) => !input.validity.valid);
    if (!invalid) return true;
    if (details.hidden) changeStep(false);
    invalid.reportValidity();
    return false;
  }

  function nextStep() {
    if (!formFields.disabled && validateDetails()) changeStep(true);
  }

  document.getElementById("continueStep").addEventListener("click", nextStep);
  back.addEventListener("click", () => {
    if (!formFields.disabled) changeStep(false);
  });
  details.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && event.target.matches("input")) {
      event.preventDefault();
      nextStep();
    }
  });

  function validateForm() {
    return validateDetails() && form.reportValidity();
  }

  // ==========================================
  // REQUEST DATA
  // ==========================================

  function collectDemoData() {
    const formData = new FormData(form);

    return {
      fullName: String(formData.get("fullName") || "").trim(),

      whatsapp: normalizeWhatsapp(String(formData.get("whatsapp") || "")),

      email: String(formData.get("email") || "").trim(),

      englishLevel: String(formData.get("englishLevel") || ""),

      classTiming: String(formData.get("classTiming") || ""),

      learningGoal: String(formData.get("learningGoal") || "").trim(),

      consent: formData.get("consent") === "on",

      turnstileToken,
    };
  }

  // ==========================================
  // TURNSTILE
  // ==========================================

  function resetTurnstile() {
    turnstileToken = "";

    if (widgetId !== null && window.turnstile) {
      window.turnstile.reset(widgetId);
    }

    setSecurityStatus("Waiting for verification...");
    updateSubmitButton();
  }

  function renderTurnstile() {
    if (!window.turnstile || !turnstileContainer) {
      showStatus("Security verification is unavailable.", "error");
      return;
    }

    try {
      widgetId = window.turnstile.render(turnstileContainer, {
        sitekey: TURNSTILE_SITE_KEY,
        action: "academy_demo",
        execution: "render",

        callback(token) {
          turnstileToken = token;

          setSecurityStatus("Security verification completed.");

          updateSubmitButton();
        },

        "expired-callback"() {
          turnstileToken = "";

          setSecurityStatus("Verification expired. Please verify again.");

          updateSubmitButton();
        },

        "error-callback"() {
          turnstileToken = "";

          setSecurityStatus("Security verification failed. Please try again.");

          updateSubmitButton();
        },
      });
    } catch {
      showStatus("Unable to load security verification.", "error");
    }
  }

  function loadTurnstile() {
    if (!bookingAvailable) return;

    if (
      !TURNSTILE_SITE_KEY ||
      TURNSTILE_SITE_KEY === "YOUR_DEV_SITE_KEY" ||
      TURNSTILE_SITE_KEY === "YOUR_PRODUCTION_SITE_KEY"
    ) {
      showStatus("Security configuration is incomplete.", "error");
      return;
    }

    securitySection?.classList.remove("hidden");

    if (window.turnstile) {
      renderTurnstile();
      return;
    }

    const script = document.createElement("script");

    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

    script.async = true;

    script.onload = renderTurnstile;

    script.onerror = () => {
      showStatus("Unable to load security verification.", "error");
    };

    document.head.appendChild(script);
  }

  // ==========================================
  // API SUBMISSION
  // ==========================================

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isSubmitting || submitted || verificationCompleted || submissionUncertain) {
      return;
    }
    clearStatus();

    if (!bookingAvailable) {
      showStatus("Online demo booking is not available yet.");
      return;
    }

    if (!details.hidden) {
      nextStep();
      return;
    }
    if (!validateForm()) return;

    if (!turnstileToken) {
      showStatus("Please complete security verification.", "error");
      return;
    }

    // Collect data before disabling the fieldset.

    const payload = collectDemoData();

    isSubmitting = true;
    formFields.disabled = true;

    form.setAttribute("aria-busy", "true");

    updateSubmitButton();

    showStatus("Submitting your demo request...");

    try {
      const response = await fetch(API_URL, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify(payload),

        credentials: "omit",
        cache: "no-store",
        redirect: "error",

        signal: AbortSignal.timeout(45000),
      });

      const result = await response.json();

      if (!response.ok) {
        const code = result?.error?.code;

        const safeMessages = {
          TEST_WRITES_DISABLED: "Demo booking is not available yet.",
          SERVICE_DISABLED: "Demo booking is not available yet.",
          RATE_LIMIT_EXCEEDED: "Too many requests. Please wait and try again.",
          TURNSTILE_FAILED: "Security verification failed. Please verify again.",
          TURNSTILE_REQUIRED: "Please complete security verification.",
          INVALID_WHATSAPP: "Please enter a valid WhatsApp number.",
          INVALID_EMAIL: "Please enter a valid email address.",
          CONSENT_REQUIRED: "Please accept the consent agreement.",
        };

        if (
          response.status >= 500 &&
          !["TEST_WRITES_DISABLED", "SERVICE_DISABLED"].includes(code)
        ) {
          submissionUncertain = true;

          showStatus(
            "We could not confirm your submission. Please contact our team before submitting again.",
            "error",
          );

          return;
        }

        showStatus(
          safeMessages[code] || "Unable to submit your request. Please check your details.",
          "error",
        );

        return;
      }
      // ==========================================
      // DEVELOPMENT VERIFICATION RESPONSE
      // ==========================================

      if (
        isLocal &&
        API_URL.endsWith("/verify-demo") &&
        response.status === 200 &&
        result.success === true &&
        result.data?.mode === "verification_only" &&
        result.data?.validationPassed === true &&
        result.data?.rateLimitPassed === true &&
        result.data?.turnstileVerified === true &&
        result.data?.databaseWritePerformed === false
      ) {
        verificationCompleted = true;
        turnstileToken = "";

        if (widgetId !== null && window.turnstile) {
          window.turnstile.remove(widgetId);
          widgetId = null;
        }

        securitySection?.classList.add("hidden");

        showStatus("Security verification passed successfully. No data was stored.", "success");

        updateSubmitButton();

        return;
      }
      const demoId = result?.data?.demoId;

      const validId =
        typeof demoId === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(demoId);

      if (
        response.status !== 201 ||
        result.success !== true ||
        !validId ||
        result.data.status !== "pending"
      ) {
        throw new Error("INVALID_API_RESPONSE");
      }

      submitted = true;

      form.reset();
      updateCharacterCount();

      securitySection?.classList.add("hidden");

      if (widgetId !== null && window.turnstile) {
        window.turnstile.remove(widgetId);
        widgetId = null;
      }

      turnstileToken = "";

      showStatus(
        `Demo request submitted successfully! Your reference ID is ${demoId}. Our team will message you on WhatsApp to confirm your demo class.`,
        "success",
      );
    } catch {
      submissionUncertain = true;

      showStatus(
        "We could not confirm your submission. Please contact our team before submitting again.",
        "error",
      );
    } finally {
      isSubmitting = false;

      form.removeAttribute("aria-busy");

      formFields.disabled = submitted || verificationCompleted || submissionUncertain;

      if (!submitted && !verificationCompleted && !submissionUncertain) {
        resetTurnstile();
      }

      updateSubmitButton();
    }
  });
  // ==========================================
  // INITIAL STATE
  // ==========================================

  formFields.disabled = !(bookingAvailable || (UI_PREVIEW_ENABLED && isLocal));

  const developmentNotice = document.getElementById("demoDevelopmentNotice");

  if (bookingAvailable && isLocal && noticeText) {
    noticeText.textContent = "Development testing only. Please use fictional student information.";
  }

  if (bookingAvailable && isProduction) {
    developmentNotice?.classList.add("hidden");
  }

  if (!bookingAvailable && noticeText) noticeText.textContent = "Demo booking is unavailable here.";
  updateSubmitButton();
});
