"use strict";

// ==========================================
// DEAFJOBS HOMEPAGE SEO GENERATOR
// VERSION 1.1.0
// No external packages
// No additional Firestore requests
// ==========================================

const fs = require("node:fs/promises");
const path = require("node:path");

const CONFIG = Object.freeze({
  VERSION: "1.1.0",

  HOME_FILE: path.resolve(__dirname, "../public/index.html"),

  JOBS_DIR: path.resolve(__dirname, "../public/jobs"),

  MAX_PER_SECTOR: 4,

  JOB_MARKER: "<!-- DEAFJOBS GENERATED JOB PAGE -->",
});

const RESERVED_SLUGS = new Set([
  "government",
  "private",
  "work-from-home",
  "internships",
  "apprenticeships",
  "part-time",
]);

// ==========================================
// HELPERS
// ==========================================

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shorten(value, limit = 160) {
  const clean = text(value).replace(/\s+/g, " ");

  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function validSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
    !RESERVED_SLUGS.has(value)
  );
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function todayIndia() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return `${date.year}-${date.month}-${date.day}`;
}

function formatDate(value) {
  if (!validDate(value)) return "";

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(`${value}T00:00:00Z`));
}

// ==========================================
// VALIDATE PUBLIC JOB METADATA
// ==========================================

function validateJob(job, filename) {
  if (
    !job ||
    typeof job !== "object" ||
    job.version !== 1 ||
    !validSlug(job.slug) ||
    filename !== `${job.slug}.html` ||
    !text(job.title) ||
    !text(job.company) ||
    !["government", "private"].includes(text(job.sector).toLowerCase()) ||
    job.status !== "published" ||
    job.demo !== false ||
    typeof job.expired !== "boolean" ||
    !validDate(job.postedDate) ||
    job.postedDate > todayIndia() ||
    typeof job.deadline !== "string" ||
    typeof job.expiresAt !== "string"
  ) {
    throw new Error(`Invalid homepage metadata: ${filename}`);
  }

  if (job.deadline || job.expiresAt) {
    if (
      !validDate(job.deadline) ||
      job.deadline < job.postedDate ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\+05:30$/.test(job.expiresAt) ||
      !job.expiresAt.startsWith(`${job.deadline}T`) ||
      !Number.isFinite(Date.parse(job.expiresAt))
    ) {
      throw new Error(`Invalid job deadline: ${filename}`);
    }
  }

  if (job.expired || (job.expiresAt && Date.parse(job.expiresAt) <= Date.now())) {
    return null;
  }

  return {
    ...job,
    sector: text(job.sector).toLowerCase() === "government" ? "Government" : "Private",
  };
}

// ==========================================
// READ EXISTING GENERATED JOB PAGES
// ==========================================

async function loadJobs() {
  const entries = await fs.readdir(CONFIG.JOBS_DIR, { withFileTypes: true });

  const jobs = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".html")) {
      continue;
    }

    const filename = entry.name;

    const html = await fs.readFile(path.join(CONFIG.JOBS_DIR, filename), "utf8");

    // Never read manually created/category pages.
    if (!html.startsWith(CONFIG.JOB_MARKER)) {
      continue;
    }

    const matches = [
      ...html.matchAll(/<script\b[^>]*id="homeJobMetadata"[^>]*>([\s\S]*?)<\/script>/gi),
    ];

    // Fail safely rather than publishing an
    // incomplete or misleading job snapshot.
    if (matches.length !== 1) {
      throw new Error(`Missing or duplicate homepage metadata: ${filename}`);
    }

    const metadata = JSON.parse(matches[0][1]);

    const job = validateJob(metadata, filename);

    if (job) {
      jobs.push(job);
    }
  }

  return jobs.sort(
    (a, b) => b.postedDate.localeCompare(a.postedDate) || a.slug.localeCompare(b.slug),
  );
}

// ==========================================
// STATIC JOB CARD
// ==========================================

