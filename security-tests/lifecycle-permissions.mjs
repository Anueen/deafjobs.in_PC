import fs from "node:fs";

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";

import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

// ======================================
// DEAFJOBS.IN
// DOCUMENT LIFECYCLE SECURITY TESTS
// VERSION 1.0.0
// ======================================

const PROJECT_ID = "demo-deafjobs-lifecycle";

const ADMIN_UID = "test-lifecycle-admin";

const REVIEW_UID = "nZT9eW1CyGXQq0GvrjP3UjKonPK2";

const LIFECYCLE_UID = "4KuGpJ0NJic82a3pwxQJkzbM9al2";

const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";

const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";

const OPERATION_ID = "33333333-3333-4333-8333-333333333333";

const NEXT_OPERATION_ID = "44444444-4444-4444-8444-444444444444";

const COLLECTION = "candidate_documents_test";

const DAY = 24 * 60 * 60 * 1000;

let passed = 0;
let failed = 0;
let testEnv;

// ======================================
// SAFETY PROTECTION
// ======================================

if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
  throw new Error("Safety stop: Local Firestore emulator required.");
}

// ======================================
// TEST RUNNER
// ======================================

async function test(name, callback) {
  try {
    await callback();

    passed++;

    console.log(`PASS | ${name}`);
  } catch (error) {
    failed++;

    console.error(`FAIL | ${name}`);

    console.error(error.message);
  }
}

// ======================================
// DOCUMENT FIXTURES
// ======================================

function baseDocument() {
  const now = Timestamp.now();

  return {
    documentId: DOCUMENT_ID,

    candidateId: CANDIDATE_ID,

    category: "resume",

    driveFileId: "FICTIONAL_DRIVE_FILE_001",

    filename: `resume_${DOCUMENT_ID}.pdf`,

    mimeType: "application/pdf",

    bytes: 35000,

    reviewStatus: "approved",

    reviewNotes: "Fictional security test.",

    uploadedAt: now,

    createdAt: now,

    createdBy: ADMIN_UID,

    updatedAt: now,

    updatedBy: ADMIN_UID,

    environment: "development",

    testOnly: true,

    schemaVersion: 1,
  };
}

function lifecycleFields() {
  return {
    schemaVersion: 2,

    lifecycleStatus: "active",

    deletedAt: null,

    deletedBy: null,

    deletionReason: "",

    purgeEligibleAt: null,

    restoredAt: null,

    restoredBy: null,

    purgedAt: null,

    purgedBy: null,

    lifecycleOperationId: null,
  };
}

function activeDocument() {
  return {
    ...baseDocument(),

    ...lifecycleFields(),
  };
}

function trashedDocument(daysAgo = 1) {
  const deletedAt = Date.now() - daysAgo * DAY;

  return {
    ...activeDocument(),

    lifecycleStatus: "trashed",

    deletedAt: Timestamp.fromMillis(deletedAt),

    deletedBy: ADMIN_UID,

    deletionReason: "Fictional deletion security test.",

    purgeEligibleAt: null,
    lifecycleOperationId: OPERATION_ID,
  };
}

// ======================================
// EMULATOR FIXTURE SETUP
// ======================================

async function seed(data) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "admins", ADMIN_UID), {
      active: true,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", "inactive-admin"), {
      active: false,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", "wrong-role-admin"), {
      active: true,
      role: "editor",
    });

    await setDoc(doc(db, "candidates_test", CANDIDATE_ID), {
      testOnly: true,
      source: "development",
    });

    await setDoc(doc(db, COLLECTION, DOCUMENT_ID), data);
  });
}

function reference(db) {
  return doc(db, COLLECTION, DOCUMENT_ID);
}

function mutation(fields) {
  return {
    ...fields,

    updatedAt: serverTimestamp(),

    updatedBy: ADMIN_UID,
  };
}

function migration() {
  return mutation(lifecycleFields());
}

