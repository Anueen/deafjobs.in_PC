// Initialize icons
if (window.lucide) {
  lucide.createIcons();
}

// Dynamic copyright year
const year = document.getElementById("year");

if (year) {
  year.textContent = new Date().getFullYear();
}

// Mobile navigation
const menuButton = document.getElementById("menuButton");
const mobileMenu = document.getElementById("mobileMenu");

function closeMenu() {
  mobileMenu.classList.add("hidden");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-label", "Open navigation");

  menuButton.innerHTML = '<i data-lucide="menu" class="h-6 w-6" aria-hidden="true"></i>';

  if (window.lucide) lucide.createIcons();
}

menuButton.addEventListener("click", () => {
  const isOpen = menuButton.getAttribute("aria-expanded") === "true";

  if (isOpen) {
    closeMenu();
    return;
  }

  mobileMenu.classList.remove("hidden");
  menuButton.setAttribute("aria-expanded", "true");
  menuButton.setAttribute("aria-label", "Close navigation");

  menuButton.innerHTML = '<i data-lucide="x" class="h-6 w-6" aria-hidden="true"></i>';

  if (window.lucide) lucide.createIcons();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
    closeMenu();
    menuButton.focus();
  }
});

mobileMenu.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", closeMenu);
});

// Respect accessibility motion preferences
const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

const runningAnimations = new Set();

function playAnimation(element, keyframes, options) {
  if (!element || motionPreference.matches || typeof element.animate !== "function") {
    return;
  }
  const animation = element.animate(keyframes, options);

  runningAnimations.add(animation);

  animation.addEventListener("finish", () => {
    runningAnimations.delete(animation);
  });

  animation.addEventListener("cancel", () => {
    runningAnimations.delete(animation);
  });

  return animation;
}

// Hero entrance animation
document.querySelectorAll("[data-hero]").forEach((element, index) => {
  playAnimation(
    element,
    [
      { opacity: 0, transform: "translateY(24px)" },
      { opacity: 1, transform: "translateY(0)" },
    ],
    {
      duration: 450,
      delay: index * 80,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "backwards",
    },
  );
});

// Gentle illustration animation
const heroIllustration = document.getElementById("heroIllustration");

playAnimation(
  heroIllustration,
  [
    { transform: "translateY(0)" },
    { transform: "translateY(-10px)" },
    { transform: "translateY(0)" },
  ],
  {
    duration: 2400,
    iterations: 1,
    easing: "ease-in-out",
  },
);

// Scroll reveal animations
if ("IntersectionObserver" in window && !motionPreference.matches) {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;

        playAnimation(
          entry.target,
          [
            {
              opacity: 0.3,
              transform: "translateY(20px)",
            },
            {
              opacity: 1,
              transform: "translateY(0)",
            },
          ],
          {
            duration: 400,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          },
        );

        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.12 },
  );

  document.querySelectorAll("[data-reveal]").forEach((element) => {
    observer.observe(element);
  });
}

// Stop animations if reduced motion is enabled
motionPreference.addEventListener("change", (event) => {
  if (event.matches) {
    runningAnimations.forEach((animation) => animation.cancel());
  }
});

// ==========================================
// BACK TO TOP
// ==========================================

const backToTop = document.getElementById("backToTop");

if (backToTop) {
  function updateBackToTop() {
    backToTop.classList.toggle("hidden", window.scrollY < 500);
  }

  window.addEventListener("scroll", updateBackToTop, { passive: true });

  updateBackToTop();

  backToTop.addEventListener("click", () => {
    window.scrollTo({
      top: 0,
      behavior: motionPreference.matches ? "instant" : "smooth",
    });
  });
}
// ==========================================
// ANALYTICS CONSENT
// ==========================================

import("/js/analytics-consent.js")
  .then(({ initializeConsent }) => {
    initializeConsent();
  })
  .catch((error) => {
    console.warn("Analytics consent unavailable:", error);
  });
