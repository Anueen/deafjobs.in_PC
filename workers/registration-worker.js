/**
 * DeafJobs.in
 * Secure Candidate Registration API
 * Version 2.1.2
 * Environment: Production
 *
 * Cloudflare Workers + Firebase Firestore
 *
 * Routes:
 * GET  /
 * GET  /health
 * POST /register
 *
 * No public candidate read endpoints.
 * No document uploads.
 * No automatic emails.
 * No administrator diagnostic endpoint.
 */

// ==========================================
// CONFIGURATION
// ==========================================

const VERSION = "2.1.2";
const PROJECT_ID = "deafjob";
const PRIVACY_VERSION = "2.0";
const MAX_REQUEST_SIZE = 16 * 1024;

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

const GOOGLE_SCOPE = "https://www.googleapis.com/auth/datastore";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const ALLOWED_HOSTNAMES = new Set([
  "deafjobs.in",
  "www.deafjobs.in",
  "deafjob.web.app",
  "deafjob.firebaseapp.com",
]);

const ALLOWED_ORIGINS = new Set([
  "https://deafjobs.in",
  "https://www.deafjobs.in",
  "https://deafjob.web.app",
  "https://deafjob.firebaseapp.com",
]);

const JOB_ROLES = new Set([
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

const COMMUNICATION_OPTIONS = new Set([
  "",
  "WhatsApp / Text",
  "Indian Sign Language",
  "Email",
  "Written Communication",
  "Other",
]);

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

const ALLOWED_FIELDS = new Set([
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
  "turnstileToken",
  "website",
]);

const encoder = new TextEncoder();

// ==========================================
// CUSTOM ERROR
// ==========================================

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);

    this.name = "ApiError";
    this.status = status;
  }
}

// ==========================================
// RESPONSE SECURITY
// ==========================================

function responseHeaders(origin = "") {
  const headers = new Headers({
    "Content-Type": "application/json; charset=UTF-8",
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    Vary: "Origin",
  });

  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);

    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

    headers.set("Access-Control-Allow-Headers", "Content-Type");
  }

  return headers;
}

function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), {
    status,
    headers: responseHeaders(origin),
  });
}

function errorResponse(message, status, origin) {
  return json(
    {
      success: false,
      message,
    },
    status,
    origin,
  );
}

// ==========================================
// ACTIVATION SWITCHES
// ==========================================

function registrationEnabled(env) {
  return env.REGISTRATION_ENABLED === "true";
}

function productionWritesEnabled(env) {
  return env.PRODUCTION_WRITES_ENABLED === "true";
}

function rateLimiterConfigured(env) {
  return typeof env.REGISTRATION_RATE_LIMITER?.limit === "function";
}

function assertRegistrationEnabled(env) {
  if (!registrationEnabled(env) || !productionWritesEnabled(env)) {
    throw new ApiError("New registration service is not enabled yet.", 503);
  }
}

// ==========================================
// SERVICE ACCOUNT CONFIGURATION
// ==========================================

function getServiceAccount(env) {
  let account;

  try {
    account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || "");
  } catch {
    throw new ApiError("Server configuration incomplete.", 503);
  }

  if (
    !account ||
    account.type !== "service_account" ||
    account.project_id !== PROJECT_ID ||
    account.client_email !== "deafjobs-registration@deafjob.iam.gserviceaccount.com" ||
    typeof account.private_key !== "string" ||
    !account.private_key.includes("BEGIN PRIVATE KEY")
  ) {
    throw new ApiError("Invalid server configuration.", 503);
  }

  return account;
}

function firebaseConfigured(env) {
  try {
    getServiceAccount(env);

    return env.FIREBASE_PROJECT_ID === PROJECT_ID;
  } catch {
    return false;
  }
}

function turnstileConfigured(env) {
  return Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
}

function indexConfigured(env) {
  return typeof env.CANDIDATE_INDEX_SECRET === "string" && env.CANDIDATE_INDEX_SECRET.length >= 32;
}

function isConfigured(env) {
  return (
    firebaseConfigured(env) &&
    turnstileConfigured(env) &&
    indexConfigured(env) &&
    rateLimiterConfigured(env)
  );
}

