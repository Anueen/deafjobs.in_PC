/**
 * DeafJobs.in
 * English Academy API
 * Version: 1.0.0
 * Environment: Production
 *
 * Cloudflare Workers + Firebase Firestore
 *
 * Public demo booking only.
 * Production writes require explicit enablement.
 * No Zoho email integration.
 */

// ==========================================
// CONFIGURATION
// ==========================================

const VERSION = "1.0.0";
const ENVIRONMENT = "production";
const MAX_REQUEST_SIZE = 16 * 1024;

const ALLOWED_ORIGINS = new Set(["https://deafjobs.in", "https://www.deafjobs.in"]);

const COLLECTIONS = Object.freeze({ DEMOS: "englishDemoRequests" });

const ROUTES = Object.freeze({
  "/": "GET",
  "/health": "GET",
  "/api/academy/demos": "POST",
});

// ==========================================
// CUSTOM ERROR
// ==========================================

class ApiError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);

    this.name = "ApiError";
    this.status = status;
    this.code = code;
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
  }

  return headers;
}

function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), {
    status,
    headers: responseHeaders(origin),
  });
}

function errorResponse(error, origin) {
  return json(
    {
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    },
    error.status,
    origin,
  );
}

// ==========================================
// SAFETY SWITCHES
// ==========================================

function demosEnabled(env) {
  return env.ACADEMY_DEMOS_ENABLED === "true";
}

function environmentConfigured(env) {
  return (
    env.ENVIRONMENT === ENVIRONMENT &&
    ["true", "false"].includes(env.PRODUCTION_WRITES_ENABLED) &&
    env.ACADEMY_TEST_WRITES_ENABLED === "false" &&
    env.ACADEMY_ADMISSIONS_ENABLED === "false" &&
    env.ACADEMY_VERIFICATION_ENABLED === "false"
  );
}

function assertProduction(env) {
  if (!environmentConfigured(env)) {
    throw new ApiError("Invalid production configuration.", 503, "INVALID_ENVIRONMENT");
  }
}

function assertMutationEnabled(env, type) {
  assertProduction(env);
  if (type !== "demo" || !demosEnabled(env) || env.PRODUCTION_WRITES_ENABLED !== "true") {
    throw new ApiError("Demo booking is not enabled.", 503, "SERVICE_DISABLED");
  }
}
function assertProductionTestAccess(request, env) {
  const mode = env.ACADEMY_TEST_MODE;

  if (mode === "false") {
    return;
  }

  if (mode !== "true") {
    throw new ApiError("Booking configuration is unavailable.", 503, "SERVICE_DISABLED");
  }

  const allowedIP = env.ACADEMY_TEST_ALLOWED_IP?.trim();
  const requestIP = request.headers.get("CF-Connecting-IP");

  if (!allowedIP || !requestIP || requestIP !== allowedIP) {
    throw new ApiError("Demo booking is temporarily restricted.", 403, "TEST_ACCESS_DENIED");
  }
}
// ==========================================
// ORIGIN VALIDATION
// ==========================================

function assertAllowedOrigin(origin) {
  if (!ALLOWED_ORIGINS.has(origin)) {
    throw new ApiError("Origin not allowed.", 403, "ORIGIN_NOT_ALLOWED");
  }
}

// ==========================================
// CORS PREFLIGHT
// ==========================================

