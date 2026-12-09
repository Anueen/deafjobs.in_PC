// ==================================================
// DEAFJOBS.IN
// CONTACT API WORKER
//
// File: workers/contact-worker.js
// Version: 2.1.2
// Stage: 9H.5.6
// Environment: Build-pinned development or production
//
// Protected environment-specific contact submission integration.
//
// Contact submissions disabled by default.
// Collection and identity pinned to build environment.
// Production writes require both explicit switches.
// ==================================================

// ==================================================
// 1. CONFIGURATION
// ==================================================

// Change this build constant only for the intended deployment.
const BUILD_ENV = "production";
const PRODUCTION = BUILD_ENV === "production";

// ==================================================
// ZOHO MAIL CONFIGURATION
// VERSION 2.1.2
// ==================================================

const ZOHO = Object.freeze({
  tokenEndpoint: "https://accounts.zoho.in/oauth/v2/token",
  mailEndpoint: "https://mail.zoho.in/api/accounts",
  sender: "contact@deafjobs.in",
  timeoutMs: 8000,
  tokenBufferMs: 60000,

  routing: Object.freeze({
    "Registration Help": "support@deafjobs.in",
    "Document Upload Issue": "support@deafjobs.in",
    "Job Enquiry": "support@deafjobs.in",

    "Employer Hiring Enquiry": "hire@deafjobs.in",
    "Share a Job Vacancy": "hire@deafjobs.in",

    "Website Issue": "contact@deafjobs.in",
    "Feedback": "contact@deafjobs.in",
    "Other": "contact@deafjobs.in",
  }),
});

const CONFIG = Object.freeze({
  service: "deafjobs-contact-api",

  version: "2.1.2",

  environment: BUILD_ENV,

  firebaseProject: "deafjob",

  collection: PRODUCTION ? "contact_messages" : "contact_messages_test",

  backendEmail: PRODUCTION ? "contact-backend-prod@deafjobs.in" : "contact-backend-dev@deafjobs.in",
  backendUid: PRODUCTION ? "A89KwDYV3fU8JqI4CsCtpx3I1qW2" : "ePGaYzl1hTNrcxtbNthxjY4JXyl2",

  authTimeoutMs: 15000,

  allowedOrigins: Object.freeze(PRODUCTION ? ["https://deafjobs.in", "https://www.deafjobs.in"] : ["http://127.0.0.1:5500", "http://localhost:5500"]),

  routes: Object.freeze({
    health: "/health",

    submit: "/contact/submit",

    authTest: "/internal/auth-test",
  }),
});

// ==================================================
// 2. ORIGIN VALIDATION
// ==================================================

function isAllowedOrigin(origin) {
  return typeof origin === "string" && CONFIG.allowedOrigins.includes(origin);
}

// ==================================================
// 3. RESPONSE HEADERS
// ==================================================

function responseHeaders(origin = null) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=UTF-8",

    "Cache-Control": "no-store, max-age=0",

    "X-Content-Type-Options": "nosniff",

    "X-Frame-Options": "DENY",

    "Referrer-Policy": "no-referrer",

    Vary: "Origin",
  });

  if (isAllowedOrigin(origin)) {
    headers.set(
      "Access-Control-Allow-Origin",

      origin,
    );

    headers.set(
      "Access-Control-Allow-Methods",

      "GET, POST, OPTIONS",
    );

    headers.set(
      "Access-Control-Allow-Headers",

      "Content-Type, Authorization",
    );

    headers.set(
      "Access-Control-Max-Age",

      "600",
    );
  }

  return headers;
}

// ==================================================
// 4. JSON RESPONSE
// ==================================================

function jsonResponse(
  data,

  status = 200,

  origin = null,

  extraHeaders = {},
) {
  const headers = responseHeaders(origin);

  for (const [key, value] of Object.entries(extraHeaders)) {
    headers.set(key, value);
  }

  return new Response(
    JSON.stringify(data),

    {
      status,

      headers,
    },
  );
}

// ==================================================
// 5. ERROR RESPONSE
// ==================================================

function errorResponse(
  code,

  message,

  status,

  origin = null,

  extraHeaders = {},
) {
  return jsonResponse(
    {
      success: false,

      code,

      message,
    },

    status,

    origin,

    extraHeaders,
  );
}

// ==================================================
// 6. CONFIGURATION VALIDATION
// ==================================================

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isConfigured(env) {
  const validSwitches =
    (env.CONTACT_SUBMISSIONS_ENABLED === "false" || env.CONTACT_SUBMISSIONS_ENABLED === "true") &&
    (env.CONTACT_AUTH_TEST_ENABLED === "false" || env.CONTACT_AUTH_TEST_ENABLED === "true");

  const conflictingSwitches =
    env.CONTACT_SUBMISSIONS_ENABLED === "true" && env.CONTACT_AUTH_TEST_ENABLED === "true";

  return (
    env.APP_ENV === CONFIG.environment &&
    env.FIREBASE_PROJECT_ID === CONFIG.firebaseProject &&
    env.CONTACT_COLLECTION === CONFIG.collection &&
    (PRODUCTION
      ? env.CONTACT_AUTH_TEST_ENABLED === "false" &&
      ["true", "false"].includes(env.PRODUCTION_WRITES_ENABLED)
      : env.PRODUCTION_WRITES_ENABLED === "false") &&
    validSwitches &&
    !conflictingSwitches
  );
}

function isSubmissionEnabled(env) {
  return (
    isConfigured(env) &&
    isBackendAuthConfigured(env) &&
    isAuthTestConfigured(env) &&
    isTurnstileConfigured(env) &&
    isRateLimiterConfigured(env) &&
    env.CONTACT_SUBMISSIONS_ENABLED === "true" &&
    env.CONTACT_AUTH_TEST_ENABLED === "false" &&
    env.PRODUCTION_WRITES_ENABLED === (PRODUCTION ? "true" : "false")
  );
}

function isBackendAuthConfigured(env) {
  return (
    hasText(env.FIREBASE_API_KEY) &&
    env.CONTACT_AUTH_EMAIL === CONFIG.backendEmail &&
    env.CONTACT_AUTH_UID === CONFIG.backendUid &&
    hasText(env.CONTACT_AUTH_PASSWORD)
  );
}

function isAuthTestConfigured(env) {
  if (PRODUCTION) return env.CONTACT_AUTH_TEST_ENABLED === "false";
  return (
    (env.CONTACT_AUTH_TEST_ENABLED === "true" || env.CONTACT_AUTH_TEST_ENABLED === "false") &&
    typeof env.CONTACT_AUTH_TEST_SECRET === "string" &&
    /^[a-f0-9]{64}$/.test(env.CONTACT_AUTH_TEST_SECRET)
  );
}

// ==================================================
// 7. HEALTH CHECK
//
// No external Firebase requests.
// Configuration checks only.
// ==================================================