function deleteStart() {
  return mutation({
    lifecycleStatus: "deleting",

    deletedAt: serverTimestamp(),

    deletedBy: ADMIN_UID,

    deletionReason: "Fictional document deletion test.",

    purgeEligibleAt: null,

    restoredAt: null,

    restoredBy: null,

    lifecycleOperationId: OPERATION_ID,
  });
}

function restoreStart() {
  return mutation({
    lifecycleStatus: "restoring",

    lifecycleOperationId: NEXT_OPERATION_ID,
  });
}

function restoreComplete() {
  return mutation({
    lifecycleStatus: "active",

    deletedAt: null,

    deletedBy: null,

    deletionReason: "",

    purgeEligibleAt: null,

    restoredAt: serverTimestamp(),

    restoredBy: ADMIN_UID,
  });
}

function purgeStart() {
  return mutation({
    lifecycleStatus: "purging",

    lifecycleOperationId: NEXT_OPERATION_ID,
  });
}

function purgeComplete() {
  return mutation({
    lifecycleStatus: "purged",

    driveFileId: "",

    filename: "",

    bytes: 0,

    reviewNotes: "",

    deletionReason: "",

    purgedAt: serverTimestamp(),

    purgedBy: ADMIN_UID,
  });
}

function reviewUpdate() {
  return mutation({
    reviewStatus: "rejected",

    reviewNotes: "Security review test.",
  });
}

// ======================================
// MAIN SECURITY TESTS
// ======================================