function handlePreflight(request, origin, path) {
  assertAllowedOrigin(origin);

  const expectedMethod = Object.hasOwn(ROUTES, path) ? ROUTES[path] : null;

  if (!expectedMethod) {
    throw new ApiError("Endpoint not found.", 404, "NOT_FOUND");
  }

  const requestedMethod = (
    request.headers.get("Access-Control-Request-Method") || ""
  ).toUpperCase();

  if (requestedMethod !== expectedMethod) {
    throw new ApiError("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
  }

  const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean);

  if (requestedHeaders.some((header) => header !== "content-type")) {
    throw new ApiError("Request headers not allowed.", 403, "HEADERS_NOT_ALLOWED");
  }

  const headers = responseHeaders(origin);

  headers.delete("Content-Type");

  headers.set("Access-Control-Allow-Methods", `${expectedMethod}, OPTIONS`);

  headers.set("Access-Control-Allow-Headers", "Content-Type");

  headers.set("Access-Control-Max-Age", "600");

  headers.set("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");

  return new Response(null, {
    status: 204,
    headers,
  });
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
    throw new ApiError("Content-Type must be application/json.", 415, "INVALID_CONTENT_TYPE");
  }

  const contentLength = request.headers.get("Content-Length");

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new ApiError("Invalid request length.", 400, "INVALID_REQUEST_LENGTH");
    }

    if (Number(contentLength) > MAX_REQUEST_SIZE) {
      throw new ApiError("Request is too large.", 413, "REQUEST_TOO_LARGE");
    }
  }

  if (!request.body) {
    throw new ApiError("Request body is required.", 400, "BODY_REQUIRED");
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

        throw new ApiError("Request is too large.", 413, "REQUEST_TOO_LARGE");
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
    const decoder = new TextDecoder("utf-8", {
      fatal: true,
    });

    data = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new ApiError("Invalid JSON request.", 400, "INVALID_JSON");
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ApiError("Invalid request data.", 400, "INVALID_REQUEST");
  }

  return data;
}

// ==========================================
// ACADEMY VALIDATION CONFIGURATION
// ==========================================

const SCHEMA_VERSION = 1;

const ENGLISH_LEVELS = new Set([
  "Complete Beginner",
  "Basic",
  "Intermediate",
  "Advanced",
  "Not Sure",
]);

const CLASS_TIMINGS = new Set(["Morning", "Afternoon", "Evening", "Weekend", "Flexible"]);

const DEMO_FIELDS = new Set([
  "fullName",
  "email",
  "whatsapp",
  "englishLevel",
  "classTiming",
  "learningGoal",
  "consent",
  "turnstileToken",
  "website",
]);

// ==========================================
// VALIDATION HELPERS
// ==========================================

function validateText(value, label, maxLength, required = true) {
  if (value === undefined || value === null) {
    value = "";
  }

  if (typeof value !== "string") {
    throw new ApiError(`${label} is invalid.`, 400, "INVALID_FIELD");
  }

  const cleaned = value.trim();

  if (required && !cleaned) {
    throw new ApiError(`${label} is required.`, 400, "FIELD_REQUIRED");
  }

  if (cleaned.length > maxLength) {
    throw new ApiError(`${label} is too long.`, 400, "FIELD_TOO_LONG");
  }

  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(cleaned)) {
    throw new ApiError(`${label} contains invalid characters.`, 400, "INVALID_CHARACTERS");
  }

  return cleaned;
}

function validateFullName(value) {
  const name = validateText(value, "Full name", 100);

  if (name.length < 2) {
    throw new ApiError("Enter your full name.", 400, "INVALID_NAME");
  }

  return name;
}

function validateWhatsapp(value) {
  const phone = validateText(value, "WhatsApp number", 25).replace(/[\s()-]/g, "");

  const match = phone.match(/^(?:\+91|91)?([6-9]\d{9})$/);

  if (!match) {
    throw new ApiError("Enter a valid Indian WhatsApp number.", 400, "INVALID_WHATSAPP");
  }

  return `+91${match[1]}`;
}

function validateEmail(value) {
  const email = validateText(value, "Email address", 150, false);

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError("Enter a valid email address.", 400, "INVALID_EMAIL");
  }

  return email;
}

function validateOption(value, label, options) {
  const cleaned = validateText(value, label, 150);

  if (!options.has(cleaned)) {
    throw new ApiError(`Select a valid ${label.toLowerCase()}.`, 400, "INVALID_OPTION");
  }

  return cleaned;
}

function validateAllowedFields(data, allowedFields) {
  for (const key of Object.keys(data)) {
    if (!allowedFields.has(key)) {
      throw new ApiError("Unsupported request field.", 400, "UNSUPPORTED_FIELD");
    }
  }
}

function validateConsent(value) {
  if (value !== true) {
    throw new ApiError("Please accept the consent agreement.", 400, "CONSENT_REQUIRED");
  }

  return true;
}

function validateHoneypot(data) {
  if (data.website !== undefined && data.website !== "") {
    throw new ApiError("Unable to process request.", 400, "INVALID_REQUEST");
  }
}

// ==========================================
// DEMO REQUEST VALIDATION
// ==========================================