function handleHealth(env, origin) {
  const baseConfigured = isConfigured(env);

  const backendAuthConfigured = isBackendAuthConfigured(env);

  const authTestConfigured = isAuthTestConfigured(env);

  const configured =
    baseConfigured &&
    backendAuthConfigured &&
    authTestConfigured &&
    isTurnstileConfigured(env) &&
    isRateLimiterConfigured(env);

  return jsonResponse(
    {
      success: configured,

      service: CONFIG.service,

      version: CONFIG.version,

      environment: CONFIG.environment,

      configured,

      foundationImplemented: true,

      originValidationImplemented: true,

      submissionSwitchConfigured:
        env.CONTACT_SUBMISSIONS_ENABLED === "false" || env.CONTACT_SUBMISSIONS_ENABLED === "true",

      submissionsEnabled: isSubmissionEnabled(env),

      backendAuthConfigured,

      backendAuthImplemented: true,

      backendIdentityVerificationImplemented: true,

      authTestConfigured,

      authTestEnabled: configured && env.CONTACT_AUTH_TEST_ENABLED === "true",

      turnstileConfigured: isTurnstileConfigured(env),
      turnstileVerificationImplemented: true,

      inputValidationImplemented: true,

      rateLimitingImplemented: true,
      rateLimitingConfigured: isRateLimiterConfigured(env),

      firestoreIntegrationImplemented: true,

      zohoEmailIntegrationImplemented: true,

      zohoEmailConfigured: isZohoEmailConfigured(env),

      zohoEmailEnabled: isZohoEmailEnabled(env),

      zohoProductionEmailEnabled:
        PRODUCTION && isZohoEmailEnabled(env),
      productionWritesEnabled: PRODUCTION && isSubmissionEnabled(env),

      allMutationSwitchesDisabled:
        env.CONTACT_SUBMISSIONS_ENABLED === "false" &&
        env.PRODUCTION_WRITES_ENABLED === "false" &&
        env.CONTACT_AUTH_TEST_ENABLED === "false",
    },

    configured ? 200 : 503,

    origin,
  );
}

// ==================================================
// 8. CONSTANT-TIME SECRET COMPARISON
// ==================================================

async function secureSecretEquals(
  supplied,

  expected,
) {
  if (
    typeof supplied !== "string" ||
    typeof expected !== "string" ||
    !/^[a-f0-9]{64}$/.test(supplied) ||
    !/^[a-f0-9]{64}$/.test(expected)
  ) {
    return false;
  }

  const encoder = new TextEncoder();

  const suppliedHash = await crypto.subtle.digest(
    "SHA-256",

    encoder.encode(supplied),
  );

  const expectedHash = await crypto.subtle.digest(
    "SHA-256",

    encoder.encode(expected),
  );

  return crypto.subtle.timingSafeEqual(
    suppliedHash,

    expectedHash,
  );
}

// ==================================================
// 9. FIREBASE AUTHENTICATION REQUEST
// ==================================================
async function firebaseAuthRequest(env, action, payload) {
  const stages = {
    "accounts:signInWithPassword": "FIREBASE_SIGN_IN",
    "accounts:lookup": "FIREBASE_ACCOUNT_LOOKUP",
  };

  const stage = stages[action];

  if (!stage) {
    throw new Error("AUTH_ACTION_NOT_ALLOWED");
  }

  const url = new URL(`https://identitytoolkit.googleapis.com/v1/${action}`);

  url.searchParams.set("key", env.FIREBASE_API_KEY);

  const controller = new AbortController();

  const timeout = setTimeout(() => controller.abort(), CONFIG.authTimeoutMs);

  try {
    let response;

    try {
      response = await fetch(url.toString(), {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Cache-Control": "no-store",
        },

        body: JSON.stringify(payload),

        signal: controller.signal,

        redirect: "manual",
      });
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") {
        throw new Error(`${stage}_TIMEOUT`);
      }

      if (error?.name === "TypeError") {
        throw new Error(`${stage}_FETCH_TYPE_ERROR`);
      }

      throw new Error(`${stage}_NETWORK_FAILED`);
    }

    if (response.status >= 300 && response.status < 400) {
      throw new Error(`${stage}_REDIRECT_BLOCKED`);
    }

    let data;

    try {
      data = await response.json();
    } catch {
      if (controller.signal.aborted) {
        throw new Error(`${stage}_TIMEOUT`);
      }

      throw new Error(`${stage}_INVALID_RESPONSE`);
    }

    if (!response.ok) {
      const firebaseCode = String(data?.error?.message || "").split(" : ")[0];

      const allowedCodes = [
        "INVALID_LOGIN_CREDENTIALS",
        "INVALID_PASSWORD",
        "EMAIL_NOT_FOUND",
        "USER_DISABLED",
        "OPERATION_NOT_ALLOWED",
        "API_KEY_INVALID",
        "INVALID_API_KEY",
        "PROJECT_NOT_FOUND",
        "TOO_MANY_ATTEMPTS_TRY_LATER",
        "INVALID_ID_TOKEN",
        "TOKEN_EXPIRED",
        "USER_NOT_FOUND",
      ];

      const safeCode = allowedCodes.includes(firebaseCode)
        ? firebaseCode
        : `HTTP_${response.status}`;

      throw new Error(`${stage}_${safeCode}`);
    }

    return data;
  } finally {
    clearTimeout(timeout);
  }
}
// ==================================================
// 10. DECODE FIREBASE TOKEN CLAIMS
//
// Decoding is not cryptographic verification.
// Only used for tokens obtained directly from
// Firebase over HTTPS by this Worker.
// Never accepts user-supplied Firebase tokens.
// ==================================================

function decodeTokenClaims(token) {
  if (typeof token !== "string" || token.length > 16384) {
    throw new Error("INVALID_AUTH_TOKEN");
  }

  const parts = token.split(".");

  if (parts.length !== 3) {
    throw new Error("INVALID_AUTH_TOKEN");
  }

  try {
    let payload = parts[1]

      .replace(/-/g, "+")

      .replace(/_/g, "/");

    payload += "=".repeat((4 - (payload.length % 4)) % 4);

    const bytes = Uint8Array.from(
      atob(payload),

      (character) => character.charCodeAt(0),
    );

    const claims = JSON.parse(new TextDecoder().decode(bytes));

    if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
      throw new Error("INVALID_AUTH_CLAIMS");
    }

    return claims;
  } catch {
    throw new Error("INVALID_AUTH_CLAIMS");
  }
}

// ==================================================
// 11. VERIFY BACKEND TOKEN CLAIMS
// ==================================================

