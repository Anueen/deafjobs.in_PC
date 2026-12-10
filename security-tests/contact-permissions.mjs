// DEAFJOBS.IN
// Contact Firestore Security Tests
// Version: 1.3.1
// Stage: 12A.10
// Rules version: 3.3.2
// EMULATOR ONLY

import { readFileSync } from "node:fs";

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

import { randomUUID } from "node:crypto";

// 1. Configuration

const CONFIG = {
  projectId: "demo-deafjobs-contact",
  host: "127.0.0.1",
  port: 8080,
  rulesVersion: "3.3.2",
  expectedTests: 200,
};
const BACKEND_UID = "ePGaYzl1hTNrcxtbNthjY4JXyl2";
const BACKEND_EMAIL = "contact-backend-dev@deafjobs.in";

const PROD_BACKEND_UID = "A89KwDYV3fU8JqI4CsCtpx3I1qW2";
const PROD_BACKEND_EMAIL = "contact-backend-prod@deafjobs.in";

const DEV = "contact_messages_test";
const PROD = "contact_messages";

const EXISTING_ID = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "22222222-2222-4222-8222-222222222222";

// 2. Emulator protection

if (
  process.env.FIRESTORE_EMULATOR_HOST !== `${CONFIG.host}:${CONFIG.port}` ||
  !CONFIG.projectId.startsWith("demo-")
) {
  throw new Error("SAFETY STOP: Local emulator required.");
}

const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

if (!rules.split(/\r?\n/).some((line) => line.trim() === `// VERSION ${CONFIG.rulesVersion}`)) {
  throw new Error(`Expected Firestore rules v${CONFIG.rulesVersion}.`);
}
let testEnv;

const results = [];
const originalTimestamp = Timestamp.now();

// 3. Fictional Contact data

function contactData(name = DEV, timestamp = serverTimestamp()) {
  return {
    schemaVersion: 1,
    environment: name === DEV ? "development" : "production",
    testOnly: name === DEV,
    role: "Job Candidate",
    name: "Fictional Test Candidate",
    email: "candidate@example.com",
    whatsapp: "",
    subject: "Registration Help",
    message: "This is a fictional Contact security test.",
    consent: true,
    consentVersion: "1.0",
    status: "new",
    source: "website_contact",
    createdAt: timestamp,
    updatedAt: timestamp,
    readAt: null,
    repliedAt: null,
    resolvedAt: null,
    updatedBy: null,
  };
}

// 4. Authentication contexts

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

function identities() {
  return [
    {
      name: "Anonymous",
      db: testEnv.unauthenticatedContext().firestore(),
    },
    {
      name: "Normal user",
      db: authenticated("contact-normal-user", "normal@example.com"),
    },
    {
      name: "Active admin",
      db: authenticated("contact-active-admin", "admin@example.com"),
    },
    {
      name: "Inactive admin",
      db: authenticated("contact-inactive-admin", "inactive@example.com"),
    },
    {
      name: "Review backend",
      db: authenticated("nZT9eW1CyGXQq0GvrjP3UjKonPK2", "document-review-dev@deafjobs.in"),
    },
    {
      name: "Lifecycle backend",
      db: authenticated("4KuGpJ0NJic82a3pwxQJkzbM9al2", "document-lifecycle-dev@deafjobs.in"),
    },
    {
      name: "Contact backend",
      db: authenticated(BACKEND_UID, BACKEND_EMAIL),
    },
    {
      name: "Production contact backend",
      db: authenticated(PROD_BACKEND_UID, PROD_BACKEND_EMAIL),
    },
  ];
}

// 5. Seed emulator data

async function seed() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "admins", "contact-active-admin"), {
      active: true,
      role: "superadmin",
    });

    await setDoc(doc(db, "admins", "contact-inactive-admin"), {
      active: false,
      role: "superadmin",
    });

    for (const name of [DEV, PROD]) {
      await setDoc(doc(db, name, EXISTING_ID), contactData(name, originalTimestamp));
    }
  });
}

