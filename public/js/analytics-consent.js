/**
 * DeafJobs.in — Analytics Consent Manager
 * Version: 1.0.0
 */

import { ANALYTICS_ENABLED, hasAnalyticsConsent, trackPageView } from "./analytics.js";

const CONSENT_KEY = "deafjobs_analytics_consent";
const MEASUREMENT_ID = "G-0WBQSYB4GP";
let consentInitialized = false;
function getConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY);
  } catch {
    return null;
  }
}

function saveConsent(value) {
  try {
    localStorage.setItem(CONSENT_KEY, value);
    return true;
  } catch {
    return false;
  }
}

function removeAnalyticsCookies() {
  document.cookie.split(";").forEach((cookie) => {
    const name = cookie.split("=")[0].trim();

    if (name === "_ga" || name.startsWith("_ga_")) {
      for (const domain of [
        "",
        "; domain=deafjobs.in",
        "; domain=.deafjobs.in",
        "; domain=" + window.location.hostname,
      ]) {
        document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
      }
    }
  });
}

function createConsentBanner() {
  if (document.getElementById("analyticsConsentBanner")) {
    return;
  }

  const banner = document.createElement("section");

  banner.id = "analyticsConsentBanner";

  banner.setAttribute("role", "region");
  banner.setAttribute("aria-labelledby", "analyticsConsentTitle");

  banner.className =
    "fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-lg rounded-2xl border border-gray-200 bg-white p-5 shadow-xl sm:left-auto sm:right-6";

  banner.innerHTML = `
    <h2 id="analyticsConsentTitle"
        class="mb-2 text-lg font-bold text-gray-900">
      Your privacy matters
    </h2>

    <p class="mb-3 text-sm leading-relaxed text-gray-600">
      We use optional Google Analytics cookies to understand
      engagement with our employer services page.
      You can accept or decline analytics cookies without
      affecting access to our services.
    </p>

    <a href="/privacy"
       class="text-sm font-medium text-green-700 underline">
      Privacy Policy
    </a>

    <div class="mt-4 grid grid-cols-2 gap-3">
      <button type="button"
              id="declineAnalytics"
              class="rounded-lg border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-700">
        Decline
      </button>

      <button type="button"
              id="acceptAnalytics"
              class="rounded-lg border border-green-700 px-4 py-3 text-sm font-semibold text-green-700">
        Accept analytics
      </button>
    </div>

    <p id="analyticsConsentMessage"
       role="status"
       class="mt-2 text-sm text-gray-600"></p>
  `;

  document.body.appendChild(banner);

  const message = banner.querySelector("#analyticsConsentMessage");

  banner.querySelector("#acceptAnalytics").addEventListener("click", () => {
    const alreadyGranted = hasAnalyticsConsent();

    if (!saveConsent("granted")) {
      message.textContent = "Your preference could not be saved. Analytics remains optional.";
      return;
    }

    banner.remove();

    if (!alreadyGranted) {
      window[`ga-disable-${MEASUREMENT_ID}`] = false;
      trackPageView();
    }
  });

  banner.querySelector("#declineAnalytics").addEventListener("click", () => {
    const previouslyGranted = hasAnalyticsConsent();

    window[`ga-disable-${MEASUREMENT_ID}`] = true;

    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        analytics_storage: "denied",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });
    }

    removeAnalyticsCookies();
    if (!saveConsent("denied")) {
      try {
        localStorage.removeItem(CONSENT_KEY);
      } catch {
        // Storage may be unavailable.
      }

      message.textContent =
        "Analytics is disabled for this page. Your preference could not be saved. Please check your browser storage settings.";

      return;
    }

    banner.remove();

    if (previouslyGranted && typeof window.gtag === "function") {
      window.location.reload();
    }
  });
}

function createPreferencesButton() {
  if (document.getElementById("analyticsPreferences")) {
    return;
  }

  const footer = document.querySelector("footer");

  if (!footer) return;

  const wrapper = document.createElement("div");

  wrapper.className = "py-3 text-center";

  const button = document.createElement("button");

  button.id = "analyticsPreferences";
  button.type = "button";
  button.textContent = "Cookie Preferences";
  button.className = "text-sm underline";

  button.addEventListener("click", createConsentBanner);

  wrapper.appendChild(button);
  footer.appendChild(wrapper);
}
function synchronizeConsent(event) {
  if (event.key !== CONSENT_KEY && event.key !== null) {
    return;
  }

  const consent = getConsent();

  document.getElementById("analyticsConsentBanner")?.remove();

  if (consent === "granted") {
    window[`ga-disable-${MEASUREMENT_ID}`] = false;

    trackPageView();

    return;
  }

  window[`ga-disable-${MEASUREMENT_ID}`] = true;

  removeAnalyticsCookies();

  // Reload only if the analytics tag was initialized.
  if (typeof window.gtag === "function") {
    window.location.reload();
    return;
  }

  if (consent !== "denied") {
    createConsentBanner();
  }
}
function handlePageRestore(event) {
  if (!event.persisted) return;

  synchronizeConsent({
    key: CONSENT_KEY,
  });
}
export function initializeConsent() {
  if (!ANALYTICS_ENABLED || consentInitialized) return;

  const pathname = window.location.pathname;

  if (/^\/admin(?:\/|$|\.html$)/i.test(pathname)) {
    return;
  }

  consentInitialized = true;

  window.addEventListener("storage", synchronizeConsent);
  window.addEventListener("pageshow", handlePageRestore);
  createPreferencesButton();

  const consent = getConsent();

  if (consent === "granted") {
    trackPageView();
  } else if (consent !== "denied") {
    createConsentBanner();
  }
}
