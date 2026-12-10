/**
 * DeafJobs.in
 * Registration Development API
 * Version 1.2.3
 *
 * Administrator-only development registration.
 * Double safety switch.
 * Rate limiting.
 * Atomic test candidate registration.
 * No production candidate writes.
 */

const VERSION = "1.2.3";
const PROJECT_ID = "deafjob";

const DATABASE = `projects/${PROJECT_ID}/databases/(default)`;

const FIRESTORE_URL = `https://firestore.googleapis.com/v1/${DATABASE}`;

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const MAX_REQUEST_SIZE = 16 * 1024;

// ==========================================
// DEVELOPMENT ORIGINS
// ==========================================

const ALLOWED_ORIGINS = new Set(["http://localhost:5500", "http://127.0.0.1:5500"]);

const ALLOWED_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);

const RESTRICTED_BACKEND_UIDS = new Set([
  "ePGaYzl1hTNrcxtbNthjY4JXyl2",
  "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
  "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
  "4KuGpJ0NJic82a3pwxQJkzbM9al2",
]);

const TEST_ENDPOINTS = new Set([
  "/admin/auth-test",
  "/admin/turnstile-test",
  "/admin/register-test",
]);

// ==========================================
// ALLOWED STATES AND UNION TERRITORIES
// ==========================================

const STATES = new Set([
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
]);

const EDUCATION_OPTIONS = new Set([
  "Below 10th",
  "10th Pass",
  "12th Pass",
  "ITI",
  "Diploma",
  "Graduate",
  "Postgraduate",
  "Other",
]);

const JOB_OPTIONS = new Set([
  "Back Office / Data Entry",
  "Graphic Designer / Video Editor",
  "Web / Software Developer",
  "Retail / Store Executive",
  "Hospitality / Housekeeping",
  "Logistics / Warehouse Associate",
  "Accountant / Finance Assistant",
  "Other",
]);

const EXPERIENCE_OPTIONS = new Set(["Fresher", "Experienced"]);

const COMMUNICATION_OPTIONS = new Set([
  "",
  "WhatsApp / Text",
  "Indian Sign Language",
  "Email",
  "Written Communication",
  "Other",
]);

const ALLOWED_CANDIDATE_FIELDS = new Set([
  "fullname",
  "whatsapp",
  "email",
  "city",
  "state",
  "education",
  "jobRole",
  "experience",
  "skills",
  "communication",
  "terms",
  "adultConfirmed",
  "website",
  "turnstileToken",
  "testOnly",
]);

// ==========================================
// API ERROR
// ==========================================

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);

    this.name = "ApiError";
    this.status = status;
  }
}

// ==========================================
// SECURITY RESPONSE HEADERS
// ==========================================

function responseHeaders(origin = "") {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    Vary: "Origin",
  });

  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }

  return headers;
}

function json(data, status = 200, origin = "") {
  const headers = responseHeaders(origin);

  if (status === 429) {
    headers.set("Retry-After", "60");
  }

  return new Response(JSON.stringify(data), {
    status,
    headers,
  });
}

// ==========================================
// CONFIGURATION
// ==========================================

function firebaseConfigured(env) {
  return env.FIREBASE_PROJECT_ID === PROJECT_ID;
}

function turnstileConfigured(env) {
  return (
    typeof env.TURNSTILE_SITE_KEY === "string" &&
    env.TURNSTILE_SITE_KEY.trim().length > 0 &&
    typeof env.TURNSTILE_SECRET_KEY === "string" &&
    env.TURNSTILE_SECRET_KEY.trim().length > 0
  );
}

function rateLimiterConfigured(env) {
  return Boolean(
    env.REGISTRATION_RATE_LIMITER && typeof env.REGISTRATION_RATE_LIMITER.limit === "function",
  );
}

function isConfigured(env) {
  return firebaseConfigured(env) && turnstileConfigured(env) && rateLimiterConfigured(env);
}

function registrationSwitchEnabled(env) {
  return env.REGISTRATION_ENABLED === "true";
}

function testDatabaseSwitchEnabled(env) {
  return env.TEST_DATABASE_WRITES === "true";
}