// 6. Permission assertion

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
      console.error(error?.message);
    }
  }

  results.push({
    Test: label,
    Expected: allowed ? "ALLOW" : "DENY",
    Passed: passed,
  });

  console.log(`${passed ? "PASS" : "FAIL"}: ${label}`);
}

// 7. Basic permissions — 96 tests

async function testPermissions(identity, name) {
  const db = identity.db;
  const existing = doc(db, name, EXISTING_ID);
  const fresh = doc(db, name, NEW_ID);

  const prefix = `${identity.name} | ${name}`;

  const inboxAdmin = identity.name === "Active admin" && name === PROD;

  const canCreate =
    (identity.name === "Contact backend" && name === DEV) ||
    (identity.name === "Production contact backend" && name === PROD);

  await check(`${prefix} | GET`, () => getDoc(existing), inboxAdmin);

  await check(`${prefix} | LIST`, () => getDocs(collection(db, name)), inboxAdmin);

  await check(`${prefix} | CREATE`, () => setDoc(fresh, contactData(name)), canCreate);

  await check(
    `${prefix} | UPDATE`,
    () =>
      updateDoc(existing, {
        status: "read",
        readAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: "contact-active-admin",
      }),
    inboxAdmin,
  );

  await check(`${prefix} | OVERWRITE`, () => setDoc(existing, contactData(name)));

  await check(`${prefix} | DELETE`, () => deleteDoc(existing));
}

// 8. Additional security — 26 tests

async function testSecurity() {
  const db = authenticated(BACKEND_UID, BACKEND_EMAIL);

  const create = (data, id = randomUUID(), database = db) => setDoc(doc(database, DEV, id), data);

  // Invalid schema and data — 15 tests

  const invalid = [
    ["Wrong schema", { schemaVersion: 2 }],
    ["Production environment", { environment: "production" }],
    ["Not test-only", { testOnly: false }],
    ["Invalid role", { role: "Admin" }],
    ["Invalid name", { name: "A" }],
    ["Invalid email", { email: "invalid" }],
    ["Invalid WhatsApp", { whatsapp: "123" }],
    ["Invalid subject", { subject: "Unknown" }],
    ["Short message", { message: "Hi" }],
    ["Long message", { message: "A".repeat(3001) }],
    ["No consent", { consent: false }],
    ["Wrong consent version", { consentVersion: "0.0" }],
    ["Invalid initial status", { status: "resolved" }],
    ["Unexpected field", { admin: true }],
    ["Forged timestamp", { createdAt: originalTimestamp }],
  ];

  for (const [label, changes] of invalid) {
    await check(label, () => create({ ...contactData(), ...changes }));
  }

  // Missing field and invalid document ID

  const missing = contactData();
  delete missing.email;

  await check("Missing required field", () => create(missing));

  await check("Invalid document ID", () => create(contactData(), "invalid-id"));

  // Identity restrictions

  await check("Wrong UID", () =>
    create(contactData(), randomUUID(), authenticated("wrong-uid", BACKEND_EMAIL)),
  );

  await check("Wrong email", () =>
    create(contactData(), randomUUID(), authenticated(BACKEND_UID, "wrong@example.com")),
  );

  await check("Wrong provider", () =>
    create(contactData(), randomUUID(), authenticated(BACKEND_UID, BACKEND_EMAIL, "google.com")),
  );

  // Private collection isolation — 5 tests

  for (const name of [
    "candidates",
    "candidates_test",
    "candidate_documents_test",
    "candidate_index_test",
    "media",
  ]) {
    await check(`Private access blocked: ${name}`, () => getDoc(doc(db, name, EXISTING_ID)));
  }

  // Backend must not have an admin record

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "admins", BACKEND_UID), {
      active: false,
      role: "superadmin",
    });
  });

  try {
    await check("Backend with admin record blocked", () => create(contactData()));
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), "admins", BACKEND_UID));
    });
  }
}