function validateDemoRequest(data) {
  validateAllowedFields(data, DEMO_FIELDS);
  validateHoneypot(data);

  return {
    fullName: validateFullName(data.fullName),

    email: validateEmail(data.email),

    whatsapp: validateWhatsapp(data.whatsapp),

    englishLevel: validateOption(data.englishLevel, "English level", ENGLISH_LEVELS),

    classTiming: validateOption(data.classTiming, "Class timing", CLASS_TIMINGS),

    learningGoal: validateText(data.learningGoal, "Learning goal", 500, false),

    consent: validateConsent(data.consent),
  };
}

// ==========================================
// SECURITY CONFIGURATION
// ==========================================

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const ALLOWED_HOSTNAMES = new Set(["deafjobs.in", "www.deafjobs.in"]);

const TURNSTILE_ACTIONS = Object.freeze({
  DEMO: "academy_demo",
});

// ==========================================
// SECURITY CONFIGURATION CHECK
// ==========================================

function rateLimiterConfigured(env) {
  return typeof env.ACADEMY_RATE_LIMITER?.limit === "function";
}

function turnstileConfigured(env) {
  return (
    typeof env.TURNSTILE_SITE_KEY === "string" &&
    env.TURNSTILE_SITE_KEY.trim().length > 0 &&
    typeof env.TURNSTILE_SECRET_KEY === "string" &&
    env.TURNSTILE_SECRET_KEY.trim().length > 0
  );
}

function securityConfigured(env) {
  return rateLimiterConfigured(env) && turnstileConfigured(env);
}

function assertSecurityConfigured(env) {
  if (!securityConfigured(env)) {
    throw new ApiError(
      "Academy security configuration incomplete.",
      503,
      "SECURITY_NOT_CONFIGURED",
    );
  }
}

// ==========================================
// RATE LIMITING
// ==========================================

async function enforceRateLimit(request, env) {
  if (!rateLimiterConfigured(env)) {
    throw new ApiError("Rate limiting is unavailable.", 503, "RATE_LIMIT_UNAVAILABLE");
  }

  const ip = request.headers.get("CF-Connecting-IP");

  if (!ip || ip.length > 64) {
    throw new ApiError("Unable to verify request.", 403, "REQUEST_VERIFICATION_FAILED");
  }

  let result;

  try {
    result = await env.ACADEMY_RATE_LIMITER.limit({
      key: `academy:${ip}`,
    });
  } catch {
    throw new ApiError("Security service temporarily unavailable.", 503, "RATE_LIMIT_UNAVAILABLE");
  }

  if (result?.success !== true) {
    throw new ApiError("Too many requests. Please wait and try again.", 429, "RATE_LIMIT_EXCEEDED");
  }
}

// ==========================================
// TURNSTILE VERIFICATION
// ==========================================

async function verifyTurnstile(token, request, env, origin, expectedAction) {
  if (!turnstileConfigured(env)) {
    throw new ApiError("Security verification is unavailable.", 503, "TURNSTILE_NOT_CONFIGURED");
  }

  if (typeof token !== "string" || !token.trim() || token.length > 2048) {
    throw new ApiError("Please complete security verification.", 400, "TURNSTILE_REQUIRED");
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
  let result;

  // ==========================================
  // CLOUDFLARE API REQUEST
  // ==========================================

  try {
    response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",

      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },

      body: body.toString(),

      redirect: "error",

      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    console.error("[Academy Turnstile] Fetch failed", {
      name: error?.name || "UnknownError",
      timeout: error?.name === "TimeoutError",
    });

    throw new ApiError(
      "Security verification temporarily unavailable.",
      503,
      "TURNSTILE_UNAVAILABLE",
    );
  }

  // ==========================================
  // RESPONSE PARSING
  // ==========================================

  try {
    result = await response.json();
  } catch {
    console.error("[Academy Turnstile] Invalid JSON response", {
      status: response.status,
    });

    throw new ApiError(
      "Security verification temporarily unavailable.",
      503,
      "TURNSTILE_UNAVAILABLE",
    );
  }

  const knownErrorCodes = [
    "missing-input-secret",
    "invalid-input-secret",
    "missing-input-response",
    "invalid-input-response",
    "bad-request",
    "timeout-or-duplicate",
    "internal-error",
  ];

  const errorCodes = Array.isArray(result?.["error-codes"])
    ? result["error-codes"].filter((code) => knownErrorCodes.includes(code))
    : [];

  const expectedHostname = new URL(origin).hostname;

  // Safe diagnostics: never log tokens, secrets or IPs.

  console.log("[Academy Turnstile] Verification response", {
    status: response.status,
    success: result?.success === true,
    errorCodes,
    hostnameMatches: result?.hostname === expectedHostname,
    actionMatches: result?.action === expectedAction,
  });

  // ==========================================
  // CONFIGURATION AND SERVICE ERRORS
  // ==========================================

  if (errorCodes.includes("missing-input-secret") || errorCodes.includes("invalid-input-secret")) {
    throw new ApiError(
      "Security verification temporarily unavailable.",
      503,
      "TURNSTILE_NOT_CONFIGURED",
    );
  }

  if (response.status >= 500 || response.status === 429 || errorCodes.includes("internal-error")) {
    throw new ApiError(
      "Security verification temporarily unavailable.",
      503,
      "TURNSTILE_UNAVAILABLE",
    );
  }

  // ==========================================
  // TOKEN VERIFICATION
  // ==========================================

  const verified =
    response.ok &&
    result?.success === true &&
    ALLOWED_HOSTNAMES.has(result.hostname) &&
    result.hostname === expectedHostname &&
    result.action === expectedAction;

  if (!verified) {
    throw new ApiError("Security verification failed. Please try again.", 403, "TURNSTILE_FAILED");
  }

  return true;
}