function databaseWritesEnabled(env) {
  return registrationSwitchEnabled(env) && testDatabaseSwitchEnabled(env);
}

function assertTestWritesEnabled(env) {
  if (!databaseWritesEnabled(env)) {
    throw new ApiError("Test registration database writes are disabled.", 503);
  }
}

// ==========================================
// FETCH WITH TIMEOUT
// ==========================================

async function fetchWithTimeout(
  url,
  options = {},
  timeout = 15000
) {
  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    timeout
  );

  try {
    const response = await fetch(url, {
      ...options,
      redirect: "manual",
      signal: controller.signal
    });

    if (response.status >= 300 && response.status < 400) {

      const location = response.headers.get("Location");

      let destinationHost = "unknown";

      try {
        if (location) {
          destinationHost = new URL(location, url).hostname;
        }
      } catch {
        destinationHost = "invalid-location";
      }

      console.error("[UPSTREAM REDIRECT BLOCKED]", {
        status: response.status,
        sourceHost: new URL(url).hostname,
        destinationHost
      });

      throw new ApiError(
        "Upstream redirect blocked: HTTP " + response.status,
        503
      );
    }

    console.log("[UPSTREAM HTTP]", {
      host: new URL(url).hostname,
      status: response.status
    });

    return response;

  } catch (error) {

    if (error instanceof ApiError) {
      throw error;
    }

    const message = String(error?.message || "");

    let reason = "unknown-fetch-error";

    if (/redirect/i.test(message)) {
      reason = "redirect-error";
    } else if (/abort|timeout/i.test(message)) {
      reason = "timeout-error";
    } else if (/network|connect|fetch/i.test(message)) {
      reason = "network-error";
    } else if (/signal/i.test(message)) {
      reason = "signal-error";
    } else if (/header/i.test(message)) {
      reason = "header-error";
    }

    console.error("[UPSTREAM FETCH FAILED]", {
      host: new URL(url).hostname,
      errorType: error?.name || "UnknownError",
      reason
    });

    throw new ApiError(
      "Upstream connection failed: " + reason,
      503
    );

  } finally {
    clearTimeout(timer);
  }
}

// ==========================================
// RATE LIMITING
// ==========================================

async function enforceRateLimit(request, env) {
  if (!rateLimiterConfigured(env)) {
    throw new ApiError("Rate limiter unavailable.", 503);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "";

  if (!ip || ip.length > 128) {
    throw new ApiError("Unable to verify request origin.", 403);
  }

  let result;

  try {
    result = await env.REGISTRATION_RATE_LIMITER.limit({
      key: `registration-dev:${ip}`,
    });
  } catch {
    throw new ApiError("Development security service unavailable.", 503);
  }

  if (result?.success !== true) {
    throw new ApiError("Too many requests. Please wait and try again.", 429);
  }
}

// ==========================================
// VERIFY FIREBASE ADMINISTRATOR
// ==========================================

async function verifyAdmin(request) {
  const authorization = request.headers.get("Authorization") || "";

  const match = authorization.match(/^Bearer ([^\s]+)$/);

  if (!match || match[1].length > 8192) {
    return null;
  }

  const token = match[1];

  let claims;

  try {
    const parts = token.split(".");

    if (parts.length !== 3) {
      return null;
    }

    let payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");

    payload = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");

    const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));

    claims = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return null;
  }

  if (
    !claims ||
    claims.aud !== PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
    typeof claims.sub !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(claims.sub) ||
    typeof claims.exp !== "number" ||
    claims.exp <= Math.floor(Date.now() / 1000) ||
    RESTRICTED_BACKEND_UIDS.has(claims.sub)
  ) {
    return null;
  }

  // Decoded claims are not trusted alone.
  // Firestore validates the Firebase ID token.

  const response = await fetchWithTimeout(
    `${FIRESTORE_URL}/documents/admins/` + encodeURIComponent(claims.sub),
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    },
  );

  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new ApiError("Administrator verification unavailable.", 503);
  }

  const result = await response.json();

  if (
    result.name !== `${DATABASE}/documents/admins/${claims.sub}` ||
    result.fields?.active?.booleanValue !== true ||
    result.fields?.role?.stringValue !== "superadmin"
  ) {
    return null;
  }

  return {
    uid: claims.sub,
    token,
  };
}

