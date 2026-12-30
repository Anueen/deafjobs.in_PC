"use strict";

const fs = require("node:fs");
const path = require("node:path");

const SITE = "https://deafjobs.in";
const PUBLIC = path.resolve(__dirname, "../public");
const NS = "http://www.sitemaps.org/schemas/sitemap/0.9";

const PAGES = [
  "/",
  "/jobs",
  "/jobs/government",
  "/jobs/private",
  "/jobs/work-from-home",
  "/jobs/internships",
  "/jobs/apprenticeships",
  "/jobs/part-time",
  "/events",
  "/about",
  "/employers",
  "/blog",
  "/contact",
  "/privacy",
  "/terms",
];
const ACADEMY_PAGES = ["/learn-english", "/english-demo"];

const CHILDREN = ["sitemap-pages.xml", "sitemap-jobs.xml", "sitemap-blog.xml"];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function validSlug(slug) {
  return slug.length >= 3 && slug.length <= 120 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
}

function validLastmod(value) {
  if (typeof value !== "string") return "";

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00+05:30`);

    if (!Number.isFinite(date.getTime())) return "";

    const day = new Date(`${value}T00:00:00Z`);

    if (day.toISOString().slice(0, 10) !== value) {
      return "";
    }

    return date.getTime() <= Date.now() ? value : "";
  }

  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return "";
  }

  const date = new Date(value);

  return Number.isFinite(date.getTime()) && date.getTime() <= Date.now() ? date.toISOString() : "";
}

function readAttribute(tag, name) {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "i");

  return tag.match(pattern)?.[2] || "";
}
function collectAcademyPages() {
  const entries = [];

  for (const page of ACADEMY_PAGES) {
    const url = `${SITE}${page}`;
    const filename = `${page.slice(1)}.html`;
    const filepath = path.join(PUBLIC, filename);

    if (!fs.existsSync(filepath)) {
      throw new Error(`Missing Academy page: ${filename}`);
    }

    const html = fs.readFileSync(filepath, "utf8");

    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];

    if (!head) {
      throw new Error(`Missing HTML head: ${url}`);
    }

    // Validate canonical URL.
    const canonicals = (head.match(/<link\b[^>]*>/gi) || []).filter(
      (tag) => readAttribute(tag, "rel").toLowerCase() === "canonical",
    );

    if (canonicals.length !== 1 || readAttribute(canonicals[0], "href") !== url) {
      throw new Error(`Academy canonical mismatch: ${url}`);
    }

    // Check indexing directives.
    const robots = (head.match(/<meta\b[^>]*>/gi) || []).filter((tag) =>
      ["robots", "googlebot"].includes(readAttribute(tag, "name").toLowerCase()),
    );

    const directives = robots
      .map((tag) => readAttribute(tag, "content"))
      .join(",")
      .toLowerCase()
      .split(/[\s,]+/);

    // Exclude pages that are not ready for indexing.
    if (directives.includes("noindex") || directives.includes("none")) {
      console.log(`SKIPPED (noindex): ${url}`);
      continue;
    }

    entries.push({
      loc: url,
    });

    console.log(`ACADEMY PAGE INCLUDED: ${url}`);
  }

  return entries;
}
function getBlogLastmod(head) {
  const scripts = head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);

  for (const script of scripts) {
    if (readAttribute(script[1], "type") !== "application/ld+json") {
      continue;
    }

    const schema = JSON.parse(script[2]);

    const nodes = Array.isArray(schema["@graph"]) ? schema["@graph"] : [schema];

    const article = nodes.find((node) => node["@type"] === "BlogPosting");

    if (article) {
      return validLastmod(article.dateModified) || validLastmod(article.datePublished);
    }
  }

  return "";
}

function collectGeneratedPages(folder, marker) {
  const directory = path.join(PUBLIC, folder);
  const entries = [];

  if (!fs.existsSync(directory)) {
    throw new Error(`Missing directory: ${folder}`);
  }

  const files = fs.readdirSync(directory, {
    withFileTypes: true,
  });

  for (const file of files) {
    if (!file.isFile()) continue;
    if (!file.name.endsWith(".html")) continue;

    const html = fs.readFileSync(path.join(directory, file.name), "utf8");

    // Exclude manual and category pages.
    if (!html.includes(marker)) continue;

    const slug = file.name.slice(0, -5);

    if (!validSlug(slug)) {
      throw new Error(`Invalid slug: ${file.name}`);
    }

    const url = `${SITE}/${folder}/${slug}`;

    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];

    if (!head) {
      throw new Error(`Missing HTML head: ${url}`);
    }

    const canonicals = (head.match(/<link\b[^>]*>/gi) || []).filter(
      (tag) => readAttribute(tag, "rel").toLowerCase() === "canonical",
    );

    if (canonicals.length !== 1 || readAttribute(canonicals[0], "href") !== url) {
      throw new Error(`Canonical mismatch: ${url}`);
    }

    const robots = (head.match(/<meta\b[^>]*>/gi) || []).filter((tag) =>
      ["robots", "googlebot"].includes(readAttribute(tag, "name").toLowerCase()),
    );

    const directives = robots
      .map((tag) => readAttribute(tag, "content"))
      .join(",")
      .toLowerCase()
      .split(/[\s,]+/);

    // Exclude non-indexable jobs without blocking deployment.
    if (directives.includes("noindex") || directives.includes("none")) {
      if (folder === "jobs") {
        console.log(`SKIPPED NON-INDEXABLE JOB: ${url}`);
        continue;
      }

      throw new Error(`Non-indexable page: ${url}`);
    }
    entries.push({
      loc: url,
      lastmod: folder === "blog" ? getBlogLastmod(head) : "",
    });
  }

  return entries.sort((a, b) => a.loc.localeCompare(b.loc));
}

function createUrlSet(entries) {
  const unique = new Set();

  const rows = entries.map((entry) => {
    if (unique.has(entry.loc)) {
      throw new Error(`Duplicate URL: ${entry.loc}`);
    }

    unique.add(entry.loc);

    return [
      "  <url>",
      `    <loc>${escapeXml(entry.loc)}</loc>`,
      ...(entry.lastmod ? [`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`] : []),
      "  </url>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<urlset xmlns="${NS}">`,
    ...rows,
    "</urlset>",
    "",
  ].join("\n");
}

