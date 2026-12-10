"use strict";

// ==========================================
// DEAFJOBS SEO CATEGORY GENERATOR v1.0
// ==========================================

const fs = require("node:fs/promises");
const path = require("node:path");

const CONFIG = Object.freeze({
  SITE_URL: "https://deafjobs.in",
  TEMPLATE: path.resolve(__dirname, "../public/jobs.html"),
  OUTPUT_DIR: path.resolve(__dirname, "../public/jobs"),
});

const MARKER = "<!-- DEAFJOBS GENERATED CATEGORY PAGE -->";

// ==========================================
// CATEGORY CONFIGURATION
// ==========================================

const CATEGORIES = Object.freeze([
  {
    slug: "government",
    filter: "government",
    name: "Government Jobs",
    title: "Government Jobs for Deaf & PwBD Candidates",
    heading: "Government Jobs for Deaf Candidates",
    description:
      "Explore government recruitment, public sector vacancies and PwBD job opportunities for Deaf and Hard-of-Hearing candidates in India.",
    introduction:
      "Find government recruitment and public sector opportunities. Check official notifications, disability eligibility, qualifications and application deadlines before applying.",
  },
  {
    slug: "private",
    filter: "private",
    name: "Private Jobs",
    title: "Private Jobs for Deaf & Hard-of-Hearing Candidates",
    heading: "Private Jobs for Deaf Candidates",
    description:
      "Discover private sector employment opportunities for Deaf and Hard-of-Hearing candidates in IT, administration, retail and other industries.",
    introduction:
      "Explore private sector vacancies across different industries. Review job responsibilities, skills, workplace accessibility and employer requirements.",
  },
  {
    slug: "work-from-home",
    filter: "remote",
    name: "Work From Home",
    title: "Work From Home Jobs for Deaf Candidates",
    heading: "Work From Home Jobs for Deaf Candidates",
    description:
      "Explore remote and work-from-home employment opportunities for Deaf and Hard-of-Hearing candidates in India.",
    introduction:
      "Discover remote employment opportunities. Check the required skills, equipment, working hours and communication requirements for each vacancy.",
  },
  {
    slug: "internships",
    filter: "internship",
    name: "Internships",
    title: "Internships for Deaf & Hard-of-Hearing Candidates",
    heading: "Internships for Deaf Candidates",
    description:
      "Find internship and career development opportunities for Deaf and Hard-of-Hearing students, graduates and freshers.",
    introduction:
      "Build practical experience through internships. Explore available training opportunities and check eligibility, duration and stipend details before applying.",
  },
  {
    slug: "apprenticeships",
    filter: "apprenticeship",
    name: "Apprenticeships",
    title: "Apprenticeships for Deaf Candidates",
    heading: "Apprenticeship Opportunities for Deaf Candidates",
    description:
      "Explore apprenticeships, vocational training and workplace learning opportunities for Deaf and Hard-of-Hearing candidates.",
    introduction:
      "Develop practical workplace skills through apprenticeships. Review educational qualifications, training duration and employer eligibility requirements.",
  },
  {
    slug: "part-time",
    filter: "part-time",
    name: "Part-Time Jobs",
    title: "Part-Time Jobs for Deaf Candidates",
    heading: "Part-Time Jobs for Deaf Candidates",
    description:
      "Discover part-time employment and flexible work opportunities for Deaf and Hard-of-Hearing candidates in India.",
    introduction:
      "Explore part-time employment opportunities that match your skills and availability. Check working hours, compensation and application requirements.",
  },
]);

// ==========================================
// HTML UTILITIES
// ==========================================

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function replaceRequired(html, pattern, replacement, label) {
  const matches = html.match(new RegExp(pattern.source, pattern.flags.replace(/g/g, "") + "g"));

  if (!matches || matches.length !== 1) {
    throw new Error(`Template must contain exactly one ${label}`);
  }

  return html.replace(pattern, replacement);
}

// ==========================================
// STRUCTURED DATA
// ==========================================