// ==========================================
// LIMITED JSON REQUEST
// ==========================================

async function readJSON(request) {
  const contentType = request.headers.get("Content-Type") || "";

  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError("Invalid content type.", 415);
  }

  const declaredLength = request.headers.get("Content-Length");

  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength)) {
      throw new ApiError("Invalid request length.");
    }

    if (Number(declaredLength) > MAX_REQUEST_SIZE) {
      throw new ApiError("Request too large.", 413);
    }
  }

  if (!request.body) {
    throw new ApiError("Missing request body.");
  }

  const reader = request.body.getReader();

  const chunks = [];

  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > MAX_REQUEST_SIZE) {
        await reader.cancel().catch(() => { });

        throw new ApiError("Request too large.", 413);
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);

    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);

    const result = JSON.parse(text);

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Invalid JSON object");
    }

    return result;
  } catch {
    throw new ApiError("Invalid JSON request.");
  }
}

// ==========================================
// VERIFY TURNSTILE
// ==========================================

async function verifyTurnstile(token, request, env, origin) {
  if (typeof token !== "string" || !token || token.length > 2048) {
    return false;
  }

  const body = new URLSearchParams();

  body.set("secret", env.TURNSTILE_SECRET_KEY);

  body.set("response", token);

  const ip = request.headers.get("CF-Connecting-IP");

  if (ip) {
    body.set("remoteip", ip);
  }

  const response = await fetchWithTimeout(
    TURNSTILE_VERIFY_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    },
    10000,
  );

  if (!response.ok) {
    throw new ApiError("Turnstile service unavailable.", 503);
  }

  const result = await response.json();

  const expectedHostname = new URL(origin).hostname;

  return (
    result.success === true &&
    ALLOWED_HOSTNAMES.has(result.hostname) &&
    result.hostname === expectedHostname &&
    result.action === "candidate_registration"
  );
}

// ==========================================
// TEXT VALIDATION
// ==========================================

function validateText(value, label, maxLength, minLength = 0, multiline = false) {
  if (typeof value !== "string") {
    throw new ApiError(`${label} must be text.`);
  }

  const invalidControls = multiline
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/
    : /[\u0000-\u001F\u007F-\u009F]/;

  if (invalidControls.test(value)) {
    throw new ApiError(`Invalid characters in ${label.toLowerCase()}.`);
  }

  const text = value.trim();

  if (text.length < minLength || text.length > maxLength) {
    throw new ApiError(`Invalid ${label.toLowerCase()}.`);
  }

  return text;
}

function normalizeWhatsApp(value) {
  let phone = validateText(value, "WhatsApp number", 20, 1).replace(/[\s()-]/g, "");

  if (phone.startsWith("+91")) {
    phone = phone.slice(3);
  } else if (phone.length === 12 && phone.startsWith("91")) {
    phone = phone.slice(2);
  }

  if (!/^[6-9][0-9]{9}$/.test(phone)) {
    throw new ApiError("Invalid Indian WhatsApp number.");
  }

  return phone;
}

function validateOption(value, options, label) {
  if (typeof value !== "string" || !options.has(value)) {
    throw new ApiError(`Invalid ${label.toLowerCase()}.`);
  }

  return value;
}

// ==========================================
// VALIDATE TEST CANDIDATE
// ==========================================

