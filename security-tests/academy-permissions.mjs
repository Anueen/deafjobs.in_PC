// DEAFJOBS.IN
// English Academy Firestore Security Tests
// Version: 1.1.0
// EMULATOR ONLY

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

import { initializeTestEnvironment, assertSucceeds } from "@firebase/rules-unit-testing";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

// ==========================================
// 1. CONFIGURATION
// ==========================================

const CONFIG = {
  projectId: "demo-deafjobs-academy",
  host: "127.0.0.1",
  port: 8080,
};

const BACKEND_UID = "jx97pEgvk1NFhMKJaQjwR4Wl32E2";

const BACKEND_EMAIL = "academy-dev@deafjobs.in";

const DEV = "englishDemoRequests_test";
const PROD = "englishDemoRequests";
const PROD_UID = "i7deet6B1xaoS1nhrCCaBmuiKbJ3";
const PROD_EMAIL = "academy-prod@deafjobs.in";
const PROD_CREATED_ID = randomUUID();

const ADMIN_UID = "academy-test-admin";

const EXISTING_ID = randomUUID();
const CREATED_ID = randomUUID();

const LOCKED_COLLECTIONS = [
  "englishAdmissions_test",
  "englishAdmissions",
  "englishAdmissionIndex_test",
  "englishAdmissionIndex",
  "englishStudents_test",
  "englishStudents",
  "englishBatches_test",
  "englishBatches",
];

const PRIVATE_COLLECTIONS = [
  "candidates",
  "candidates_test",
  "candidate_documents_test",
  "candidate_index_test",
  "contact_messages",
  "contact_messages_test",
  "media",
];

// ==========================================
// 2. EMULATOR PROTECTION
// ==========================================

if (
  process.env.FIRESTORE_EMULATOR_HOST !== `${CONFIG.host}:${CONFIG.port}` ||
  !CONFIG.projectId.startsWith("demo-")
) {
  throw new Error("SAFETY STOP: Local Firestore emulator required.");
}

const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

let testEnv;

const results = [];

const originalTimestamp = Timestamp.fromMillis(Date.now() - 60000);

// ==========================================
// 3. FICTIONAL DEMO DATA
// ==========================================

function demoData(demoId, timestamp = serverTimestamp()) {
  return {
    demoId,

    fullName: "Fictional Academy Student",
    email: "student@example.com",
    whatsapp: "+919000000000",

    englishLevel: "Complete Beginner",
    classTiming: "Evening",
    learningGoal: "Improve basic English grammar.",

    consent: true,
    consentVersion: "1.0",
    consentAt: timestamp,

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

    environment: "development",
    testOnly: true,
    schemaVersion: 1,

    createdAt: timestamp,
    updatedAt: timestamp,

    createdBy: BACKEND_UID,
    updatedBy: BACKEND_UID,
  };
}

// ==========================================
// 4. AUTHENTICATION CONTEXTS
// ==========================================

function authenticated(uid, email, provider = "password") {
  return testEnv
    .authenticatedContext(uid, {
      email,
      firebase: {
        sign_in_provider: provider,
      },
    })
    .firestore();
}

function backendDatabase() {
  return authenticated(BACKEND_UID, BACKEND_EMAIL);
}

function prodData(id, timestamp = serverTimestamp()) {
  return {
    ...demoData(id, timestamp),
    environment: "production",
    testOnly: false,
    createdBy: PROD_UID,
    updatedBy: PROD_UID,
  };
}

function identities() {
  return [
    {
      name: "Anonymous",
      db: testEnv.unauthenticatedContext().firestore(),
    },

    {
      name: "Normal user",
      db: authenticated("academy-normal-user", "normal@example.com"),
    },

    {
      name: "Active administrator",
      db: authenticated(ADMIN_UID, "admin@example.com"),
    },

    {
      name: "Inactive administrator",
      db: authenticated("academy-inactive-admin", "inactive@example.com"),
    },

    {
      name: "Contact development backend",
      db: authenticated("ePGaYzl1hTNrcxtbNthjY4JXyl2", "contact-backend-dev@deafjobs.in"),
    },

    {
      name: "Contact production backend",
      db: authenticated("A89KwDYV3fU8JqI4CsCtpx3I1qW2", "contact-backend-prod@deafjobs.in"),
    },

    {
      name: "Academy backend",
      db: backendDatabase(),
    },
  ];
}

