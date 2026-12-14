/**
 * DeafJobs Admin Dashboard
 * GSAP Animation Engine
 * Version: 1.0.0
 */

const gsap = window.gsap;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const activeCounters = new WeakMap();

// Dashboard entrance animation
export function animateDashboard() {
  if (!gsap || reducedMotion.matches) return;

  gsap.fromTo(
    "[data-animate='dashboard']",
    {
      opacity: 0,
      y: 18,
    },
    {
      opacity: 1,
      y: 0,
      duration: 0.55,
      stagger: 0.08,
      ease: "power3.out",
      clearProps: "transform,opacity",
    },
  );
}

// Real statistics counter animation
export function animateCounter(id, value) {
  const element = document.getElementById(id);

  if (!element) return;

  const previous = activeCounters.get(element);

  if (previous) previous.kill();

  if (!Number.isFinite(value)) {
    element.textContent = "—";
    return;
  }

  if (!gsap || reducedMotion.matches) {
    element.textContent = value.toLocaleString("en-IN");
    return;
  }

  const current = Number(element.textContent.replace(/,/g, ""));

  const counter = {
    value: Number.isFinite(current) ? current : 0,
  };

  const tween = gsap.to(counter, {
    value,
    duration: 0.9,
    ease: "power2.out",

    onUpdate() {
      element.textContent = Math.round(counter.value).toLocaleString("en-IN");
    },

    onComplete() {
      activeCounters.delete(element);
    },
  });

  activeCounters.set(element, tween);
}

// SVG registration chart animation
export function animateChart(container) {
  if (!gsap || reducedMotion.matches || !container) return;

  const line = container.querySelector("[data-chart-line]");
  const area = container.querySelector("[data-chart-area]");
  const points = container.querySelectorAll("[data-chart-point]");

  const timeline = gsap.timeline();

  if (line) {
    const length = line.getTotalLength();

    timeline.fromTo(
      line,
      {
        strokeDasharray: length,
        strokeDashoffset: length,
      },
      {
        strokeDashoffset: 0,
        duration: 1.2,
        ease: "power2.inOut",
        clearProps: "strokeDasharray,strokeDashoffset",
      },
    );
  }

  if (area) {
    timeline.fromTo(area, { opacity: 0 }, { opacity: 1, duration: 0.6 }, 0.4);
  }

  if (points.length) {
    timeline.fromTo(
      points,
      { opacity: 0, scale: 0 },
      {
        opacity: 1,
        scale: 1,
        transformOrigin: "center",
        stagger: 0.05,
        duration: 0.3,
        ease: "back.out(1.5)",
      },
      0.7,
    );
  }
}

// Recent records animation
export function animateRows(container) {
  if (!gsap || reducedMotion.matches || !container) return;

  gsap.fromTo(
    container.children,
    { opacity: 0, x: -8 },
    {
      opacity: 1,
      x: 0,
      duration: 0.35,
      stagger: 0.06,
      ease: "power2.out",
      clearProps: "transform,opacity",
    },
  );
}

// Refresh button animation
export function animateRefresh(button, loading) {
  if (!gsap || !button) return;

  const icon = button.querySelector("svg");

  if (!icon) return;

  gsap.killTweensOf(icon);

  if (loading && !reducedMotion.matches) {
    gsap.to(icon, {
      rotation: 360,
      duration: 0.8,
      repeat: -1,
      ease: "none",
    });
  } else {
    gsap.set(icon, {
      clearProps: "transform",
    });
  }
}