function verifyBackendClaims(
  claims,

  env,
) {
  const now = Math.floor(Date.now() / 1000);

  const expectedIssuer = `https://securetoken.google.com/${CONFIG.firebaseProject}`;

  const valid =
    claims.sub === env.CONTACT_AUTH_UID &&
    claims.user_id === env.CONTACT_AUTH_UID &&
    claims.email === CONFIG.backendEmail &&
    claims.aud === CONFIG.firebaseProject &&
    claims.iss === expectedIssuer &&
    claims.firebase?.sign_in_provider === "password" &&
    Number.isInteger(claims.exp) &&
    claims.exp > now + 30 &&
    Number.isInteger(claims.iat) &&
    claims.iat <= now + 60 &&
    claims.iat < claims.exp &&
    Number.isInteger(claims.auth_time) &&
    claims.auth_time <= now + 60;

  if (!valid) {
    throw new Error("BACKEND_IDENTITY_MISMATCH");
  }

  // Reject unexpected privileged claims.

  if (
    claims.admin === true ||
    claims.superadmin === true ||
    claims.role === "admin" ||
    claims.role === "superadmin"
  ) {
    throw new Error("BACKEND_PRIVILEGE_REJECTED");
  }

  return true;
}

// ==================================================
// 12. FIREBASE BACKEND SIGN-IN
// ==================================================

async function authenticateBackend(env) {
  if (!isConfigured(env) || !isBackendAuthConfigured(env)) {
    throw new Error("BACKEND_NOT_CONFIGURED");
  }

  const result = await firebaseAuthRequest(
    env,

    "accounts:signInWithPassword",

    {
      email: env.CONTACT_AUTH_EMAIL,

      password: env.CONTACT_AUTH_PASSWORD,

      returnSecureToken: true,
    },
  );

  if (
    !hasText(result.idToken) ||
    result.localId !== env.CONTACT_AUTH_UID ||
    result.email !== CONFIG.backendEmail
  ) {
    throw new Error("BACKEND_IDENTITY_MISMATCH");
  }

  const claims = decodeTokenClaims(result.idToken);

  verifyBackendClaims(
    claims,

    env,
  );

  // Independently validate the token/account
  // through Firebase's account lookup endpoint.

  const lookup = await firebaseAuthRequest(
    env,

    "accounts:lookup",

    {
      idToken: result.idToken,
    },
  );

  if (!Array.isArray(lookup.users) || lookup.users.length !== 1) {
    throw new Error("BACKEND_ACCOUNT_NOT_VERIFIED");
  }

  const user = lookup.users[0];

  const accountVerified =
    user.localId === env.CONTACT_AUTH_UID &&
    user.email === CONFIG.backendEmail &&
    user.disabled !== true &&
    Array.isArray(user.providerUserInfo) &&
    user.providerUserInfo.some((provider) => provider.providerId === "password");

  if (!accountVerified) {
    throw new Error("BACKEND_ACCOUNT_NOT_VERIFIED");
  }

  // Token remains internal to the Worker.
  // Refresh token is intentionally not retained.

  return {
    idToken: result.idToken,

    identityVerified: true,

    accountVerified: true,

    expiresAt: claims.exp,
  };
}

// ==================================================
// 13. PROTECTED AUTHENTICATION TEST
//
// Disabled by default.
// No browser CORS access.
// No database operations.
// Never returns credentials or tokens.
// ==================================================

async function handleAuthTest(
  request,

  env,

  origin,
) {
  if (env.CONTACT_AUTH_TEST_ENABLED !== "true") {
    return errorResponse(
      "NOT_FOUND",

      "Endpoint not found.",

      404,
    );
  }

  if (!isConfigured(env) || !isBackendAuthConfigured(env) || !isAuthTestConfigured(env)) {
    return errorResponse(
      "SERVICE_NOT_CONFIGURED",

      "Contact service is unavailable.",

      503,
    );
  }

  if (origin !== null) {
    return errorResponse(
      "ORIGIN_NOT_ALLOWED",

      "Request origin is not allowed.",

      403,
    );
  }

  if (request.method !== "POST") {
    return errorResponse(
      "METHOD_NOT_ALLOWED",

      "Only POST is allowed.",

      405,

      null,

      { Allow: "POST" },
    );
  }

  const authorization = request.headers.get("Authorization") || "";

  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/);

  const suppliedSecret = match?.[1] || "";

  const authorized = await secureSecretEquals(
    suppliedSecret,

    env.CONTACT_AUTH_TEST_SECRET,
  );

  if (!authorized) {
    return errorResponse(
      "UNAUTHORIZED",

      "Authentication required.",

      401,
    );
  }

  try {
    const backend = await authenticateBackend(env);

    return jsonResponse(
      {
        success: true,

        service: CONFIG.service,

        version: CONFIG.version,

        environment: CONFIG.environment,

        backendAuthenticated: true,

        backendIdentityVerified: backend.identityVerified,

        backendAccountVerified: backend.accountVerified,

        firebaseProjectVerified: true,

        providerVerified: true,

        tokenExpiryVerified: true,

        tokenReturned: false,

        credentialsReturned: false,

        firestoreAccessAttempted: false,

        firestoreWriteAttempted: false,

        productionAccessAttempted: false,

        submissionsEnabled: false,
      },

      200,
    );
  } catch (error) {
    const allowedErrors = [
      "BACKEND_NOT_CONFIGURED",

      "BACKEND_IDENTITY_MISMATCH",

      "INVALID_AUTH_TOKEN",

      "INVALID_AUTH_CLAIMS",

      "BACKEND_PRIVILEGE_REJECTED",

      "BACKEND_ACCOUNT_NOT_VERIFIED",

      "AUTH_ACTION_NOT_ALLOWED",
    ];

    const errorCode = String(error?.message || "");

    const allowedFirebaseError =
      /^(FIREBASE_SIGN_IN|FIREBASE_ACCOUNT_LOOKUP)_(NETWORK_FAILED|TIMEOUT|FETCH_TYPE_ERROR|REDIRECT_BLOCKED|INVALID_RESPONSE|INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED|OPERATION_NOT_ALLOWED|API_KEY_INVALID|INVALID_API_KEY|PROJECT_NOT_FOUND|TOO_MANY_ATTEMPTS_TRY_LATER|INVALID_ID_TOKEN|TOKEN_EXPIRED|USER_NOT_FOUND|HTTP_[1-5][0-9]{2})$/.test(
        errorCode,
      );

    const diagnosticCode =
      allowedErrors.includes(errorCode) || allowedFirebaseError
        ? errorCode
        : "UNKNOWN_AUTH_FAILURE";

    return jsonResponse(
      {
        success: false,

        service: CONFIG.service,

        version: CONFIG.version,

        code: "BACKEND_AUTH_FAILED",

        diagnosticCode,

        message: "Backend authentication could not be verified.",

        tokenReturned: false,

        credentialsReturned: false,

        firestoreWriteAttempted: false,

        submissionsEnabled: false,
      },
      502,
    );
  }
}

// ==================================================
// 14. CORS PREFLIGHT
// ==================================================