// ==========================================
// 5. SEED EMULATOR DATA
// ==========================================

async function seed() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "admins", ADMIN_UID), {
      active: true,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", "academy-inactive-admin"), {
      active: false,
      role: "superadmin",
    });

    await setDoc(doc(db, DEV, EXISTING_ID), demoData(EXISTING_ID, originalTimestamp));

    await setDoc(doc(db, PROD, EXISTING_ID), prodData(EXISTING_ID, originalTimestamp));

    for (const name of LOCKED_COLLECTIONS) {
      await setDoc(doc(db, name, EXISTING_ID), { fixture: true });
    }

    for (const name of PRIVATE_COLLECTIONS) {
      await setDoc(doc(db, name, EXISTING_ID), { fixture: true });
    }
  });
}

// ==========================================
// 6. PERMISSION ASSERTION
// ==========================================

async function check(label, action, allowed = false) {
  let passed = false;

  try {
    if (allowed) {
      await assertSucceeds(action());
      passed = true;
    } else {
      await action();
    }
  } catch (error) {
    passed = !allowed && error?.code === "permission-denied";

    if (!passed) {
      console.error(error?.code || error?.message);
    }
  }

  results.push({
    Test: label,
    Expected: allowed ? "ALLOW" : "DENY",
    Passed: passed,
  });

  console.log(`${passed ? "PASS" : "FAIL"}: ${label}`);
}

// ==========================================
// 7. BASIC DEMO PERMISSIONS
// ==========================================

async function testBasicPermissions() {
  for (const identity of identities()) {
    const db = identity.db;

    const existing = doc(db, DEV, EXISTING_ID);

    const isBackend = identity.name === "Academy backend";

    const freshId = isBackend ? CREATED_ID : randomUUID();

    const prefix = identity.name;

    await check(`${prefix} | GET blocked`, () => getDoc(existing));

    await check(`${prefix} | LIST blocked`, () => getDocs(collection(db, DEV)));

    await check(
      `${prefix} | CREATE`,
      () => setDoc(doc(db, DEV, freshId), demoData(freshId)),
      isBackend,
    );

    await check(`${prefix} | UPDATE blocked`, () =>
      updateDoc(existing, {
        status: "contacted",
        updatedAt: serverTimestamp(),
      }),
    );

    await check(`${prefix} | OVERWRITE blocked`, () => setDoc(existing, demoData(EXISTING_ID)));

    await check(`${prefix} | DELETE blocked`, () => deleteDoc(existing));
  }
}

// ==========================================
// 8. INVALID DOCUMENT VALIDATION
// ==========================================