// ==========================================
// FIREBASE AUTHENTICATION CONFIGURATION
// ==========================================

const FIREBASE_PROJECT_ID = "deafjob";

const ACADEMY_BACKEND_UID = "i7deet6B1xaoS1nhrCCaBmuiKbJ3";

const ACADEMY_BACKEND_EMAIL = "academy-prod@deafjobs.in";

const FIREBASE_AUTH_URL = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword";

let cachedFirebaseSession = null;

// ==========================================
// FIREBASE CONFIGURATION CHECK
// ==========================================

function firebaseConfigured(env) {
  return (
    env.FIREBASE_PROJECT_ID === FIREBASE_PROJECT_ID &&
    env.ACADEMY_BACKEND_UID === ACADEMY_BACKEND_UID &&
    env.ACADEMY_BACKEND_EMAIL === ACADEMY_BACKEND_EMAIL &&
    typeof env.FIREBASE_API_KEY === "string" &&
    env.FIREBASE_API_KEY.trim().length > 0 &&
    typeof env.ACADEMY_BACKEND_PASSWORD === "string" &&
    env.ACADEMY_BACKEND_PASSWORD.length > 0
  );
}

function assertFirebaseConfigured(env) {
  if (!firebaseConfigured(env)) {
    throw new ApiError(
      "Academy database authentication is unavailable.",
      503,
      "FIREBASE_NOT_CONFIGURED",
    );
  }
}

// ==========================================
// FIREBASE PASSWORD AUTHENTICATION
// ==========================================

async function authenticateFirebase(env) {
  assertProduction(env);
  assertFirebaseConfigured(env);

  const url = new URL(FIREBASE_AUTH_URL);

  url.searchParams.set("key", env.FIREBASE_API_KEY);

  let result;

  try {
    const response = await fetch(url.toString(), {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        email: env.ACADEMY_BACKEND_EMAIL,
        password: env.ACADEMY_BACKEND_PASSWORD,
        returnSecureToken: true,
      }),

      redirect: "error",

      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error("FIREBASE_AUTH_FAILED");
    }

    result = await response.json();
  } catch {
    throw new ApiError("Academy database authentication failed.", 503, "FIREBASE_AUTH_FAILED");
  }

  // Verify the returned backend identity.

  if (
    result?.localId !== ACADEMY_BACKEND_UID ||
    result?.email !== ACADEMY_BACKEND_EMAIL ||
    typeof result?.idToken !== "string" ||
    !result.idToken
  ) {
    throw new ApiError("Invalid Academy backend identity.", 503, "FIREBASE_IDENTITY_MISMATCH");
  }

  const expiresIn = Number(result.expiresIn);

  if (!Number.isFinite(expiresIn) || expiresIn <= 120 || expiresIn > 3600) {
    throw new ApiError("Invalid authentication session.", 503, "INVALID_FIREBASE_SESSION");
  }

  return {
    idToken: result.idToken,

    expiresAt: Date.now() + expiresIn * 1000,
  };
}

