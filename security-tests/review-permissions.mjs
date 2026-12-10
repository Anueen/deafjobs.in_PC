// ============================================
// DeafJobs Restricted Review Security Tests
// Version: 1.0.0
// Stage: 6C
// Environment: Local Emulator ONLY
// Firestore Rules: 3.0.1
// ============================================

import { readFileSync } from "node:fs";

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
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

// ============================================
// CONFIGURATION
// ============================================

const PROJECT_ID = "demo-deafjobs-security";

const ADMIN_UID = "fictional-test-admin";

const BACKEND_UID = "nZT9eW1CyGXQq0GvrjP3UjKonPK2";

const BACKEND_EMAIL = "document-review-dev@deafjobs.in";

const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";

const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";

const NEW_DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";

const PRODUCTION_DOCUMENT_ID = "44444444-4444-4444-8444-444444444444";

const DOCUMENT_PATH = `candidate_documents_test/${DOCUMENT_ID}`;

let environment;

let passed = 0;
let failed = 0;

// ============================================
// TEST RUNNER
// ============================================

async function test(name, operation) {
  try {
    await operation();

    passed++;

    console.log(`PASS | ${name}`);
  } catch (error) {
    failed++;

    console.error(`FAIL | ${name}`);

    console.error(error.message);
  }
}

// ============================================
// FICTIONAL DOCUMENT METADATA
// ============================================

function createMetadata(id) {
  return {
    documentId: id,

    candidateId: CANDIDATE_ID,

    category: "resume",

    driveFileId: "FICTIONAL_DRIVE_FILE_001",

    filename: `resume_${id}.pdf`,

    mimeType: "application/pdf",

    bytes: 1000,

    reviewStatus: "pending",

    reviewNotes: "",

    uploadedAt: Timestamp.fromMillis(1000),

    createdAt: serverTimestamp(),

    createdBy: ADMIN_UID,

    updatedAt: serverTimestamp(),

    updatedBy: ADMIN_UID,

    environment: "development",

    testOnly: true,

    schemaVersion: 1,
  };
}

// ============================================
// REVIEW UPDATE
// ============================================

function reviewData(overrides = {}) {
  return {
    reviewStatus: "approved",

    reviewNotes: "Fictional security test",

    updatedAt: serverTimestamp(),

    updatedBy: ADMIN_UID,

    ...overrides,
  };
}

// ============================================
// MAIN TEST PROCESS
// ============================================