async function testInvalidDocuments(production = false) {
  const db = production ? authenticated(PROD_UID, PROD_EMAIL) : backendDatabase();
  const target = production ? PROD : DEV;
  const data = production ? prodData : demoData;

  const invalid = [
    ["Invalid schema", { schemaVersion: 2 }],

    ["Wrong environment", { environment: production ? "development" : "production" }],

    ["Wrong test-only flag", { testOnly: production }],

    ["Short name", { fullName: "A" }],

    ["Long name", { fullName: "A".repeat(101) }],

    ["Blank name", { fullName: "   " }],

    ["Invalid email", { email: "invalid" }],

    ["Long email", { email: "a".repeat(151) }],

    ["Invalid WhatsApp", { whatsapp: "123" }],

    ["Invalid country code", { whatsapp: "+12025550100" }],

    ["Invalid English level", { englishLevel: "Unknown" }],

    ["Invalid timing", { classTiming: "Unknown" }],

    ["Long learning goal", { learningGoal: "A".repeat(501) }],

    ["Missing consent", { consent: false }],

    ["Wrong consent version", { consentVersion: "0.0" }],

    ["Forged consent timestamp", { consentAt: originalTimestamp }],

    ["Invalid initial status", { status: "completed" }],

    ["Unauthorized admin notes", { adminNotes: "Unauthorized" }],

    ["Unauthorized schedule", { scheduledAt: originalTimestamp }],

    ["Unauthorized meeting provider", { meetingProvider: "Zoom" }],

    ["Unauthorized meeting URL", { meetingUrl: "https://example.com" }],

    ["Unauthorized teacher", { assignedTeacherId: "teacher-1" }],

    ["Forged contactedAt", { contactedAt: originalTimestamp }],

    ["Forged completedAt", { completedAt: originalTimestamp }],

    ["Forged cancelledAt", { cancelledAt: originalTimestamp }],

    ["Forged convertedAt", { convertedAt: originalTimestamp }],

    ["Unauthorized application", { applicationId: randomUUID() }],

    ["Invalid source", { source: "admin" }],

    ["Forged createdAt", { createdAt: originalTimestamp }],

    ["Forged updatedAt", { updatedAt: originalTimestamp }],

    ["Forged creator", { createdBy: ADMIN_UID }],

    ["Forged updater", { updatedBy: ADMIN_UID }],

    ["Unexpected field", { superadmin: true }],

    ["Mismatched document identity", { demoId: randomUUID() }],
  ];

  for (const [label, changes] of invalid) {
    const id = randomUUID();

    await check(`${target} | ${label}`, () =>
      setDoc(doc(db, target, id), {
        ...data(id),
        ...changes,
      }),
    );
  }

  const missingId = randomUUID();
  const missing = data(missingId);

  delete missing.email;

  await check("Missing required schema field", () => setDoc(doc(db, target, missingId), missing));

  await check("Invalid document ID", () =>
    setDoc(doc(db, target, "invalid-id"), data("invalid-id")),
  );
}

// ==========================================
// 9. IDENTITY SECURITY
// ==========================================

async function testIdentitySecurity() {
  const invalidIdentities = [
    ["Wrong UID", authenticated("wrong-uid", BACKEND_EMAIL)],

    ["Wrong email", authenticated(BACKEND_UID, "wrong@example.com")],

    ["Wrong authentication provider", authenticated(BACKEND_UID, BACKEND_EMAIL, "google.com")],
  ];

  for (const [label, db] of invalidIdentities) {
    const id = randomUUID();

    await check(label, () => setDoc(doc(db, DEV, id), demoData(id)));
  }

  // Verify that the backend cannot gain
  // administrator privileges.

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "admins", BACKEND_UID), {
      active: true,
      role: "superadmin",
    });
  });

  try {
    const db = backendDatabase();
    const id = randomUUID();

    await check("Backend with admin record blocked", () => setDoc(doc(db, DEV, id), demoData(id)));

    await check("Backend admin escalation blocked", () =>
      getDoc(doc(db, "candidates", EXISTING_ID)),
    );

    await check("Backend contact inbox access blocked", () =>
      getDocs(collection(db, "contact_messages")),
    );
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), "admins", BACKEND_UID));
    });
  }
}

// ==========================================
// 10. LOCKED COLLECTION ISOLATION
// ==========================================

async function testLockedCollections() {
  const contexts = [
    {
      name: "Academy backend",
      db: backendDatabase(),
    },

    {
      name: "Administrator",
      db: authenticated(ADMIN_UID, "admin@example.com"),
    },

    {
      name: "Anonymous",
      db: testEnv.unauthenticatedContext().firestore(),
    },
  ];

  for (const identity of contexts) {
    const db = identity.db;

    for (const name of LOCKED_COLLECTIONS) {
      const prefix = `${identity.name} | ${name}`;

      const existing = doc(db, name, EXISTING_ID);

      const id = randomUUID();

      await check(`${prefix} | GET`, () => getDoc(existing));

      await check(`${prefix} | LIST`, () => getDocs(collection(db, name)));

      await check(`${prefix} | CREATE`, () => setDoc(doc(db, name, id), demoData(id)));

      await check(`${prefix} | UPDATE`, () =>
        updateDoc(existing, {
          fixture: false,
        }),
      );

      await check(`${prefix} | DELETE`, () => deleteDoc(existing));
    }
  }
}