// ==========================================
// FIREBASE SESSION MANAGEMENT
// ==========================================

async function getFirebaseIdToken(env) {
  assertProduction(env);
  assertFirebaseConfigured(env);

  const refreshBuffer = 120 * 1000;

  if (cachedFirebaseSession && cachedFirebaseSession.expiresAt > Date.now() + refreshBuffer) {
    return cachedFirebaseSession.idToken;
  }

  cachedFirebaseSession = null;

  cachedFirebaseSession = await authenticateFirebase(env);

  return cachedFirebaseSession.idToken;
}

function clearFirebaseSession() {
  cachedFirebaseSession = null;
}

// ==========================================
// FIRESTORE REST API CONFIGURATION
// ==========================================

const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

// ==========================================
// FIRESTORE VALUE CONVERSION
// ==========================================

function toFirestoreValue(value) {
  if (value === null) {
    return { nullValue: null };
  }

  if (typeof value === "string") {
    return { stringValue: value };
  }

  if (typeof value === "boolean") {
    return { booleanValue: value };
  }

  if (Number.isSafeInteger(value)) {
    return { integerValue: String(value) };
  }

  throw new ApiError("Invalid database field.", 500, "INVALID_DATABASE_FIELD");
}

function toFirestoreFields(data) {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, toFirestoreValue(value)]),
  );
}

// ==========================================
// FIRESTORE DOCUMENT CREATION
// ==========================================

