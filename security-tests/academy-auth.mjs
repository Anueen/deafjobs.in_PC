import assert from "node:assert/strict";

const EXPECTED_UID = "jx97pEgvk1NFhMKJaQjwR4Wl32E2";

const EXPECTED_EMAIL = "academy-dev@deafjobs.in";

async function main() {
  assert.equal(process.env.FIREBASE_PROJECT_ID, "deafjob", "Invalid Firebase project");

  assert.equal(process.env.ACADEMY_BACKEND_UID, EXPECTED_UID, "Invalid backend UID");

  assert.equal(process.env.ACADEMY_BACKEND_EMAIL, EXPECTED_EMAIL, "Invalid backend email");

  assert.ok(process.env.FIREBASE_API_KEY, "Firebase API key missing");

  assert.ok(process.env.ACADEMY_BACKEND_PASSWORD, "Backend password missing");

  const url = new URL("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword");

  url.searchParams.set("key", process.env.FIREBASE_API_KEY);

  const response = await fetch(url, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      email: process.env.ACADEMY_BACKEND_EMAIL,
      password: process.env.ACADEMY_BACKEND_PASSWORD,
      returnSecureToken: true,
    }),

    redirect: "error",

    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Firebase authentication failed: HTTP ${response.status}`);
  }

  const data = await response.json();

  assert.equal(data.localId, EXPECTED_UID);
  assert.equal(data.email, EXPECTED_EMAIL);
  assert.ok(data.idToken);

  const claims = JSON.parse(Buffer.from(data.idToken.split(".")[1], "base64url").toString("utf8"));

  assert.equal(claims.aud, "deafjob");

  assert.equal(claims.iss, "https://securetoken.google.com/deafjob");

  assert.equal(claims.sub, EXPECTED_UID);

  assert.equal(claims.firebase?.sign_in_provider, "password");

  assert.ok(claims.exp > Math.floor(Date.now() / 1000), "Expired token");

  console.log("PASS: Firebase authentication");
  console.log("PASS: Backend UID");
  console.log("PASS: Backend email");
  console.log("PASS: Firebase project");
  console.log("PASS: Token issuer");
  console.log("PASS: Password sign-in provider");
  console.log("PASS: Token expiration");
  console.log("PASS: No database writes performed");

  console.log("\nACADEMY AUTHENTICATION TEST PASSED");
}

main().catch((error) => {
  console.error(
    "FAIL:",
    error instanceof assert.AssertionError
      ? "Configuration or identity assertion failed"
      : /^Firebase authentication failed: HTTP \d+$/.test(error.message)
        ? error.message
        : "Authentication test failed",
  );

  process.exitCode = 1;
});
