/**
 * DeafJobs.in - Employer Analytics
 * Version: 1.0.0
 */

import { trackEvent } from "./analytics.js";

const EMPLOYER_CTA = "/contact?role=employer#contact-form-section";

const EMPLOYER_EMAIL_LINKS = new Set([
  "mailto:hire@deafjobs.in",
  "mailto:hire@deafjobs.in?subject=Employer%20Hiring%20Enquiry",
]);

function handleEmployerClick(event) {
  if (!(event.target instanceof Element)) return;

  const link = event.target.closest("a[href]");

  if (!link) return;

  const href = link.getAttribute("href");

  if (href === EMPLOYER_CTA) {
    trackEvent("employer_cta_click");
    return;
  }

  if (EMPLOYER_EMAIL_LINKS.has(href)) {
    trackEvent("employer_email_click");
  }
}

document.addEventListener("click", handleEmployerClick);
