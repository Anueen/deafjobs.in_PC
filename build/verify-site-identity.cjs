// ======================================================
// DEAFJOBS.IN - SHARED SITE IDENTITY VERIFICATION
// VERSION: 1.0.0
//
// Read-only verification of generated public pages.
// ======================================================

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const { CONFIG, createOrganization, createWebsite, createFounder } = require("./site-schema.cjs");

const PUBLIC = path.resolve(__dirname, "../public");

const pages = [
  "index.html",
  "about.html",
  "contact.html",
  "jobs.html",
  "jobs/government.html",
  "jobs/private.html",
  "jobs/work-from-home.html",
  "jobs/internships.html",
  "jobs/apprenticeships.html",
  "jobs/part-time.html",
  "blog.html",
];

// Discover generated blog articles automatically.

const blogDirectory = path.join(PUBLIC, "blog");

for (const entry of fs.readdirSync(blogDirectory, {
  withFileTypes: true,
})) {
  if (!entry.isFile() || !entry.name.endsWith(".html")) {
    continue;
  }

  const html = fs.readFileSync(path.join(blogDirectory, entry.name), "utf8");

  if (html.includes("<!-- DEAFJOBS GENERATED ARTICLE -->")) {
    pages.push(`blog/${entry.name}`);
  }
}

const expected = [createOrganization(), createWebsite(), createFounder()];

let passed = 0;
let failed = 0;

// ======================================================
// PAGE VERIFICATION
// ======================================================

function verifyPage(file) {
  const html = fs.readFileSync(path.join(PUBLIC, file), "utf8");

  const blocks = [
    ...html.matchAll(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];

  assert.equal(blocks.length, 1, "Expected exactly one JSON-LD block.");

  const schema = JSON.parse(blocks[0][1]);

  assert.equal(schema["@context"], "https://schema.org");

  const graph = schema["@graph"];

  assert.ok(Array.isArray(graph), "Missing structured data graph.");

  const ids = graph.map((node) => node["@id"]);

  assert.ok(
    ids.every((id) => typeof id === "string" && id.length > 0),
    "Missing entity ID.",
  );

  assert.equal(new Set(ids).size, ids.length, "Duplicate entity IDs.");

  // Verify exact shared identity.

  for (const node of expected) {
    const actual = graph.find((item) => item["@id"] === node["@id"]);

    assert.deepEqual(actual, node, `Identity mismatch: ${node["@type"]}`);
  }

  const organization = graph.find((node) => node["@id"] === CONFIG.ORGANIZATION_ID);

  const website = graph.find((node) => node["@id"] === CONFIG.WEBSITE_ID);

  const founder = graph.find((node) => node["@id"] === CONFIG.FOUNDER_ID);

  // Verify entity relationships.

  assert.equal(website.publisher["@id"], organization["@id"]);

  assert.equal(organization.founder["@id"], founder["@id"]);

  assert.equal(founder.worksFor["@id"], organization["@id"]);

  // JobPosting must not appear on listing or blog pages.

  assert.ok(!graph.some((node) => node["@type"] === "JobPosting"), "Unexpected JobPosting entity.");

  // Generated articles must contain BlogPosting.

  if (file.startsWith("blog/")) {
    const posting = graph.find((node) => node["@type"] === "BlogPosting");

    assert.ok(posting, "Missing BlogPosting.");

    assert.equal(posting.publisher["@id"], CONFIG.ORGANIZATION_ID);
  }
}

// ======================================================
// RUN TESTS
// ======================================================

console.log("========================================");
console.log("DEAFJOBS SITE IDENTITY VERIFICATION");
console.log("Version: 1.0.0");
console.log("Mode: READ ONLY");
console.log(`Pages discovered: ${pages.length}`);
console.log("========================================");

for (const file of pages) {
  try {
    verifyPage(file);

    console.log(`PASS: public/${file}`);

    passed++;
  } catch (error) {
    console.error(`FAIL: public/${file}`);

    console.error(`Reason: ${error.message}`);

    failed++;
  }
}

console.log("========================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
console.log(`Total: ${pages.length}`);
console.log("========================================");

console.log(`SITE IDENTITY TESTS: ${passed}/${pages.length} PASSED`);

if (failed > 0) {
  process.exitCode = 1;
}