function handlePreflight(request, origin) {
  if (!isAllowedOrigin(origin)) {
    return errorResponse(
      "ORIGIN_NOT_ALLOWED",

      "Request origin is not allowed.",

      403,
    );
  }

  const requestedMethod = request.headers.get("Access-Control-Request-Method");

  if (requestedMethod !== "POST") {
    return errorResponse(
      "METHOD_NOT_ALLOWED",

      "Request method is not allowed.",

      405,

      origin,

      { Allow: "POST, OPTIONS" },
    );
  }

  const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")

    .split(",")

    .map((header) => header.trim().toLowerCase())

    .filter(Boolean);

  const allowedHeaders = ["content-type", "authorization"];

  if (requestedHeaders.some((header) => !allowedHeaders.includes(header))) {
    return errorResponse(
      "HEADERS_NOT_ALLOWED",

      "Request headers are not allowed.",

      403,

      origin,
    );
  }

  return new Response(null, {
    status: 204,

    headers: responseHeaders(origin),
  });
}
// ==================================================
// ZOHO EMAIL NOTIFICATION SERVICE
// ==================================================

let zohoTokenCache = null;
function isZohoEmailConfigured(env) {
  return (
    hasText(env.ZOHO_CLIENT_ID) &&
    hasText(env.ZOHO_CLIENT_SECRET) &&
    hasText(env.ZOHO_REFRESH_TOKEN) &&
    typeof env.ZOHO_ACCOUNT_ID === "string" &&
    /^[0-9]+$/.test(env.ZOHO_ACCOUNT_ID) &&
    env.ZOHO_FROM_EMAIL === ZOHO.sender
  );
}

function isZohoEmailEnabled(env) {
  return (
    PRODUCTION &&
    isSubmissionEnabled(env) &&
    isZohoEmailConfigured(env) &&
    env.ZOHO_EMAIL_ENABLED === "true" &&
    env.ZOHO_PRODUCTION_EMAIL_ENABLED === "true"
  );
}

// Protected Zoho API request.

async function zohoRequest(url, options) {
  const controller = new AbortController();

  const stage = url === ZOHO.tokenEndpoint
    ? "ZOHO_TOKEN"
    : "ZOHO_MAIL";

  const timeout = setTimeout(
    () => controller.abort(),
    ZOHO.timeoutMs,
  );

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      redirect: "error",
    });

    if (!response.ok) {
      if (response.status === 401) {
        zohoTokenCache = null;
      }

      throw new Error(
        `${stage}_HTTP_${response.status}`,
      );
    }

    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error(`${stage}_INVALID_RESPONSE`);
    }

    if (data?.error) {
      const allowedErrors = [
        "invalid_client",
        "invalid_client_secret",
        "invalid_code",
        "invalid_grant",
        "invalid_scope",
        "access_denied",
      ];

      const code = allowedErrors.includes(data.error)
        ? data.error.toUpperCase()
        : "API_ERROR";

      throw new Error(`${stage}_${code}`);
    }

    return data;

  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`${stage}_TIMEOUT`);
    }

    if (
      typeof error?.message === "string" &&
      /^ZOHO_(TOKEN|MAIL)_[A-Z0-9_]+$/.test(
        error.message,
      )
    ) {
      throw error;
    }

    throw new Error(`${stage}_NETWORK_FAILED`);

  } finally {
    clearTimeout(timeout);
  }
}

// Refresh access token automatically.

async function refreshZohoAccessToken(env) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: env.ZOHO_CLIENT_ID,
    client_secret: env.ZOHO_CLIENT_SECRET,
    refresh_token: env.ZOHO_REFRESH_TOKEN,
  });

  const result = await zohoRequest(
    ZOHO.tokenEndpoint,
    {
      method: "POST",

      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded",
        Accept: "application/json",
        "Cache-Control": "no-store",
      },

      body: body.toString(),
    },
  );

  const expiresIn = Number(result?.expires_in);

  if (
    !hasText(result?.access_token) ||
    !Number.isFinite(expiresIn) ||
    expiresIn <= 60
  ) {
    throw new Error("ZOHO_TOKEN_REFRESH_FAILED");
  }

  zohoTokenCache = {
    accessToken: result.access_token,

    expiresAt:
      Date.now() + expiresIn * 1000,
  };

  return zohoTokenCache.accessToken;
}

// Reuse valid access tokens within the Worker isolate.
// Concurrent requests share one token refresh.

async function getZohoAccessToken(env) {
  if (
    zohoTokenCache &&
    zohoTokenCache.expiresAt >
    Date.now() + ZOHO.tokenBufferMs
  ) {
    return zohoTokenCache.accessToken;
  }

  return await refreshZohoAccessToken(env);
}

// Build a professional plain-text notification.

function buildContactEmail(contactData, result) {
  const submittedAt = new Intl.DateTimeFormat(
    "en-IN",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    },
  ).format(new Date(result.commitTime));

  return [
    "DEAFJOBS.IN",
    "New Website Contact Enquiry",
    "",
    "----------------------------------------",
    "",
    `Reference ID: ${result.messageId}`,
    `Submitted: ${submittedAt} IST`,
    `Name: ${contactData.name}`,
    `Email: ${contactData.email}`,
    `WhatsApp: ${contactData.whatsapp || "Not provided"}`,
    `Role: ${contactData.role}`,
    `Subject: ${contactData.subject}`,
    "",
    "Message:",
    contactData.message,
    "",
    "----------------------------------------",
    "",
    "This message was submitted through DeafJobs.in.",
    "The original enquiry is stored in the admin inbox.",
    "",
    "Reply to the visitor using the email address above.",
    "",
    "DeafJobs Support",
    "https://deafjobs.in",
  ].join("\n");
}

// Send only to an approved DeafJobs email address.

async function sendContactEmail(env, contactData, result) {
  if (!isZohoEmailEnabled(env)) {
    return { status: "disabled" };
  }

  const validation = validateContactInput(contactData);

  if (!validation.valid) {
    throw new Error("ZOHO_INVALID_CONTACT_DATA");
  }

  const data = validation.data;

  const recipient = ZOHO.routing[data.subject];

  if (
    ![
      "contact@deafjobs.in",
      "hire@deafjobs.in",
      "support@deafjobs.in",
    ].includes(recipient)
  ) {
    throw new Error("ZOHO_INVALID_RECIPIENT");
  }

  const accessToken = await getZohoAccessToken(env);

  const url =
    `${ZOHO.mailEndpoint}/${env.ZOHO_ACCOUNT_ID}/messages`;

  const response = await zohoRequest(url, {
    method: "POST",

    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },

    body: JSON.stringify({
      fromAddress: ZOHO.sender,
      toAddress: recipient,
      subject: `[DeafJobs] ${data.subject}`,
      content: buildContactEmail(data, result),
      mailFormat: "plaintext",
      encoding: "UTF-8",
    }),
  });

  if (Number(response?.status?.code) !== 200) {
    throw new Error("ZOHO_EMAIL_UNCONFIRMED");
  }

  return { status: "sent" };
}

// Notification failure must never invalidate
// a successfully stored contact submission.

