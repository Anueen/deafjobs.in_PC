"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const CONFIG = Object.freeze({
  SITE_URL: "https://deafjobs.in",
  SITEMAP_URL: "https://deafjobs-sitemap.deafinjobs.workers.dev/sitemap-jobs.xml",
  WORKER_URL: "https://deafjobs-seo-prod.deafinjobs.workers.dev",
  OUTPUT_DIR: path.resolve(__dirname, "../public/jobs"),
  MAX_JOBS: 5000,
  TIMEOUT: 30000,
});

const MARKER = "<!-- DEAFJOBS GENERATED JOB PAGE -->";
const RESERVED_SLUGS = new Set([
  "government",
  "private",
  "work-from-home",
  "internships",
  "apprenticeships",
  "part-time",
]);

async function fetchText(url) {
  const token = process.env.SEO_BUILD_TOKEN;

  if (process.env.GITHUB_ACTIONS === "true" && !token) {
    throw new Error("Missing SEO_BUILD_TOKEN");
  }

  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(CONFIG.TIMEOUT),
    headers: {
      "Cache-Control": "no-cache",
      ...(token ? { "X-SEO-Build-Token": token } : {}),
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${url}`);
  }

  if (token && response.headers.get("X-SEO-Cache") !== "BYPASS") {
    throw new Error(`Fresh SEO response required: ${url}`);
  }
  const content = await response.text();

  if (Buffer.byteLength(content) > 10 * 1024 * 1024) {
    throw new Error("Response too large");
  }

  return content;
}

function extractSlugs(xml) {
  if (!/<urlset[\s>]/i.test(xml) || !/<\/urlset>/i.test(xml)) {
    throw new Error("Invalid jobs sitemap");
  }

  const slugs = new Set();

  for (const match of xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)) {
    const url = new URL(match[1].trim());

    if (url.origin !== CONFIG.SITE_URL) continue;

    const result = url.pathname.match(/^\/jobs\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);

    if (result && result[1].length >= 3 && result[1].length <= 120) {
      const slug = result[1];

      if (RESERVED_SLUGS.has(slug)) {
        throw new Error(`Reserved job slug conflict: ${slug}`);
      }

      slugs.add(slug);
    }
  }

  if (slugs.size > CONFIG.MAX_JOBS) {
    throw new Error("Job limit exceeded");
  }

  return [...slugs].sort();
}

function prepareHtml(html, slug) {
  const canonical = `${CONFIG.SITE_URL}/jobs/${slug}`;

  if (
    !html.includes('data-ssr="true"') ||
    !html.includes('id="singleJobDetails"') ||
    !html.includes(`href="${canonical}"`)
  ) {
    throw new Error(`Invalid rendered page: ${slug}`);
  }

  const schemaMatch = html.match(/<script\b[^>]*id="jobPostingSchema"[^>]*>([\s\S]*?)<\/script>/i);

  let indexable = false;

  if (schemaMatch) {
    const schema = JSON.parse(schemaMatch[1]);

    indexable =
      schema["@type"] === "JobPosting" &&
      schema.url === canonical &&
      Boolean(schema.title) &&
      (!schema.validThrough || Date.parse(schema.validThrough) > Date.now());
  }

  html = html.replace(
    /(<meta\b[^>]*name="robots"[^>]*content=")[^"]*(")/i,
    `$1${indexable ? "index, follow" : "noindex, follow"}$2`,
  );

  html = html.replace(
    /(<script\b[^>]*src=")https:\/\/(?:deafjob\.web\.app|deafjobs\.in)(\/js\/[^"]+)(")/gi,
    "$1$2$3",
  );

  html = html.replace(/<a\b[^>]*>\s*Open interactive job page\s*<\/a>/gi, "");

  // Require fresh job validation before offering application links.
  html = html.replace(
    /<a\b[^>]*>\s*Apply on Official Website\s*<\/a>/gi,
    '<p class="text-sm text-slate-600">Enable JavaScript to check current application availability.</p>',
  );

  if (!indexable && schemaMatch) {
    html = html.replace(schemaMatch[0], "");
  }

  return `${MARKER}\n${html}`;
}

async function main() {
  console.log("DeafJobs static SEO build started");

  const xml = await fetchText(CONFIG.SITEMAP_URL);
  const slugs = extractSlugs(xml);

  console.log(`Found ${slugs.length} job URLs`);

  const pages = new Map();

  // Fetch and validate everything before changing local files.
  for (const slug of slugs) {
    const html = await fetchText(`${CONFIG.WORKER_URL}/jobs/${slug}`);

    pages.set(`${slug}.html`, prepareHtml(html, slug));

    console.log(`Prepared: ${slug}`);
  }

  await fs.mkdir(CONFIG.OUTPUT_DIR, {
    recursive: true,
  });

  const entries = await fs.readdir(CONFIG.OUTPUT_DIR, {
    withFileTypes: true,
  });

  const generated = new Set();

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".html")) {
      continue;
    }

    const file = path.join(CONFIG.OUTPUT_DIR, entry.name);
    const content = await fs.readFile(file, "utf8");

    if (content.startsWith(MARKER)) {
      generated.add(entry.name);
    }
  }

  // Never overwrite manually created HTML.
  for (const name of pages.keys()) {
    const exists = entries.some((entry) => entry.name === name);

    if (exists && !generated.has(name)) {
      throw new Error(`Refusing to overwrite: ${name}`);
    }
  }

  for (const [name, html] of pages) {
    await fs.writeFile(path.join(CONFIG.OUTPUT_DIR, name), html, "utf8");
  }

  // Remove only obsolete files owned by this generator.
  for (const name of generated) {
    if (!pages.has(name)) {
      await fs.unlink(path.join(CONFIG.OUTPUT_DIR, name));

      console.log(`Removed obsolete page: ${name}`);
    }
  }

  console.log(`SUCCESS: ${pages.size} static job pages generated`);
}

main().catch((error) => {
  console.error("SEO build failed:", error.message);
  process.exitCode = 1;
});
