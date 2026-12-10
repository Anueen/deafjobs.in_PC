/**
 * DeafJobs.in
 * Candidate Security Tests
 * Version 1.2.0
 *
 * FIRESTORE EMULATOR ONLY
 */

import fs from "node:fs";
import { randomUUID } from "node:crypto";

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";

import {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

// ==========================================
// EMULATOR SAFETY
// ==========================================

const PROJECT_ID = "demo-deafjob";
const emulator = process.env.FIRESTORE_EMULATOR_HOST;

if (!emulator || !/^127\.0\.0\.1:\d+$/.test(emulator)) {
  throw new Error("STOP: Local Firestore Emulator required.");
}

const port = Number(emulator.split(":")[1]);

const rules = fs.readFileSync("firestore.rules", "utf8");

const env = await initializeTestEnvironment({
  projectId: PROJECT_ID,

  firestore: {
    host: "127.0.0.1",
    port,
    rules,
  },
});

// ==========================================
// TEST IDENTITIES
// ==========================================

const ADMIN_UID = "candidate-test-admin";
const USER_UID = "candidate-test-user";
const INACTIVE_UID = "candidate-inactive-admin";
const WRONG_ROLE_UID = "candidate-wrong-role";

const RESTRICTED_UIDS = [
  "ePGaYzl1hTNrcxtbNthjY4JXyl2",
  "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
  "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
  "4KuGpJ0NJic82a3pwxQJkzbM9al2",
];

const anonymous = env.unauthenticatedContext().firestore();

const admin = env.authenticatedContext(ADMIN_UID).firestore();

const user = env.authenticatedContext(USER_UID).firestore();

const inactive = env.authenticatedContext(INACTIVE_UID).firestore();

const wrongRole = env.authenticatedContext(WRONG_ROLE_UID).firestore();

// ==========================================
// TEST RUNNER
// ==========================================

let passed = 0;
let failed = 0;

async function test(name, operation, allowed) {
  try {
    if (allowed) {
      await assertSucceeds(operation());
    } else {
      await assertFails(operation());
    }

    passed++;

    console.log(`PASS | ${name}`);
  } catch (error) {
    failed++;

    console.error(`FAIL | ${name}`);

    console.error(error.message);
  }
}

// ==========================================
// SYNTHETIC TEST DATA
// ==========================================

const PRODUCTION_ID = randomUUID();

const PHONE = "9000000001";

function candidateData(uid = ADMIN_UID, overrides = {}) {
  return {
    registrationId: "DJ-TEST-" + randomUUID().toUpperCase(),

    fullname: "Synthetic Test Candidate",

    whatsapp: PHONE,

    email: "candidate@example.com",

    city: "Panchkula",

    state: "Haryana",

    education: "Graduate",

    jobRole: "Back Office / Data Entry",

    experience: "Fresher",

    skills: "Computer skills",

    communication: "WhatsApp / Text",

    terms: true,

    adultConfirmed: true,

    verified: false,

    whatsappVerified: false,

    emailVerified: false,

    status: "new",

    placementStatus: "not-placed",

    adminNotes: "",

    documentStatus: "not-submitted",

    documents: [],

    privacyVersion: "2.0",

    schemaVersion: 2,

    source: "development",

    testOnly: true,

    createdBy: uid,

    createdAt: serverTimestamp(),

    updatedAt: serverTimestamp(),

    consentAt: serverTimestamp(),

    ...overrides,
  };
}

function managementUpdate(overrides = {}) {
  return {
    status: "reviewing",

    verified: false,

    placementStatus: "not-placed",

    adminNotes: "Synthetic review",

    updatedAt: serverTimestamp(),

    updatedBy: ADMIN_UID,

    ...overrides,
  };
}

let phoneCounter = 100;

function nextPhone() {
  return "9" + String(phoneCounter++).padStart(9, "0");
}

// ==========================================
// ATOMIC DEVELOPMENT REGISTRATION
// ==========================================

function registerTest(db, overrides = {}, options = {}) {
  const candidateId = options.candidateId ?? randomUUID();

  const data = candidateData(options.uid ?? ADMIN_UID, {
    whatsapp: nextPhone(),
    ...overrides,
  });

  const indexId = options.indexId ?? data.whatsapp;

  const index = {
    candidateId,

    registrationId: data.registrationId,

    schemaVersion: 1,

    testOnly: true,

    createdAt: serverTimestamp(),

    ...options.indexOverrides,
  };

  const batch = writeBatch(db);

  batch.set(doc(db, "candidates_test", candidateId), data);

  batch.set(doc(db, "candidate_index_test", indexId), index);

  return batch.commit();
}

// ==========================================
// MAIN TEST SUITE
// ==========================================

try {
  await env.clearFirestore();

  // Seed emulator-only records.

  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "admins", ADMIN_UID), {
      active: true,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", INACTIVE_UID), {
      active: false,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", WRONG_ROLE_UID), {
      active: true,
      role: "editor",
    });

    // Deliberately simulate accidentally
    // granting administrator records to
    // restricted backend identities.

    for (const uid of RESTRICTED_UIDS) {
      await setDoc(doc(db, "admins", uid), {
        active: true,
        role: "superadmin",
      });
    }

    const production = candidateData();

    delete production.testOnly;
    delete production.createdBy;

    await setDoc(doc(db, "candidates", PRODUCTION_ID), {
      ...production,

      registrationId: "DJ-" + randomUUID().toUpperCase(),

      source: "website",

      createdAt: Timestamp.now(),

      updatedAt: Timestamp.now(),

      consentAt: Timestamp.now(),
    });

    await setDoc(doc(db, "candidate_index", "test-index"), {
      candidateId: PRODUCTION_ID,
      schemaVersion: 1,
    });

    await setDoc(doc(db, "candidate_documents", "test-doc"), {
      candidateId: PRODUCTION_ID,
      testOnly: true,
    });
  });

  console.log("\nPRODUCTION CANDIDATE SECURITY\n");

  const identities = [
    ["Anonymous", anonymous],
    ["Ordinary user", user],
    ["Inactive admin", inactive],
    ["Wrong-role admin", wrongRole],
  ];

  for (const [name, db] of identities) {
    await test(
      `${name}: candidate read denied`,
      () => getDoc(doc(db, "candidates", PRODUCTION_ID)),
      false,
    );

    await test(
      `${name}: candidate list denied`,
      () => getDocs(collection(db, "candidates")),
      false,
    );

    await test(
      `${name}: candidate update denied`,
      () => updateDoc(doc(db, "candidates", PRODUCTION_ID), managementUpdate()),
      false,
    );

    await test(
      `${name}: candidate create denied`,
      () => setDoc(doc(db, "candidates", randomUUID()), candidateData()),
      false,
    );

    await test(
      `${name}: candidate delete denied`,
      () => deleteDoc(doc(db, "candidates", PRODUCTION_ID)),
      false,
    );
  }

  await test(
    "Admin candidate read allowed",
    () => getDoc(doc(admin, "candidates", PRODUCTION_ID)),
    true,
  );

  await test("Admin candidate list allowed", () => getDocs(collection(admin, "candidates")), true);

  await test(
    "Admin valid management update allowed",
    () => updateDoc(doc(admin, "candidates", PRODUCTION_ID), managementUpdate()),
    true,
  );

  await test(
    "Admin production candidate create denied",
    () => setDoc(doc(admin, "candidates", randomUUID()), candidateData()),
    false,
  );

  await test(
    "Admin production candidate delete denied",
    () => deleteDoc(doc(admin, "candidates", PRODUCTION_ID)),
    false,
  );

  console.log("\nCANDIDATE VERIFICATION CONSISTENCY\n");

  const verificationTestId = randomUUID();

  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "candidates_test", verificationTestId), candidateData());
  });

  const verificationCases = [
    ["New and unverified", "new", false, true],
    ["New and verified", "new", true, false],

    ["Reviewing and unverified", "reviewing", false, true],
    ["Reviewing and verified", "reviewing", true, false],

    ["Verified and confirmed", "verified", true, true],
    ["Verified but unconfirmed", "verified", false, false],

    ["Archived and verified", "archived", true, true],
["Archived and unverified", "archived", false, false],  ];

  for (const [path, id] of [
    ["candidates", PRODUCTION_ID],
    ["candidates_test", verificationTestId],
  ]) {
    for (const [name, status, verified, allowed] of verificationCases) {
      await test(
        `${path}: ${name}`,
        () =>
          updateDoc(
            doc(admin, path, id),
            managementUpdate({
              status,
              verified,
            }),
          ),
        allowed,
      );
    }
  }

  console.log("\nARCHIVED VERIFICATION SECURITY\n");

  const archivedCases = [
    ["Archive unverified candidate", "reviewing", false, "archived", false, true],
    ["Archive verified candidate", "verified", true, "archived", true, true],
    ["Archive and improperly verify", "reviewing", false, "archived", true, false],
    ["Archive and improperly unverify", "verified", true, "archived", false, false],
    ["Verify archived candidate", "archived", false, "archived", true, false],
    ["Unverify archived candidate", "archived", true, "archived", false, false],
    ["Preserve archived verified state", "archived", true, "archived", true, true],
    ["Preserve archived unverified state", "archived", false, "archived", false, true],
    ["Restore unverified candidate", "archived", false, "reviewing", false, true],
    ["Restore verified candidate", "archived", true, "verified", true, true],
  ];

  for (const path of ["candidates", "candidates_test"]) {
    for (const [name, oldStatus, oldVerified, newStatus, newVerified, allowed] of archivedCases) {
      const id = randomUUID();

      await env.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();

        const data = candidateData(ADMIN_UID, {
          status: oldStatus,
          verified: oldVerified,
        });

        if (path === "candidates") {
          delete data.testOnly;
          delete data.createdBy;

          data.source = "website";

          data.registrationId = "DJ-" + randomUUID().toUpperCase();
        }

        await setDoc(doc(db, path, id), data);
      });

      await test(
        `${path}: ${name}`,

        () =>
          updateDoc(
            doc(admin, path, id),

            managementUpdate({
              status: newStatus,
              verified: newVerified,
            }),
          ),

        allowed,
      );
    }
  }
  const protectedFields = {
    fullname: "Changed Name",
    whatsapp: "9000000099",
    email: "changed@example.com",
    city: "Changed City",
    state: "Punjab",
    education: "Other",
    jobRole: "Other",
    experience: "Experienced",
    skills: "Changed skills",
    communication: "Email",
    terms: false,
    adultConfirmed: false,
    whatsappVerified: true,
    emailVerified: true,
    registrationId: "CHANGED",
    privacyVersion: "99.0",
    schemaVersion: 99,
    source: "changed",
    documentStatus: "verified",
    documents: ["unauthorized-document"],
    createdAt: serverTimestamp(),
    consentAt: serverTimestamp(),
    testOnly: true,
    unexpectedField: true,
  };

  for (const [field, value] of Object.entries(protectedFields)) {
    await test(
      `Protected field denied: ${field}`,
      () =>
        updateDoc(
          doc(admin, "candidates", PRODUCTION_ID),
          managementUpdate({
            [field]: value,
          }),
        ),
      false,
    );
  }

  const invalidUpdates = [
    ["Invalid status", { status: "invalid" }],
    ["Invalid verified", { verified: "true" }],
    ["Invalid placement", { placementStatus: "invalid" }],
    ["Invalid notes", { adminNotes: 123 }],
    ["Oversized notes", { adminNotes: "x".repeat(5001) }],
    ["Forged administrator", { updatedBy: USER_UID }],
    ["Forged timestamp", { updatedAt: Timestamp.fromMillis(0) }],
  ];

  for (const [name, data] of invalidUpdates) {
    await test(
      name,
      () => updateDoc(doc(admin, "candidates", PRODUCTION_ID), managementUpdate(data)),
      false,
    );
  }

  console.log("\nRESTRICTED BACKEND SECURITY\n");

  for (const [i, uid] of RESTRICTED_UIDS.entries()) {
    const db = env.authenticatedContext(uid).firestore();

    await test(
      `Backend ${i + 1}: production read denied`,
      () => getDoc(doc(db, "candidates", PRODUCTION_ID)),
      false,
    );

    await test(
      `Backend ${i + 1}: production list denied`,
      () => getDocs(collection(db, "candidates")),
      false,
    );

    await test(
      `Backend ${i + 1}: production update denied`,
      () =>
        updateDoc(
          doc(db, "candidates", PRODUCTION_ID),
          managementUpdate({
            updatedBy: uid,
          }),
        ),
      false,
    );

    await test(
      `Backend ${i + 1}: development registration denied`,
      () => registerTest(db, {}, { uid }),
      false,
    );
  }

  console.log("\nPRODUCTION PRIVATE COLLECTIONS\n");

  for (const [name, db] of [
    ["Anonymous", anonymous],
    ["Ordinary user", user],
    ["Admin", admin],
  ]) {
    for (const [path, id] of [
      ["candidate_index", "test-index"],
      ["candidate_documents", "test-doc"],
    ]) {
      await test(`${name}: ${path} read denied`, () => getDoc(doc(db, path, id)), false);

      await test(`${name}: ${path} list denied`, () => getDocs(collection(db, path)), false);

      await test(
        `${name}: ${path} create denied`,
        () => setDoc(doc(db, path, randomUUID()), { testOnly: true }),
        false,
      );

      await test(
        `${name}: ${path} update denied`,
        () => updateDoc(doc(db, path, id), { testOnly: false }),
        false,
      );

      await test(`${name}: ${path} delete denied`, () => deleteDoc(doc(db, path, id)), false);
    }
  }

  console.log("\nDEVELOPMENT REGISTRATION SECURITY\n");

  await test("Valid atomic registration allowed", () => registerTest(admin), true);

  await test("Optional email allowed", () => registerTest(admin, { email: "" }), true);

  await test("Anonymous registration denied", () => registerTest(anonymous), false);

  await test(
    "Ordinary user registration denied",
    () => registerTest(user, {}, { uid: USER_UID }),
    false,
  );

  await test(
    "Inactive admin registration denied",
    () => registerTest(inactive, {}, { uid: INACTIVE_UID }),
    false,
  );

  await test(
    "Wrong-role admin registration denied",
    () => registerTest(wrongRole, {}, { uid: WRONG_ROLE_UID }),
    false,
  );

  const invalidCandidates = [
    ["Short name", { fullname: "X" }],
    ["Long name", { fullname: "x".repeat(151) }],
    ["Invalid phone", { whatsapp: "1234567890" }],
    ["Invalid email", { email: "invalid-email" }],
    ["Oversized email", { email: "x".repeat(255) }],
    ["Missing city", { city: "" }],
    ["Oversized city", { city: "x".repeat(101) }],
    ["Invalid state", { state: "Invalid State" }],
    ["Invalid education", { education: "invalid" }],
    ["Invalid job", { jobRole: "invalid" }],
    ["Invalid experience", { experience: "invalid" }],
    ["Oversized skills", { skills: "x".repeat(2001) }],
    ["Invalid communication", { communication: "invalid" }],
    ["Missing consent", { terms: false }],
    ["Underage confirmation", { adultConfirmed: false }],
    ["Preverified candidate", { verified: true }],
    ["Preverified phone", { whatsappVerified: true }],
    ["Preverified email", { emailVerified: true }],
    ["Invalid initial status", { status: "verified" }],
    ["Invalid placement", { placementStatus: "placed" }],
    ["Initial admin notes", { adminNotes: "unexpected" }],
    ["Invalid document status", { documentStatus: "verified" }],
    ["Initial documents", { documents: ["test"] }],
    ["Wrong privacy version", { privacyVersion: "99.0" }],
    ["Wrong schema", { schemaVersion: 99 }],
    ["Wrong source", { source: "website" }],
    ["Production flag", { testOnly: false }],
    ["Forged creator", { createdBy: USER_UID }],
    ["Forged created time", { createdAt: Timestamp.fromMillis(0) }],
    ["Forged updated time", { updatedAt: Timestamp.fromMillis(0) }],
    ["Forged consent time", { consentAt: Timestamp.fromMillis(0) }],
    ["Extra field", { extraField: true }],
    ["Invalid registration ID", { registrationId: "INVALID" }],
    [
      "Malformed registration UUID",
      {
        registrationId: "DJ-TEST-" + "-".repeat(36),
      },
    ],
  ];

  for (const [name, data] of invalidCandidates) {
    await test(name, () => registerTest(admin, data), false);
  }

  await test(
    "Malformed candidate UUID denied",
    () =>
      registerTest(
        admin,
        {},
        {
          candidateId: "-".repeat(36),
        },
      ),
    false,
  );

  console.log("\nATOMIC INDEX SECURITY\n");

  await test(
    "Candidate without index denied",
    () => setDoc(doc(admin, "candidates_test", randomUUID()), candidateData()),
    false,
  );

  await test(
    "Index without candidate denied",
    () =>
      setDoc(doc(admin, "candidate_index_test", nextPhone()), {
        candidateId: randomUUID(),

        registrationId: "DJ-TEST-" + randomUUID().toUpperCase(),

        schemaVersion: 1,

        testOnly: true,

        createdAt: serverTimestamp(),
      }),
    false,
  );

  await test(
    "Mismatched phone index denied",
    () => registerTest(admin, {}, { indexId: nextPhone() }),
    false,
  );

  await test(
    "Mismatched candidate ID denied",
    () =>
      registerTest(
        admin,
        {},
        {
          indexOverrides: {
            candidateId: randomUUID(),
          },
        },
      ),
    false,
  );

  await test(
    "Mismatched registration ID denied",
    () =>
      registerTest(
        admin,
        {},
        {
          indexOverrides: {
            registrationId: "DJ-TEST-" + randomUUID().toUpperCase(),
          },
        },
      ),
    false,
  );

  await test(
    "Invalid index schema denied",
    () =>
      registerTest(
        admin,
        {},
        {
          indexOverrides: {
            schemaVersion: 99,
          },
        },
      ),
    false,
  );

  await test(
    "Invalid index test flag denied",
    () =>
      registerTest(
        admin,
        {},
        {
          indexOverrides: {
            testOnly: false,
          },
        },
      ),
    false,
  );

  const duplicatePhone = nextPhone();

  await test(
    "First registration allowed",
    () => registerTest(admin, { whatsapp: duplicatePhone }),
    true,
  );

  await test(
    "Duplicate registration denied",
    () => registerTest(admin, { whatsapp: duplicatePhone }),
    false,
  );

  await test(
    "Admin development index get allowed",
    () => getDoc(doc(admin, "candidate_index_test", duplicatePhone)),
    true,
  );

  await test(
    "Admin development index list denied",
    () => getDocs(collection(admin, "candidate_index_test")),
    false,
  );

  await test(
    "Anonymous development index get denied",
    () => getDoc(doc(anonymous, "candidate_index_test", duplicatePhone)),
    false,
  );

  await test(
    "Admin development index update denied",
    () => updateDoc(doc(admin, "candidate_index_test", duplicatePhone), { testOnly: false }),
    false,
  );

  await test(
    "Admin development index delete denied",
    () => deleteDoc(doc(admin, "candidate_index_test", duplicatePhone)),
    false,
  );
} finally {
  await env.cleanup();
}

// ==========================================
// FINAL RESULTS
// ==========================================

console.log("\n======================================");
console.log("DEAFJOBS CANDIDATE SECURITY RESULTS");
console.log("======================================");

console.log(`PASSED: ${passed}`);
console.log(`FAILED: ${failed}`);
console.log(`TOTAL:  ${passed + failed}`);

console.log("======================================");

process.exitCode = failed === 0 ? 0 : 1;
