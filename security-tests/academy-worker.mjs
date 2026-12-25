import assert from "node:assert/strict";

const BASE_URL = "http://127.0.0.1:8795";
const ALLOWED_ORIGIN = "http://localhost:5000";
const DEMO_PATH = "/api/academy/demos";
const ADMISSION_PATH = "/api/academy/admissions";

let passed = 0;
let failed = 0;

async function test(name, callback) {
  try {
    await callback();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(error.message);
  }
}

async function request(path, options = {}) {
  return fetch(`${BASE_URL}${path}`, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
}

async function expectError(response, status, code) {
  assert.equal(response.status, status);

  const body = await response.json();

  assert.equal(body.success, false);
  assert.equal(body.error.code, code);
}

function post(path, origin = ALLOWED_ORIGIN) {
  return request(path, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
}

// ==========================================
// SAFETY PRECHECK
// ==========================================

const healthResponse = await request("/health");

assert.equal(healthResponse.status, 200);

const health = await healthResponse.json();

assert.equal(health.success, true);
assert.equal(health.data.version, "1.1.0");
assert.equal(health.data.environment, "development");
assert.equal(health.data.environmentConfigured, true);

assert.equal(health.data.productionWritesEnabled, false);
assert.equal(health.data.testWritesSwitchEnabled, false);
assert.equal(health.data.admissionsSwitchEnabled, false);
assert.equal(health.data.demosSwitchEnabled, false);

console.log("PASS: Development safety precheck");

// ==========================================
// HEALTH TESTS
// ==========================================

await test("Health endpoint", async () => {
  const response = await request("/health");
  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.success, true);
  assert.equal(body.data.status, "online");
});

await test("Root endpoint", async () => {
  const response = await request("/");
  assert.equal(response.status, 200);
});

await test("Security configuration", async () => {
  assert.equal(health.data.rateLimiterConfigured, true);
  assert.equal(health.data.turnstileConfigured, true);
  assert.equal(health.data.securityConfigured, true);
  assert.equal(health.data.firebaseConfigured, true);
});

await test("Email integration disabled", async () => {
  assert.equal(health.data.emailEnabled, false);
});

// ==========================================
// ROUTE AND METHOD SECURITY
// ==========================================

await test("Unknown route rejected", async () => {
  await expectError(await request("/api/academy/unknown"), 404, "NOT_FOUND");
});

await test("Demo GET rejected", async () => {
  await expectError(await request(DEMO_PATH), 405, "METHOD_NOT_ALLOWED");
});

await test("Admission GET rejected", async () => {
  await expectError(await request(ADMISSION_PATH), 405, "METHOD_NOT_ALLOWED");
});

await test("Demo DELETE rejected", async () => {
  await expectError(
    await request(DEMO_PATH, {
      method: "DELETE",
    }),
    405,
    "METHOD_NOT_ALLOWED",
  );
});

await test("Demo PUT rejected", async () => {
  await expectError(
    await request(DEMO_PATH, {
      method: "PUT",
    }),
    405,
    "METHOD_NOT_ALLOWED",
  );
});

// ==========================================
// ORIGIN SECURITY
// ==========================================

await test("External origin rejected", async () => {
  const response = await post(DEMO_PATH, "https://example.com");

  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);

  await expectError(response, 403, "ORIGIN_NOT_ALLOWED");
});

await test("Production origin rejected", async () => {
  await expectError(await post(DEMO_PATH, "https://deafjobs.in"), 403, "ORIGIN_NOT_ALLOWED");
});

await test("Missing origin rejected", async () => {
  await expectError(
    await request(DEMO_PATH, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: "{}",
    }),
    403,
    "ORIGIN_NOT_ALLOWED",
  );
});

await test("Null origin rejected", async () => {
  await expectError(await post(DEMO_PATH, "null"), 403, "ORIGIN_NOT_ALLOWED");
});

await test("Incorrect localhost port rejected", async () => {
  await expectError(await post(DEMO_PATH, "http://localhost:9999"), 403, "ORIGIN_NOT_ALLOWED");
});

// ==========================================
// CORS PREFLIGHT
// ==========================================

function preflight(origin = ALLOWED_ORIGIN, method = "POST", headers = "content-type") {
  return request(DEMO_PATH, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": method,
      "Access-Control-Request-Headers": headers,
    },
  });
}

await test("Valid CORS preflight", async () => {
  const response = await preflight();

  assert.equal(response.status, 204);

  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ALLOWED_ORIGIN);

  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");

  assert.equal(response.headers.get("Access-Control-Allow-Headers"), "Content-Type");
});

await test("Unauthorized CORS origin", async () => {
  await expectError(await preflight("https://example.com"), 403, "ORIGIN_NOT_ALLOWED");
});

await test("Unauthorized CORS method", async () => {
  await expectError(await preflight(ALLOWED_ORIGIN, "DELETE"), 405, "METHOD_NOT_ALLOWED");
});

await test("Unauthorized CORS headers", async () => {
  await expectError(
    await preflight(ALLOWED_ORIGIN, "POST", "content-type, authorization"),
    403,
    "HEADERS_NOT_ALLOWED",
  );
});

// ==========================================
// WRITE PROTECTION
// ==========================================

await test("Demo writes disabled", async () => {
  await expectError(await post(DEMO_PATH), 503, "TEST_WRITES_DISABLED");
});

await test("Admission writes disabled", async () => {
  await expectError(await post(ADMISSION_PATH), 503, "TEST_WRITES_DISABLED");
});

// ==========================================
// RESPONSE SECURITY HEADERS
// ==========================================

await test("Response security headers", async () => {
  const response = await request("/health");

  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");

  assert.equal(response.headers.get("X-Frame-Options"), "DENY");

  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");

  assert.equal(response.headers.get("Cache-Control"), "no-store, max-age=0");

  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow, noarchive");

  assert.equal(
    response.headers.get("Content-Security-Policy"),
    "default-src 'none'; frame-ancestors 'none'",
  );
});

// ==========================================
// FINAL SUMMARY
// ==========================================

const expectedTests = 21;
const total = passed + failed;

const allPassed = failed === 0 && passed === expectedTests && total === expectedTests;

console.log("\nFINAL ACADEMY WORKER SUMMARY");

console.log(
  JSON.stringify(
    {
      environment: "development",
      version: health.data.version,
      expectedTests,
      total,
      passed,
      failed,
      safetyPrecheckPassed: true,
      writeProtectionEnabled: true,
      allPassed,
    },
    null,
    2,
  ),
);

if (!allPassed) {
  process.exitCode = 1;
}
