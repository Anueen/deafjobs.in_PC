import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// ==========================================
// ACADEMY VERIFICATION SECURITY TESTS
// ==========================================

const BASE_URL = "http://127.0.0.1:8795";
const API_URL = `${BASE_URL}/api/academy/verify-demo`;
const ORIGIN = "http://localhost:5000";

let passed = 0;
let failed = 0;

// ==========================================
// SAFETY CHECK
// ==========================================

const healthResponse = await fetch(`${BASE_URL}/health`);
const health = await healthResponse.json();

assert.equal(health.success, true);
assert.equal(health.data.environment, "development");
assert.equal(health.data.verificationEnabled, true);
assert.equal(health.data.admissionsSwitchEnabled, false);
assert.equal(health.data.demosSwitchEnabled, false);
assert.equal(health.data.testWritesSwitchEnabled, false);
assert.equal(health.data.productionWritesEnabled, false);
assert.equal(health.data.emailEnabled, false);

console.log("\nAcademy safety checks passed.");
console.log("Database writes remain disabled.\n");

// ==========================================
// TEST PAYLOAD
// ==========================================

const validPayload = {
  fullName: "Academy Test Student",
  email: "student@example.com",
  whatsapp: "9000000000",
  englishLevel: "Complete Beginner",
  classTiming: "Evening",
  learningGoal: "Improve English grammar",
  consent: true,
  turnstileToken: "invalid-test-token",
  website: "",
};

// ==========================================
// TEST HELPERS
// ==========================================

async function request(
  payload,
  { origin = ORIGIN, method = "POST", contentType = "application/json", rawBody } = {},
) {
  const headers = {
    "Content-Type": contentType,
  };

  if (origin !== null) {
    headers.Origin = origin;
  }

  const response = await fetch(API_URL, {
    method,
    headers,
    ...(method !== "GET"
      ? {
          body: rawBody ?? JSON.stringify(payload),
        }
      : {}),
  });

  const result = await response.json();

  return {
    status: response.status,
    result,
  };
}

async function test(name, callback) {
  try {
    await callback();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(`      ${error.message}`);
  }
}

function assertRejected(response, expectedStatus) {
  assert.equal(response.status, expectedStatus);
  assert.equal(response.result.success, false);
  assert.ok(response.result.error?.code);
}

// ==========================================
// ORIGIN AND METHOD TESTS
// ==========================================

await test("Unauthorized origin rejected", async () => {
  assertRejected(
    await request(validPayload, {
      origin: "https://unauthorized.example",
    }),
    403,
  );
});

await test("Missing origin rejected", async () => {
  assertRejected(
    await request(validPayload, {
      origin: null,
    }),
    403,
  );
});

await test("Production origin rejected", async () => {
  assertRejected(
    await request(validPayload, {
      origin: "https://deafjobs.in",
    }),
    403,
  );
});

await test("GET method rejected", async () => {
  assertRejected(
    await request(validPayload, {
      method: "GET",
    }),
    405,
  );
});

// ==========================================
// VALIDATION TESTS
// ==========================================

const validationTests = [
  ["Empty full name", { fullName: "" }],
  ["Short full name", { fullName: "A" }],
  ["Invalid WhatsApp number", { whatsapp: "12345" }],
  ["Invalid email address", { email: "invalid-email" }],
  ["Invalid English level", { englishLevel: "Unknown" }],
  ["Invalid class timing", { classTiming: "Midnight" }],
  ["Missing consent", { consent: undefined }],
  ["False consent", { consent: false }],
  ["Oversized learning goal", { learningGoal: "A".repeat(501) }],
  ["Unexpected field", { isAdmin: true }],
  ["Missing Turnstile token", { turnstileToken: undefined }],
  ["Oversized Turnstile token", { turnstileToken: "A".repeat(2049) }],
];

// Rate limiting runs before validation.
// Wait between groups to avoid false failures.

for (let i = 0; i < validationTests.length; i += 4) {
  console.log("\nWaiting for rate-limit window to reset...");
  await delay(65000);

  const group = validationTests.slice(i, i + 4);

  for (const [name, changes] of group) {
    await test(name, async () => {
      assertRejected(
        await request({
          ...validPayload,
          ...changes,
        }),
        400,
      );
    });
  }
}

// ==========================================
// INVALID TOKEN VERIFICATION
// ==========================================

console.log("\nWaiting for rate-limit window to reset...");
await delay(65000);

await test("Invalid Turnstile token rejected", async () => {
  const response = await request(validPayload);

  assertRejected(response, 403);

  assert.equal(response.result.error.code, "TURNSTILE_FAILED");
});

// ==========================================
// RATE LIMIT ENFORCEMENT
// ==========================================

console.log("\nWaiting for rate-limit window to reset...");
await delay(65000);

await test("Excessive requests rejected", async () => {
  const statuses = [];

  for (let i = 0; i < 6; i++) {
    const response = await request({
      ...validPayload,
      fullName: "",
    });

    statuses.push(response.status);
  }

  console.log("      HTTP statuses:", statuses);

  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});

// ==========================================
// FINAL SAFETY CHECK
// ==========================================

await test("Database write switches remain disabled", async () => {
  const response = await fetch(`${BASE_URL}/health`);
  const result = await response.json();

  assert.equal(result.data.testWritesSwitchEnabled, false);
  assert.equal(result.data.productionWritesEnabled, false);
  assert.equal(result.data.admissionsSwitchEnabled, false);
  assert.equal(result.data.demosSwitchEnabled, false);
  assert.equal(result.data.emailEnabled, false);
});

// ==========================================
// FINAL REPORT
// ==========================================

console.log("\n==========================================");
console.log("ACADEMY VERIFICATION SECURITY REPORT");
console.log("==========================================");

console.log(
  JSON.stringify(
    {
      total: passed + failed,
      passed,
      failed,
      environment: "development",
      databaseWritesRequested: false,
      productionAccessRequested: false,
    },
    null,
    2,
  ),
);

process.exitCode = failed > 0 ? 1 : 0;
