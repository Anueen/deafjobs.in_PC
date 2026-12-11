"use strict";

// ==========================================
// DEAFJOBS INDEXNOW MANIFEST v1.0.0
// Read-only URL fingerprint generator
// ==========================================

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const SITE = "https://deafjobs.in";
const PUBLIC = path.resolve(__dirname, "../public");

const SOURCES = [
  {
    sitemap: "sitemap-jobs.xml",
    folder: "jobs",
    marker: "<!-- DEAFJOBS GENERATED JOB PAGE -->",
  },
  {
    sitemap: "sitemap-blog.xml",
    folder: "blog",
    marker: "<!-- DEAFJOBS GENERATED ARTICLE -->",
  },
];

// ==========================================
// VALIDATE URL
// ==========================================

function validateUrl(value, folder) {
  const url = new URL(value);

  if (url.origin !== SITE || url.search || url.hash || url.username || url.password) {
    throw new Error(`Unsafe URL: ${value}`);
  }

  const prefix = `/${folder}/`;

  if (!url.pathname.startsWith(prefix)) {
    throw new Error(`Unexpected URL: ${value}`);
  }

  const slug = url.pathname.slice(prefix.length);

  if (slug.length < 3 || slug.length > 120 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(`Invalid slug: ${slug}`);
  }

  if (value !== `${SITE}/${folder}/${slug}`) {
    throw new Error(`Non-canonical URL: ${value}`);
  }

  return slug;
}

// ==========================================
// READ GENERATED SITEMAP
// ==========================================

function readSitemap(filename) {
  const xml = fs.readFileSync(path.join(PUBLIC, filename), "utf8");

  if (!/<urlset\b[^>]*>/.test(xml) || !/<\/urlset>\s*$/.test(xml)) {
    throw new Error(`Invalid sitemap: ${filename}`);
  }

  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].trim());

  const expected = (xml.match(/<url>/g) || []).length;

  if (urls.length !== expected) {
    throw new Error(`Invalid URL count: ${filename}`);
  }

  if (new Set(urls).size !== urls.length) {
    throw new Error(`Duplicate URLs: ${filename}`);
  }

  return urls;
}

// ==========================================
// CONTENT FINGERPRINT
// ==========================================

function fingerprint(filename, marker) {
  const html = fs.readFileSync(filename, "utf8");

  if (!html.includes(marker)) {
    throw new Error(`Generated marker missing: ${filename}`);
  }

  // Normalize line endings and trailing whitespace.
  const normalized = html.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "");

  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

// ==========================================
// CREATE MANIFEST
// ==========================================

function createManifest() {
  const entries = [];

  for (const source of SOURCES) {
    const urls = readSitemap(source.sitemap);

    for (const url of urls) {
      const slug = validateUrl(url, source.folder);

      const filename = path.join(PUBLIC, source.folder, `${slug}.html`);

      const hash = fingerprint(filename, source.marker);

      entries.push({
        url,
        hash,
      });
    }
  }

  entries.sort((a, b) => a.url.localeCompare(b.url));

  return {
    version: 1,
    host: "deafjobs.in",
    entries,
  };
}

// ==========================================
// EXPORT
// ==========================================

module.exports = {
  createManifest,
};

// ==========================================
// EXECUTION
// ==========================================

if (require.main === module) {
  try {
    const manifest = createManifest();

    console.log(JSON.stringify(manifest, null, 2));
  } catch (error) {
    console.error("INDEXNOW MANIFEST: FAIL");
    console.error(error.message);
    process.exitCode = 1;
  }
}
