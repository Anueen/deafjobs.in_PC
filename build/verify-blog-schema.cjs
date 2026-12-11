// ==========================================
// DEAFJOBS.IN - BLOG SCHEMA VERIFICATION
// VERSION 1.0.0
// READ ONLY - LOCAL GENERATED HTML
// ==========================================

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const { safeJson } = require("./blog-schema.cjs");

const ROOT = path.resolve(__dirname, "..");

const SITE = "https://deafjobs.in";

const BLOG_FILE = path.join(ROOT, "public", "blog.html");

const ARTICLE_DIR = path.join(ROOT, "public", "blog");

let passed = 0;
let failed = 0;

// ==========================================
// TEST RUNNER
// ==========================================

function test(name, callback) {
  try {
    callback();

    passed++;

    console.log("PASS:", name);
  } catch (error) {
    failed++;

    console.error("FAIL:", name, "-", error.message);
  }
}

// ==========================================
// EXTRACT STRUCTURED DATA
// ==========================================

function extractSchema(html) {
  const matches = [
    ...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi),
  ];

  assert.equal(matches.length, 1, "Expected exactly one JSON-LD script");

  const schema = JSON.parse(matches[0][1]);

  assert.equal(schema["@context"], "https://schema.org");

  assert.ok(Array.isArray(schema["@graph"]));

  assert.ok(
    html.indexOf(matches[0][0]) < html.toLowerCase().indexOf("</head>"),
    "Schema must be inside head",
  );

  return schema["@graph"];
}

// ==========================================
// GET UNIQUE SCHEMA NODE
// ==========================================

function getNode(graph, type) {
  const nodes = graph.filter((node) => node["@type"] === type);

  assert.equal(nodes.length, 1, `Expected one ${type}`);

  return nodes[0];
}

// ==========================================
// COMMON VALIDATION
// ==========================================

function verifyCommon(graph, canonical) {
  const organization = getNode(graph, "Organization");

  const website = getNode(graph, "WebSite");

  const breadcrumb = getNode(graph, "BreadcrumbList");

  assert.equal(organization["@id"], `${SITE}/#organization`);

  assert.equal(website["@id"], `${SITE}/#website`);

  assert.equal(website.publisher["@id"], organization["@id"]);

  assert.equal(breadcrumb["@id"], `${canonical}#breadcrumb`);

  const ids = graph.map((node) => node["@id"]);

  assert.ok(ids.every(Boolean));

  assert.equal(new Set(ids).size, ids.length, "Duplicate schema IDs");

  breadcrumb.itemListElement.forEach((item, index) => {
    assert.equal(item.position, index + 1);

    assert.ok(item.name);

    assert.equal(new URL(item.item).origin, SITE);
  });
}

// ==========================================
// LOAD GENERATED ARTICLE FILES
// ==========================================

const articleFiles = fs
  .readdirSync(ARTICLE_DIR, {
    withFileTypes: true,
  })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
  .map((entry) => {
    const filename = path.join(ARTICLE_DIR, entry.name);

    return {
      slug: entry.name.slice(0, -5),

      html: fs.readFileSync(filename, "utf8"),
    };
  })
  .filter((article) => article.html.includes("<!-- DEAFJOBS GENERATED ARTICLE -->"));

const blogHtml = fs.readFileSync(BLOG_FILE, "utf8");

console.log("\nDEAFJOBS BLOG SCHEMA VERIFICATION v1.0.0");

console.log("Generated articles:", articleFiles.length);

// ==========================================
// INDIVIDUAL ARTICLE TESTS
// ==========================================

console.log("\nARTICLE TESTS\n");

