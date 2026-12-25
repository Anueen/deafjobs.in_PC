import { protectPage } from "./guard.js";
import { initializeLayout, renderIcons } from "./layout.js";

// ==========================================
// APPLICATION ID
// ==========================================

function getApplicationId() {
  const params = new URLSearchParams(window.location.search);

  const id = params.get("id")?.trim();

  if (!id) {
    return null;
  }

  // Proposed document ID format
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    return null;
  }

  return id;
}

// ==========================================
// HELPERS
// ==========================================

function setText(id, value) {
  const element = document.getElementById(id);

  if (element) {
    element.textContent = value ?? "—";
  }
}

// ==========================================
// PAGE STATUS
// ==========================================

function showPageStatus(message, type = "info") {
  const container = document.getElementById("applicationPageStatus");

  const messageElement = document.getElementById("applicationStatusMessage");

  if (!container || !messageElement) {
    return;
  }

  container.className = "flex items-start gap-3 rounded-xl border p-4 text-sm";

  if (type === "error") {
    container.classList.add("border-red-200", "bg-red-50", "text-red-700");
  } else {
    container.classList.add("border-blue-100", "bg-blue-50", "text-blue-700");
  }

  messageElement.textContent = message;
}

// ==========================================
// INITIALIZE APPLICATION PAGE
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  const applicationId = getApplicationId();

  if (!applicationId) {
    showPageStatus(
      "No valid application selected. Please return to Admission Applications.",
      "error",
    );

    renderIcons();

    return;
  }

  setText("applicationId", applicationId);

  showPageStatus("Application selected. Database integration is pending.");

  renderIcons();
});
