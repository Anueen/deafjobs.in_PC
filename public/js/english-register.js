/* =========================================
   ENGLISH ACADEMY - STUDENT REGISTRATION
========================================= */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const form = document.getElementById("englishRegisterForm");

  if (!form) return;

  const steps = Array.from(form.querySelectorAll("[data-register-step]"));

  const indicators = Array.from(document.querySelectorAll("[data-step-indicator]"));

  const backButton = document.getElementById("registerBack");

  const nextButton = document.getElementById("registerNext");

  const submitButton = document.getElementById("registerSubmit");

  const stepText = document.getElementById("registerStepText");

  const summary = document.getElementById("registrationSummary");

  const status = document.getElementById("registerStatus");

  const whatsapp = document.getElementById("whatsapp");

  let currentStep = 0;

  /* =========================
     RENDER ICONS
  ========================= */

  function renderIcons() {
    window.lucide?.createIcons();
  }

  /* =========================
     STATUS MESSAGE
  ========================= */

  function showStatus(message) {
    status.textContent = message;
    status.classList.remove("hidden");
  }

  function clearStatus() {
    status.textContent = "";
    status.classList.add("hidden");
  }

  /* =========================
     VALIDATE STEP
  ========================= */

  function validateStep(index) {
    const fields = steps[index].querySelectorAll("input, select, textarea");

    for (const field of fields) {
      if (field.required && field.type === "text" && !field.value.trim()) {
        field.setCustomValidity("Please complete this field.");
      }

      if (!field.reportValidity()) {
        field.focus();
        return false;
      }
    }

    if (index === 0) {
      const phone = whatsapp.value.replace(/[\s-]/g, "");

      const validPhone = /^(?:\+91|91)?[6-9]\d{9}$/.test(phone);

      if (!validPhone) {
        whatsapp.setCustomValidity("Please enter a valid Indian mobile number.");

        whatsapp.reportValidity();
        whatsapp.focus();

        return false;
      }

      whatsapp.setCustomValidity("");
    }

    return true;
  }

  /* =========================
     COLLECT FORM DATA
  ========================= */

  function collectData() {
    const data = {};

    form.querySelectorAll("input[name], select[name], textarea[name]").forEach((field) => {
      if (field.type === "radio") {
        if (field.checked) {
          data[field.name] = field.value;
        }
      } else if (field.type === "checkbox") {
        data[field.name] = field.checked;
      } else {
        data[field.name] = field.value.trim();
      }
    });

    return data;
  }

  /* =========================
     REVIEW APPLICATION
  ========================= */

  function renderSummary() {
    const data = collectData();

    const fields = [
      ["Full Name", data.fullName],
      ["Email", data.email],
      ["WhatsApp", data.whatsapp],
      ["City", data.city],
      ["State", data.state],
      ["Qualification", data.qualification],
      ["Occupation", data.occupation],
      ["English Level", data.englishLevel],
      ["Learning Support", data.learningSupport],
      ["Selected Course", data.course],
      ["Preferred Timing", data.classTiming],
      ["Learning Goals", data.learningGoal],
    ];

    summary.replaceChildren();

    fields.forEach(([label, value]) => {
      const row = document.createElement("div");

      row.className = `
        grid gap-1 border-b border-slate-200
        pb-3 last:border-0 last:pb-0
        sm:grid-cols-[140px_1fr]
      `;

      const labelElement = document.createElement("p");

      labelElement.className = "text-sm font-medium text-slate-500";

      labelElement.textContent = label;

      const valueElement = document.createElement("p");

      valueElement.className = "break-words text-sm font-semibold text-slate-900";

      valueElement.textContent = value || "Not provided";

      row.append(labelElement, valueElement);

      summary.appendChild(row);
    });
  }

  /* =========================
     DISPLAY STEP
  ========================= */

  function showStep(index, moveFocus = false) {
    currentStep = index;

    clearStatus();

    steps.forEach((step, i) => {
      const active = i === currentStep;

      step.classList.toggle("hidden", !active);
      step.disabled = !active;
    });

    indicators.forEach((indicator, i) => {
      const bar = indicator.querySelector("[data-step-bar]");

      bar.classList.toggle("bg-indigo-600", i <= currentStep);

      bar.classList.toggle("bg-slate-200", i > currentStep);

      if (i === currentStep) {
        indicator.setAttribute("aria-current", "step");
      } else {
        indicator.removeAttribute("aria-current");
      }
    });

    stepText.textContent = `Step ${currentStep + 1} of ${steps.length}`;

    const firstStep = currentStep === 0;

    const lastStep = currentStep === steps.length - 1;

    backButton.classList.toggle("hidden", firstStep);

    backButton.classList.toggle("inline-flex", !firstStep);

    nextButton.classList.toggle("hidden", lastStep);

    nextButton.classList.toggle("inline-flex", !lastStep);

    submitButton.classList.toggle("hidden", !lastStep);

    submitButton.classList.toggle("inline-flex", lastStep);

    if (lastStep) {
      renderSummary();

      showStatus(
        "Registration is currently in development. " + "Online submission is not yet available.",
      );
    }

    if (moveFocus) {
      const legend = steps[currentStep].querySelector("legend");

      if (legend) {
        legend.tabIndex = -1;
        legend.focus();
      }
    }

    renderIcons();
  }

  /* =========================
     NEXT STEP
  ========================= */

  function nextStep() {
    if (!validateStep(currentStep)) return;

    if (currentStep < steps.length - 1) {
      showStep(currentStep + 1, true);
    }
  }

  /* =========================
     PREVIOUS STEP
  ========================= */

  function previousStep() {
    if (currentStep > 0) {
      showStep(currentStep - 1, true);
    }
  }

  /* =========================
     EVENT LISTENERS
  ========================= */

  form.addEventListener("input", (event) => {
    if (typeof event.target.setCustomValidity === "function") {
      event.target.setCustomValidity("");
    }
  });

  nextButton.addEventListener("click", nextStep);

  backButton.addEventListener("click", previousStep);

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    // Backend integration is pending.
    // Do not submit or store personal data yet.

    showStatus("Online submission is not available yet.");
  });

  /* =========================
     INITIALIZE
  ========================= */

  showStep(0);

  console.log("English registration initialized successfully.");
});