// ==========================================
// RATE LIMITING
// ==========================================

async function enforceRateLimit(request, env) {
  if (!rateLimiterConfigured(env)) {
    throw new ApiError("Registration service unavailable.", 503);
  }

  const ip = request.headers.get("CF-Connecting-IP");

  if (!ip || ip.length > 64) {
    throw new ApiError("Unable to verify request.", 403);
  }

  let result;

  try {
    result = await env.REGISTRATION_RATE_LIMITER.limit({
      key: `registration:${ip}`,
    });
  } catch {
    throw new ApiError("Registration service temporarily unavailable.", 503);
  }

  if (result?.success !== true) {
    throw new ApiError("Too many registration requests. Please wait and try again.", 429);
  }
}

// ==========================================
// SAFE JSON REQUEST
// ==========================================

async function readJSON(request) {
  const contentType = (request.headers.get("Content-Type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    throw new ApiError("Content-Type must be application/json.", 415);
  }

  const contentLength = request.headers.get("Content-Length");

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new ApiError("Invalid request length.");
    }

    if (Number(contentLength) > MAX_REQUEST_SIZE) {
      throw new ApiError("Request is too large.", 413);
    }
  }

  if (!request.body) {
    throw new ApiError("Request body is required.");
  }

  const reader = request.body.getReader();
  const chunks = [];

  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > MAX_REQUEST_SIZE) {
        await reader.cancel();

        throw new ApiError("Request is too large.", 413);
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);

    offset += chunk.byteLength;
  }

  let data;

  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });

    data = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new ApiError("Invalid JSON request.");
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ApiError("Invalid request data.");
  }

  return data;
}

// ==========================================
// VALIDATION HELPERS
// ==========================================

function text(value, label, maxLength, required = true) {
  if (value === undefined || value === null) {
    value = "";
  }

  if (typeof value !== "string") {
    throw new ApiError(`${label} is invalid.`);
  }

  const cleaned = value.trim();

  if (required && !cleaned) {
    throw new ApiError(`${label} is required.`);
  }

  if (cleaned.length > maxLength) {
    throw new ApiError(`${label} is too long.`);
  }

  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(cleaned)) {
    throw new ApiError(`${label} contains invalid characters.`);
  }

  return cleaned;
}

function normalizePhone(value) {
  let phone = text(value, "WhatsApp number", 25);

  phone = phone.replace(/[\s()-]/g, "");

  if (phone.startsWith("+91")) {
    phone = phone.slice(3);
  } else if (phone.length === 12 && phone.startsWith("91")) {
    phone = phone.slice(2);
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw new ApiError("Enter a valid Indian mobile number.");
  }

  return phone;
}

function validateEmail(value) {
  const email = text(value, "Email address", 254, false);

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError("Enter a valid email address.");
  }

  return email;
}

function validateOption(value, label, options, required = true) {
  const cleaned = text(value, label, 150, required);

  if (!options.has(cleaned)) {
    throw new ApiError(`Select a valid ${label.toLowerCase()}.`);
  }

  return cleaned;
}

// ==========================================
// CANDIDATE VALIDATION
// ==========================================

function validateCandidate(data) {
  for (const key of Object.keys(data)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw new ApiError("Unsupported registration field.");
    }
  }

  if (data.website !== undefined && data.website !== "") {
    throw new ApiError("Unable to process registration.");
  }

  if (data.terms !== true) {
    throw new ApiError("Please accept the Terms and Privacy Policy.");
  }

  if (data.adultConfirmed !== true) {
    throw new ApiError("Please confirm you are at least 18 years old.");
  }

  const fullname = text(data.fullname, "Full name", 150);

  if (fullname.length < 2) {
    throw new ApiError("Enter your full name.");
  }

  return {
    fullname,

    whatsapp: normalizePhone(data.whatsapp),

    email: validateEmail(data.email),

    city: text(data.city, "City", 100),

    state: validateOption(data.state, "State or union territory", STATES),

    education: validateOption(data.education, "Education", EDUCATION_OPTIONS),

    jobRole: validateOption(data.jobRole, "Job preference", JOB_ROLES),

    experience: validateOption(data.experience, "Experience", EXPERIENCE_OPTIONS),

    skills: text(data.skills, "Skills", 2000, false),

    communication: validateOption(
      data.communication,
      "Communication preference",
      COMMUNICATION_OPTIONS,
      false,
    ),

    terms: true,

    adultConfirmed: true,
  };
}

