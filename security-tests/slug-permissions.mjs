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
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
} from "firebase/firestore";

import { readFileSync } from "node:fs";

// ==========================================
// DEAFJOBS.IN
// JOB AND EVENT SLUG SECURITY TEST
// VERSION 1.2.0
// LOCAL EMULATOR ONLY
// ==========================================

// const PROJECT_ID = "deafjob";
const PROJECT_ID = "demo-deafjob";
const env = await initializeTestEnvironment({
  projectId: PROJECT_ID,
  firestore: {
    host: "127.0.0.1",
    port: 8080,
    rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
  },
});

let passed = 0;
let failed = 0;

async function test(name, action) {
  try {
    await action();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(error.message);
  }
}

try {
  await env.clearFirestore();

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "admins", "slug-test-admin"), {
      active: true,
      role: "superadmin",
    });
  });

  const admin = env.authenticatedContext("slug-test-admin").firestore();

  const visitor = env.unauthenticatedContext().firestore();

  const normalUser = env.authenticatedContext("slug-test-user").firestore();

  const configurations = [
    {
      name: "JOB",
      records: "jobs",
      reservations: "job_slugs",
      owner: "jobId",
    },
    {
      name: "EVENT",
      records: "events",
      reservations: "event_slugs",
      owner: "eventId",
    },
  ];

  for (const config of configurations) {
    const { name, records, reservations, owner } = config;

    console.log(`\n========== ${name} SECURITY ==========\n`);

    const id = "test-record-1";
    const slug = "test-permanent-url";

    const record = (db, recordId = id) => doc(db, records, recordId);

    const reservation = (db, value = slug) => doc(db, reservations, value);

    function createRecord(db, recordId, value, status = "draft") {
      const batch = writeBatch(db);

      batch.set(record(db, recordId), {
        title: "Security Test",
        slug: value,
        status,
        createdAt: serverTimestamp(),
      });

      batch.set(reservation(db, value), {
        [owner]: recordId,
        createdAt: serverTimestamp(),
      });

      return batch.commit();
    }

    await test(`${name}: Admin atomic creation`, () =>
      assertSucceeds(createRecord(admin, id, slug)));

    await test(`${name}: Public draft access denied`, () => assertFails(getDoc(record(visitor))));

    await test(`${name}: Admin draft access allowed`, () => assertSucceeds(getDoc(record(admin))));

    await test(`${name}: Public reservation access denied`, () =>
      assertFails(getDoc(reservation(visitor))));

    await test(`${name}: Admin reservation access allowed`, () =>
      assertSucceeds(getDoc(reservation(admin))));

    await test(`${name}: Reservation listing denied`, () =>
      assertFails(getDocs(collection(admin, reservations))));

    await test(`${name}: Duplicate slug rejected`, () =>
      assertFails(createRecord(admin, "duplicate-record", slug)));

    await test(`${name}: Invalid slug rejected`, () =>
      assertFails(createRecord(admin, "invalid-record", "Invalid URL")));

    await test(`${name}: Missing reservation rejected`, () =>
      assertFails(
        setDoc(record(admin, "unreserved-record"), {
          title: "Unreserved",
          slug: "unreserved-url",
          status: "draft",
        }),
      ));

    await test(`${name}: Orphan reservation rejected`, () =>
      assertFails(
        setDoc(reservation(admin, "orphan-url"), {
          [owner]: "missing-record",
          createdAt: serverTimestamp(),
        }),
      ));

    await test(`${name}: Normal user creation denied`, () =>
      assertFails(createRecord(normalUser, "unauthorized-record", "unauthorized-url")));

    await test(`${name}: Title editing allowed`, () =>
      assertSucceeds(
        updateDoc(record(admin), {
          title: "Updated Security Test",
        }),
      ));

    await test(`${name}: Permanent slug change denied`, () => {
      const batch = writeBatch(admin);

      batch.update(record(admin), {
        slug: "changed-url",
      });

      batch.set(reservation(admin, "changed-url"), {
        [owner]: id,
        createdAt: serverTimestamp(),
      });

      return assertFails(batch.commit());
    });

    await test(`${name}: Reservation modification denied`, () =>
      assertFails(
        updateDoc(reservation(admin), {
          [owner]: "another-record",
        }),
      ));

    await test(`${name}: Reservation deletion denied`, () =>
      assertFails(deleteDoc(reservation(admin))));

    await test(`${name}: Admin publishing allowed`, () =>
      assertSucceeds(
        updateDoc(record(admin), {
          status: "published",
        }),
      ));

    await test(`${name}: Public published access allowed`, () =>
      assertSucceeds(getDoc(record(visitor))));

    await test(`${name}: Public slug query allowed`, () =>
      assertSucceeds(
        getDocs(
          query(
            collection(visitor, records),
            where("status", "==", "published"),
            where("slug", "==", slug),
          ),
        ),
      ));

    await test(`${name}: Unrestricted public listing denied`, () =>
      assertFails(getDocs(collection(visitor, records))));

    await test(`${name}: Public editing denied`, () =>
      assertFails(
        updateDoc(record(visitor), {
          title: "Unauthorized edit",
        }),
      ));

    await test(`${name}: Admin archiving allowed`, () =>
      assertSucceeds(
        updateDoc(record(admin), {
          status: "archived",
        }),
      ));

    await test(`${name}: Archived public access denied`, () =>
      assertFails(getDoc(record(visitor))));

    // Job deadline security tests.

    if (name === "JOB") {
      const deadlineTests = [
        ["Valid deadline and time", "2026-12-24", "18:00", true],
        ["Date only", "2026-12-24", "", true],
        ["No deadline", "", "", true],
        ["Midnight closing", "2026-12-24", "00:00", true],
        ["Invalid hour", "2026-12-24", "25:00", false],
        ["Invalid minute", "2026-12-24", "18:60", false],
        ["Invalid format", "2026-12-24", "6 PM", false],
        ["Time without date", "", "18:00", false],
        ["Invalid date format", "24/12/2026", "", false],
        ["Invalid month", "2026-13-24", "", false],
        ["Invalid day", "2026-12-32", "", false],
        ["Numeric deadline", 20261224, "", false],
        ["Numeric closing time", "2026-12-24", 1800, false],
        ["Null deadline", null, "", false],
        ["Null closing time", "2026-12-24", null, false],
      ];

      for (const [label, deadline, deadlineTime, allowed] of deadlineTests) {
        await test(`JOB: ${label}`, () => {
          const operation = updateDoc(record(admin), {
            deadline,
            deadlineTime,
          });

          return allowed ? assertSucceeds(operation) : assertFails(operation);
        });
      }

      await test("JOB: Unauthorized deadline modification denied", () =>
        assertFails(
          updateDoc(record(normalUser), {
            deadline: "2026-12-31",
            deadlineTime: "23:00",
          }),
        ));

      await test("JOB: Public deadline modification denied", () =>
        assertFails(
          updateDoc(record(visitor), {
            deadline: "2026-12-31",
            deadlineTime: "23:00",
          }),
        ));
    }

    // ==========================================
    // RESERVED SEO CATEGORY SLUG SECURITY
    // ==========================================

    const reservedCategorySlugs = [
      "government",
      "private",
      "work-from-home",
      "internships",
      "apprenticeships",
      "part-time",
    ];

    if (name === "JOB") {
      for (const reservedSlug of reservedCategorySlugs) {
        // Reject a new job and reservation in an atomic batch.
        await test(`JOB: Reserved category slug rejected (${reservedSlug})`, () =>
          assertFails(createRecord(admin, `reserved-${reservedSlug}`, reservedSlug)));

        // Isolate reservation validation using a seeded legacy record.
        await env.withSecurityRulesDisabled(async (context) => {
          await setDoc(record(context.firestore(), `legacy-reserved-${reservedSlug}`), {
            title: "Reserved Slug Security Test",
            slug: reservedSlug,
            status: "draft",
          });
        });

        await test(`JOB: Reserved slug reservation rejected (${reservedSlug})`, () =>
          assertFails(
            setDoc(reservation(admin, reservedSlug), {
              [owner]: `legacy-reserved-${reservedSlug}`,
              createdAt: serverTimestamp(),
            }),
          ));

        // Reject migration of an older job into a reserved URL.
        await env.withSecurityRulesDisabled(async (context) => {
          await setDoc(record(context.firestore(), `migration-${reservedSlug}`), {
            title: "Legacy Job Migration",
            status: "draft",
          });
        });

        await test(`JOB: Reserved slug migration rejected (${reservedSlug})`, () => {
          const batch = writeBatch(admin);

          batch.update(record(admin, `migration-${reservedSlug}`), { slug: reservedSlug });

          batch.set(reservation(admin, reservedSlug), {
            [owner]: `migration-${reservedSlug}`,
            createdAt: serverTimestamp(),
          });

          return assertFails(batch.commit());
        });

        // Similar but non-reserved slugs must remain valid.
        await test(`JOB: Safe alternative allowed (${reservedSlug}-job)`, () =>
          assertSucceeds(createRecord(admin, `safe-${reservedSlug}`, `${reservedSlug}-job`)));
      }
    }

    // Job categories must not restrict the separate event namespace.
    if (name === "EVENT") {
      for (const reservedSlug of reservedCategorySlugs) {
        await test(`EVENT: Job category slug remains allowed (${reservedSlug})`, () =>
          assertSucceeds(createRecord(admin, `event-${reservedSlug}`, reservedSlug)));
      }
    }

    // Legacy record without a permanent slug.
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(record(context.firestore(), "legacy-record"), {
        title: "Legacy Record",
        status: "published",
      });
    });

    await test(`${name}: Legacy public access allowed`, () =>
      assertSucceeds(getDoc(record(visitor, "legacy-record"))));

    await test(`${name}: Legacy slug migration allowed`, () => {
      const batch = writeBatch(admin);

      batch.update(record(admin, "legacy-record"), {
        slug: "legacy-permanent-url",
      });

      batch.set(reservation(admin, "legacy-permanent-url"), {
        [owner]: "legacy-record",
        createdAt: serverTimestamp(),
      });

      return assertSucceeds(batch.commit());
    });

    await test(`${name}: Admin record deletion allowed`, () =>
      assertSucceeds(deleteDoc(record(admin))));

    await test(`${name}: Deleted slug reuse denied`, () =>
      assertFails(createRecord(admin, "replacement-record", slug)));

    await test(`${name}: Deleted record recreation denied`, () =>
      assertFails(
        setDoc(record(admin), {
          title: "Recreated Record",
          slug,
          status: "draft",
        }),
      ));
  }
} finally {
  await env.cleanup();
}

console.log("\n========================================");
console.log("DEAFJOBS SLUG SECURITY TEST RESULTS");
console.log("========================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
console.log(`Total:  ${passed + failed}`);
console.log("========================================");

process.exitCode = failed > 0 ? 1 : 0;
