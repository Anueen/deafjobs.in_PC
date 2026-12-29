import { auth, db } from "../../js/firebase-config.js";
import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import { CANDIDATE_CONFIG } from "./candidate-config.js";

import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// STATE
// ==========================================

const $ = (id) => document.getElementById(id);

let currentUser = null;

let candidate = null;

let candidateReference = null;

let baseline = null;

let saving = false;

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function isValidCandidate(data) {
  if (!data) return false;

  return CANDIDATE_CONFIG.isDevelopment
    ? data.testOnly === true
    : data.testOnly === undefined && data.source === "website";
}
function isSessionActive() {
  return Boolean(
    currentUser &&
    auth.currentUser?.uid === currentUser.uid &&
    $("adminApp") &&
    !$("adminApp").classList.contains("hidden"),
  );
}

function requireSession() {
  if (!isSessionActive()) {
    throw new Error("Administrator session is unavailable.");
  }
}

let dirty = false;

// Presentation only: no animation may block profile loading.
function animateProfile() {
  if (!window.gsap || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    window.gsap.fromTo(
      "[data-profile-animate]",
      { opacity: 0, y: 12 },
      {
        opacity: 1,
        y: 0,
        duration: 0.4,
        stagger: 0.07,
        ease: "power2.out",
        clearProps: "opacity,transform",
      },
    );
  } catch {
    /* Keep the profile usable if animation is unavailable. */
  }
}

// ==========================================
// INITIALIZE
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;

  initializeLayout(user, admin);

  $("candidateEnvironmentNotice").textContent = CANDIDATE_CONFIG.isDevelopment
    ? "Development — fictional candidate records only."
    : "Production — confidential candidate information. Administrator access only.";

  initializeEvents();

  await loadCandidate();

  renderIcons();
});
// ==========================================
// EVENTS
// ==========================================

function initializeEvents() {
  $("managementForm").addEventListener("submit", saveCandidate);

  $("candidateStatus").addEventListener("change", () => {
    const status = $("candidateStatus").value;

    if (status === "verified") {
      $("candidateVerified").checked = true;
    } else if (status !== "archived") {
      $("candidateVerified").checked = false;
    } else {
      $("candidateVerified").checked = candidate?.verified === true;
    }

    updateDirtyState();
  });

  $("candidateVerified").addEventListener("change", () => {
    const status = $("candidateStatus").value;

    if (status !== "archived") {
      $("candidateStatus").value = $("candidateVerified").checked ? "verified" : "reviewing";
    }

    updateDirtyState();
  });

  $("placementStatus").addEventListener("change", updateDirtyState);

  $("adminNotes").addEventListener("input", updateDirtyState);

  window.addEventListener("beforeunload", (event) => {
    if (dirty || saving) {
      event.preventDefault();

      event.returnValue = "";
    }
  });
}

// ==========================================
// LOAD CANDIDATE
// ==========================================

async function loadCandidate() {
  const id = new URLSearchParams(location.search).get("id");

  if (!id || !UUID_PATTERN.test(id)) {
    showPageError("Invalid candidate profile ID.");
    return;
  }

  try {
    requireSession();

    candidateReference = doc(db, CANDIDATE_CONFIG.collection, id);

    const snapshot = await getDocFromServer(candidateReference);

    requireSession();

    if (!snapshot.exists()) {
      showPageError("Candidate profile was not found.");
      return;
    }

    candidate = snapshot.data();

    if (!isValidCandidate(candidate)) {
      showPageError("Invalid candidate environment.");
      return;
    }

    renderProfile();

    $("profileLoading").classList.add("hidden");

    $("profileContent").classList.remove("hidden");
    animateProfile();
  } catch {
    showPageError("Unable to load this candidate profile.");
  }
}

// ==========================================
// HELPERS
// ==========================================