function createSitemapIndex() {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<sitemapindex xmlns="${NS}">`,
    ...CHILDREN.map(
      (file) => `  <sitemap>\n` + `    <loc>${SITE}/${file}</loc>\n` + `  </sitemap>`,
    ),
    "</sitemapindex>",
    "",
  ].join("\n");
}

function generateSitemaps() {
  console.log("\nDEAFJOBS SITEMAP GENERATOR v1.1.1");

  const academyPages = collectAcademyPages();

  const pages = [
    ...PAGES.map((page) => ({
      loc: `${SITE}${page}`,
    })),
    ...academyPages,
  ];

  const jobs = collectGeneratedPages("jobs", "<!-- DEAFJOBS GENERATED JOB PAGE -->");

  const blog = collectGeneratedPages("blog", "<!-- DEAFJOBS GENERATED ARTICLE -->");

  // Prepare all XML before writing any files.
  const outputs = {
    "sitemap-pages.xml": createUrlSet(pages),
    "sitemap-jobs.xml": createUrlSet(jobs),
    "sitemap-blog.xml": createUrlSet(blog),
    "sitemap.xml": createSitemapIndex(),
  };

  for (const [filename, content] of Object.entries(outputs)) {
    fs.writeFileSync(path.join(PUBLIC, filename), content, "utf8");

    console.log(`GENERATED: ${filename}`);
  }

  console.log("\n================================");
  console.log("SITEMAP GENERATION RESULTS");
  console.log("================================");

  console.log("Core static pages:", PAGES.length);
  console.log("Academy pages:", academyPages.length);
  console.log("Total static pages:", pages.length);
  console.log("Jobs:", jobs.length);
  console.log("Blog articles:", blog.length);

  console.log("Total URLs:", pages.length + jobs.length + blog.length);

  console.log("SITEMAP GENERATION: PASS");
}

try {
  generateSitemaps();
} catch (error) {
  console.error("\nSITEMAP GENERATION: FAIL");
  console.error(error.message);
  process.exitCode = 1;
}
