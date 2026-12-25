"use strict";

// ==========================================
// DEAFJOBS.IN - SHARED WEBSITE JAVASCRIPT
// Version: 2.1.0
// ==========================================

// ==========================================
// WEBSITE INITIALIZATION
// ==========================================

document.addEventListener("DOMContentLoaded", () => {
  initializeIcons();

  initializeYear();

  initializeMobileMenu();

  initializeBackToTop();
  initializeAnalyticsConsent();
});

// ==========================================
// LUCIDE ICONS
// ==========================================

function initializeIcons() {
  if (typeof window.lucide?.createIcons !== "function") {
    return;
  }

  window.lucide.createIcons();
}
window.addEventListener("load", initializeIcons, {
  once: true,
});
// ==========================================
// COPYRIGHT YEAR
// ==========================================

function initializeYear() {
  document.querySelectorAll("#year, [data-year]").forEach((element) => {
    element.textContent = new Date().getFullYear();
  });
}

// ==========================================
// MOBILE NAVIGATION
// ==========================================

function initializeMobileMenu() {
  const menuButton = document.getElementById("menuButton");

  const mobileMenu = document.getElementById("mobileMenu");

  if (!menuButton || !mobileMenu) return;

  function setMenu(open) {
    mobileMenu.classList.toggle("hidden", !open);

    menuButton.setAttribute("aria-expanded", String(open));

    menuButton.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");

    menuButton.innerHTML = `
      <i data-lucide="${open ? "x" : "menu"}"
         class="h-6 w-6"
         aria-hidden="true"></i>
    `;

    initializeIcons();
  }

  menuButton.addEventListener("click", () => {
    const open = menuButton.getAttribute("aria-expanded") === "true";

    setMenu(!open);
  });

  mobileMenu.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
      setMenu(false);

      menuButton.focus();
    }
  });

  const desktop = window.matchMedia("(min-width: 1024px)");

  desktop.addEventListener("change", (event) => {
    if (event.matches) {
      setMenu(false);
    }
  });
}

// ==========================================
// BACK TO TOP
// ==========================================

function initializeBackToTop() {
  const button = document.getElementById("backToTop");

  if (!button) return;

  function updateVisibility() {
    button.classList.toggle("hidden", window.scrollY < 500);
  }

  window.addEventListener("scroll", updateVisibility, { passive: true });

  button.addEventListener("click", () => {
    window.scrollTo({
      top: 0,

      behavior: getScrollBehavior(),
    });
  });

  updateVisibility();
}

// ==========================================
// ACCESSIBLE SCROLL BEHAVIOR
// ==========================================

function getScrollBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

// ==========================================
// LEGACY REGISTRATION LOCKDOWN
// ==========================================

/**
 * The legacy Google Apps Script registration
 * submission system has been retired from
 * this shared frontend script.
 *
 * Secure registration integration will be
 * completed during the Registration phase.
 */

window.submitCandidate = async function () {
  throw new Error("Online registration is temporarily unavailable. " + "Please check back later.");
};
// ==========================================
// ANALYTICS CONSENT
// ==========================================

function initializeAnalyticsConsent() {
  if (/^\/admin(?:\/|$|\.html$)/i.test(window.location.pathname)) {
    return;
  }

  import("/js/analytics-consent.js")
    .then(({ initializeConsent }) => {
      initializeConsent();
    })
    .catch((error) => {
      console.warn("Analytics consent unavailable:", error);
    });
}
