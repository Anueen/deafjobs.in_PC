import fs from "node:fs";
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
} from "firebase/firestore";

const PROJECT_ID = "demo-deafjobs-audit";
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
  throw new Error("Safety stop: local emulator required.");
const restricted = [
  "ePGaYzl1hTNrcxtbNthjY4JXyl2",
  "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
  "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
  "4KuGpJ0NJic82a3pwxQJkzbM9al2",
];
const roles = [
  ["audit-test-admin", true, "superadmin"],
  ["audit-test-inactive", false, "superadmin"],
  ["audit-test-editor", true, "editor"],
  ...restricted.map((uid) => [uid, true, "superadmin"]),
];
const collections = ["audit_logs_test", "audit_logs"];
let env,
  passed = 0,
  failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("PASS | " + name);
  } catch (e) {
    failed++;
    console.error("FAIL | " + name, e.message);
  }
}
try {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: "127.0.0.1", port: 8080, rules: fs.readFileSync("firestore.rules", "utf8") },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, active, role] of roles) await setDoc(doc(db, "admins", uid), { active, role });
    for (const c of collections)
      await setDoc(doc(db, c, "fixture"), {
        auditId: "fixture",
        actorUid: "audit-test-admin",
        module: "jobs",
        action: "update",
        targetId: "fictional-job",
        outcome: "success",
        createdAt: serverTimestamp(),
        environment: c.endsWith("_test") ? "development" : "production",
        schemaVersion: 1,
      });
  });
  const actors = [
    ...roles.map(([uid]) => [uid, env.authenticatedContext(uid).firestore()]),
    ["ordinary", env.authenticatedContext("audit-test-ordinary").firestore()],
    ["anonymous", env.unauthenticatedContext().firestore()],
  ];
  for (const c of collections) {
    for (const [name, db] of actors) {
      const ref = doc(db, c, "fixture");
      const read = name === "audit-test-admin" ? assertSucceeds : assertFails;
      await test(`${c} | ${name} | get`, () => read(getDoc(ref)));
      await test(`${c} | ${name} | list`, () => read(getDocs(collection(db, c))));
      await test(`${c} | ${name} | create denied`, () =>
        assertFails(setDoc(doc(db, c, "new-fixture"), { action: "update" })));
      await test(`${c} | ${name} | update denied`, () =>
        assertFails(updateDoc(ref, { outcome: "failure" })));
      await test(`${c} | ${name} | delete denied`, () => assertFails(deleteDoc(ref)));
    }
  }
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), "admins", "audit-test-admin"), { active: false });
  });
  for (const c of collections) {
    const db = actors[0][1];
    await test(`${c} | revoked admin get denied`, () => assertFails(getDoc(doc(db, c, "fixture"))));
    await test(`${c} | revoked admin list denied`, () => assertFails(getDocs(collection(db, c))));
  }
} catch (e) {
  failed++;
  console.error("SETUP ERROR", e);
} finally {
  if (env) await env.cleanup();
  console.log(`Total: ${passed + failed}\nPassed: ${passed}\nFailed: ${failed}`);
  if (failed) process.exitCode = 1;
}