function validateCandidate(data) {
  if (Object.keys(data).some((key) => !ALLOWED_CANDIDATE_FIELDS.has(key))) {
    throw new ApiError("Unexpected registration fields.");
  }

  if (data.testOnly !== true) {
    throw new ApiError("Only test registrations are allowed.");
  }

  if (data.website !== undefined && data.website !== "") {
    throw new ApiError("Invalid registration request.");
  }

  if (data.terms !== true) {
    throw new ApiError("Consent is required.");
  }

  if (data.adultConfirmed !== true) {
    throw new ApiError("Age confirmation is required.");
  }

  const fullname = validateText(data.fullname, "Full name", 150, 2);

  const whatsapp = normalizeWhatsApp(data.whatsapp);

  const email = validateText(data.email === undefined ? "" : data.email, "Email", 254);

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError("Invalid email address.");
  }

  return {
    fullname,
    whatsapp,
    email,

    city: validateText(data.city, "City", 100, 1),

    state: validateOption(data.state, STATES, "State"),

    education: validateOption(data.education, EDUCATION_OPTIONS, "Education"),

    jobRole: validateOption(data.jobRole, JOB_OPTIONS, "Job preference"),

    experience: validateOption(data.experience, EXPERIENCE_OPTIONS, "Experience"),

    skills: validateText(data.skills === undefined ? "" : data.skills, "Skills", 2000, 0, true),

    communication: validateOption(
      data.communication === undefined ? "" : data.communication,
      COMMUNICATION_OPTIONS,
      "Communication preference",
    ),

    terms: true,
    adultConfirmed: true,
  };
}

// ==========================================
// FIRESTORE VALUE CONVERSION
// ==========================================

function firestoreValue(value) {
  if (typeof value === "string") {
    return {
      stringValue: value,
    };
  }

  if (typeof value === "boolean") {
    return {
      booleanValue: value,
    };
  }

  if (Number.isInteger(value)) {
    return {
      integerValue: String(value),
    };
  }

  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map(firestoreValue),
      },
    };
  }

  throw new Error("Unsupported Firestore value.");
}

function firestoreFields(data) {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, firestoreValue(value)]),
  );
}

function serverTimestamp(fieldPath) {
  return {
    fieldPath,
    setToServerValue: "REQUEST_TIME",
  };
}

// ==========================================
// FIRESTORE REQUEST
// ==========================================