async function run() {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,

    firestore: {
      host: "127.0.0.1",

      port: 8080,

      rules: fs.readFileSync("firestore.rules", "utf8"),
    },
  });

  await testEnv.clearFirestore();

  const admin = testEnv.authenticatedContext(ADMIN_UID).firestore();

  const lifecycle = testEnv
    .authenticatedContext(LIFECYCLE_UID, {
      email: "document-lifecycle-dev@deafjobs.in",

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const reviewer = testEnv
    .authenticatedContext(REVIEW_UID, {
      email: "document-review-dev@deafjobs.in",

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const ordinary = testEnv.authenticatedContext("ordinary-user").firestore();

  const anonymous = testEnv.unauthenticatedContext().firestore();

  const wrongEmail = testEnv
    .authenticatedContext(LIFECYCLE_UID, {
      email: "wrong@example.com",

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const wrongUid = testEnv
    .authenticatedContext("wrong-backend-uid", {
      email: "document-lifecycle-dev@deafjobs.in",

      firebase: {
        sign_in_provider: "password",
      },
    })
    .firestore();

  const wrongProvider = testEnv
    .authenticatedContext(LIFECYCLE_UID, {
      email: "document-lifecycle-dev@deafjobs.in",

      firebase: {
        sign_in_provider: "google.com",
      },
    })
    .firestore();

  async function allowed(name, data, db, changes) {
    await test(name, async () => {
      await seed(data);

      await assertSucceeds(updateDoc(reference(db), changes));
    });
  }

  async function denied(name, data, db, changes) {
    await test(name, async () => {
      await seed(data);

      await assertFails(updateDoc(reference(db), changes));
    });
  }

  console.log("\n=== SCHEMA MIGRATION ===\n");

  await allowed("Lifecycle backend can migrate v1 to v2", baseDocument(), lifecycle, migration());

  await denied("Human admin cannot migrate directly", baseDocument(), admin, migration());

  await denied("Review backend cannot migrate", baseDocument(), reviewer, migration());

  await denied("Migration cannot change candidate ID", baseDocument(), lifecycle, {
    ...migration(),
    candidateId: NEXT_OPERATION_ID,
  });

  await denied("Migration cannot change Drive file ID", baseDocument(), lifecycle, {
    ...migration(),
    driveFileId: "OTHER_FICTIONAL_FILE",
  });

  await denied("Migration cannot change review status", baseDocument(), lifecycle, {
    ...migration(),
    reviewStatus: "rejected",
  });

  await denied("Migration cannot initialize as trashed", baseDocument(), lifecycle, {
    ...migration(),
    lifecycleStatus: "trashed",
  });

  await denied("Schema v2 cannot be migrated again", activeDocument(), lifecycle, migration());

  console.log("\n=== DELETION PROTECTION ===\n");

  await allowed(
    "Active document can enter deleting state",
    activeDocument(),
    lifecycle,
    deleteStart(),
  );

  await denied("Admin cannot delete directly", activeDocument(), admin, deleteStart());

  await denied("Review backend cannot delete", activeDocument(), reviewer, deleteStart());

  await denied("Deletion requires valid reason", activeDocument(), lifecycle, {
    ...deleteStart(),
    deletionReason: "",
  });

  await denied("Deletion reason cannot exceed 500 characters", activeDocument(), lifecycle, {
    ...deleteStart(),
    deletionReason: "A".repeat(501),
  });

  await denied("Deletion cannot use invalid operation ID", activeDocument(), lifecycle, {
    ...deleteStart(),
    lifecycleOperationId: "invalid",
  });

  await denied("Active document cannot skip to trashed", activeDocument(), lifecycle, {
    ...deleteStart(),
    lifecycleStatus: "trashed",
  });

  await denied("Deletion cannot change PDF size", activeDocument(), lifecycle, {
    ...deleteStart(),
    bytes: 1,
  });

  await denied("Deletion cannot use inactive administrator", activeDocument(), lifecycle, {
    ...deleteStart(),
    updatedBy: "inactive-admin",
    deletedBy: "inactive-admin",
  });

  await denied("Deletion cannot use incorrect admin role", activeDocument(), lifecycle, {
    ...deleteStart(),
    updatedBy: "wrong-role-admin",
    deletedBy: "wrong-role-admin",
  });

  console.log("\n=== ADVANCED DELETION COMPLETION ===\n");

  const deletingDocument = {
    ...activeDocument(),

    lifecycleStatus: "deleting",

    deletedAt: Timestamp.now(),

    deletedBy: ADMIN_UID,

    deletionReason: "Fictional deletion test.",

    lifecycleOperationId: OPERATION_ID,
  };

  function deleteComplete() {
    return mutation({
      lifecycleStatus: "trashed",

      deletedAt: serverTimestamp(),

      purgeEligibleAt: null,
    });
  }

  await allowed(
    "Deleting document can confirm quarantine",
    deletingDocument,
    lifecycle,
    deleteComplete(),
  );

  await denied("Quarantine cannot backdate deletion timestamp", deletingDocument, lifecycle, {
    ...deleteComplete(),

    deletedAt: Timestamp.fromMillis(Date.now() - 8 * DAY),
  });

  await denied("Quarantine cannot change operation ID", deletingDocument, lifecycle, {
    ...deleteComplete(),

    lifecycleOperationId: NEXT_OPERATION_ID,
  });

  await denied("Quarantine cannot change Drive file ID", deletingDocument, lifecycle, {
    ...deleteComplete(),

    driveFileId: "OTHER_FICTIONAL_FILE",
  });

  await denied("Quarantine cannot set custom retention date", deletingDocument, lifecycle, {
    ...deleteComplete(),

    purgeEligibleAt: Timestamp.now(),
  });

  await denied(
    "Administrator cannot confirm quarantine directly",
    deletingDocument,
    admin,
    deleteComplete(),
  );

  await denied(
    "Review backend cannot confirm quarantine",
    deletingDocument,
    reviewer,
    deleteComplete(),
  );

  await denied(
    "Deleting document cannot skip to purging",
    deletingDocument,
    lifecycle,
    purgeStart(),
  );

  await denied(
    "Deleting document cannot skip to active",
    deletingDocument,
    lifecycle,
    restoreComplete(),
  );

  await denied(
    "Purge blocked shortly after seven days",
    trashedDocument(7 + 60 / 86400),
    lifecycle,
    purgeStart(),
  );

  await denied(
    "Purge blocked shortly before seven days",
    trashedDocument(7 - 60 / 86400),
    lifecycle,
    purgeStart(),
  );

  await denied(
    "Future deletion timestamp cannot permit purge",
    trashedDocument(-1),
    lifecycle,
    purgeStart(),
  );

  console.log("\n=== RESTORATION ===\n");

  await allowed(
    "Trashed document can enter restoring state",
    trashedDocument(),
    lifecycle,
    restoreStart(),
  );

  await allowed(
    "Restoring document can become active",
    {
      ...trashedDocument(),
      lifecycleStatus: "restoring",
      lifecycleOperationId: NEXT_OPERATION_ID,
    },
    lifecycle,
    restoreComplete(),
  );

  await denied(
    "Trashed document cannot skip restoration",
    trashedDocument(),
    lifecycle,
    restoreComplete(),
  );

  await denied(
    "Restoration cannot change original filename",
    {
      ...trashedDocument(),
      lifecycleStatus: "restoring",
    },
    lifecycle,
    {
      ...restoreComplete(),
      filename: "changed.pdf",
    },
  );

  await allowed(
    "Restoration remains possible after seven days",
    trashedDocument(8),
    lifecycle,
    restoreStart(),
  );

  console.log("\n=== SEVEN-DAY RETENTION ===\n");

  await denied("Purge after one day is blocked", trashedDocument(1), lifecycle, purgeStart());

  await denied("Purge after six days is blocked", trashedDocument(6), lifecycle, purgeStart());

  await denied(
    "Purge after eight days remains blocked",
    trashedDocument(8),
    lifecycle,
    purgeStart(),
  );

  await denied("Purge cannot shorten retention timestamp", trashedDocument(1), lifecycle, {
    ...purgeStart(),
    purgeEligibleAt: Timestamp.fromMillis(Date.now() - DAY),
  });

  await denied("Active document cannot enter purging", activeDocument(), lifecycle, purgeStart());

  await denied(
    "Trashed document cannot skip to purged",
    trashedDocument(8),
    lifecycle,
    purgeComplete(),
  );

  console.log("\n=== PURGE TOMBSTONE ===\n");

  const purging = {
    ...trashedDocument(8),

    lifecycleStatus: "purging",

    lifecycleOperationId: NEXT_OPERATION_ID,
  };

  await denied("Purging document cannot finalize tombstone", purging, lifecycle, purgeComplete());

  await denied("Purge must clear Drive file ID", purging, lifecycle, {
    ...purgeComplete(),
    driveFileId: "FICTIONAL_DRIVE_FILE_001",
  });

  await denied("Purge must clear review notes", purging, lifecycle, {
    ...purgeComplete(),
    reviewNotes: "Retained private notes",
  });

  await denied("Purge cannot change candidate identity", purging, lifecycle, {
    ...purgeComplete(),
    candidateId: NEXT_OPERATION_ID,
  });

  await denied(
    "Purged document cannot become active",
    {
      ...purging,
      lifecycleStatus: "purged",
      driveFileId: "",
      filename: "",
      bytes: 0,
    },
    lifecycle,
    restoreComplete(),
  );

  console.log("\n=== REVIEW REGRESSION ===\n");

  await allowed("Schema v1 reviews remain supported", baseDocument(), reviewer, reviewUpdate());

  await allowed(
    "Active schema v2 reviews are permitted",
    activeDocument(),
    reviewer,
    reviewUpdate(),
  );

  for (const status of ["deleting", "trashed", "restoring", "purging", "purged"]) {
    await denied(
      `Review blocked for ${status} document`,
      {
        ...trashedDocument(),
        lifecycleStatus: status,
      },
      reviewer,
      reviewUpdate(),
    );
  }

  await denied(
    "Lifecycle backend cannot update reviews",
    activeDocument(),
    lifecycle,
    reviewUpdate(),
  );

  await denied(
    "Human admin cannot update reviews directly",
    activeDocument(),
    admin,
    reviewUpdate(),
  );

  console.log("\n=== AUTHORIZATION ===\n");

  for (const [name, db] of [
    ["Anonymous user", anonymous],

    ["Ordinary user", ordinary],

    ["Wrong backend email", wrongEmail],

    ["Wrong backend UID", wrongUid],

    ["Wrong sign-in provider", wrongProvider],
  ]) {
    await denied(`${name} cannot perform deletion`, activeDocument(), db, deleteStart());
  }

  await denied(
    "Production environment is protected",
    {
      ...activeDocument(),
      environment: "production",
    },
    lifecycle,
    deleteStart(),
  );

  await denied(
    "Non-test document is protected",
    {
      ...activeDocument(),
      testOnly: false,
    },
    lifecycle,
    deleteStart(),
  );

  console.log("\n=== DIRECT ACCESS PROTECTION ===\n");

  await seed(activeDocument());

  await test("Administrator can read document metadata", async () => {
    await assertSucceeds(getDoc(reference(admin)));
  });

  await test("Lifecycle backend cannot read document metadata", async () => {
    await assertFails(getDoc(reference(lifecycle)));
  });

  await test("Lifecycle backend cannot read candidate data", async () => {
    await assertFails(getDoc(doc(lifecycle, "candidates_test", CANDIDATE_ID)));
  });

  await test("Anonymous user cannot read metadata", async () => {
    await assertFails(getDoc(reference(anonymous)));
  });

  for (const [name, db] of [
    ["Administrator", admin],

    ["Lifecycle backend", lifecycle],

    ["Review backend", reviewer],

    ["Ordinary user", ordinary],
  ]) {
    await test(`${name} cannot delete Firestore record`, async () => {
      await assertFails(deleteDoc(reference(db)));
    });
  }

  await test("Lifecycle backend cannot create administrator", async () => {
    await assertFails(
      setDoc(doc(lifecycle, "admins", LIFECYCLE_UID), {
        active: true,
        role: "superadmin",
      }),
    );
  });

  await test("Lifecycle backend cannot create production candidate", async () => {
    await assertFails(
      setDoc(doc(lifecycle, "candidates", CANDIDATE_ID), {
        testOnly: false,
      }),
    );
  });


  // ==========================================
  // RESTRICTED ADMIN ATTRIBUTION
  // ==========================================

  const restrictedAdminUids = [
    "ePGaYzl1hTNrcxtbNthjY4JXyl2",
    "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
    "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
    "4KuGpJ0NJic82a3pwxQJkzbM9al2",
  ];

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    for (const uid of restrictedAdminUids) {
      await setDoc(doc(db, "admins", uid), {
        active: true,
        role: "superadmin",
      });
    }
  });

  for (const uid of restrictedAdminUids) {

    await denied(
      `Restricted migration administrator denied: ${uid}`,
      baseDocument(),
      lifecycle,
      {
        ...migration(),
        updatedBy: uid,
      }
    );

    await denied(
      `Restricted deletion administrator denied: ${uid}`,
      activeDocument(),
      lifecycle,
      {
        ...deleteStart(),
        updatedBy: uid,
        deletedBy: uid,
      }
    );

    await denied(
      `Restricted restoration start denied: ${uid}`,
      trashedDocument(),
      lifecycle,
      {
        ...restoreStart(),
        updatedBy: uid,
      }
    );

    await denied(
      `Restricted restoration completion denied: ${uid}`,
      {
        ...trashedDocument(),
        lifecycleStatus: "restoring",
        lifecycleOperationId: NEXT_OPERATION_ID,
      },
      lifecycle,
      {
        ...restoreComplete(),
        updatedBy: uid,
        restoredBy: uid,
      }
    );
  }

  console.log("\n======================================");

  console.log("LIFECYCLE SECURITY TEST RESULTS");

  console.log("======================================");

  console.log(`Total: ${passed + failed}`);

  console.log(`Passed: ${passed}`);

  console.log(`Failed: ${failed}`);

  if (failed === 0) {
    console.log("ALL SECURITY TESTS PASSED");
  } else {
    console.error("SECURITY TEST FAILURES DETECTED");

    process.exitCode = 1;
  }
}

// ======================================
// EXECUTION AND CLEANUP
// ======================================

try {
  await run();
} catch (error) {
  console.error("TEST EXECUTION ERROR");

  console.error(error);

  process.exitCode = 1;
} finally {
  if (testEnv) {
    await testEnv.cleanup();
  }
}