async function createFirestoreDocument(env, collection, documentId, data, timestampFields) {
  assertProduction(env);
  assertFirebaseConfigured(env);

  assertMutationEnabled(env, "demo");

  // Only demo requests are supported at this stage.

  if (collection !== COLLECTIONS.DEMOS) {
    throw new ApiError("Database collection is not enabled.", 503, "COLLECTION_NOT_ENABLED");
  }

  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(documentId)) {
    throw new ApiError("Invalid document identity.", 500, "INVALID_DOCUMENT_ID");
  }

  const idToken = await getFirebaseIdToken(env);

  const documentName = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${collection}/${documentId}`;

  const body = {
    writes: [
      {
        update: {
          name: documentName,
          fields: toFirestoreFields(data),
        },

        updateTransforms: timestampFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: "REQUEST_TIME",
        })),

        currentDocument: {
          exists: false,
        },
      },
    ],
  };

  let response;

  try {
    response = await fetch(`${FIRESTORE_BASE_URL}:commit`, {
      method: "POST",

      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },

      body: JSON.stringify(body),

      redirect: "error",

      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError("Database service temporarily unavailable.", 503, "FIRESTORE_UNAVAILABLE");
  }

  if (response.status === 401) {
    clearFirebaseSession();

    throw new ApiError("Database authentication expired.", 503, "FIRESTORE_AUTH_EXPIRED");
  }

  if (response.status === 403) {
    throw new ApiError("Database operation is not permitted.", 503, "FIRESTORE_PERMISSION_DENIED");
  }

  if (response.status === 409) {
    throw new ApiError("Document creation conflict.", 409, "DOCUMENT_CONFLICT");
  }

  if (!response.ok) {
    throw new ApiError("Unable to save the request.", 503, "FIRESTORE_WRITE_FAILED");
  }

  return documentId;
}

// ==========================================
// DEMO DOCUMENT SCHEMA
// ==========================================

function buildDemoDocument(validatedData, demoId) {
  return {
    demoId,

    fullName: validatedData.fullName,
    email: validatedData.email,
    whatsapp: validatedData.whatsapp,

    englishLevel: validatedData.englishLevel,
    classTiming: validatedData.classTiming,
    learningGoal: validatedData.learningGoal,

    consent: validatedData.consent,
    consentVersion: "1.0",

    status: "pending",
    adminNotes: "",

    scheduledAt: null,
    meetingProvider: null,
    meetingUrl: null,
    assignedTeacherId: null,

    contactedAt: null,
    completedAt: null,
    cancelledAt: null,

    convertedAt: null,
    applicationId: null,

    source: "website_english_demo",

    environment: ENVIRONMENT,
    testOnly: false,
    schemaVersion: SCHEMA_VERSION,

    createdBy: ACADEMY_BACKEND_UID,
    updatedBy: ACADEMY_BACKEND_UID,
  };
}

// ==========================================
// SAVE DEMO REQUEST
// ==========================================

async function saveDemoRequest(env, validatedData) {
  assertMutationEnabled(env, "demo");

  const demoId = crypto.randomUUID();

  const document = buildDemoDocument(validatedData, demoId);

  await createFirestoreDocument(env, COLLECTIONS.DEMOS, demoId, document, [
    "createdAt",
    "updatedAt",
    "consentAt",
  ]);

  return {
    demoId,
    status: "pending",
  };
}

// ==========================================
// DEMO REQUEST HANDLER
// ==========================================

async function handleDemoRequest(request, env, origin) {
  // 1. Verify origin and production safety switches.async function handleDemoRequest(request, env, origin) {
  // 1. Verify origin and production safety switches.

  assertAllowedOrigin(origin);
  assertMutationEnabled(env, "demo");
  assertProductionTestAccess(request, env);

  // 2. Verify required service configuration.

  assertSecurityConfigured(env);
  assertFirebaseConfigured(env);

  // Keep all remaining existing code unchanged.
  // 3. Apply request rate limiting.

  await enforceRateLimit(request, env);

  // 4. Read and validate the request body.

  const data = await readJSON(request);

  const validatedData = validateDemoRequest(data);

  // 5. Verify the Turnstile security token.

  await verifyTurnstile(data.turnstileToken, request, env, origin, TURNSTILE_ACTIONS.DEMO);

  // 6. Create the Firestore production document.

  const result = await saveDemoRequest(env, validatedData);

  // 7. Return the confirmed demo request reference.

  return json(
    {
      success: true,

      message: "Your demo request has been submitted successfully.",

      data: {
        demoId: result.demoId,
        status: result.status,
      },
    },
    201,
    origin,
  );
}

// ==========================================
// HEALTH CHECK (configuration only)
// ==========================================
function handleHealth(env, origin) {
  const configured = environmentConfigured(env);
  return json(
    {
      success: true,
      data: {
        service: "DeafJobs English Academy API",
        version: VERSION,
        environment: ENVIRONMENT,
        status: "online",
        environmentConfigured: configured,
        demosEnabled:
          configured &&
          demosEnabled(env) &&
          env.PRODUCTION_WRITES_ENABLED === "true" &&
          securityConfigured(env) &&
          firebaseConfigured(env),
        admissionsEnabled: false,
        verificationEnabled: false,
        testWritesEnabled: false,
        productionWritesEnabled: configured && env.PRODUCTION_WRITES_ENABLED === "true",
        rateLimiterConfigured: rateLimiterConfigured(env),
        turnstileConfigured: turnstileConfigured(env),
        firebaseConfigured: firebaseConfigured(env),
        databaseConnectivityVerified: false,
        emailEnabled: false,
      },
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
    const url = new URL(request.url);
    const path = url.pathname;

    const origin = request.headers.get("Origin") || "";

    try {
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        throw new ApiError("Origin not allowed.", 403, "ORIGIN_NOT_ALLOWED");
      }

      if (request.method === "OPTIONS") {
        return handlePreflight(request, origin, path);
      }

      const expectedMethod = Object.hasOwn(ROUTES, path) ? ROUTES[path] : null;

      if (!expectedMethod) {
        throw new ApiError("Endpoint not found.", 404, "NOT_FOUND");
      }

      if (request.method !== expectedMethod) {
        throw new ApiError("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
      }

      if (path === "/" || path === "/health") {
        return handleHealth(env, origin);
      }

      if (path === "/api/academy/demos") {
        return await handleDemoRequest(request, env, origin);
      }
      throw new ApiError("Endpoint not found.", 404, "NOT_FOUND");
    } catch (error) {
      if (error instanceof ApiError) {
        return errorResponse(error, origin);
      }

      // Never log applicant information,
      // request bodies, tokens or secrets.

      console.error("ACADEMY_WORKER_ERROR", {
        errorType:
          error instanceof TypeError
            ? "TypeError"
            : error instanceof Error
              ? "Error"
              : "UnknownError",
      });

      return errorResponse(
        new ApiError("Academy service temporarily unavailable.", 503, "SERVICE_UNAVAILABLE"),
        origin,
      );
    }
  },
};