// 9. Verify stored data integrity

async function testProductionSecurity() {
  const db = authenticated(PROD_BACKEND_UID, PROD_BACKEND_EMAIL);

  const create = (data, id = randomUUID(), database = db) => setDoc(doc(database, PROD, id), data);

  const invalid = [
    ["Wrong schema", { schemaVersion: 2 }],
    ["Development environment", { environment: "development" }],
    ["Test-only document", { testOnly: true }],
    ["Invalid role", { role: "Admin" }],
    ["Invalid name", { name: "A" }],
    ["Invalid email", { email: "invalid" }],
    ["Invalid WhatsApp", { whatsapp: "123" }],
    ["Invalid subject", { subject: "Unknown" }],
    ["Short message", { message: "Hi" }],
    ["Long message", { message: "A".repeat(3001) }],
    ["No consent", { consent: false }],
    ["Wrong consent version", { consentVersion: "0.0" }],
    ["Invalid status", { status: "resolved" }],
    ["Unexpected field", { admin: true }],
    ["Forged timestamp", { createdAt: originalTimestamp }],
    ["Invalid source", { source: "admin" }],
    ["Invalid readAt", { readAt: originalTimestamp }],
    ["Invalid repliedAt", { repliedAt: originalTimestamp }],
    ["Invalid resolvedAt", { resolvedAt: originalTimestamp }],
    ["Invalid updatedBy", { updatedBy: PROD_BACKEND_UID }],
  ];

  for (const [label, changes] of invalid) {
    await check(`Production | ${label}`, () => create({ ...contactData(PROD), ...changes }));
  }

  const missing = contactData(PROD);
  delete missing.email;

  await check("Production | Missing required field", () => create(missing));

  await check("Production | Invalid document ID", () => create(contactData(PROD), "invalid-id"));

  await check("Production | Wrong UID", () =>
    create(contactData(PROD), randomUUID(), authenticated("wrong-prod-uid", PROD_BACKEND_EMAIL)),
  );

  await check("Production | Wrong email", () =>
    create(contactData(PROD), randomUUID(), authenticated(PROD_BACKEND_UID, "wrong@example.com")),
  );

  await check("Production | Wrong provider", () =>
    create(
      contactData(PROD),
      randomUUID(),
      authenticated(PROD_BACKEND_UID, PROD_BACKEND_EMAIL, "google.com"),
    ),
  );

  for (const name of ["candidates", "candidates_test"]) {
    await check(`Production backend | Private access blocked: ${name}`, () =>
      getDoc(doc(db, name, EXISTING_ID)),
    );
  }

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "admins", PROD_BACKEND_UID), {
      active: false,
      role: "superadmin",
    });
  });

  try {
    await check("Production backend with admin record blocked", () => create(contactData(PROD)));
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), "admins", PROD_BACKEND_UID));
    });
  }
}