// ==========================================
// TURNSTILE VERIFICATION
// ==========================================

async function verifyTurnstile(token, request, env, origin) {
  if (typeof token !== "string" || !token.trim() || token.length > 2048) {
    throw new ApiError("Please complete security verification.");
  }

  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  });

  const ip = request.headers.get("CF-Connecting-IP");

  if (ip) {
    body.set("remoteip", ip);
  }

  let response;

  try {
    response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new ApiError("Security verification unavailable.", 503);
  }

  if (!response.ok) {
    throw new ApiError("Security verification unavailable.", 503);
  }

  const result = await response.json();

  const expectedHostname = new URL(origin).hostname;

  const verified =
    result.success === true &&
    ALLOWED_HOSTNAMES.has(result.hostname) &&
    result.hostname === expectedHostname &&
    result.action === "candidate_registration";

  if (!verified) {
    throw new ApiError("Security verification failed. Please try again.", 403);
  }

  return true;
}

// ==========================================
// BASE64 URL ENCODING
// ==========================================

function base64url(bytes) {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeJWTPart(value) {
  return base64url(encoder.encode(JSON.stringify(value)));
}

// ==========================================
// IMPORT GOOGLE PRIVATE KEY
// ==========================================

async function importPrivateKey(pem) {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");

  const binary = atob(cleaned);

  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));

  return crypto.subtle.importKey(
    "pkcs8",
    bytes,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );
}

// ==========================================
// GOOGLE OAUTH JWT
// ==========================================

async function createGoogleJWT(account) {
  const now = Math.floor(Date.now() / 1000);

  const header = {
    alg: "RS256",
    typ: "JWT",
  };

  if (account.private_key_id) {
    header.kid = account.private_key_id;
  }

  const claims = {
    iss: account.client_email,
    scope: GOOGLE_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };

  const unsignedToken = encodeJWTPart(header) + "." + encodeJWTPart(claims);

  const key = await importPrivateKey(account.private_key);

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    encoder.encode(unsignedToken),
  );

  return unsignedToken + "." + base64url(new Uint8Array(signature));
}

// ==========================================
// GOOGLE ACCESS TOKEN
// ==========================================

async function requestAccessToken(account) {
  const assertion = await createGoogleJWT(account);

  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",

    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },

    body: body.toString(),

    redirect: "manual",

    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    console.error("Google OAuth request failed.", response.status);

    throw new ApiError("Database authentication unavailable.", 503);
  }

  const result = await response.json();

  if (typeof result.access_token !== "string" || !result.access_token) {
    throw new ApiError("Database authentication failed.", 503);
  }

  return result.access_token;
}

// ==========================================
// FIRESTORE PATHS
// ==========================================

function databasePath() {
  return `projects/${PROJECT_ID}/databases/(default)`;
}

function documentPath(collection, id) {
  return `${databasePath()}/documents/` + `${collection}/${id}`;
}

// ==========================================
// FIRESTORE VALUE CONVERSION
// ==========================================

function firestoreValue(value) {
  if (value === null) {
    return {
      nullValue: null,
    };
  }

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

  if (typeof value === "number") {
    return Number.isInteger(value)
      ? {
          integerValue: String(value),
        }
      : {
          doubleValue: value,
        };
  }

  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map(firestoreValue),
      },
    };
  }

  if (typeof value === "object") {
    return {
      mapValue: {
        fields: firestoreFields(value),
      },
    };
  }

  throw new Error("Unsupported database value.");
}

function firestoreFields(data) {
  const fields = {};

  for (const [key, value] of Object.entries(data)) {
    fields[key] = firestoreValue(value);
  }

  return fields;
}

// ==========================================
// PRIVATE WHATSAPP INDEX
// ==========================================