function renderJobCard(job) {
  const government = job.sector === "Government";

  const url = `/jobs/${job.slug}`;

  const icon = government ? "landmark" : "building-2";

  const iconColor = government ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700";

  function detail(iconName, value) {
    return `
      <div class="flex items-start gap-2 text-sm text-slate-600">
        <i
          data-lucide="${iconName}"
          class="mt-0.5 h-4 w-4 shrink-0"
          aria-hidden="true"
        ></i>

        <span class="min-w-0 break-words">
          ${escapeHtml(value)}
        </span>
      </div>
    `;
  }

  const dateLabel = job.deadline
    ? `Last date: ${formatDate(job.deadline)}`
    : `Posted: ${formatDate(job.postedDate)}`;

  return `
    <article
      data-home-static-job
      data-expires-at="${escapeHtml(job.expiresAt)}"
      class="flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-blue-300 hover:shadow-md"
    >
      <div class="flex items-start gap-3">

        <div class="shrink-0 rounded-xl p-3 ${iconColor}">
          <i
            data-lucide="${icon}"
            class="h-6 w-6"
            aria-hidden="true"
          ></i>
        </div>

        <div class="min-w-0 flex-1">
          <h3 class="break-words text-base font-extrabold leading-snug">
            <a
              href="${url}"
              class="hover:text-blue-700 hover:underline"
            >
              ${escapeHtml(job.title)}
            </a>
          </h3>

          <p class="mt-1 break-words text-sm text-slate-500">
            ${escapeHtml(job.company)}
          </p>
        </div>

      </div>

      <div class="mt-4 flex flex-wrap gap-2">

        <span class="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold capitalize text-slate-700">
          ${escapeHtml(text(job.employmentType) || "Job")}
        </span>

        ${
          job.verified === true
            ? `
              <span class="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                Source checked
              </span>
            `
            : ""
        }

      </div>

      <div class="mt-4 flex-1 space-y-3 pb-5">

        ${detail("map-pin", text(job.location) || "Check job location")}

        ${detail("wallet", text(job.salary) || "Salary not disclosed")}

        ${detail("graduation-cap", shorten(job.qualification, 90) || "Check requirements")}

        ${detail("accessibility", text(job.eligibility) || "Eligibility not confirmed")}

      </div>

      <div class="mt-auto space-y-3 border-t border-slate-100 pt-4">

        <p class="text-xs font-medium text-slate-500">
          ${escapeHtml(dateLabel)}
        </p>

        <a
          href="${url}"
          aria-label="${escapeHtml(`View job details: ${job.title}`)}"
          class="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-center text-sm font-bold text-white transition hover:bg-blue-700"
        >
          View Job Details

          <i
            data-lucide="arrow-right"
            class="h-4 w-4 shrink-0"
            aria-hidden="true"
          ></i>
        </a>

      </div>
    </article>
  `;
}

// ==========================================
// RENDER HOMEPAGE SECTORS
// ==========================================

function renderSector(jobs, sector) {
  const selected = jobs
    .filter((job) => job.sector === sector)
    .filter((job) => !job.expiresAt || Date.parse(job.expiresAt) > Date.now())
    .slice(0, CONFIG.MAX_PER_SECTOR);

  const prefix = sector === "Government" ? "homeGovernment" : "homePrivate";

  const marker = sector.toUpperCase();

  const snapshot = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date());

  const message = selected.length
    ? `Job listings from ${snapshot} IST. Confirm current availability before applying.`
    : `No active ${sector.toLowerCase()} vacancies in the latest website build (${snapshot} IST). Check the Jobs page for updates.`;

  return `
<!-- HOME ${marker} JOBS START -->

<p
  id="${prefix}Status"
  role="status"
  class="mt-5 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"
>
  ${escapeHtml(message)}
</p>

<div
  id="${prefix}Jobs"
  class="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3${selected.length ? "" : " hidden"}"
>
  ${selected.map(renderJobCard).join("\n")}
</div>

<!-- HOME ${marker} JOBS END -->
  `.trim();
}

// ==========================================
// SAFE MARKER REPLACEMENT
// ==========================================

function replaceSector(html, sector, content) {
  const marker = sector.toUpperCase();

  const start = `<!-- HOME ${marker} JOBS START -->`;

  const end = `<!-- HOME ${marker} JOBS END -->`;

  if (html.split(start).length !== 2 || html.split(end).length !== 2) {
    throw new Error(`Missing or duplicate ${sector} markers`);
  }

  const from = html.indexOf(start);

  const to = html.indexOf(end);

  if (to <= from) {
    throw new Error(`Invalid ${sector} marker order`);
  }

  return html.slice(0, from) + content + html.slice(to + end.length);
}

// ==========================================
// MAIN BUILD
// ==========================================

async function main() {
  console.log(`DeafJobs homepage SEO build v${CONFIG.VERSION}`);

  const jobs = await loadJobs();

  let html = await fs.readFile(CONFIG.HOME_FILE, "utf8");

  // Prepare both sections before writing.
  for (const sector of ["Government", "Private"]) {
    const selected = jobs.filter((job) => job.sector === sector).slice(0, CONFIG.MAX_PER_SECTOR);

    html = replaceSector(html, sector, renderSector(jobs, sector));

    console.log(`${sector}: ${selected.length} jobs selected`);
  }

  await fs.writeFile(CONFIG.HOME_FILE, html.replace(/^[ \t]+$/gm, ""), "utf8");

  console.log("SUCCESS: Homepage static job listings generated");
}

// ==========================================
// SHARED SEO GENERATOR EXPORTS
// ==========================================

module.exports = Object.freeze({
  loadJobs,
  renderJobCard,
  escapeHtml,
  formatDate,
  todayIndia,
  validDate,
  validSlug,
});

// ==========================================
// DIRECT HOMEPAGE BUILD
// ==========================================

if (require.main === module) {
  main().catch((error) => {
    console.error("Homepage SEO build failed:", error.message);

    process.exitCode = 1;
  });
}