for (const article of articleFiles) {
  const canonical = `${SITE}/blog/${article.slug}`;

  test(`${article.slug}: structured data`, () => {
    const graph = extractSchema(article.html);

    verifyCommon(graph, canonical);

    const posting = getNode(graph, "BlogPosting");

    const webpage = getNode(graph, "WebPage");

    const breadcrumb = getNode(graph, "BreadcrumbList");

    assert.equal(posting["@id"], `${canonical}#article`);

    assert.equal(posting.url, canonical);

    assert.equal(webpage.url, canonical);

    assert.equal(posting.mainEntityOfPage["@id"], webpage["@id"]);

    assert.equal(webpage.mainEntity["@id"], posting["@id"]);

    assert.equal(posting.publisher["@id"], `${SITE}/#organization`);

    assert.equal(posting.inLanguage, "en-IN");

    assert.ok(posting.headline);
    assert.ok(posting.description);

    assert.match(posting.datePublished, /^\d{4}-\d{2}-\d{2}$/);

    assert.ok(Number.isFinite(Date.parse(posting.datePublished)));

    assert.equal(breadcrumb.itemListElement.length, 3);

    assert.deepEqual(
      breadcrumb.itemListElement.map((item) => item.item),
      [`${SITE}/`, `${SITE}/blog`, canonical],
    );

    assert.ok(!graph.some((node) => node["@type"] === "JobPosting"));
  });

  test(`${article.slug}: image safety`, () => {
    const graph = extractSchema(article.html);

    const posting = getNode(graph, "BlogPosting");

    if (!posting.image) return;

    assert.ok(Array.isArray(posting.image));

    for (const image of posting.image) {
      const url = new URL(image);

      assert.equal(url.protocol, "https:");

      assert.equal(url.hostname, "res.cloudinary.com");

      assert.ok(url.pathname.startsWith("/o4qwec2e/image/upload/"));

      assert.ok(!url.username);
      assert.ok(!url.password);
      assert.ok(!url.port);
    }
  });
}

// ==========================================
// BLOG LISTING TESTS
// ==========================================

console.log("\nBLOG LISTING TESTS\n");

test("Listing structured data", () => {
  const graph = extractSchema(blogHtml);

  verifyCommon(graph, `${SITE}/blog`);

  const collection = getNode(graph, "CollectionPage");

  assert.equal(collection.url, `${SITE}/blog`);

  assert.equal(collection["@id"], `${SITE}/blog#webpage`);

  assert.ok(!graph.some((node) => node["@type"] === "BlogPosting"));
});

test("Listing breadcrumb", () => {
  const graph = extractSchema(blogHtml);

  const breadcrumb = getNode(graph, "BreadcrumbList");

  assert.deepEqual(
    breadcrumb.itemListElement.map((item) => item.item),
    [`${SITE}/`, `${SITE}/blog`],
  );
});

test("ItemList and generated page consistency", () => {
  const graph = extractSchema(blogHtml);

  const cards = [...blogHtml.matchAll(/data-static-blog-article="([^"]+)"/g)].map(
    (match) => match[1],
  );

  const generated = articleFiles.map((article) => article.slug);

  assert.equal(new Set(cards).size, cards.length);

  assert.deepEqual([...cards].sort(), [...generated].sort());

  if (cards.length === 0) {
    assert.ok(!graph.some((node) => node["@type"] === "ItemList"));

    return;
  }

  const list = getNode(graph, "ItemList");

  assert.equal(list.numberOfItems, cards.length);

  assert.deepEqual(
    list.itemListElement.map((item) => item.url),
    cards.map((slug) => `${SITE}/blog/${slug}`),
  );

  list.itemListElement.forEach((item, index) => {
    assert.equal(item.position, index + 1);

    assert.ok(item.name);
  });
});

// ==========================================
// SECURITY TESTS
// ==========================================

console.log("\nSECURITY TESTS\n");

test("JSON-LD script injection protection", () => {
  const payload = {
    headline: "</script><script>alert(1)</script>",
  };

  const serialized = safeJson(payload);

  assert.ok(!serialized.includes("<"));

  assert.deepEqual(JSON.parse(serialized), payload);
});

test("Special character protection", () => {
  const payload = {
    text: "< > & \u2028 \u2029",
  };

  const serialized = safeJson(payload);

  assert.ok(!serialized.includes("<"));
  assert.ok(!serialized.includes(">"));
  assert.ok(!serialized.includes("&"));
  assert.ok(!serialized.includes("\u2028"));
  assert.ok(!serialized.includes("\u2029"));

  assert.deepEqual(JSON.parse(serialized), payload);
});

test("Dynamic article template protection", () => {
  const html = fs.readFileSync(path.join(ROOT, "public", "article.html"), "utf8");

  assert.ok(html.includes('data-article-render="dynamic"'));

  assert.ok(/<meta\b[^>]*name="robots"[^>]*content="noindex,\s*follow"/i.test(html));

  assert.ok(!html.includes('id="blogStructuredData"'));
});

// ==========================================
// FINAL RESULTS
// ==========================================

console.log("\n================================");
console.log("BLOG SCHEMA VERIFICATION RESULTS");
console.log("================================");

console.log("Articles:", articleFiles.length);

console.log("Total:", passed + failed);
console.log("Passed:", passed);
console.log("Failed:", failed);

if (failed > 0) {
  console.error("\nBLOG SCHEMA VERIFICATION: FAIL");

  process.exitCode = 1;
} else {
  console.log("\nBLOG SCHEMA VERIFICATION: PASS");
}