async function createPhoneIndex(phone, env) {
  const key = await crypto.subtle.importKey(
    "raw",

    encoder.encode(env.CANDIDATE_INDEX_SECRET),

    {
      name: "HMAC",
      hash: "SHA-256",
    },

    false,

    ["sign"],
  );

  // Preserve the existing v2.0.5 index format.
  // Changing this format would break duplicate
  // detection for previously registered numbers.

  const signature = await crypto.subtle.sign(
    "HMAC",

    key,

    encoder.encode(`candidate:IN:${phone}`),
  );

  return Array.from(
    new Uint8Array(signature),

    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

// ==========================================
// REGISTRATION ID
// ==========================================

function createRegistrationId() {
  return "DJ-" + crypto.randomUUID().toUpperCase();
}

// ==========================================
// PROTECTED FIRESTORE COMMIT
// ==========================================

async function commitCandidate(writes, env) {
  // Independent write protection.

  assertRegistrationEnabled(env);

  if (!isConfigured(env)) {
    throw new ApiError("Server configuration incomplete.", 503);
  }

  const account = getServiceAccount(env);

  const accessToken = await requestAccessToken(account);

  // Recheck immediately before the write request.

  assertRegistrationEnabled(env);

  const response = await fetch(
    `https://firestore.googleapis.com/v1/${databasePath()}/documents:commit`,
    {
      method: "POST",

      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        writes,
      }),

      redirect: "manual",

      signal: AbortSignal.timeout(15000),
    },
  );

  if (!response.ok) {
    // Do not return raw Firestore errors.
    // Do not expose the existing registration ID.
    // Use a common public failure response.

    console.error("Registration database commit not confirmed.", response.status);

    throw new ApiError(
      "Unable to confirm registration. Please contact DeafJobs.in for assistance before submitting again.",
      503,
    );
  }

  const result = await response.json();

  if (
    !Array.isArray(result.writeResults) ||
    result.writeResults.length !== writes.length ||
    typeof result.commitTime !== "string"
  ) {
    throw new ApiError(
      "Unable to confirm registration. Please contact DeafJobs.in for assistance before submitting again.",
      503,
    );
  }

  return result;
}

// ==========================================
// ATOMIC CANDIDATE REGISTRATION
// ==========================================

async function saveCandidate(candidate, env) {
  assertRegistrationEnabled(env);

  const candidateId = crypto.randomUUID();

  const registrationId = createRegistrationId();

  const phoneIndex = await createPhoneIndex(candidate.whatsapp, env);

  const candidateName = documentPath("candidates", candidateId);

  const indexName = documentPath("candidate_index", phoneIndex);

  // Preserve the existing candidate schema.

  const profile = {
    ...candidate,

    registrationId,

    status: "new",

    verified: false,

    whatsappVerified: false,

    emailVerified: false,

    placementStatus: "not-placed",

    adminNotes: "",

    documents: [],

    documentStatus: "not-submitted",

    privacyVersion: PRIVACY_VERSION,

    source: "website",

    schemaVersion: 2,
  };

  // Both documents must be new.
  // If either exists, neither write succeeds.

  const writes = [
    {
      update: {
        name: candidateName,

        fields: firestoreFields(profile),
      },

      currentDocument: {
        exists: false,
      },

      updateTransforms: [
        {
          fieldPath: "createdAt",
          setToServerValue: "REQUEST_TIME",
        },
        {
          fieldPath: "updatedAt",
          setToServerValue: "REQUEST_TIME",
        },
        {
          fieldPath: "consentAt",
          setToServerValue: "REQUEST_TIME",
        },
      ],
    },

    {
      update: {
        name: indexName,

        fields: firestoreFields({
          candidateId,
          registrationId,
          schemaVersion: 1,
        }),
      },

      currentDocument: {
        exists: false,
      },

      updateTransforms: [
        {
          fieldPath: "createdAt",
          setToServerValue: "REQUEST_TIME",
        },
      ],
    },
  ];

  await commitCandidate(writes, env);

  return {
    registrationId,
  };
}

// ==========================================
// REGISTRATION HANDLER
// ==========================================

