/**
 * DeafJobs.in
 * Secure Candidate Registration API Client
 * Version 3.0.0
 */

export const REGISTRATION_API_URL = "https://deafjobs-registration.deafinjobs.workers.dev";

export const TURNSTILE_SITE_KEY = "0x4AAAAAAGa6wrbeIL4xesC6";

// ==========================================
// API HEALTH CHECK
// ==========================================

export async function checkRegistrationService() {
  const response = await fetch(`${REGISTRATION_API_URL}/health`, {
    method: "GET",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });

  if (!response.ok) {
    throw new Error("Registration service is unavailable.");
  }

  return await response.json();
}

// ==========================================
// NORMALIZE WHATSAPP NUMBER
// ==========================================

export function normalizeWhatsApp(value) {
  let phone = String(value || "")
    .trim()
    .replace(/[\s()-]/g, "");

  if (phone.startsWith("+91")) {
    phone = phone.slice(3);
  } else if (phone.length === 12 && phone.startsWith("91")) {
    phone = phone.slice(2);
  }

  return phone;
}

export function isValidWhatsApp(value) {
  return /^[6-9]\d{9}$/.test(normalizeWhatsApp(value));
}

// ==========================================
// CANDIDATE REGISTRATION
// ==========================================

export async function registerCandidate(candidate, turnstileToken) {
  if (!turnstileToken) {
    throw new Error("Please complete security verification.");
  }

  const payload = {
    fullname: String(candidate.fullname || "").trim(),

    whatsapp: normalizeWhatsApp(candidate.whatsapp),

    email: String(candidate.email || "").trim(),

    city: String(candidate.city || "").trim(),

    state: String(candidate.state || "").trim(),

    education: String(candidate.education || "").trim(),

    jobRole: String(candidate.jobRole || "").trim(),

    experience: String(candidate.experience || "").trim(),

    skills: String(candidate.skills || "").trim(),

    communication: String(candidate.communication || "").trim(),

    terms: candidate.terms === true,

    adultConfirmed: candidate.adultConfirmed === true,

    website: String(candidate.website || ""),

    turnstileToken,
  };

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 45000);

  try {
    const response = await fetch(`${REGISTRATION_API_URL}/register`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(payload),

      credentials: "omit",

      cache: "no-store",

      redirect: "error",

      signal: controller.signal,
    });

    let result;

    try {
      result = await response.json();
    } catch {
      throw new Error("Unable to confirm registration. " + "Please contact DeafJobs.in.");
    }

    if (!response.ok || result.success !== true) {
      throw new Error(result.message || "Unable to complete registration.");
    }

    if (
      typeof result.registrationId !== "string" ||
      !/^DJ-[A-F0-9-]{36}$/.test(result.registrationId)
    ) {
      throw new Error("Unable to confirm your registration ID. " + "Please contact DeafJobs.in.");
    }

    return {
      success: true,
      registrationId: result.registrationId,
      emailQueued: result.emailQueued === true,
      message: "Registration successful.",
    };
  } catch (error) {
    if (error.name === "AbortError" || error instanceof TypeError) {
      throw new Error(
        "Registration could not be confirmed. " +
          "Please contact DeafJobs.in before submitting again.",
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
