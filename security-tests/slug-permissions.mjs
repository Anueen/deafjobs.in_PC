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
  deleteField,
  writeBatch,
  serverTimestamp,
} from "firebase/firestore";

import { readFileSync } from "node:fs";

// ==========================================
// DEAFJOBS.IN
// JOB, EVENT AND ARTICLE SLUG SECURITY TEST
// VERSION 1.5.0
// PUBLICATION HISTORY AND EDITORIAL TIMESTAMP SECURITY
// ARTICLE AEO CONTENT SECURITY
// LOCAL EMULATOR ONLY
// ==========================================

// const PROJECT_ID = "deafjob";
const PROJECT_ID = "demo-deafjob";
if (!PROJECT_ID.startsWith("demo-") || process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
  throw new Error("SAFETY STOP: Local Firestore emulator required.");
}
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

    const missingStatus = Symbol("missing status");
    function createRecord(db, recordId, value, status = "draft") {
      const batch = writeBatch(db);

      batch.set(record(db, recordId), {
        title: "Security Test",
        slug: value,
        ...(status === missingStatus ? {} : { status }),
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
      const statuses = ["draft", "published", "archived"];
      for (const initial of statuses) {
        const key = `status-${initial}`;
        await test(`EVENT STATUS: create ${initial}`, () =>
          assertSucceeds(createRecord(admin, key, key, initial)));
        for (const status of statuses) {
          await test(`EVENT STATUS: ${initial} to ${status}`, async () => {
            const ref = record(admin, key);
            await updateDoc(ref, { status: initial });
            await assertSucceeds(updateDoc(ref, { status }));
          });
        }
      }

      const target = record(admin, "status-draft");
      await test("EVENT STATUS: preserve status on title edit", async () => {
        const before = (await getDoc(target)).data().status;
        await assertSucceeds(updateDoc(target, { title: "Updated event" }));
        if ((await getDoc(target)).data().status !== before) {
          throw new Error("Title edit changed status");
        }
      });
      for (const [label, status] of Object.entries({
        missing: missingStatus, unknown: "cancelled", uppercase: "PUBLISHED",
        empty: "", null: null, number: 1, array: ["published"],
      })) {
        const key = `status-invalid-${label}`;
        await test(`EVENT STATUS: reject ${label} on create`, () =>
          assertFails(createRecord(admin, key, key, status)));
        await test(`EVENT STATUS: reject ${label} on update`, () =>
          assertFails(updateDoc(target, { status: status === missingStatus ? deleteField() : status })));
      }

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

  // ==========================================
  // ARTICLE PERMANENT SLUG SECURITY
  // VERSION 1.0.0
  // ==========================================

  console.log("\n========== ARTICLE SECURITY ==========\n");

  const articleSlug = "test-article-permanent-url";

  const articleRef = (db, id = articleSlug) => doc(db, "articles", id);

  const slugRef = (db, slug = articleSlug) => doc(db, "article_slugs", slug);

  const testDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  function firstPublication() {
    return {
      status: "published",
      date: testDate,
      hasBeenPublished: true,
      publishedAt: serverTimestamp(),
    };
  }

  function createArticle(db, slug, options = {}) {
    const {
      id = slug,
      owner = id,
      status = "draft",
      reservationData = {},
      articleData = {},
    } = options;

    const batch = writeBatch(db);

    batch.set(articleRef(db, id), {
      title: "Article Security Test",
      slug,
      date: testDate,
      status,
      ...(status === "published" ? firstPublication() : {}),
      createdAt: serverTimestamp(),
      ...articleData,
    });

    batch.set(slugRef(db, slug), {
      articleId: owner,
      createdAt: serverTimestamp(),
      ...reservationData,
    });

    return batch.commit();
  }

  // ==========================================
  // 1. ARTICLE CREATION
  // ==========================================

  await test("ARTICLE: Atomic creation allowed", () =>
    assertSucceeds(createArticle(admin, articleSlug)));

  await test("ARTICLE: Duplicate creation denied", () =>
    assertFails(createArticle(admin, articleSlug)));

  await test("ARTICLE: Missing reservation denied", () =>
    assertFails(
      setDoc(articleRef(admin, "missing-reservation"), {
        title: "Missing Reservation",
        slug: "missing-reservation",
        date: testDate,
        status: "draft",
      }),
    ));

  await test("ARTICLE: Mismatched document ID denied", () =>
    assertFails(
      createArticle(admin, "mismatched-slug", {
        id: "different-article-id",
      }),
    ));

  await test("ARTICLE: Incorrect reservation owner denied", () =>
    assertFails(
      createArticle(admin, "wrong-owner", {
        owner: "another-article",
      }),
    ));

  await test("ARTICLE: Invalid status denied", () =>
    assertFails(
      createArticle(admin, "invalid-status", {
        status: "unknown",
      }),
    ));

  await test("ARTICLE: Extra reservation fields denied", () =>
    assertFails(
      createArticle(admin, "extra-fields", {
        reservationData: {
          unexpected: true,
        },
      }),
    ));

  await test("ARTICLE: Forged timestamp denied", () =>
    assertFails(
      createArticle(admin, "forged-timestamp", {
        reservationData: {
          createdAt: new Date("2020-01-01"),
        },
      }),
    ));

  await test("ARTICLE: Orphan reservation denied", () =>
    assertFails(
      setDoc(slugRef(admin, "orphan-article"), {
        articleId: "orphan-article",
        createdAt: serverTimestamp(),
      }),
    ));

  // ==========================================
  // 2. SLUG VALIDATION
  // ==========================================

  const invalidArticleSlugs = [
    "ab",
    "Invalid-Slug",
    "hello world",
    "invalid--slug",
    "-leading-hyphen",
    "trailing-hyphen-",
    "a".repeat(121),
  ];

  for (const slug of invalidArticleSlugs) {
    await test(`ARTICLE: Invalid slug denied (${slug})`, () =>
      assertFails(createArticle(admin, slug)));
  }

  await test("ARTICLE: Minimum length accepted", () => assertSucceeds(createArticle(admin, "abc")));

  await test("ARTICLE: Maximum length accepted", () =>
    assertSucceeds(createArticle(admin, "a".repeat(120))));

  // ==========================================
  // 3. ACCESS CONTROL
  // ==========================================

  await test("ARTICLE: Anonymous creation denied", () =>
    assertFails(createArticle(visitor, "anonymous-article")));

  await test("ARTICLE: Normal user creation denied", () =>
    assertFails(createArticle(normalUser, "unauthorized-article")));

  await test("ARTICLE: Admin draft access allowed", () =>
    assertSucceeds(getDoc(articleRef(admin))));

  await test("ARTICLE: Public draft access denied", () => assertFails(getDoc(articleRef(visitor))));

  await test("ARTICLE: Normal user draft access denied", () =>
    assertFails(getDoc(articleRef(normalUser))));

  await test("ARTICLE: Admin reservation read allowed", () =>
    assertSucceeds(getDoc(slugRef(admin))));

  await test("ARTICLE: Public reservation read denied", () =>
    assertFails(getDoc(slugRef(visitor))));

  await test("ARTICLE: Normal user reservation read denied", () =>
    assertFails(getDoc(slugRef(normalUser))));

  await test("ARTICLE: Reservation listing denied", () =>
    assertFails(getDocs(collection(admin, "article_slugs"))));

  await test("ARTICLE: Unrestricted public listing denied", () =>
    assertFails(getDocs(collection(visitor, "articles"))));

  // ==========================================
  // 4. IMMUTABLE URL OWNERSHIP
  // ==========================================

  await test("ARTICLE: Admin title editing allowed", () =>
    assertSucceeds(
      updateDoc(articleRef(admin), {
        title: "Updated Article Title",
      }),
    ));

  await test("ARTICLE: Slug modification denied", () =>
    assertFails(
      updateDoc(articleRef(admin), {
        slug: "changed-article-url",
      }),
    ));

  await test("ARTICLE: Slug field removal denied", () =>
    assertFails(
      setDoc(articleRef(admin), {
        title: "Missing Slug",
        date: testDate,
        status: "draft",
      }),
    ));

  await test("ARTICLE: Reservation owner change denied", () =>
    assertFails(
      updateDoc(slugRef(admin), {
        articleId: "another-article",
      }),
    ));

  await test("ARTICLE: Reservation deletion denied", () => assertFails(deleteDoc(slugRef(admin))));

  await test("ARTICLE: Invalid status update denied", () =>
    assertFails(
      updateDoc(articleRef(admin), {
        status: "invalid",
      }),
    ));

  // ==========================================
  // 5. PUBLICATION LIFECYCLE
  // ==========================================

  await test("ARTICLE: Publishing allowed", () =>
    assertSucceeds(updateDoc(articleRef(admin), firstPublication())));

  await test("ARTICLE: Public published read allowed", () =>
    assertSucceeds(getDoc(articleRef(visitor))));

  await test("ARTICLE: Public published query allowed", () =>
    assertSucceeds(
      getDocs(query(collection(visitor, "articles"), where("status", "==", "published"))),
    ));

  await test("ARTICLE: Targeted public query allowed", async () => {
    const result = await assertSucceeds(
      getDocs(
        query(
          collection(visitor, "articles"),
          where("status", "==", "published"),
          where("slug", "==", articleSlug),
        ),
      ),
    );

    if (result.size !== 1) {
      throw new Error("Expected exactly one article.");
    }
  });

  await test("ARTICLE: Public editing denied", () =>
    assertFails(
      updateDoc(articleRef(visitor), {
        title: "Unauthorized edit",
      }),
    ));

  await test("ARTICLE: Normal user editing denied", () =>
    assertFails(
      updateDoc(articleRef(normalUser), {
        status: "draft",
      }),
    ));

  await test("ARTICLE: Public deletion denied", () => assertFails(deleteDoc(articleRef(visitor))));

  await test("ARTICLE: Normal user deletion denied", () =>
    assertFails(deleteDoc(articleRef(normalUser))));

  await test("ARTICLE: Archiving allowed", () =>
    assertSucceeds(
      updateDoc(articleRef(admin), {
        status: "archived",
      }),
    ));

  await test("ARTICLE: Archived public read denied", () =>
    assertFails(getDoc(articleRef(visitor))));

  await test("ARTICLE: Archived query returns no article", async () => {
    const result = await assertSucceeds(
      getDocs(
        query(
          collection(visitor, "articles"),
          where("status", "==", "published"),
          where("slug", "==", articleSlug),
        ),
      ),
    );

    if (!result.empty) {
      throw new Error("Archived article remains public.");
    }
  });

  await test("ARTICLE: Restore as draft allowed", () =>
    assertSucceeds(
      updateDoc(articleRef(admin), {
        status: "draft",
      }),
    ));

  await test("ARTICLE: Restored draft remains private", () =>
    assertFails(getDoc(articleRef(visitor))));

  await test("ARTICLE: Republish allowed", () =>
    assertSucceeds(
      updateDoc(articleRef(admin), {
        status: "published",
      }),
    ));

  // ==========================================
  // 6. EXISTING ARTICLE MIGRATION
  // ==========================================

  const legacySlug = "legacy-article-url";

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(articleRef(context.firestore(), legacySlug), {
      title: "Existing Article",
      slug: legacySlug,
      date: "2020-01-01",
      status: "published",
    });
  });

  await test("ARTICLE: Existing public article readable", () =>
    assertSucceeds(getDoc(articleRef(visitor, legacySlug))));

  await test("ARTICLE: Unmigrated editing denied", () =>
    assertFails(
      updateDoc(articleRef(admin, legacySlug), {
        title: "Unmigrated edit",
        hasBeenPublished: true,
      }),
    ));

  await test("ARTICLE: Unmigrated deletion denied", () =>
    assertFails(deleteDoc(articleRef(admin, legacySlug))));

  await test("ARTICLE: Unauthorized migration denied", () =>
    assertFails(
      setDoc(slugRef(normalUser, legacySlug), {
        articleId: legacySlug,
        createdAt: serverTimestamp(),
      }),
    ));

  await test("ARTICLE: Existing slug migration allowed", () =>
    assertSucceeds(
      setDoc(slugRef(admin, legacySlug), {
        articleId: legacySlug,
        createdAt: serverTimestamp(),
      }),
    ));

  await test("ARTICLE: Migrated article editing allowed", () =>
    assertSucceeds(
      updateDoc(articleRef(admin, legacySlug), {
        title: "Migrated Article",
        hasBeenPublished: true,
      }),
    ));

  await test("ARTICLE: Repeated migration denied", () =>
    assertFails(
      setDoc(slugRef(admin, legacySlug), {
        articleId: legacySlug,
        createdAt: serverTimestamp(),
      }),
    ));

  // ==========================================
  // 7. PERMANENT DELETION PROTECTION
  // ==========================================

  await test("ARTICLE: Admin deletion allowed", () => assertSucceeds(deleteDoc(articleRef(admin))));

  await test("ARTICLE: Deleted article no longer exists", async () => {
    const snapshot = await assertSucceeds(getDoc(articleRef(admin)));

    if (snapshot.exists()) {
      throw new Error("Article was not deleted.");
    }
  });

  await test("ARTICLE: Reservation survives deletion", async () => {
    const snapshot = await assertSucceeds(getDoc(slugRef(admin)));

    if (!snapshot.exists() || snapshot.data().articleId !== articleSlug) {
      throw new Error("Permanent reservation was lost.");
    }
  });

  await test("ARTICLE: Deleted slug reuse denied", () =>
    assertFails(createArticle(admin, articleSlug)));

  await test("ARTICLE: Direct recreation denied", () =>
    assertFails(
      setDoc(articleRef(admin), {
        title: "Recreated Article",
        slug: articleSlug,
        date: testDate,
        status: "draft",
      }),
    ));

  await test("ARTICLE: Deleted slug reservation removal denied", () =>
    assertFails(deleteDoc(slugRef(admin))));
  // ==========================================
  // 8. ARTICLE AEO CONTENT SECURITY
  // ==========================================
  console.log("\n========== ARTICLE AEO SECURITY ==========\n");
  const aeoSlug = "test-article-aeo-security";
  const takeaways = Array.from({ length: 6 }, (_, i) => `Takeaway ${i + 1}`);
  const faqs = Array.from({ length: 10 }, (_, i) => ({
    question: `Question ${i + 1}?`,
    answer: `Answer ${i + 1}.`,
  }));
  const validAEO = { answerSummary: "Useful answer.", keyTakeaways: takeaways, faqs };
  const cases = [
    ["Complete valid content", validAEO, true],
    ["Empty optional fields", { answerSummary: "", keyTakeaways: [], faqs: [] }, true],
    ["Summary 600", { answerSummary: "a".repeat(600) }, true],
    ["Summary 601", { answerSummary: "a".repeat(601) }, false],
    ["Summary number", { answerSummary: 123 }, false],
    ["Summary null", { answerSummary: null }, false],
    ["Summary map", { answerSummary: { text: "Invalid" } }, false],
    ["Six takeaways", { keyTakeaways: takeaways }, true],
    ["Seven takeaways", { keyTakeaways: [...takeaways, "Extra"] }, false],
    ["Takeaway 200", { keyTakeaways: ["a".repeat(200)] }, true],
    ["Takeaway 201", { keyTakeaways: ["a".repeat(201)] }, false],
    ["Takeaway number", { keyTakeaways: [123] }, false],
    ["Takeaway empty", { keyTakeaways: [""] }, false],
    ["Takeaway whitespace", { keyTakeaways: ["   "] }, false],
    ["Takeaway multiline", { keyTakeaways: ["First\nSecond"] }, true],
    ["Takeaways string", { keyTakeaways: "Invalid" }, false],
    ["Takeaways null", { keyTakeaways: null }, false],
    ["Ten FAQs", { faqs }, true],
    ["Eleven FAQs", { faqs: [...faqs, faqs[0]] }, false],
    ["Question 200", { faqs: [{ question: "a".repeat(200), answer: "Answer" }] }, true],
    ["Question 201", { faqs: [{ question: "a".repeat(201), answer: "Answer" }] }, false],
    ["Answer 1000", { faqs: [{ question: "Question?", answer: "a".repeat(1000) }] }, true],
    ["Answer 1001", { faqs: [{ question: "Question?", answer: "a".repeat(1001) }] }, false],
    ["Missing question", { faqs: [{ answer: "Answer" }] }, false],
    ["Missing answer", { faqs: [{ question: "Question?" }] }, false],
    ["Extra FAQ field", { faqs: [{ ...faqs[0], unexpected: true }] }, false],
    ["Empty question", { faqs: [{ question: "", answer: "Answer" }] }, false],
    ["Empty answer", { faqs: [{ question: "Question?", answer: "" }] }, false],
    ["Whitespace question", { faqs: [{ question: "   ", answer: "Answer" }] }, false],
    ["Whitespace answer", { faqs: [{ question: "Question?", answer: " \n\t" }] }, false],
    ["FAQ number", { faqs: [123] }, false],
    ["FAQ null", { faqs: [null] }, false],
    ["Question number", { faqs: [{ question: 123, answer: "Answer" }] }, false],
    ["Answer number", { faqs: [{ question: "Question?", answer: 123 }] }, false],
    ["FAQs string", { faqs: "Invalid" }, false],
    ["FAQs null", { faqs: null }, false],
  ];
  for (let i = 0; i < takeaways.length; i++) {
    cases.push([
      `Invalid takeaway position ${i + 1}`,
      { keyTakeaways: takeaways.map((v, j) => (i === j ? 123 : v)) },
      false,
    ]);
  }
  for (let i = 0; i < faqs.length; i++) {
    cases.push([
      `Invalid FAQ position ${i + 1}`,
      { faqs: faqs.map((v, j) => (i === j ? { question: "Missing answer?" } : v)) },
      false,
    ]);
  }
  await test("AEO: Create without optional fields", () =>
    assertSucceeds(createArticle(admin, aeoSlug)));
  for (const [i, [label, articleData, allowed]] of cases.entries()) {
    await test(`AEO CREATE: ${label}`, () => {
      const operation = createArticle(admin, `aeo-create-${i}`, { articleData });
      return allowed ? assertSucceeds(operation) : assertFails(operation);
    });
    await test(`AEO UPDATE: ${label}`, () => {
      const operation = updateDoc(articleRef(admin, aeoSlug), articleData);
      return allowed ? assertSucceeds(operation) : assertFails(operation);
    });
  }
  await test("AEO: Normal user update denied", () =>
    assertFails(updateDoc(articleRef(normalUser, aeoSlug), validAEO)));
  await test("AEO: Anonymous update denied", () =>
    assertFails(updateDoc(articleRef(visitor, aeoSlug), validAEO)));
  await test("AEO: Normal user create denied", () =>
    assertFails(createArticle(normalUser, "aeo-user-create", { articleData: validAEO })));
  await test("AEO: Anonymous create denied", () =>
    assertFails(createArticle(visitor, "aeo-public-create", { articleData: validAEO })));
  await test("AEO: Publish valid content", () =>
    assertSucceeds(updateDoc(articleRef(admin, aeoSlug), { ...validAEO, ...firstPublication() })));
  await test("AEO: Public published content readable", async () => {
    const snapshot = await assertSucceeds(getDoc(articleRef(visitor, aeoSlug)));
    if (
      !snapshot.exists() ||
      snapshot.data().answerSummary !== validAEO.answerSummary ||
      snapshot.data().faqs.length !== 10
    )
      throw new Error("Published AEO content mismatch.");
  });
  await test("AEO: Archive valid content", () =>
    assertSucceeds(updateDoc(articleRef(admin, aeoSlug), { status: "archived" })));
  await test("AEO: Archived content private", () =>
    assertFails(getDoc(articleRef(visitor, aeoSlug))));
  // ==========================================
  // 9. PUBLICATION HISTORY AND EDITORIAL DATES
  // ==========================================
  console.log("\n========== ARTICLE DATE SECURITY ==========\n");
  const oldDate = new Date("2020-01-01T00:00:00Z");
  const futureDate = new Date("2999-01-01T00:00:00Z");
  const dateSlug = "date-security-draft";
  const dateRef = articleRef(admin, dateSlug);
  const createDateCases = [
    ["Draft with valid date", "draft", {}, true],
    ["Invalid date format", "draft", { date: "01/01/2020" }, false],
    ["Numeric date", "draft", { date: 123 }, false],
    ["Null date", "draft", { date: null }, false],
    ["Draft forged history", "draft", { hasBeenPublished: true }, false],
    ["Draft publication timestamp", "draft", { publishedAt: serverTimestamp() }, false],
    ["Draft editorial timestamp", "draft", { contentUpdatedAt: serverTimestamp() }, false],
    ["Direct first publication", "published", {}, true],
    ["Published missing history flag", "published", { hasBeenPublished: false }, false],
    ["Published null timestamp", "published", { publishedAt: null }, false],
    ["Published forged timestamp", "published", { publishedAt: oldDate }, false],
    ["Published future timestamp", "published", { publishedAt: futureDate }, false],
    [
      "Published editorial timestamp on creation",
      "published",
      { contentUpdatedAt: serverTimestamp() },
      false,
    ],
    ["Maximum AEO plus first publication", "published", validAEO, true],
  ];
  for (const [i, [label, status, articleData, allowed]] of createDateCases.entries()) {
    await test(`DATE CREATE: ${label}`, () => {
      const op = createArticle(admin, `date-create-${i}`, { status, articleData });
      return allowed ? assertSucceeds(op) : assertFails(op);
    });
  }
  await test("DATE: Create lifecycle draft", () => assertSucceeds(createArticle(admin, dateSlug)));
  await test("DATE: Draft date mutation denied", () =>
    assertFails(updateDoc(dateRef, { date: "2020-01-01" })));
  await test("DATE: Draft cannot set editorial timestamp", () =>
    assertFails(
      updateDoc(dateRef, { title: "Draft revision", contentUpdatedAt: serverTimestamp() }),
    ));
  await test("DATE: Publish without history denied", () =>
    assertFails(updateDoc(dateRef, { status: "published" })));
  await test("DATE: First publication with maximum AEO allowed", () =>
    assertSucceeds(updateDoc(dateRef, { ...firstPublication(), ...validAEO })));
  let originalPublication;
  await test("DATE: First publication metadata stored", async () => {
    const snap = await assertSucceeds(getDoc(dateRef));
    originalPublication = snap.data();
    if (
      originalPublication.status !== "published" ||
      originalPublication.date !== testDate ||
      originalPublication.hasBeenPublished !== true ||
      !originalPublication.publishedAt?.toDate ||
      "contentUpdatedAt" in originalPublication
    )
      throw new Error("Invalid first publication metadata");
  });
  const deniedUpdates = [
    ["Change original date", { date: "2020-01-01" }],
    ["Remove original date", { date: deleteField() }],
    ["Reset publication timestamp", { publishedAt: oldDate }],
    ["Remove publication timestamp", { publishedAt: deleteField() }],
    ["Remove history flag", { hasBeenPublished: deleteField() }],
    ["Reset history flag", { hasBeenPublished: false }],
    ["Timestamp without editorial change", { contentUpdatedAt: serverTimestamp() }],
    ["Timestamp on featured toggle", { featured: true, contentUpdatedAt: serverTimestamp() }],
    ["Forged editorial timestamp", { title: "Forged", contentUpdatedAt: oldDate }],
    ["Future editorial timestamp", { title: "Future", contentUpdatedAt: futureDate }],
    ["Null editorial timestamp", { title: "Null", contentUpdatedAt: null }],
  ];
  for (const [label, patch] of deniedUpdates) {
    await test(`DATE UPDATE: ${label}`, () => assertFails(updateDoc(dateRef, patch)));
  }
  await test("DATE: Valid editorial revision with maximum AEO", () =>
    assertSucceeds(
      updateDoc(dateRef, { title: "Revised article", contentUpdatedAt: serverTimestamp() }),
    ));
  let editorialTimestamp;
  await test("DATE: Editorial timestamp readable and publication preserved", async () => {
    const snap = await assertSucceeds(getDoc(articleRef(visitor, dateSlug)));
    const data = snap.data();
    editorialTimestamp = data.contentUpdatedAt;
    if (
      !editorialTimestamp?.toDate ||
      !originalPublication?.publishedAt?.isEqual(data.publishedAt) ||
      data.date !== originalPublication.date ||
      editorialTimestamp.toMillis() < data.publishedAt.toMillis()
    )
      throw new Error("Editorial revision metadata mismatch");
  });
  await test("DATE: Remove editorial timestamp denied", () =>
    assertFails(updateDoc(dateRef, { contentUpdatedAt: deleteField() })));
  await test("DATE: Normal user editorial revision denied", () =>
    assertFails(
      updateDoc(articleRef(normalUser, dateSlug), {
        title: "Unauthorized",
        contentUpdatedAt: serverTimestamp(),
      }),
    ));
  await test("DATE: Anonymous editorial revision denied", () =>
    assertFails(
      updateDoc(articleRef(visitor, dateSlug), {
        title: "Unauthorized",
        contentUpdatedAt: serverTimestamp(),
      }),
    ));
  await test("DATE: Featured toggle allowed", () =>
    assertSucceeds(updateDoc(dateRef, { featured: true, updatedAt: serverTimestamp() })));
  await test("DATE: Archive allowed", () =>
    assertSucceeds(updateDoc(dateRef, { status: "archived", updatedAt: serverTimestamp() })));
  await test("DATE: Restore draft allowed", () =>
    assertSucceeds(updateDoc(dateRef, { status: "draft", updatedAt: serverTimestamp() })));
  await test("DATE: Republish without resetting dates", () =>
    assertSucceeds(updateDoc(dateRef, { status: "published", updatedAt: serverTimestamp() })));
  await test("DATE: All dates preserved after lifecycle", async () => {
    const snap = await assertSucceeds(getDoc(dateRef));
    const data = snap.data();
    if (
      data.status !== "published" ||
      data.hasBeenPublished !== true ||
      data.date !== originalPublication?.date ||
      !originalPublication?.publishedAt?.isEqual(data.publishedAt) ||
      !editorialTimestamp?.isEqual(data.contentUpdatedAt)
    )
      throw new Error("Lifecycle reset editorial dates");
  });
  await test("DATE: Legacy history flag preserved without inventing publishedAt", async () => {
    const snap = await assertSucceeds(getDoc(articleRef(admin, legacySlug)));
    const data = snap.data();
    if (data.date !== "2020-01-01" || data.hasBeenPublished !== true || "publishedAt" in data)
      throw new Error("Legacy publication hiXstory mismatch");
  });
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
