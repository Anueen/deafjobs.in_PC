// ======================================================
// DEAFJOBS.IN - STATIC PAGE IDENTITY GENERATOR
// VERSION: 1.0.0
//
// Updates:
//   public/index.html
//   public/about.html
//   public/contact.html
//
// No additional packages or network requests.
// ======================================================

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const { CONFIG, createOrganization, createWebsite, createFounder } = require("./site-schema.cjs");

// ======================================================
// TARGET PAGES
// ======================================================

const PAGES = [
  {
    file: "index.html",
    url: `${CONFIG.SITE_URL}/`,
    type: "WebPage",
  },
  {
    file: "about.html",
    url: `${CONFIG.SITE_URL}/about`,
    type: "AboutPage",
  },
  {
    file: "contact.html",
    url: `${CONFIG.SITE_URL}/contact`,
    type: "ContactPage",
  },
];

const PUBLIC_DIR = path.resolve(__dirname, "../public");

const CHECK_ONLY = process.argv.includes("--check");

// ======================================================
// SAFE JSON SERIALIZATION
// ======================================================

function safeJson(value) {
  return JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// ======================================================
// READ EXISTING STRUCTURED DATA
// ======================================================

function readSchema(html, page) {
  const pattern =
    /(<script\b[^>]*type=["']application\/ld\+json["'][^>]*>)([\s\S]*?)(<\/script>)/gi;

  const blocks = [...html.matchAll(pattern)];

  const parsedBlocks = blocks.map((block) => ({
    block,
    schema: JSON.parse(block[2]),
  }));

  const identityBlocks = parsedBlocks.filter(
    ({ schema }) =>
      Array.isArray(schema?.["@graph"]) &&
      schema["@graph"].some((node) => node?.["@id"] === `${page.url}#webpage`),
  );

  assert.equal(identityBlocks.length, 1, `${page.file}: Expected exactly one site identity graph.`);

  const { block, schema } = identityBlocks[0];
  assert.equal(schema["@context"], "https://schema.org");

  assert.ok(Array.isArray(schema["@graph"]), `${page.file}: Missing schema graph.`);

  const ids = schema["@graph"].map((node) => node["@id"]);

  assert.ok(
    ids.every((id) => typeof id === "string" && id.length > 0),
    `${page.file}: Missing entity ID.`,
  );

  assert.equal(new Set(ids).size, ids.length, `${page.file}: Duplicate entity IDs.`);

  const pageNode = schema["@graph"].find((node) => node["@id"] === `${page.url}#webpage`);

  assert.ok(pageNode, `${page.file}: Missing page entity.`);

  assert.equal(pageNode["@type"], page.type);

  assert.equal(pageNode.url, page.url);

  return { block, schema };
}

// ======================================================
// SHARED IDENTITY
// ======================================================

function updateIdentity(schema) {
  const replacements = new Map([
    [CONFIG.ORGANIZATION_ID, createOrganization()],
    [CONFIG.WEBSITE_ID, createWebsite()],
    [CONFIG.FOUNDER_ID, createFounder()],
  ]);

  const seen = new Set();

  const graph = schema["@graph"].map((node) => {
    const id = node["@id"];

    if (!replacements.has(id)) {
      return node;
    }

    const replacement = replacements.get(id);

    assert.equal(node["@type"], replacement["@type"], `Unexpected entity type: ${id}`);

    seen.add(id);

    return replacement;
  });

  for (const [id, node] of replacements) {
    if (!seen.has(id)) {
      graph.push(node);
    }
  }

  return {
    ...schema,
    "@graph": graph,
  };
}

// ======================================================
// VERIFY IDENTITY
// ======================================================

function verifyIdentity(schema) {
  const graph = schema["@graph"];

  const expected = [createOrganization(), createWebsite(), createFounder()];

  for (const node of expected) {
    const actual = graph.find((item) => item["@id"] === node["@id"]);

    assert.deepEqual(actual, node);
  }
}

// ======================================================
// PREPARE PAGE
// ======================================================

function preparePage(page) {
  const file = path.join(PUBLIC_DIR, page.file);

  const html = fs.readFileSync(file, "utf8");

  const { block, schema } = readSchema(html, page);

  if (CHECK_ONLY) {
    verifyIdentity(schema);

    return {
      file,
      html,
      changed: false,
      page,
    };
  }

  const updated = updateIdentity(schema);

  verifyIdentity(updated);

  const eol = html.includes("\r\n") ? "\r\n" : "\n";

  const json = safeJson(updated).replace(/\n/g, eol);

  const replacement = block[1] + eol + json + eol + block[3];

  const output =
    html.slice(0, block.index) + replacement + html.slice(block.index + block[0].length);

  const result = readSchema(output, page);

  verifyIdentity(result.schema);

  // Confirm all page-specific entities remain unchanged.
  const sharedIds = new Set([CONFIG.ORGANIZATION_ID, CONFIG.WEBSITE_ID, CONFIG.FOUNDER_ID]);

  assert.deepEqual(
    result.schema["@graph"].filter((node) => !sharedIds.has(node["@id"])),
    schema["@graph"].filter((node) => !sharedIds.has(node["@id"])),
  );

  return {
    file,
    html: output,
    changed: output !== html,
    page,
  };
}

// ======================================================
// MAIN
// ======================================================

// ======================================================
// GENERATE BROWSER IDENTITY MODULE
// ======================================================

function generateBrowserIdentity() {
  const file = path.join(PUBLIC_DIR, "js", "site-schema.js");

  const source = [
    "// DEAFJOBS.IN - GENERATED SITE IDENTITY",
    "// Do not edit manually.",
    "// Source: public/data/site-identity.json",
    "",
    `const organization = ${safeJson(createOrganization())};`,
    "",
    `const website = ${safeJson(createWebsite())};`,
    "",
    `const founder = ${safeJson(createFounder())};`,
    "",
    "export function createOrganization() {",
    "  return structuredClone(organization);",
    "}",
    "",
    "export function createWebsite() {",
    "  return structuredClone(website);",
    "}",
    "",
    "export function createFounder() {",
    "  return structuredClone(founder);",
    "}",
    "",
  ].join("\n");

  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";

  if (CHECK_ONLY) {
    assert.equal(existing, source, "Browser identity module is missing or outdated.");

    console.log("PASS: public/js/site-schema.js");

    return;
  }

  if (existing !== source) {
    fs.writeFileSync(file, source, "utf8");

    console.log("UPDATED: public/js/site-schema.js");
  } else {
    console.log("PASS: public/js/site-schema.js");
  }
}

// ======================================================
// MAIN
// ======================================================

function main() {
  console.log("===== DEAFJOBS STATIC SITE SCHEMA =====");

  console.log("Version: 1.0.0");

  console.log(`Mode: ${CHECK_ONLY ? "CHECK ONLY" : "GENERATE"}`);

  // Validate all pages before writing any files.

  const prepared = PAGES.map(preparePage);

  generateBrowserIdentity();

  let changed = 0;

  for (const item of prepared) {
    if (item.changed && !CHECK_ONLY) {
      fs.writeFileSync(item.file, item.html, "utf8");

      changed++;

      console.log(`UPDATED: public/${item.page.file}`);
    } else {
      console.log(`PASS: public/${item.page.file}`);
    }
  }

  console.log(`Files changed: ${changed}`);

  console.log(`STATIC SITE IDENTITY: ${prepared.length}/${PAGES.length} PASSED`);
}

try {
  main();
} catch (error) {
  console.error("STATIC SITE IDENTITY: FAILED");

  console.error(error.message);

  process.exitCode = 1;
}