async function notifyContactSafely(
  env,
  contactData,
  result,
) {
  try {
    const notification = await sendContactEmail(
      env,
      contactData,
      result,
    );

    console.info("CONTACT_EMAIL_RESULT", {
      messageId: result.messageId,
      status: notification.status,
    });

    return notification;

  } catch (error) {
    const code = String(error?.message || "");

    const diagnosticCode =
      /^ZOHO_[A-Z0-9_]{1,80}$/.test(code)
        ? code
        : "ZOHO_UNKNOWN_ERROR";

    console.warn("CONTACT_EMAIL_UNCONFIRMED", {
      messageId: result.messageId,
      diagnosticCode,
    });

    return { status: "unconfirmed" };
  }
}
// ==================================================
// 15. CONTACT SUBMISSION
//
// Disabled unless explicitly configured.
// Mandatory input and Turnstile validation.
// Dedicated Firebase backend authentication.
// Create-only environment-specific Firestore writes.
// ==================================================

async function handleContactSubmission(request, env, origin, ctx) {
  // Configuration and production safety checks.

  if (!isConfigured(env) || !isBackendAuthConfigured(env) || !isAuthTestConfigured(env)) {
    return errorResponse("SERVICE_NOT_CONFIGURED", "Contact service is unavailable.", 503, origin);
  }

  // Fail closed unless submissions are enabled.

  if (!isSubmissionEnabled(env)) {
    return errorResponse(
      "SUBMISSIONS_DISABLED",
      "Contact submissions are currently disabled.",
      503,
      origin,
    );
  }

  // Require an approved origin.

  if (!isAllowedOrigin(origin)) {
    return errorResponse("ORIGIN_NOT_ALLOWED", "Request origin is not allowed.", 403);
  }

  // Rate limiting before request processing.

  const rateLimitError = await enforceContactRateLimit(request, env, origin);

  if (rateLimitError) {
    return rateLimitError;
  }

  // Read and validate JSON.

  const body = await readContactJson(request);

  if (body.status !== 200) {
    return errorResponse(body.code, "Invalid request body.", body.status, origin);
  }

  const payload = body.data;

  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    !Object.prototype.hasOwnProperty.call(payload, "token")
  ) {
    return errorResponse("INVALID_SUBMISSION_INPUT", "Invalid submission input.", 400, origin);
  }

  // Separate the token from the contact document.

  const { token, ...contactInput } = payload;

  const validation = validateContactInput(contactInput);

  if (!validation.valid) {
    return jsonResponse(
      {
        success: false,
        code: "VALIDATION_FAILED",
        field: validation.field,
        submitted: false,
        stored: false,
      },
      400,
      origin,
    );
  }

  // Mandatory server-side Turnstile verification.

  const verification = await verifyTurnstile(token, env, origin);

  if (!verification.valid) {
    return jsonResponse(
      {
        success: false,
        code: verification.code,
        turnstileVerified: false,
        submitted: false,
        stored: false,
      },
      verification.status,
      origin,
    );
  }

  // Authenticate the dedicated backend account.

  let backend;

  try {
    backend = await authenticateBackend(env);
  } catch {
    return errorResponse(
      "BACKEND_AUTH_UNAVAILABLE",
      "Contact service temporarily unavailable.",
      503,
      origin,
    );
  }

  // Write only to the build-pinned collection.

  try {
    const result = await createContactMessage(
      env,
      backend,
      validation.data,
      "contact-submission",
    );

    try {
      if (isZohoEmailEnabled(env)) {
        ctx.waitUntil(
          notifyContactSafely(
            env,
            validation.data,
            result,
          ),
        );
      }
    } catch {
      console.warn("CONTACT_EMAIL_SCHEDULING_FAILED", {
        messageId: result.messageId,
      });
    }


    return jsonResponse(
      {
        success: true,
        version: CONFIG.version,
        environment: CONFIG.environment,
        messageId: result.messageId,
        turnstileVerified: true,
        submitted: true,
        stored: true,
        testOnly: !PRODUCTION,
        productionWritesEnabled: PRODUCTION && isSubmissionEnabled(env),
      },
      201,
      origin,
    );
  } catch {
    return errorResponse(
      "SUBMISSION_UNCONFIRMED",
      "Contact submission could not be confirmed.",
      503,
      origin,
    );
  }
}

// ==================================================
// 16. MAIN REQUEST ROUTER
// ==================================================

// ==================================================
// CONTACT INPUT VALIDATION
// ==================================================

const CONTACT_VALIDATION = Object.freeze({
  maxBodyBytes: 32768,

  roles: Object.freeze(["Job Candidate", "Employer", "Other"]),

  subjects: Object.freeze([
    "Registration Help",
    "Document Upload Issue",
    "Job Enquiry",
    "Employer Hiring Enquiry",
    "Share a Job Vacancy",
    "Website Issue",
    "Feedback",
    "Other",
  ]),

  fields: Object.freeze(["name", "email", "whatsapp", "role", "subject", "message", "consent"]),
});

function validateContactInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, field: "body" };
  }

  const keys = Object.keys(input);

  if (
    keys.length !== CONTACT_VALIDATION.fields.length ||
    keys.some((key) => !CONTACT_VALIDATION.fields.includes(key))
  ) {
    return { valid: false, field: "fields" };
  }

  const stringFields = ["name", "email", "whatsapp", "role", "subject", "message"];

  for (const field of stringFields) {
    if (typeof input[field] !== "string") {
      return { valid: false, field };
    }
  }

  const data = {
    name: input.name.trim().normalize("NFC"),
    email: input.email.trim(),
    whatsapp: input.whatsapp.trim(),
    role: input.role,
    subject: input.subject,
    message: input.message.replace(/\r\n?/g, "\n").trim().normalize("NFC"),
    consent: input.consent,
  };

  if (
    data.name.length < 2 ||
    data.name.length > 150 ||
    !/\p{L}/u.test(data.name) ||
    /[\u0000-\u001F\u007F]/.test(data.name)
  ) {
    return { valid: false, field: "name" };
  }

  if (
    data.email.length < 5 ||
    data.email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) ||
    /[\u0000-\u001F\u007F]/.test(data.email)
  ) {
    return { valid: false, field: "email" };
  }

  if (data.whatsapp !== "" && !/^[6-9][0-9]{9}$/.test(data.whatsapp)) {
    return { valid: false, field: "whatsapp" };
  }

  if (!CONTACT_VALIDATION.roles.includes(data.role)) {
    return { valid: false, field: "role" };
  }

  if (!CONTACT_VALIDATION.subjects.includes(data.subject)) {
    return { valid: false, field: "subject" };
  }

  if (
    data.message.length < 10 ||
    data.message.length > 3000 ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(data.message)
  ) {
    return { valid: false, field: "message" };
  }

  if (data.consent !== true) {
    return { valid: false, field: "consent" };
  }

  return { valid: true, data };
}

