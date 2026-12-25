/**
 * DeafJobs.in — GA4 Analytics Service
 * Version: 1.0.0
 */

const MEASUREMENT_ID = "G-0WBQSYB4GP";
export const ANALYTICS_ENABLED = false;
const PRODUCTION_HOSTS = new Set(["deafjobs.in", "www.deafjobs.in"]);

const CONSENT_KEY = "deafjobs_analytics_consent";
const ALLOWED_PATHS = new Set(["/employers"]);

function isAllowedPage() {
  const pathname = window.location.pathname.replace(/\.html$/i, "").replace(/\/+$/, "") || "/";

  return ALLOWED_PATHS.has(pathname);
}
let initialized = false;
let pageViewTracked = false;
function isProduction() {
  return PRODUCTION_HOSTS.has(window.location.hostname) && window.location.protocol === "https:";
}

export function hasAnalyticsConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY) === "granted";
  } catch {
    return false;
  }
}

export function initializeAnalytics() {
  if (
    !ANALYTICS_ENABLED ||
    !isProduction() ||
    !isAllowedPage() ||
    !hasAnalyticsConsent() ||
    window[`ga-disable-${MEASUREMENT_ID}`] === true
  ) {
    return false;
  }

  // Keep the remaining existing code unchanged.
  if (initialized) return true;

  window.dataLayer = window.dataLayer || [];

  window.gtag = function () {
    window.dataLayer.push(arguments);
  };

  window.gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });

  window.gtag("js", new Date());

  window.gtag("config", MEASUREMENT_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: "https://deafjobs.in/employers",
    page_title: "Employer Services",
    page_referrer: "",
  });

  const script = document.createElement("script");

  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(MEASUREMENT_ID);

  document.head.appendChild(script);

  initialized = true;

  return true;
}
export function trackPageView() {
  if (pageViewTracked) return false;

  if (!initializeAnalytics()) return false;

  window.gtag("event", "page_view", {
    page_location: "https://deafjobs.in/employers",
    page_title: "Employer Services",
    page_referrer: "",
  });

  pageViewTracked = true;

  return true;
}

const ALLOWED_EVENTS = new Set(["employer_cta_click", "employer_email_click"]);
export function trackEvent(eventName) {
  if (!ALLOWED_EVENTS.has(eventName)) return false;

  if (!initializeAnalytics()) return false;

  window.gtag("event", eventName, {
    page_location: "https://deafjobs.in/employers",
    page_title: "Employer Services",
    page_referrer: "",
  });

  return true;
}