// ==========================================
// 11. PRIVATE COLLECTION ISOLATION
// ==========================================

async function testPrivateCollections() {
  const db = backendDatabase();

  for (const name of PRIVATE_COLLECTIONS) {
    await check(`Private collection blocked: ${name}`, () => getDoc(doc(db, name, EXISTING_ID)));
  }
}

// ==========================================
// 12. DATA INTEGRITY
// ==========================================

function verifyFields(actual, expected) {
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());

  for (const [key, value] of Object.entries(expected)) {
    if (value instanceof Timestamp) {
      assert.ok(
        actual[key] instanceof Timestamp && actual[key].isEqual(value),
        `Timestamp mismatch: ${key}`,
      );
    } else {
      assert.deepEqual(actual[key], value, `Field mismatch: ${key}`);
    }
  }
}

async function testProductionPermissions() {
  const prodDb = authenticated(PROD_UID, PROD_EMAIL);
  for (const identity of [...identities(), { name: "Production backend", db: prodDb }]) {
    const { name, db } = identity;
    const admin = name === "Active administrator";
    const backend = name === "Production backend";
    const existing = doc(db, PROD, EXISTING_ID);
    const id = backend ? PROD_CREATED_ID : randomUUID();
    await check(`${name} | PROD GET`, () => getDoc(existing), admin);
    await check(`${name} | PROD LIST`, () => getDocs(collection(db, PROD)), admin);
    await check(`${name} | PROD CREATE`, () => setDoc(doc(db, PROD, id), prodData(id)), backend);
    await check(`${name} | PROD UPDATE`, () => updateDoc(existing, { status: "contacted" }));
    await check(`${name} | PROD OVERWRITE`, () => setDoc(existing, prodData(EXISTING_ID)));
    await check(`${name} | PROD DELETE`, () => deleteDoc(existing));
  }
  for (const [label, db] of [
    ["Wrong UID", authenticated("wrong-uid", PROD_EMAIL)],
    ["Wrong email", authenticated(PROD_UID, "wrong@example.com")],
    ["Wrong provider", authenticated(PROD_UID, PROD_EMAIL, "google.com")],
  ]) {
    const id = randomUUID();
    await check(`PROD | ${label}`, () => setDoc(doc(db, PROD, id), prodData(id)));
  }
  const crossId = randomUUID();
  await check("PROD backend cannot create DEV", () =>
    setDoc(doc(prodDb, DEV, crossId), {
      ...demoData(crossId),
      createdBy: PROD_UID,
      updatedBy: PROD_UID,
    }),
  );
  await check("PROD backend cannot read DEV", () => getDoc(doc(prodDb, DEV, EXISTING_ID)));
  await check("PROD backend cannot list DEV", () => getDocs(collection(prodDb, DEV)));
  for (const name of [...LOCKED_COLLECTIONS, ...PRIVATE_COLLECTIONS]) {
    const existing = doc(prodDb, name, EXISTING_ID);
    const id = randomUUID();
    await check(`PROD backend | ${name} GET`, () => getDoc(existing));
    await check(`PROD backend | ${name} LIST`, () => getDocs(collection(prodDb, name)));
    await check(`PROD backend | ${name} CREATE`, () => setDoc(doc(prodDb, name, id), prodData(id)));
    await check(`PROD backend | ${name} UPDATE`, () => updateDoc(existing, { fixture: false }));
    await check(`PROD backend | ${name} DELETE`, () => deleteDoc(existing));
  }
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "admins", PROD_UID), {
      active: true,
      role: "superadmin",
    });
  });
  try {
    const id = randomUUID();
    await check("PROD backend with admin record cannot create", () =>
      setDoc(doc(prodDb, PROD, id), prodData(id)),
    );
    await check("PROD backend with admin record cannot read demos", () =>
      getDoc(doc(prodDb, PROD, EXISTING_ID)),
    );
    await check("PROD backend admin escalation blocked", () =>
      getDoc(doc(prodDb, "candidates", EXISTING_ID)),
    );
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) =>
      deleteDoc(doc(context.firestore(), "admins", PROD_UID)),
    );
  }
}