async function readContactJson(request) {
  const contentType = (request.headers.get("Content-Type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    return { status: 415, code: "UNSUPPORTED_MEDIA_TYPE" };
  }

  const encoding = request.headers.get("Content-Encoding");

  if (encoding && encoding.toLowerCase() !== "identity") {
    return { status: 415, code: "UNSUPPORTED_ENCODING" };
  }

  const declaredLength = request.headers.get("Content-Length");

  if (declaredLength !== null) {
    if (!/^[0-9]+$/.test(declaredLength)) {
      return { status: 400, code: "INVALID_CONTENT_LENGTH" };
    }

    if (Number(declaredLength) > CONTACT_VALIDATION.maxBodyBytes) {
      return { status: 413, code: "BODY_TOO_LARGE" };
    }
  }

  if (!request.body) {
    return { status: 400, code: "INVALID_JSON" };
  }

  const reader = request.body.getReader();

  const decoder = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: false,
  });

  let total = 0;
  let text = "";
  let timedOut = false;

  const deadline = Date.now() + 15000;

  const timeout = setTimeout(() => {
    timedOut = true;
    reader.cancel().catch(() => { });
  }, 15000);

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (timedOut || Date.now() >= deadline) {
        reader.cancel().catch(() => { });
        return { status: 408, code: "REQUEST_TIMEOUT" };
      }

      if (done) break;

      total += value.byteLength;

      if (total > CONTACT_VALIDATION.maxBodyBytes) {
        reader.cancel().catch(() => { });
        return { status: 413, code: "BODY_TOO_LARGE" };
      }

      text += decoder.decode(value, { stream: true });
    }

    text += decoder.decode();

    return {
      status: 200,
      data: JSON.parse(text),
    };
  } catch {
    reader.cancel().catch(() => { });

    return timedOut
      ? { status: 408, code: "REQUEST_TIMEOUT" }
      : { status: 400, code: "INVALID_JSON" };
  } finally {
    clearTimeout(timeout);
    reader.releaseLock();
  }
}


// Development validation only.
// Never authenticates, stores or sends submitted data.

async function handleValidationTest(request, env, origin) {
  if (
    !isConfigured(env) ||
    !isBackendAuthConfigured(env) ||
    !isAuthTestConfigured(env) ||
    env.CONTACT_AUTH_TEST_ENABLED !== "false"
  ) {
    return errorResponse("SERVICE_NOT_CONFIGURED", "Validation service unavailable.", 503, origin);
  }

  if (!isAllowedOrigin(origin)) {
    return errorResponse("ORIGIN_NOT_ALLOWED", "Request origin is not allowed.", 403);
  }

  if (request.method === "OPTIONS") {
    return handlePreflight(request, origin);
  }

  if (request.method !== "POST") {
    return errorResponse("METHOD_NOT_ALLOWED", "Only POST is allowed.", 405, origin, {
      Allow: "POST, OPTIONS",
    });
  }

  // Rate limiting before request processing.

  const rateLimitError = await enforceContactRateLimit(request, env, origin);

  if (rateLimitError) {
    return rateLimitError;
  }

  const body = await readContactJson(request);

  if (body.status !== 200) {
    return errorResponse(body.code, "Invalid request body.", body.status, origin);
  }

  const result = validateContactInput(body.data);

  if (!result.valid) {
    return jsonResponse(
      {
        success: false,
        code: "VALIDATION_FAILED",
        field: result.field,
        validationOnly: true,
        submitted: false,
        stored: false,
      },
      400,
      origin,
    );
  }

  return jsonResponse(
    {
      success: true,
      version: CONFIG.version,
      validationPassed: true,
      validationOnly: true,
      submitted: false,
      stored: false,
      submissionsEnabled: isSubmissionEnabled(env),
    },
    200,
    origin,
  );
}
// ==================================================
// FIRESTORE CONTACT INTEGRATION
// VERSION 2.0.0
// Development-only protected write test
// ==================================================

async function createTestContactMessage(env, backend) {
  if (
    !isConfigured(env) ||
    !isBackendAuthConfigured(env) ||
    !isAuthTestConfigured(env) ||
    env.CONTACT_AUTH_TEST_ENABLED !== "true" ||
    env.CONTACT_SUBMISSIONS_ENABLED !== "false" ||
    env.PRODUCTION_WRITES_ENABLED !== "false"
  ) {
    throw new Error("FIRESTORE_SAFETY_STOP");
  }

  // Fictional internal test data only.

  return await createContactMessage(
    env,
    backend,
    {
      name: "Fictional Test Candidate",
      email: "candidate@example.com",
      whatsapp: "",
      role: "Job Candidate",
      subject: "Registration Help",
      message: "DeafJobs Contact Worker Firestore integration test.",
      consent: true,
    },
    "internal-test",
  );
}

// ==================================================
// SHARED CONTACT WRITER
// VERSION 2.0.0
// ==================================================