async function firestoreRequest(path, admin, options = {}) {
  const response = await fetchWithTimeout(`${FIRESTORE_URL}${path}`, {
    method: options.method || "GET",

    headers: {
      Authorization: `Bearer ${admin.token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },

    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let data = null;

  try {
    data = await response.json();
  } catch {
    // Invalid upstream response.
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
  };
}

// ==========================================
// DUPLICATE TEST REGISTRATION
// ==========================================

async function candidateExists(whatsapp, admin) {
  const result = await firestoreRequest(
    "/documents/candidate_index_test/" + encodeURIComponent(whatsapp),
    admin,
  );

  if (result.ok) {
    return true;
  }

  if (result.status === 404) {
    return false;
  }

  throw new ApiError("Unable to check test registration.", 503);
}

// ==========================================
// ATOMIC TEST CANDIDATE REGISTRATION
// ==========================================

async function saveTestCandidate(candidate, admin, env) {
  assertTestWritesEnabled(env);

  if (await candidateExists(candidate.whatsapp, admin)) {
    throw new ApiError("This test WhatsApp number is already registered.", 409);
  }

  const candidateId = crypto.randomUUID();

  const registrationId = "DJ-TEST-" + crypto.randomUUID().toUpperCase();

  const profile = {
    ...candidate,

    registrationId,

    status: "new",

    verified: false,
    whatsappVerified: false,
    emailVerified: false,

    placementStatus: "not-placed",

    adminNotes: "",

    documentStatus: "not-submitted",

    documents: [],

    privacyVersion: "2.0",

    schemaVersion: 2,

    source: "development",

    testOnly: true,

    createdBy: admin.uid,
  };

  const index = {
    candidateId,

    registrationId,

    schemaVersion: 1,

    testOnly: true,
  };

  // Fixed test collection paths.
  // Never accept collection names from requests.

  const candidatePath = `${DATABASE}/documents/candidates_test/${candidateId}`;

  const indexPath = `${DATABASE}/documents/candidate_index_test/${candidate.whatsapp}`;

  assertTestWritesEnabled(env);

  const result = await firestoreRequest("/documents:commit", admin, {
    method: "POST",

    body: {
      writes: [
        {
          update: {
            name: candidatePath,

            fields: firestoreFields(profile),
          },

          currentDocument: {
            exists: false,
          },

          updateTransforms: [
            serverTimestamp("createdAt"),
            serverTimestamp("updatedAt"),
            serverTimestamp("consentAt"),
          ],
        },

        {
          update: {
            name: indexPath,

            fields: firestoreFields(index),
          },

          currentDocument: {
            exists: false,
          },

          updateTransforms: [serverTimestamp("createdAt")],
        },
      ],
    },
  });

  if (!result.ok) {
    if (await candidateExists(candidate.whatsapp, admin)) {
      throw new ApiError(
        "This test WhatsApp number already has a record. Check Firestore before retrying.",
        409,
      );
    }

    console.error("[TEST COMMIT FAILED]", result.status);

    throw new ApiError(
      "Test database write could not be confirmed. Check Firestore before retrying.",
      503,
    );
  }

  // Confirm the atomic commit response.

  if (
    !Array.isArray(result.data?.writeResults) ||
    result.data.writeResults.length !== 2 ||
    typeof result.data.commitTime !== "string" ||
    !result.data.commitTime
  ) {
    throw new ApiError(
      "Test registration result could not be confirmed. Check Firestore before retrying.",
      503,
    );
  }

  return {
    candidateId,
    registrationId,
  };
}

// ==========================================
// STRICT CORS PREFLIGHT
// ==========================================

function handlePreflight(request, pathname, origin) {
  if (!ALLOWED_ORIGINS.has(origin)) {
    throw new ApiError("Development origin required.", 403);
  }

  const healthEndpoint = pathname === "/" || pathname === "/health";

  if (!healthEndpoint && !TEST_ENDPOINTS.has(pathname)) {
    throw new ApiError("Endpoint not found.", 404);
  }

  const expectedMethod = healthEndpoint ? "GET" : "POST";

  const requestedMethod = request.headers.get("Access-Control-Request-Method") || "";

  if (requestedMethod !== expectedMethod) {
    throw new ApiError("Method not allowed.", 405);
  }

  const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  const allowedHeaders = healthEndpoint ? new Set() : new Set(["content-type", "authorization"]);

  if (requestedHeaders.some((value) => !allowedHeaders.has(value))) {
    throw new ApiError("Request headers not allowed.", 403);
  }

  const headers = responseHeaders(origin);

  headers.delete("Content-Type");

  headers.set("Access-Control-Allow-Methods", expectedMethod);

  if (!healthEndpoint) {
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }

  headers.set("Access-Control-Max-Age", "600");

  headers.set("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");

  return new Response(null, {
    status: 204,
    headers,
  });
}

// ==========================================
// HEALTH RESPONSE
// ==========================================

function healthResponse(env, origin) {
  const registrationEnabled = registrationSwitchEnabled(env);

  const testWritesEnabled = testDatabaseSwitchEnabled(env);

  const effectiveWritesEnabled = databaseWritesEnabled(env);

  return json(
    {
      success: true,

      service: "DeafJobs Registration Development API",

      version: VERSION,

      environment: "development",

      status: "online",

      configured: isConfigured(env),

      firebaseConfigured: firebaseConfigured(env),

      turnstileConfigured: turnstileConfigured(env),

      rateLimiterConfigured: rateLimiterConfigured(env),

      adminRequired: true,

      registrationSwitchEnabled: registrationEnabled,

      testDatabaseSwitchEnabled: testWritesEnabled,

      registrationEnabled: effectiveWritesEnabled,

      databaseWritesEnabled: effectiveWritesEnabled,

      productionWritesEnabled: false,

      allMutationSwitchesDisabled: !registrationEnabled && !testWritesEnabled,

      documentUploadsEnabled: false,

      emailEnabled: false,
    },
    200,
    origin,
  );
}

// ==========================================
// MAIN WORKER
// ==========================================

export default {
  async fetch(request, env) {
    let diagnosticStage = "request-routing";
    const url = new URL(request.url);

    const pathname = url.pathname;

    const origin = request.headers.get("Origin") || "";

    try {
      // Reject unknown origins.

      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        throw new ApiError("Origin not allowed.", 403);
      }

      // Strict CORS preflight.

      if (request.method === "OPTIONS") {
        return handlePreflight(request, pathname, origin);
      }

      // Public health endpoints.

      if (pathname === "/" || pathname === "/health") {
        if (request.method !== "GET") {
          throw new ApiError("Method not allowed.", 405);
        }

        return healthResponse(env, origin);
      }

      // Reject unknown endpoints.

      if (!TEST_ENDPOINTS.has(pathname)) {
        throw new ApiError("Endpoint not found.", 404);
      }

      // All administrator test endpoints
      // require POST.

      if (request.method !== "POST") {
        throw new ApiError("Method not allowed.", 405);
      }

      if (!ALLOWED_ORIGINS.has(origin)) {
        throw new ApiError("Development origin required.", 403);
      }

      // Fail closed if configuration is incomplete.

      if (!isConfigured(env)) {
        throw new ApiError("Server configuration incomplete.", 503);
      }

      // Block disabled registrations before
      // external authentication requests.

      if (pathname === "/admin/register-test") {
        assertTestWritesEnabled(env);
      }

      // Rate limit administrator endpoints.

      diagnosticStage = "rate-limiter";
      await enforceRateLimit(request, env);

      // Administrator authentication.

      diagnosticStage = "administrator-verification";
      const admin = await verifyAdmin(request);

      if (!admin) {
        throw new ApiError("Administrator access required.", 403);
      }

      // Read-only authentication test.

      if (pathname === "/admin/auth-test") {
        return json(
          {
            success: true,

            version: VERSION,

            environment: "development",

            administrator: true,

            databaseWritten: false,

            productionWritten: false,

            message: "Administrator verification successful.",
          },
          200,
          origin,
        );
      }

      diagnosticStage = "request-parsing";
      const data = await readJSON(request);

      let candidate = null;

      // Validate before consuming the
      // single-use Turnstile token.

      if (pathname === "/admin/register-test") {
        diagnosticStage = "candidate-validation";
        candidate = validateCandidate(data);
      } else if (pathname === "/admin/turnstile-test") {
        if (Object.keys(data).some((key) => key !== "turnstileToken")) {
          throw new ApiError("Unexpected security test fields.");
        }
      }

      diagnosticStage = "turnstile-verification";
      const verified = await verifyTurnstile(data.turnstileToken, request, env, origin);

      if (!verified) {
        throw new ApiError("Turnstile verification failed.");
      }

      // Read-only Turnstile security test.

      if (pathname === "/admin/turnstile-test") {
        return json(
          {
            success: true,

            version: VERSION,

            environment: "development",

            administrator: true,

            turnstileVerified: true,

            databaseWritten: false,

            productionWritten: false,

            message: "Turnstile verification successful.",
          },
          200,
          origin,
        );
      }

      // Administrator-only test registration.

      if (pathname === "/admin/register-test") {
        assertTestWritesEnabled(env);

        diagnosticStage = "firestore-registration";

        const result = await saveTestCandidate(
          candidate,
          admin,
          env
        );

        return json(
          {
            success: true,
            version: VERSION,
            environment: "development",
            administrator: true,
            turnstileVerified: true,
            testOnly: true,
            databaseWritten: true,
            productionWritten: false,
            emailQueued: false,
            candidateId: result.candidateId,
            registrationId: result.registrationId,
            message: "Test candidate saved successfully."
          },
          201,
          origin
        );
      }
      throw new ApiError("Endpoint not found.", 404);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(
          {
            success: false,

            message: error.message,
          },
          error.status,
          origin,
        );
      }

      // Never log candidate data, tokens,
      // private keys or secret credentials.

      console.error("[REGISTRATION DEV ERROR]", {
        stage: diagnosticStage,
        errorType: error instanceof TypeError
          ? "TypeError"
          : error instanceof ReferenceError
            ? "ReferenceError"
            : error instanceof SyntaxError
              ? "SyntaxError"
              : error?.name === "AbortError"
                ? "AbortError"
                : "OtherError"
      });

      return json(
        {
          success: false,

          message:
            `Development service unavailable at ${diagnosticStage}. Check Firestore before retrying.`,
        },
        503,
        origin,
      );
    }
  },
};