async function verifyIntegrity() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    const original = await getDoc(doc(db, DEV, EXISTING_ID));

    assert.ok(original.exists());

    verifyFields(original.data(), demoData(EXISTING_ID, originalTimestamp));

    const created = await getDoc(doc(db, DEV, CREATED_ID));

    assert.ok(created.exists(), "Authorized demo request missing");

    const data = created.data();

    assert.ok(data.createdAt instanceof Timestamp);

    assert.ok(data.createdAt.toMillis() >= originalTimestamp.toMillis());

    verifyFields(data, demoData(CREATED_ID, data.createdAt));

    const prodOriginal = await getDoc(doc(db, PROD, EXISTING_ID));
    verifyFields(prodOriginal.data(), prodData(EXISTING_ID, originalTimestamp));
    const prodCreated = await getDoc(doc(db, PROD, PROD_CREATED_ID));
    assert.ok(prodCreated.exists());
    const prod = prodCreated.data();
    assert.ok(prod.createdAt instanceof Timestamp);
    assert.ok(prod.createdAt.toMillis() >= originalTimestamp.toMillis());
    verifyFields(prod, prodData(PROD_CREATED_ID, prod.createdAt));
    assert.equal((await getDocs(collection(db, PROD))).size, 2);
    const all = await getDocs(collection(db, DEV));

    assert.equal(all.size, 2, "Unexpected demo documents");

    for (const name of LOCKED_COLLECTIONS) {
      const snapshot = await getDocs(collection(db, name));

      assert.equal(snapshot.size, 1);

      assert.equal(snapshot.docs[0].id, EXISTING_ID);

      assert.deepEqual(snapshot.docs[0].data(), { fixture: true });
    }

    console.log("PASS: Original document integrity");

    console.log("PASS: Authorized demo document integrity");

    console.log("PASS: Server timestamp integrity");

    console.log("PASS: Locked collection integrity");
  });

  return true;
}

// ==========================================
// 13. MAIN TEST RUNNER
// ==========================================

async function main() {
  try {
    testEnv = await initializeTestEnvironment({
      projectId: CONFIG.projectId,

      firestore: {
        host: CONFIG.host,
        port: CONFIG.port,
        rules,
      },
    });

    await testEnv.clearFirestore();

    await seed();

    await testBasicPermissions();

    await testInvalidDocuments();

    await testIdentitySecurity();

    await testLockedCollections();

    await testPrivateCollections();
    await testProductionPermissions();
    await testInvalidDocuments(true);

    const integrityPassed = await verifyIntegrity();

    const passed = results.filter((result) => result.Passed).length;

    const failed = results.length - passed;

    const expectedTests = 379;

    const summary = {
      projectId: CONFIG.projectId,
      environment: "emulator",
      expectedTests,
      total: results.length,
      passed,
      failed,
      dataIntegrityPassed: integrityPassed,
      productionAccess: false,

      allPassed: results.length === expectedTests && failed === 0 && integrityPassed,
    };

    if (failed > 0) {
      console.table(results.filter((result) => !result.Passed));
    }

    console.log("\nFINAL ACADEMY SUMMARY");

    console.log(JSON.stringify(summary, null, 2));

    if (!summary.allPassed) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("ACADEMY SECURITY TEST FAILED:", error);

    process.exitCode = 1;
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }
}

await main();