async function handleRegistration(request, env, origin) {
  // Production origins only.

  if (!ALLOWED_ORIGINS.has(origin)) {
    throw new ApiError("Origin not allowed.", 403);
  }

  // Fail closed before processing candidate data.

  assertRegistrationEnabled(env);

  if (!isConfigured(env)) {
    throw new ApiError("Server configuration incomplete.", 503);
  }

  // Rate limit before expensive operations.

  await enforceRateLimit(request, env);

  const data = await readJSON(request);

  const candidate = validateCandidate(data);

  await verifyTurnstile(data.turnstileToken, request, env, origin);

  const result = await saveCandidate(candidate, env);

  // Never expose internal candidate document IDs
  // or the private WhatsApp index.

  return json(
    {
      success: true,

      result: "success",

      registrationId: result.registrationId,

      message: "Registration successful.",

      emailQueued: false,
    },

    201,

    origin,
  );
}

// ==========================================
// HEALTH CHECK
// ==========================================

function handleHealth(env, origin) {
  const configured = isConfigured(env);

  const registrationSwitch = registrationEnabled(env);

  const writeSwitch = productionWritesEnabled(env);

  return json(
    {
      success: true,

      service: "DeafJobs Registration API",

      version: VERSION,

      environment: "production",

      status: "online",

      configured,

      turnstileConfigured: turnstileConfigured(env),

      firebaseConfigured: firebaseConfigured(env),

      indexConfigured: indexConfigured(env),

      rateLimiterConfigured: rateLimiterConfigured(env),

      registrationSwitchEnabled: registrationSwitch,

      registrationEnabled: configured && registrationSwitch && writeSwitch,

      productionWritesEnabled: writeSwitch,

      allMutationSwitchesDisabled: !registrationSwitch && !writeSwitch,

      documentUploadsEnabled: false,

      emailEnabled: false,
    },

    200,

    origin,
  );
}

// ==========================================
// CORS PREFLIGHT
// ==========================================

function handlePreflight(request, origin, path) {
  if (!ALLOWED_ORIGINS.has(origin)) {
    throw new ApiError("Origin not allowed.", 403);
  }

  const expectedMethod =
    path === "/register" ? "POST" : ["/", "/health"].includes(path) ? "GET" : null;

  if (!expectedMethod) {
    throw new ApiError("Endpoint not found.", 404);
  }

  const requestedMethod = (
    request.headers.get("Access-Control-Request-Method") || ""
  ).toUpperCase();

  if (requestedMethod !== expectedMethod) {
    throw new ApiError("Method not allowed.", 405);
  }

  const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean);

  if (requestedHeaders.some((header) => header !== "content-type")) {
    throw new ApiError("Request headers not allowed.", 403);
  }

  const headers = responseHeaders(origin);

  headers.delete("Content-Type");

  headers.set("Access-Control-Allow-Methods", `${expectedMethod}, OPTIONS`);

  headers.set("Access-Control-Max-Age", "600");

  headers.set("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");

  return new Response(null, {
    status: 204,
    headers,
  });
}

// ==========================================
// MAIN WORKER
// ==========================================

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const path = url.pathname;

    const origin = request.headers.get("Origin") || "";

    try {
      // Reject non-production browser origins.

      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        throw new ApiError("Origin not allowed.", 403);
      }

      // CORS preflight.

      if (request.method === "OPTIONS") {
        return handlePreflight(request, origin, path);
      }

      // Public health endpoints.

      if (["/", "/health"].includes(path)) {
        if (request.method !== "GET") {
          throw new ApiError("Method not allowed.", 405);
        }

        return handleHealth(env, origin);
      }

      // Candidate registration.

      if (path === "/register") {
        if (request.method !== "POST") {
          throw new ApiError("Method not allowed.", 405);
        }

        return await handleRegistration(request, env, origin);
      }

      // All other endpoints are disabled.
      // This includes the old database-test route.

      throw new ApiError("Endpoint not found.", 404);
    } catch (error) {
      if (error instanceof ApiError) {
        return errorResponse(error.message, error.status, origin);
      }

      // Never log candidate data, request bodies,
      // tokens, phone numbers or secret values.

      console.error("Registration Worker unexpected error.", {
        errorType:
          error instanceof TypeError
            ? "TypeError"
            : error instanceof Error
              ? "Error"
              : "UnknownError",
      });
      return errorResponse(
        "Service temporarily unavailable. Please contact DeafJobs.in before submitting again.",
        503,
        origin,
      );
    }
  },
};