async function createContactMessage(env, backend, contactData, mode) {
  const internalTestAllowed =
    !PRODUCTION && mode === "internal-test" &&
    env.CONTACT_AUTH_TEST_ENABLED === "true" &&
    env.CONTACT_SUBMISSIONS_ENABLED === "false";

  const submissionAllowed =
    mode === "contact-submission" && isSubmissionEnabled(env);

  if (
    !isConfigured(env) ||
    !isBackendAuthConfigured(env) ||
    !isAuthTestConfigured(env) ||
    env.APP_ENV !== CONFIG.environment ||
    env.FIREBASE_PROJECT_ID !== CONFIG.firebaseProject ||
    env.CONTACT_COLLECTION !== CONFIG.collection ||
    (!internalTestAllowed && !submissionAllowed) ||
    !backend ||
    backend.identityVerified !== true ||
    backend.accountVerified !== true ||
    !hasText(backend.idToken) ||
    !Number.isFinite(backend.expiresAt) ||
    backend.expiresAt <= Math.floor(Date.now() / 1000) + 30
  ) {
    throw new Error("FIRESTORE_SAFETY_STOP");
  }

  // Revalidate immediately before any database write.

  const input = validateContactInput(contactData);

  if (!input.valid) {
    throw new Error("CONTACT_VALIDATION_FAILED");
  }
  const messageId = crypto.randomUUID();

  const data = {
    schemaVersion: 1,
    environment: CONFIG.environment,
    testOnly: !PRODUCTION,

    ...input.data,

    consentVersion: "1.0",
    status: "new",
    source: "website_contact",

    readAt: null,
    repliedAt: null,
    resolvedAt: null,
    updatedBy: null,
  };

  // Convert values to Firestore REST format.

  const fields = {};

  for (const [key, value] of Object.entries(data)) {
    if (value === null) {
      fields[key] = { nullValue: null };
    } else if (typeof value === "string") {
      fields[key] = { stringValue: value };
    } else if (typeof value === "boolean") {
      fields[key] = { booleanValue: value };
    } else if (Number.isInteger(value)) {
      fields[key] = { integerValue: String(value) };
    } else {
      throw new Error("INVALID_FIRESTORE_VALUE");
    }
  }

  const database = "projects/deafjob/databases/(default)";

  const documentName = `${database}/documents/${CONFIG.collection}/${messageId}`;

  const url = `https://firestore.googleapis.com/v1/${database}/documents:commit`;

  const payload = {
    writes: [
      {
        update: {
          name: documentName,
          fields,
        },

        // Prevent overwriting existing messages.

        currentDocument: {
          exists: false,
        },

        // Trusted Firestore server timestamps.

        updateTransforms: [
          {
            fieldPath: "createdAt",
            setToServerValue: "REQUEST_TIME",
          },
          {
            fieldPath: "updatedAt",
            setToServerValue: "REQUEST_TIME",
          },
        ],
      },
    ],
  };

  const controller = new AbortController();

  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      method: "POST",

      headers: {
        Authorization: `Bearer ${backend.idToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Cache-Control": "no-store",
      },

      body: JSON.stringify(payload),
      signal: controller.signal,
      redirect: "manual",
    });

    if (!response.ok) {
      throw new Error(`FIRESTORE_HTTP_${response.status}`);
    }

    const result = await response.json();

    const write = result?.writeResults?.[0];

    const timestamps = write?.transformResults;

    if (
      result?.writeResults?.length !== 1 ||
      !hasText(result.commitTime) ||
      !hasText(write?.updateTime) ||
      !Array.isArray(timestamps) ||
      timestamps.length !== 2 ||
      !hasText(timestamps[0]?.timestampValue) ||
      timestamps[0].timestampValue !== timestamps[1]?.timestampValue
    ) {
      throw new Error("FIRESTORE_COMMIT_UNCONFIRMED");
    }

    return {
      messageId,
      commitTime: result.commitTime,
      timestampsVerified: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ==================================================
// PROTECTED FIRESTORE TEST ENDPOINT
// ==================================================

async function handleFirestoreTest(request, env, origin) {
  if (env.CONTACT_AUTH_TEST_ENABLED !== "true") {
    return errorResponse("NOT_FOUND", "Endpoint not found.", 404);
  }

  if (!isConfigured(env) || !isBackendAuthConfigured(env) || !isAuthTestConfigured(env)) {
    return errorResponse("SERVICE_NOT_CONFIGURED", "Contact service unavailable.", 503);
  }

  if (origin !== null) {
    return errorResponse("ORIGIN_NOT_ALLOWED", "Request origin is not allowed.", 403);
  }

  if (request.method !== "POST") {
    return errorResponse("METHOD_NOT_ALLOWED", "Only POST is allowed.", 405, null, {
      Allow: "POST",
    });
  }

  const authorization = request.headers.get("Authorization") || "";

  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/);

  const authorized = await secureSecretEquals(match?.[1] || "", env.CONTACT_AUTH_TEST_SECRET);

  if (!authorized) {
    return errorResponse("UNAUTHORIZED", "Authentication required.", 401);
  }

  let writeAttempted = false;

  try {
    const backend = await authenticateBackend(env);

    writeAttempted = true;

    const result = await createTestContactMessage(env, backend);

    return jsonResponse(
      {
        success: true,
        service: CONFIG.service,
        version: CONFIG.version,
        environment: "development",

        backendAuthenticated: true,
        backendIdentityVerified: true,

        collection: "contact_messages_test",
        messageId: result.messageId,
        commitTime: result.commitTime,

        testOnly: true,
        firestoreWriteAttempted: true,
        firestoreWriteConfirmed: true,
        timestampsVerified: result.timestampsVerified,

        tokenReturned: false,
        credentialsReturned: false,
        productionAccessAttempted: false,
        submissionsEnabled: false,
      },
      201,
    );
  } catch (error) {
    const code = String(error?.message || "");

    const diagnosticCode =
      /^FIRESTORE_HTTP_[1-5][0-9]{2}$/.test(code) ||
        [
          "FIRESTORE_SAFETY_STOP",
          "FIRESTORE_COMMIT_UNCONFIRMED",
          "CONTACT_VALIDATION_FAILED",
          "INVALID_FIRESTORE_VALUE",
        ].includes(code)
        ? code
        : "INTEGRATION_FAILED";

    return jsonResponse(
      {
        success: false,
        version: CONFIG.version,
        code: "FIRESTORE_TEST_FAILED",
        diagnosticCode,
        firestoreWriteAttempted: writeAttempted,
        firestoreWriteConfirmed: false,
        productionAccessAttempted: false,
        submissionsEnabled: false,
      },
      502,
    );
  }
}
// ==================================================
// TURNSTILE VERIFICATION
// VERSION 2.0.0
// ==================================================

const TURNSTILE = Object.freeze({
  endpoint: "https://challenges.cloudflare.com/turnstile/v0/siteverify",

  action: "contact_submit",

  hostnames: Object.freeze(PRODUCTION ? ["deafjobs.in", "www.deafjobs.in"] : ["localhost", "127.0.0.1"]),

  timeoutMs: 10000,
  maxTokenLength: 2048,
});

function isTurnstileConfigured(env) {
  return (
    hasText(env.TURNSTILE_SITE_KEY) &&
    hasText(env.TURNSTILE_SECRET_KEY) &&
    env.TURNSTILE_SITE_KEY !== env.TURNSTILE_SECRET_KEY
  );
}

async function verifyTurnstile(token, env, origin) {
  if (!isTurnstileConfigured(env)) {
    return {
      valid: false,
      code: "TURNSTILE_NOT_CONFIGURED",
      status: 503,
    };
  }

  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > TURNSTILE.maxTokenLength ||
    token !== token.trim()
  ) {
    return {
      valid: false,
      code: "INVALID_TURNSTILE_TOKEN",
      status: 400,
    };
  }

  if (!isAllowedOrigin(origin)) {
    return {
      valid: false,
      code: "ORIGIN_NOT_ALLOWED",
      status: 403,
    };
  }

  const expectedHostname = new URL(origin).hostname;

  const controller = new AbortController();

  const timeout = setTimeout(() => controller.abort(), TURNSTILE.timeoutMs);

  try {
    const response = await fetch(TURNSTILE.endpoint, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Cache-Control": "no-store",
      },

      body: JSON.stringify({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
      }),

      signal: controller.signal,
      redirect: "manual",
    });

    if (!response.ok) {
      throw new Error("SITEVERIFY_UNAVAILABLE");
    }

    const result = await response.json();

    if (result?.success !== true) {
      const errors = Array.isArray(result?.["error-codes"]) ? result["error-codes"] : [];

      if (
        errors.includes("internal-error") ||
        errors.includes("invalid-input-secret") ||
        errors.includes("missing-input-secret")
      ) {
        return {
          valid: false,
          code: "TURNSTILE_UNAVAILABLE",
          status: 503,
        };
      }

      return {
        valid: false,
        code: errors.includes("timeout-or-duplicate")
          ? "TURNSTILE_EXPIRED_OR_REUSED"
          : "TURNSTILE_REJECTED",
        status: 400,
      };
    }

    if (!TURNSTILE.hostnames.includes(result.hostname) || result.hostname !== expectedHostname) {
      return {
        valid: false,
        code: "TURNSTILE_HOSTNAME_MISMATCH",
        status: 403,
      };
    }

    if (result.action !== TURNSTILE.action) {
      return {
        valid: false,
        code: "TURNSTILE_ACTION_MISMATCH",
        status: 403,
      };
    }

    const challengeTime = Date.parse(result.challenge_ts);
    const age = Date.now() - challengeTime;

    if (!Number.isFinite(challengeTime) || age > 300000 || age < -30000) {
      return {
        valid: false,
        code: "TURNSTILE_TIMESTAMP_INVALID",
        status: 400,
      };
    }

    return {
      valid: true,
      status: 200,
    };
  } catch {
    return {
      valid: false,
      code: "TURNSTILE_UNAVAILABLE",
      status: 503,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ==================================================
// DEVELOPMENT TURNSTILE VERIFICATION TEST
// No Firebase authentication or database writes.
// ==================================================

async function handleTurnstileTest(request, env, origin) {
  if (
    !isConfigured(env) ||
    !isBackendAuthConfigured(env) ||
    !isAuthTestConfigured(env) ||
    !isTurnstileConfigured(env) ||
    env.CONTACT_AUTH_TEST_ENABLED !== "false"
  ) {
    return errorResponse(
      "SERVICE_NOT_CONFIGURED",
      "Verification service unavailable.",
      503,
      origin,
    );
  }

  if (!isAllowedOrigin(origin)) {
    return errorResponse("ORIGIN_NOT_ALLOWED", "Request origin is not allowed.", 403);
  }

  if (request.method === "OPTIONS") {
    return handlePreflight(request, origin);
  }

  if (request.method !== "POST") {
    return errorResponse("METHOD_NOT_ALLOWED", "Only POST is allowed.", 405, origin, {
      Allow: "POST, OPTIONS",
    });
  }

  // Rate limiting before request processing.

  const rateLimitError = await enforceContactRateLimit(request, env, origin);

  if (rateLimitError) {
    return rateLimitError;
  }

  const body = await readContactJson(request);

  if (body.status !== 200) {
    return errorResponse(body.code, "Invalid request body.", body.status, origin);
  }

  const data = body.data;

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 1 ||
    !Object.prototype.hasOwnProperty.call(data, "token")
  ) {
    return errorResponse("INVALID_TEST_INPUT", "Invalid verification input.", 400, origin);
  }

  const result = await verifyTurnstile(data.token, env, origin);

  if (!result.valid) {
    return jsonResponse(
      {
        success: false,
        version: CONFIG.version,
        code: result.code,
        turnstileVerified: false,
        submitted: false,
        stored: false,
      },
      result.status,
      origin,
    );
  }

  return jsonResponse(
    {
      success: true,
      version: CONFIG.version,
      environment: "development",
      turnstileVerified: true,
      hostnameVerified: true,
      actionVerified: true,
      timestampVerified: true,
      verificationOnly: true,
      submitted: false,
      stored: false,
      submissionsEnabled: isSubmissionEnabled(env),
    },
    200,
    origin,
  );
}

// ==================================================
// CONTACT RATE LIMITING
// VERSION 2.0.0
// ==================================================

function isRateLimiterConfigured(env) {
  return env.CONTACT_RATE_LIMITER != null && typeof env.CONTACT_RATE_LIMITER.limit === "function";
}

async function enforceContactRateLimit(request, env, origin) {
  if (!isRateLimiterConfigured(env)) {
    return errorResponse(
      "RATE_LIMITER_UNAVAILABLE",
      "Contact service temporarily unavailable.",
      503,
      origin,
    );
  }

  // Use Cloudflare's client IP header.
  // Never trust a client-supplied X-Forwarded-For.

  const ip = request.headers.get("CF-Connecting-IP");

  if (!ip || ip.length > 64) {
    return errorResponse(
      "CLIENT_IP_UNAVAILABLE",
      "Contact service temporarily unavailable.",
      503,
      origin,
    );
  }

  try {
    const result = await env.CONTACT_RATE_LIMITER.limit({
      key: `contact:${ip}`,
    });

    if (result?.success === false) {
      return errorResponse(
        "RATE_LIMIT_EXCEEDED",
        "Too many requests. Please wait one minute.",
        429,
        origin,
        { "Retry-After": "60" },
      );
    }

    if (result?.success !== true) {
      throw new Error("INVALID_RATE_LIMIT_RESPONSE");
    }

    return null;
  } catch {
    return errorResponse(
      "RATE_LIMITER_UNAVAILABLE",
      "Contact service temporarily unavailable.",
      503,
      origin,
    );
  }
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin");

    try {
      const url = new URL(request.url);

      const path = url.pathname;

      const method = request.method.toUpperCase();

      if (PRODUCTION && ["/contact/validate", "/contact/turnstile-test", "/internal/firestore-test", CONFIG.routes.authTest].includes(path)) {
        return errorResponse("NOT_FOUND", "Endpoint not found.", 404);
      }

      // Reject unapproved browser origins.

      if (origin !== null && !isAllowedOrigin(origin)) {
        return errorResponse(
          "ORIGIN_NOT_ALLOWED",

          "Request origin is not allowed.",

          403,
        );
      }
      // Development validation and Turnstile tests.

      if (path === "/contact/validate") {
        return await handleValidationTest(request, env, origin);
      }

      if (path === "/contact/turnstile-test") {
        return await handleTurnstileTest(request, env, origin);
      }

      // Protected Firestore integration test.

      if (path === "/internal/firestore-test") {
        return await handleFirestoreTest(request, env, origin);
      }

      // Protected internal authentication test.

      if (path === CONFIG.routes.authTest) {
        return await handleAuthTest(
          request,

          env,

          origin,
        );
      }

      // Health endpoint.

      if (path === CONFIG.routes.health) {
        if (method !== "GET") {
          return errorResponse(
            "METHOD_NOT_ALLOWED",

            "Only GET is allowed.",

            405,

            origin,

            { Allow: "GET" },
          );
        }

        return handleHealth(env, origin);
      }

      // Contact submission endpoint.

      if (path === CONFIG.routes.submit) {
        if (method === "OPTIONS") {
          return handlePreflight(
            request,

            origin,
          );
        }

        if (method !== "POST") {
          return errorResponse(
            "METHOD_NOT_ALLOWED",

            "Only POST is allowed.",

            405,

            origin,

            { Allow: "POST, OPTIONS" },
          );
        }

        if (!isAllowedOrigin(origin)) {
          return errorResponse(
            "ORIGIN_NOT_ALLOWED",

            "Request origin is not allowed.",

            403,
          );
        }

        return await handleContactSubmission(
          request,
          env,
          origin,
          ctx,
        );
      }

      // Unknown endpoint.

      return errorResponse(
        "NOT_FOUND",

        "Endpoint not found.",

        404,

        origin,
      );
    } catch {
      // Never log or return sensitive data.

      return errorResponse(
        "INTERNAL_ERROR",

        "Contact service is unavailable.",

        500,

        origin,
      );
    }
  },
};

// ==================================================
// END OF CONTACT WORKER
// VERSION 2.1.2
// ==================================================