function showPageError(message) {
  $("profileLoading").classList.add("hidden");

  $("profileContent").classList.add("hidden");

  $("pageError").textContent = message;

  $("pageError").classList.remove("hidden");
}

function formatLabel(value) {
  return String(value || "Unknown")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDate(value) {
  try {
    if (!value || typeof value.toDate !== "function") {
      return "Not available";
    }

    const date = value.toDate();

    if (!Number.isFinite(date.getTime())) {
      return "Not available";
    }

    const dateText = new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(date);

    const timeText = new Intl.DateTimeFormat("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    })
      .format(date)
      .toUpperCase();

    return `${dateText} · ${timeText} IST`;
  } catch {
    return "Not available";
  }
}

function renderStatusBadge(id, value) {
  const colors = {
    new: "bg-blue-50 text-blue-700",
    reviewing: "bg-amber-50 text-amber-700",
    verified: "bg-emerald-50 text-emerald-700",
    archived: "bg-slate-100 text-slate-600",
    "not-placed": "bg-slate-100 text-slate-600",
    shortlisted: "bg-violet-50 text-violet-700",
    interviewing: "bg-amber-50 text-amber-700",
    placed: "bg-emerald-50 text-emerald-700",
  };

  const badge = $(id);

  badge.className =
    "inline-flex whitespace-nowrap rounded-full " +
    "px-3 py-1.5 text-xs font-semibold " +
    (Object.hasOwn(colors, value) ? colors[value] : "bg-slate-100 text-slate-600");

  badge.textContent = value === "reviewing" ? "Under review" : formatLabel(value);
}
function yesNo(value) {
  return value === true ? "Yes" : "No";
}

function initials(name) {
  return String(name || "Candidate")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
}

function addField(container, label, value, fullWidth = false) {
  const wrapper = document.createElement("div");

  wrapper.className =
    "min-w-0 border-b border-slate-100 px-1 py-2.5 " + (fullWidth ? "sm:col-span-2" : "");

  const term = document.createElement("dt");

  term.className = "text-xs font-medium text-slate-500";
  term.textContent = label;

  const description = document.createElement("dd");

  description.className =
    "mt-1 whitespace-pre-wrap wrap-break-word text-sm font-semibold text-slate-800";

  description.textContent =
    value === undefined || value === null || value === "" ? "Not provided" : String(value);

  if (container.id === "verificationFields" && ["Yes", "No"].includes(value)) {
    description.className =
      value === "Yes"
        ? "mt-1 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
        : "mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600";
  }

  wrapper.append(term, description);
  container.append(wrapper);

  return description;
}

// ==========================================
// RENDER PROFILE
// ==========================================
function addPrivateContactField(container, label, value, maskedValue) {
  const field = addField(container, label, value ? maskedValue : "");

  if (!value) return field;

  const text = document.createElement("span");

  text.textContent = maskedValue;

  const button = document.createElement("button");

  button.type = "button";

  button.className =
    "ml-2 rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50";

  button.textContent = "Show";

  button.setAttribute("aria-label", `Show ${label}`);
  button.setAttribute("aria-pressed", "false");

  let revealed = false;

  button.addEventListener("click", () => {
    if (!isSessionActive()) {
      revealed = false;
      text.textContent = maskedValue;
      button.textContent = "Show";
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `Show ${label}`);
      return;
    }

    revealed = !revealed;

    text.textContent = revealed ? value : maskedValue;

    button.textContent = revealed ? "Hide" : "Show";

    button.setAttribute("aria-pressed", String(revealed));

    button.setAttribute("aria-label", `${revealed ? "Hide" : "Show"} ${label}`);
  });

  field.replaceChildren(text, button);

  return field;
}
function renderProfile() {
  $("profileAvatar").textContent = initials(candidate.fullname);

  $("profileName").textContent = candidate.fullname || "Unnamed candidate";

  $("profileSubtitle").textContent = [candidate.education, candidate.experience, candidate.city]
    .filter(Boolean)
    .join(" · ");

  $("profileRegistrationId").textContent = candidate.registrationId || "No registration ID";

  renderStatusBadge("profileStatus", candidate.status);

  renderStatusBadge("profilePlacement", candidate.placementStatus);

  $("profileRegistered").textContent = formatDate(candidate.createdAt);
  // Personal information

  const personal = $("personalFields");

  personal.replaceChildren();

  addField(personal, "Full name", candidate.fullname);

  const phone = String(candidate.whatsapp || "");

  const whatsappField = addPrivateContactField(
    personal,
    "WhatsApp number",
    phone ? `+91 ${phone}` : "",
    /^\d{10}$/.test(phone) ? `+91 ••••••${phone.slice(-4)}` : "••••••••••",
  );

  if (candidate.terms === true && /^[6-9]\d{9}$/.test(candidate.whatsapp || "")) {
    const whatsappLink = document.createElement("a");

    const message =
      "Hello, this is the DeafJobs team. We are contacting you regarding your job registration.";

    whatsappLink.href =
      "https://wa.me/91" + candidate.whatsapp + "?text=" + encodeURIComponent(message);

    whatsappLink.target = "_blank";
    whatsappLink.rel = "noopener noreferrer";

    whatsappLink.className =
      "mt-2 flex w-fit items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100";

    whatsappLink.textContent = "Open WhatsApp";

    whatsappField.append(whatsappLink);
  }

  addPrivateContactField(personal, "Email address", candidate.email, "••••••@••••••");
  addField(personal, "City", candidate.city);

  addField(personal, "State", candidate.state);

  addField(personal, "Communication preference", candidate.communication);

  // Career information

  const career = $("careerFields");

  career.replaceChildren();

  addField(career, "Education", candidate.education);

  addField(career, "Experience", candidate.experience);

  addField(career, "Job preference", candidate.jobRole, true);

  addField(career, "Skills", candidate.skills, true);

  // Consent and verification

  const verification = $("verificationFields");

  verification.replaceChildren();

  addField(verification, "Profile verified", yesNo(candidate.verified));

  addField(verification, "WhatsApp verified", yesNo(candidate.whatsappVerified));

  addField(verification, "Email verified", yesNo(candidate.emailVerified));

  addField(verification, "Age confirmation (18+)", yesNo(candidate.adultConfirmed));

  addField(verification, "Consent accepted", yesNo(candidate.terms));

  addField(verification, "Privacy policy version", candidate.privacyVersion);

  addField(verification, "Consent recorded", formatDate(candidate.consentAt));

  addField(verification, "Registration date and time", formatDate(candidate.createdAt));
  // Management form

  $("candidateStatus").value = CANDIDATE_CONFIG.statuses.includes(candidate.status)
    ? candidate.status
    : "new";

  $("candidateVerified").checked = candidate.verified === true;

  $("placementStatus").value = CANDIDATE_CONFIG.placementStatuses.includes(
    candidate.placementStatus,
  )
    ? candidate.placementStatus
    : "not-placed";

  $("adminNotes").value = candidate.adminNotes || "";

  $("lastUpdated").textContent = "Last updated: " + formatDate(candidate.updatedAt);

  baseline = readManagementForm();

  updateDirtyState();

  renderIcons();
}

// ==========================================
// READ MANAGEMENT FIELDS
// ==========================================

function readManagementForm() {
  return {
    status: $("candidateStatus").value,

    verified: $("candidateVerified").checked,

    placementStatus: $("placementStatus").value,

    adminNotes: $("adminNotes").value.trim(),
  };
}

function updateDirtyState() {
  const current = readManagementForm();

  dirty = JSON.stringify(current) !== JSON.stringify(baseline);

  $("notesCount").textContent = `${$("adminNotes").value.length} / 5000`;

  $("saveBtn").disabled = saving || !dirty || !candidate || !isSessionActive();
  $("candidateVerified").disabled = saving || $("candidateStatus").value === "archived";
  $("dirtyNotice").textContent = saving
    ? "Saving changes…"
    : dirty
      ? "Unsaved changes"
      : "No unsaved changes";
}

// ==========================================
// SAVE STATUS MESSAGE
// ==========================================

function showSaveMessage(message, success) {
  const box = $("saveMessage");

  box.className =
    "rounded-lg border p-3 text-sm " +
    (success
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : "border-red-200 bg-red-50 text-red-700");

  box.textContent = message;
}

function setSaving(value) {
  saving = value;

  ["candidateStatus", "candidateVerified", "placementStatus", "adminNotes"].forEach((id) => {
    $(id).disabled = value;
  });

  $("saveText").textContent = value ? "Saving..." : "Save changes";

  updateDirtyState();
}

// ==========================================
// SAVE CANDIDATE MANAGEMENT
// ==========================================

async function saveCandidate(event) {
  event.preventDefault();

  if (saving || !dirty || !candidateReference || !candidate || !isSessionActive()) {
    return;
  }
  const values = readManagementForm();

  if (
    !CANDIDATE_CONFIG.statuses.includes(values.status) ||
    !CANDIDATE_CONFIG.placementStatuses.includes(values.placementStatus) ||
    values.adminNotes.length > 5000
  ) {
    showSaveMessage("Invalid management information.", false);

    return;
  }

  if (values.status !== "archived" && values.verified !== (values.status === "verified")) {
    showSaveMessage("Review status and profile verification must match.", false);

    return;
  }
  $("saveMessage").classList.add("hidden");

  setSaving(true);

  try {
    const originalTimestamp = candidate.updatedAt;

    // Prevent accidentally overwriting
    // another administrator's recent changes.

    await runTransaction(db, async (transaction) => {
      requireSession();

      const snapshot = await transaction.get(candidateReference);

      requireSession();

      if (!snapshot.exists()) {
        throw new Error("PROFILE_MISSING");
      }

      const latest = snapshot.data();

      if (!isValidCandidate(latest)) {
        throw new Error("INVALID_ENVIRONMENT");
      }

      const latestTimestamp = latest.updatedAt;

      const unchanged = originalTimestamp?.isEqual
        ? originalTimestamp.isEqual(latestTimestamp)
        : originalTimestamp === latestTimestamp;

      if (!unchanged) {
        throw new Error("PROFILE_CHANGED");
      }
      requireSession();
      transaction.update(
        candidateReference,

        {
          status: values.status,

          verified: values.verified,

          placementStatus: values.placementStatus,

          adminNotes: values.adminNotes,

          updatedAt: serverTimestamp(),

          updatedBy: currentUser.uid,
        },
      );
    });
  } catch (error) {
    console.error("Candidate update failed:", error.code || error.message);

    showSaveMessage(
      error.message === "PROFILE_CHANGED"
        ? "This profile has changed. Refresh the page before editing again."
        : "Unable to confirm the update. Check the current profile before retrying.",

      false,
    );

    setSaving(false);

    return;
  }

  // The transaction succeeded.
  // Reload the confirmed server values.

  try {
    const snapshot = await getDocFromServer(candidateReference);

    if (!snapshot.exists()) {
      throw new Error("PROFILE_MISSING");
    }
    requireSession();

    const refreshedCandidate = snapshot.data();

    if (!isValidCandidate(refreshedCandidate)) {
      throw new Error("INVALID_ENVIRONMENT");
    }

    candidate = refreshedCandidate;

    renderProfile();
    showSaveMessage("Candidate profile updated successfully.", true);

    setSaving(false);
  } catch {
    baseline = values;

    dirty = false;

    showSaveMessage(
      "Changes were saved, but the refreshed profile could not be loaded. Please refresh this page.",
      true,
    );

    $("saveText").textContent = "Refresh required";

    $("saveBtn").disabled = true;
  }
}