async function testAdminPrivilegeSecurity() {
  const adminUid = "contact-active-admin";

  const admin = authenticated(adminUid, "admin@example.com");

  const reference = doc(admin, PROD, NEW_ID);

  const readUpdate = (uid) => ({
    status: "read",
    readAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

  async function setAdminRecord(uid, data) {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "admins", uid), data);
    });
  }

  async function removeAdminRecord(uid) {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), "admins", uid));
    });
  }

  // 1–3. Deactivated administrator

  try {
    await setAdminRecord(adminUid, {
      active: false,
      role: "superadmin",
    });

    await check("Revocation | Inactive admin GET blocked", () => getDoc(reference));

    await check("Revocation | Inactive admin LIST blocked", () => getDocs(collection(admin, PROD)));

    await check("Revocation | Inactive admin UPDATE blocked", () =>
      updateDoc(reference, readUpdate(adminUid)),
    );

    // 4–6. Administrator role downgrade

    await setAdminRecord(adminUid, {
      active: true,
      role: "editor",
    });

    await check("Revocation | Downgraded admin GET blocked", () => getDoc(reference));

    await check("Revocation | Downgraded admin LIST blocked", () =>
      getDocs(collection(admin, PROD)),
    );

    await check("Revocation | Downgraded admin UPDATE blocked", () =>
      updateDoc(reference, readUpdate(adminUid)),
    );

    // 7–8. Deleted administrator record

    await removeAdminRecord(adminUid);

    await check("Revocation | Deleted admin GET blocked", () => getDoc(reference));

    await check("Revocation | Deleted admin UPDATE blocked", () =>
      updateDoc(reference, readUpdate(adminUid)),
    );
  } finally {
    await setAdminRecord(adminUid, {
      active: true,
      role: "superadmin",
    });
  }

  // 9–20. Dedicated backend privilege isolation

  const backends = [
    ["Development contact", BACKEND_UID, BACKEND_EMAIL],
    ["Production contact", PROD_BACKEND_UID, PROD_BACKEND_EMAIL],
    ["Document review", "nZT9eW1CyGXQq0GvrjP3UjKonPK2", "document-review-dev@deafjobs.in"],
    ["Document lifecycle", "4KuGpJ0NJic82a3pwxQJkzbM9al2", "document-lifecycle-dev@deafjobs.in"],
  ];

  for (const [label, uid, email] of backends) {
    const db = authenticated(uid, email);
    const target = doc(db, PROD, NEW_ID);

    try {
      await setAdminRecord(uid, {
        active: true,
        role: "superadmin",
      });

      await check(`Privilege | ${label} GET blocked`, () => getDoc(target));

      await check(`Privilege | ${label} LIST blocked`, () => getDocs(collection(db, PROD)));

      await check(`Privilege | ${label} UPDATE blocked`, () => updateDoc(target, readUpdate(uid)));
    } finally {
      await removeAdminRecord(uid);
    }
  }
}

async function verifyIntegrity() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    function verifyFields(actual, expected) {
      if (Object.keys(actual).length !== Object.keys(expected).length) {
        throw new Error("Unexpected document fields.");
      }

      for (const [key, value] of Object.entries(expected)) {
        const matches =
          value instanceof Timestamp
            ? actual[key] instanceof Timestamp && actual[key].isEqual(value)
            : actual[key] === value;

        if (!matches) {
          throw new Error(`Integrity failure: ${key}`);
        }
      }
    }

    for (const name of [DEV, PROD]) {
      const original = await getDoc(doc(db, name, EXISTING_ID));

      if (!original.exists()) {
        throw new Error("Original document missing.");
      }

      if (name === PROD) {
        const actual = original.data();

        if (
          !(actual.readAt instanceof Timestamp) ||
          !(actual.updatedAt instanceof Timestamp) ||
          !actual.readAt.isEqual(actual.updatedAt) ||
          actual.readAt.toMillis() < originalTimestamp.toMillis()
        ) {
          throw new Error("Invalid production read lifecycle timestamps.");
        }

        verifyFields(actual, {
          ...contactData(PROD, originalTimestamp),
          status: "read",
          readAt: actual.readAt,
          updatedAt: actual.readAt,
          updatedBy: "contact-active-admin",
        });
      } else {
        verifyFields(original.data(), contactData(name, originalTimestamp));
      }
      const all = await getDocs(collection(db, name));
      const expectedCount = 2;

      if (all.size !== expectedCount) {
        throw new Error(`Unexpected documents in ${name}`);
      }
    }

    const created = await getDoc(doc(db, DEV, NEW_ID));

    if (!created.exists()) {
      throw new Error("Authorized message missing.");
    }

    const data = created.data();

    if (
      !(data.createdAt instanceof Timestamp) ||
      !(data.updatedAt instanceof Timestamp) ||
      !data.createdAt.isEqual(data.updatedAt)
    ) {
      throw new Error("Invalid message timestamps.");
    }

    verifyFields(data, contactData(DEV, data.createdAt));

    const productionCreated = await getDoc(doc(db, PROD, NEW_ID));

    if (!productionCreated.exists()) {
      throw new Error("Authorized production message missing.");
    }

    const productionData = productionCreated.data();

    if (
      !(productionData.createdAt instanceof Timestamp) ||
      !(productionData.updatedAt instanceof Timestamp) ||
      !productionData.createdAt.isEqual(productionData.updatedAt)
    ) {
      throw new Error("Invalid production message timestamps.");
    }

    verifyFields(productionData, contactData(PROD, productionData.createdAt));
  });

  return true;
}