function createSchema(category, canonical) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${canonical}#webpage`,
        url: canonical,
        name: `${category.title} | DeafJobs.in`,
        description: category.description,
        inLanguage: "en-IN",
        isPartOf: {
          "@id": `${CONFIG.SITE_URL}/#website`,
        },
        breadcrumb: {
          "@id": `${canonical}#breadcrumb`,
        },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${canonical}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${CONFIG.SITE_URL}/`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Jobs",
            item: `${CONFIG.SITE_URL}/jobs`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: category.name,
            item: canonical,
          },
        ],
      },
    ],
  };
}

// ==========================================
// CATEGORY NAVIGATION
// ==========================================

function createCategoryLinks(category) {
  const links = [{ slug: "", name: "All Jobs" }, ...CATEGORIES];

  return links
    .map((item) => {
      const url = item.slug ? `/jobs/${item.slug}` : "/jobs";

      const active = item.slug === category.slug;

      return `
        <a href="${url}"
          ${active ? 'aria-current="page"' : ""}
          class="inline-flex min-h-11 items-center rounded-xl border px-4 py-2 text-sm font-semibold ${
            active
              ? "border-blue-700 bg-blue-700 text-white"
              : "border-slate-200 bg-white text-slate-600 hover:text-blue-700"
          }">
          ${escapeHtml(item.name)}
        </a>`;
    })
    .join("\n");
}

// ==========================================
// GENERATE CATEGORY HTML
// ==========================================

function generatePage(template, category) {
  const canonical = `${CONFIG.SITE_URL}/jobs/${category.slug}`;

  const title = escapeHtml(`${category.title} | DeafJobs.in`);

  const description = escapeHtml(category.description);
  const heading = escapeHtml(category.heading);
  const introduction = escapeHtml(category.introduction);

  let html = template;

  // Page title
  html = replaceRequired(
    html,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${title}</title>`,
    "page title",
  );

  // Meta description
  html = replaceRequired(
    html,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${description}" />`,
    "meta description",
  );

  // Canonical
  html = replaceRequired(
    html,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${canonical}" />`,
    "canonical",
  );

  // Open Graph
  for (const [property, value] of [
    ["title", title],
    ["description", description],
    ["url", canonical],
  ]) {
    const pattern = new RegExp(
      `<meta\\s+property="og:${property}"\\s+content="[^"]*"\\s*\\/?>`,
      "i",
    );

    html = replaceRequired(
      html,
      pattern,
      `<meta property="og:${property}" content="${value}" />`,
      `og:${property}`,
    );
  }

  // Primary heading
  html = replaceRequired(html, /(<h1\b[^>]*>)[\s\S]*?(<\/h1>)/i, `$1${heading}$2`, "H1 heading");

  // Visible category introduction
  html = replaceRequired(
    html,
    /Government, private and accessible employment opportunities\./i,
    introduction,
    "category introduction",
  );

  // Static category links for crawlers and non-JS users
  html = replaceRequired(
    html,
    /(<div\b[^>]*id="jobTabs"[^>]*>)[\s\S]*?(<\/div>)/i,
    `$1\n${createCategoryLinks(category)}\n$2`,
    "job category navigation",
  );

  // Visible breadcrumbs
  html = replaceRequired(
    html,
    /<main\b[^>]*id="main-content"[^>]*>/i,
    `$&

    <nav aria-label="Breadcrumb"
      class="mx-auto max-w-7xl px-4 py-3 text-sm text-slate-600 sm:px-6 lg:px-8">
      <ol class="flex flex-wrap items-center gap-2">
        <li>
          <a href="/" class="hover:text-blue-700">Home</a>
        </li>
        <li aria-hidden="true">/</li>
        <li>
          <a href="/jobs" class="hover:text-blue-700">Jobs</a>
        </li>
        <li aria-hidden="true">/</li>
        <li aria-current="page" class="font-semibold text-slate-900">
          ${escapeHtml(category.name)}
        </li>
      </ol>
    </nav>`,
    "main content",
  );

  // Structured data
  const schema = JSON.stringify(createSchema(category, canonical), null, 2).replace(
    /</g,
    "\\u003c",
  );

  html = replaceRequired(
    html,
    /<\/head>/i,
    `
    <script type="application/ld+json">
${schema}
    </script>
</head>`,
    "closing head",
  );

  // Separate ownership marker from individual job pages
  html = replaceRequired(html, /<!doctype html>/i, `<!doctype html>\n${MARKER}`, "doctype");

  return html;
}

// ==========================================
// VALIDATE FILE OWNERSHIP
// ==========================================

async function validateDestination(file) {
  try {
    const stat = await fs.lstat(file);

    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error(`Invalid destination: ${file}`);
    }

    const content = await fs.readFile(file, "utf8");

    if (!/^<!doctype html>\s*<!-- DEAFJOBS GENERATED CATEGORY PAGE -->/i.test(content)) {
      throw new Error(`Refusing to overwrite non-category file: ${file}`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

// ==========================================
// MAIN BUILD
// ==========================================

async function main() {
  console.log("DeafJobs category SEO build started");

  const template = await fs.readFile(CONFIG.TEMPLATE, "utf8");

  const pages = new Map();

  // Prepare everything before writing files
  for (const category of CATEGORIES) {
    const filename = `${category.slug}.html`;

    pages.set(filename, generatePage(template, category));
  }

  await fs.mkdir(CONFIG.OUTPUT_DIR, {
    recursive: true,
  });

  // Protect existing individual job pages
  for (const filename of pages.keys()) {
    await validateDestination(path.join(CONFIG.OUTPUT_DIR, filename));
  }

  // Write category pages
  for (const [filename, html] of pages) {
    await fs.writeFile(path.join(CONFIG.OUTPUT_DIR, filename), html, "utf8");

    console.log(`Generated: /jobs/${filename.replace(/\.html$/, "")}`);
  }

  console.log(`SUCCESS: ${pages.size} SEO category pages generated`);
}

main().catch((error) => {
  console.error("Category SEO build failed:", error.message);

  process.exitCode = 1;
});