async function main() {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
    throw new Error("Local Firestore emulator required.");
  }

  environment = await initializeTestEnvironment({
    projectId: PROJECT_ID,

    firestore: {
      host: "127.0.0.1",

      port: 8080,

      rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
    },
  });

  await environment.clearFirestore();

  // ==========================================
  // SEED FICTIONAL DATA
  // ==========================================

  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "admins", ADMIN_UID), {
      active: true,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", "inactive-admin"), {
      active: false,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", "limited-admin"), {
      active: true,
      role: "editor",
    });

    await setDoc(doc(db, "candidates_test", CANDIDATE_ID), {
      fullname: "Fictional Test Candidate",
      testOnly: true,
    });

    await setDoc(doc(db, DOCUMENT_PATH), createMetadata(DOCUMENT_ID));

    await setDoc(doc(db, "candidate_documents_test", PRODUCTION_DOCUMENT_ID), {
      ...createMetadata(PRODUCTION_DOCUMENT_ID),
      environment: "production",
      testOnly: false,
    });

    await setDoc(doc(db, "candidates", "production-test"), {
      fullname: "Fictional Production Record",
      status: "new",
    });

    await setDoc(doc(db, "candidate_index_test", "test-index"), {
      candidateId: CANDIDATE_ID,
    });

    await setDoc(doc(db, "jobs", "test-job"), {
      title: "Fictional Job",
      status: "draft",
    });

    await setDoc(doc(db, "articles", "test-article"), {
      title: "Fictional Article",
      status: "draft",
    });

    await setDoc(doc(db, "events", "test-event"), {
      title: "Fictional Event",
      status: "draft",
    });

    await setDoc(doc(db, "media", "test-media"), {
      name: "Fictional Media",
    });
  });

  // ==========================================
  // SIMULATED AUTHENTICATION IDENTITIES
  // ==========================================

  const admin = environment.authenticatedContext(ADMIN_UID).firestore();

  const backend = environment
    .authenticatedContext(BACKEND_UID, {
      email: BACKEND_EMAIL,

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const normalUser = environment.authenticatedContext("ordinary-user").firestore();

  const anonymous = environment.unauthenticatedContext().firestore();

  const wrongUid = environment
    .authenticatedContext("wrong-backend-uid", {
      email: BACKEND_EMAIL,

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const wrongEmail = environment
    .authenticatedContext(BACKEND_UID, {
      email: "wrong@example.com",

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const wrongProvider = environment
    .authenticatedContext(BACKEND_UID, {
      email: BACKEND_EMAIL,

      firebase: {
        sign_in_provider: "google.com",
      },
    })
    .firestore();

  console.log("\n================================");
  console.log("DEAFJOBS SECURITY TESTS");
  console.log("LOCAL EMULATOR ONLY");
  console.log("================================\n");

  // ==========================================
  // GROUP A: ADMIN PERMISSIONS
  // ==========================================

  await test("01 Admin reads candidate", () =>
    assertSucceeds(getDoc(doc(admin, "candidates_test", CANDIDATE_ID))));

  await test("02 Admin reads document", () => assertSucceeds(getDoc(doc(admin, DOCUMENT_PATH))));

  await test("03 Admin lists documents", () =>
    assertSucceeds(getDocs(collection(admin, "candidate_documents_test"))));

  await test("04 Admin creates valid metadata", () =>
    assertSucceeds(
      setDoc(
        doc(admin, "candidate_documents_test", NEW_DOCUMENT_ID),
        createMetadata(NEW_DOCUMENT_ID),
      ),
    ));

  await test("05 Direct admin review denied", () =>
    assertFails(updateDoc(doc(admin, DOCUMENT_PATH), reviewData())));

  await test("06 Admin metadata deletion denied", () =>
    assertFails(deleteDoc(doc(admin, DOCUMENT_PATH))));

  // ==========================================
  // GROUP B: BACKEND REVIEW PERMISSIONS
  // ==========================================

  await test("07 Backend approves document", () =>
    assertSucceeds(updateDoc(doc(backend, DOCUMENT_PATH), reviewData())));

  await test("08 Backend rejects document", () =>
    assertSucceeds(
      updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ reviewStatus: "rejected" })),
    ));

  await test("09 Backend restores pending status", () =>
    assertSucceeds(
      updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ reviewStatus: "pending" })),
    ));

  await test("10 Invalid review status denied", () =>
    assertFails(updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ reviewStatus: "invalid" }))));

  await test("11 Oversized notes denied", () =>
    assertFails(
      updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ reviewNotes: "A".repeat(2001) })),
    ));

  await test("12 Invalid notes type denied", () =>
    assertFails(updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ reviewNotes: 123 }))));

  await test("13 Invalid timestamp denied", () =>
    assertFails(
      updateDoc(
        doc(backend, DOCUMENT_PATH),
        reviewData({
          updatedAt: Timestamp.fromMillis(1000),
        }),
      ),
    ));

  await test("14 Unknown administrator denied", () =>
    assertFails(
      updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ updatedBy: "unknown-admin" })),
    ));

  await test("15 Inactive administrator denied", () =>
    assertFails(
      updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ updatedBy: "inactive-admin" })),
    ));

  await test("16 Wrong administrator role denied", () =>
    assertFails(
      updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ updatedBy: "limited-admin" })),
    ));

  await test("17 Backend UID as reviewer denied", () =>
    assertFails(updateDoc(doc(backend, DOCUMENT_PATH), reviewData({ updatedBy: BACKEND_UID }))));

  // ==========================================
  // GROUP C: IMMUTABLE METADATA
  // ==========================================

  const immutableChanges = [
    [
      "Drive file ID",
      {
        driveFileId: "DIFFERENT_DRIVE_FILE",
      },
    ],

    [
      "Category",
      {
        category: "education",
      },
    ],

    [
      "Candidate ID",
      {
        candidateId: "different-candidate",
      },
    ],

    [
      "Document ID",
      {
        documentId: "different-document",
      },
    ],

    [
      "Filename",
      {
        filename: "different.pdf",
      },
    ],

    [
      "File size",
      {
        bytes: 999,
      },
    ],

    [
      "Environment",
      {
        environment: "production",
      },
    ],

    [
      "Test-only flag",
      {
        testOnly: false,
      },
    ],

    [
      "Schema version",
      {
        schemaVersion: 2,
      },
    ],

    [
      "Unexpected field",
      {
        extraField: "not-allowed",
      },
    ],
  ];

  for (const [index, item] of immutableChanges.entries()) {
    const [name, changes] = item;

    await test(`${18 + index} ${name} modification denied`, () =>
      assertFails(updateDoc(doc(backend, DOCUMENT_PATH), reviewData(changes))));
  }

  // ==========================================
  // GROUP D: BACKEND ACCESS RESTRICTIONS
  // ==========================================

  await test("28 Backend candidate read denied", () =>
    assertFails(getDoc(doc(backend, "candidates_test", CANDIDATE_ID))));

  await test("29 Backend document read denied", () =>
    assertFails(getDoc(doc(backend, DOCUMENT_PATH))));

  await test("30 Backend document list denied", () =>
    assertFails(getDocs(collection(backend, "candidate_documents_test"))));

  await test("31 Backend metadata creation denied", () =>
    assertFails(
      setDoc(doc(backend, "candidate_documents_test", "55555555-5555-4555-8555-555555555555"), {
        ...createMetadata("55555555-5555-4555-8555-555555555555"),
        createdBy: BACKEND_UID,
        updatedBy: BACKEND_UID,
      }),
    ));

  await test("32 Backend metadata deletion denied", () =>
    assertFails(deleteDoc(doc(backend, DOCUMENT_PATH))));

  await test("33 Backend candidate update denied", () =>
    assertFails(
      updateDoc(doc(backend, "candidates_test", CANDIDATE_ID), { fullname: "Unauthorized change" }),
    ));

  await test("34 Backend production read denied", () =>
    assertFails(getDoc(doc(backend, "candidates", "production-test"))));

  await test("35 Backend production update denied", () =>
    assertFails(updateDoc(doc(backend, "candidates", "production-test"), { status: "verified" })));

  await test("36 Production document review denied", () =>
    assertFails(
      updateDoc(doc(backend, "candidate_documents_test", PRODUCTION_DOCUMENT_ID), reviewData()),
    ));

  await test("37 Backend private index read denied", () =>
    assertFails(getDoc(doc(backend, "candidate_index_test", "test-index"))));

  await test("38 Backend admin record read denied", () =>
    assertFails(getDoc(doc(backend, "admins", ADMIN_UID))));

  await test("39 Backend admin privilege creation denied", () =>
    assertFails(setDoc(doc(backend, "admins", BACKEND_UID), { active: true, role: "superadmin" })));

  await test("40 Backend job update denied", () =>
    assertFails(updateDoc(doc(backend, "jobs", "test-job"), { title: "Unauthorized change" })));

  await test("41 Backend article update denied", () =>
    assertFails(
      updateDoc(doc(backend, "articles", "test-article"), { title: "Unauthorized change" }),
    ));

  await test("42 Backend event update denied", () =>
    assertFails(updateDoc(doc(backend, "events", "test-event"), { title: "Unauthorized change" })));

  await test("43 Backend media update denied", () =>
    assertFails(updateDoc(doc(backend, "media", "test-media"), { name: "Unauthorized change" })));

  // ==========================================
  // GROUP E: AUTHENTICATION RESTRICTIONS
  // ==========================================

  await test("44 Anonymous review denied", () =>
    assertFails(updateDoc(doc(anonymous, DOCUMENT_PATH), reviewData())));

  await test("45 Ordinary user review denied", () =>
    assertFails(updateDoc(doc(normalUser, DOCUMENT_PATH), reviewData())));

  await test("46 Wrong backend UID denied", () =>
    assertFails(updateDoc(doc(wrongUid, DOCUMENT_PATH), reviewData())));

  await test("47 Wrong backend email denied", () =>
    assertFails(updateDoc(doc(wrongEmail, DOCUMENT_PATH), reviewData())));

  await test("48 Wrong sign-in provider denied", () =>
    assertFails(updateDoc(doc(wrongProvider, DOCUMENT_PATH), reviewData())));

  // ==========================================
  // FINAL DATA INTEGRITY
  // ==========================================

  await test("49 Final document integrity verified", async () => {
    const snapshot = await getDoc(doc(admin, DOCUMENT_PATH));

    const data = snapshot.data();

    if (
      !snapshot.exists() ||
      data.reviewStatus !== "pending" ||
      data.documentId !== DOCUMENT_ID ||
      data.candidateId !== CANDIDATE_ID ||
      data.driveFileId !== "FICTIONAL_DRIVE_FILE_001" ||
      data.category !== "resume" ||
      data.filename !== `resume_${DOCUMENT_ID}.pdf` ||
      data.bytes !== 1000 ||
      data.environment !== "development" ||
      data.testOnly !== true ||
      data.schemaVersion !== 1 ||
      data.updatedBy !== ADMIN_UID
    ) {
      throw new Error("Document integrity verification failed.");
    }
  });

  // ==========================================
  // RESULTS
  // ==========================================


  // ==========================================
  // RESTRICTED ADMIN ATTRIBUTION
  // ==========================================

  const restrictedAdminUids = [
    "ePGaYzl1hTNrcxtbNthjY4JXyl2",
    "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
    "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
    "4KuGpJ0NJic82a3pwxQJkzbM9al2",
  ];

  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    for (const uid of restrictedAdminUids) {
      await setDoc(doc(db, "admins", uid), {
        active: true,
        role: "superadmin",
      });
    }
  });

  for (const uid of restrictedAdminUids) {
    await test(`Restricted administrator review denied: ${uid}`, () =>
      assertFails(
        updateDoc(
          doc(backend, DOCUMENT_PATH),
          reviewData({ updatedBy: uid })
        )
      )
    );
  }

  console.log("\n================================");
  console.log("SECURITY TEST RESULTS");
  console.log("================================");

  console.log(`Total  : ${passed + failed}`);
  console.log(`Passed : ${passed}`);
  console.log(`Failed : ${failed}`);

  console.log(
    failed === 0 && passed === 53 ? "ALL SECURITY TESTS PASSED" : "SECURITY TESTING FAILED",
  );

  if (failed !== 0 || passed !== 53) {
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error("TEST SETUP FAILED:", error);

  process.exitCode = 1;
} finally {
  if (environment) {
    await environment.cleanup();
  }
}