async function testAdminContactLifecycle() {
  const adminUid = "contact-active-admin";

  const db = authenticated(adminUid, "admin@example.com");

  const backend = authenticated(PROD_BACKEND_UID, PROD_BACKEND_EMAIL);

  const messageId = randomUUID();
  const reference = doc(db, PROD, messageId);

  const backendReference = doc(backend, PROD, messageId);

  const readUpdate = () => ({
    status: "read",
    readAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: adminUid,
  });

  const replyUpdate = () => ({
    status: "replied",
    repliedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: adminUid,
  });

  const resolveUpdate = () => ({
    status: "resolved",
    resolvedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: adminUid,
  });

  // 1. Create isolated lifecycle test message

  await check(
    "Lifecycle | Backend creates message",
    () => setDoc(backendReference, contactData(PROD)),
    true,
  );

  // 2–3. Administrator read permissions

  await check("Lifecycle | Admin GET", () => getDoc(reference), true);

  await check("Lifecycle | Admin LIST", () => getDocs(collection(db, PROD)), true);

  // 4–5. Invalid skipped transitions

  await check("Lifecycle | New to replied blocked", () => updateDoc(reference, replyUpdate()));

  await check("Lifecycle | New to resolved blocked", () => updateDoc(reference, resolveUpdate()));

  // 6–8. Timestamp and identity forgery

  await check("Lifecycle | Forged readAt blocked", () =>
    updateDoc(reference, {
      ...readUpdate(),
      readAt: originalTimestamp,
    }),
  );

  await check("Lifecycle | Forged updatedAt blocked", () =>
    updateDoc(reference, {
      ...readUpdate(),
      updatedAt: originalTimestamp,
    }),
  );

  await check("Lifecycle | Forged updatedBy blocked", () =>
    updateDoc(reference, {
      ...readUpdate(),
      updatedBy: "another-admin",
    }),
  );

  // 9–16. Immutable message fields

  const immutableChanges = [
    ["Name", { name: "Modified Name" }],
    ["Email", { email: "changed@example.com" }],
    ["WhatsApp", { whatsapp: "9876543210" }],
    ["Message", { message: "Modified contact message." }],
    ["Consent", { consent: false }],
    ["Environment", { environment: "development" }],
    ["Test-only", { testOnly: true }],
    ["Unexpected field", { adminNotes: "Unauthorized" }],
  ];

  for (const [label, changes] of immutableChanges) {
    await check(`Lifecycle | ${label} modification blocked`, () =>
      updateDoc(reference, {
        ...readUpdate(),
        ...changes,
      }),
    );
  }

  // 17. Backend cannot update lifecycle

  await check("Lifecycle | Backend update blocked", () =>
    updateDoc(backendReference, readUpdate()),
  );

  // 18. Valid new to read

  await check("Lifecycle | New to read allowed", () => updateDoc(reference, readUpdate()), true);

  // 19–22. Invalid read transitions

  await check("Lifecycle | Repeated read blocked", () => updateDoc(reference, readUpdate()));

  await check("Lifecycle | Read to new blocked", () =>
    updateDoc(reference, {
      status: "new",
      readAt: null,
      updatedAt: serverTimestamp(),
      updatedBy: adminUid,
    }),
  );

  await check("Lifecycle | Read to resolved blocked", () => updateDoc(reference, resolveUpdate()));

  await check("Lifecycle | Read timestamp overwrite blocked", () =>
    updateDoc(reference, {
      ...replyUpdate(),
      readAt: serverTimestamp(),
    }),
  );

  // 23. Valid read to replied

  await check(
    "Lifecycle | Read to replied allowed",
    () => updateDoc(reference, replyUpdate()),
    true,
  );

  // 24–25. Invalid replied transitions

  await check("Lifecycle | Replied to read blocked", () => updateDoc(reference, readUpdate()));

  await check("Lifecycle | Reply timestamp overwrite blocked", () =>
    updateDoc(reference, {
      ...resolveUpdate(),
      repliedAt: serverTimestamp(),
    }),
  );

  // 26. Valid replied to resolved

  await check(
    "Lifecycle | Replied to resolved allowed",
    () => updateDoc(reference, resolveUpdate()),
    true,
  );

  // 27–29. Resolved message protection

  await check("Lifecycle | Resolved reopening blocked", () => updateDoc(reference, readUpdate()));

  await check("Lifecycle | Repeated resolve blocked", () => updateDoc(reference, resolveUpdate()));

  await check("Lifecycle | Admin deletion blocked", () => deleteDoc(reference));

  // 30. Final lifecycle integrity

  await check(
    "Lifecycle | Final data integrity",
    async () => {
      const snapshot = await getDoc(reference);
      const data = snapshot.data();

      if (
        !snapshot.exists() ||
        data.status !== "resolved" ||
        data.updatedBy !== adminUid ||
        !(data.createdAt instanceof Timestamp) ||
        !(data.readAt instanceof Timestamp) ||
        !(data.repliedAt instanceof Timestamp) ||
        !(data.resolvedAt instanceof Timestamp) ||
        !(data.updatedAt instanceof Timestamp) ||
        data.createdAt.toMillis() > data.readAt.toMillis() ||
        data.readAt.toMillis() > data.repliedAt.toMillis() ||
        data.repliedAt.toMillis() > data.resolvedAt.toMillis() ||
        !data.updatedAt.isEqual(data.resolvedAt)
      ) {
        throw new Error("Invalid final lifecycle.");
      }

      const expected = {
        ...contactData(PROD, data.createdAt),
        status: "resolved",
        readAt: data.readAt,
        repliedAt: data.repliedAt,
        resolvedAt: data.resolvedAt,
        updatedAt: data.resolvedAt,
        updatedBy: adminUid,
      };

      if (Object.keys(data).length !== Object.keys(expected).length) {
        throw new Error("Unexpected message fields.");
      }

      for (const [key, value] of Object.entries(expected)) {
        const matches =
          value instanceof Timestamp
            ? data[key] instanceof Timestamp && data[key].isEqual(value)
            : data[key] === value;

        if (!matches) {
          throw new Error(`Integrity failure: ${key}`);
        }
      }
    },
    true,
  );
}

// 10. Main runner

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

    for (const identity of identities()) {
      for (const name of [DEV, PROD]) {
        await testPermissions(identity, name);
      }
    }

    await testSecurity();
    await testProductionSecurity();

    const integrityPassed = await verifyIntegrity();

    await testAdminContactLifecycle();
    await testAdminPrivilegeSecurity();
    const passed = results.filter((r) => r.Passed).length;
    const failed = results.length - passed;

    const summary = {
      rulesVersion: CONFIG.rulesVersion,
      environment: "emulator",
      expectedTests: CONFIG.expectedTests,
      total: results.length,
      passed,
      failed,
      dataIntegrityPassed: integrityPassed,
      productionAccess: false,
      allPassed: results.length === CONFIG.expectedTests && failed === 0 && integrityPassed,
    };

    console.table(results);

    console.log("\nFINAL SUMMARY");
    console.log(JSON.stringify(summary, null, 2));

    if (!summary.allPassed) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("CONTACT SECURITY TEST FAILED:", error);
    process.exitCode = 1;
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }
}

await main();
