/**
 * DEAFJOBS.IN - AUTOMATIC SITEMAP WORKER
 * Version: 1.0.7
 *
 * Firebase project: deafjob
 * Access: Public published content only
 * Database writes: Disabled
 * Cache: 300 seconds
 * Timezone: Asia/Kolkata
 */

const CONFIG = Object.freeze({
  VERSION: "1.0.8",
  SITE_URL: "https://deafjobs.in",
  WORKER_URL: "https://deafjobs-sitemap.deafinjobs.workers.dev",
  FIREBASE_PROJECT: "deafjob",
  CACHE_SECONDS: 300,
  TIMEZONE: "Asia/Kolkata",
  REQUEST_TIMEOUT: 15000,
  MAX_DOCUMENTS: 5000,
  MAX_RESPONSE_BYTES: 20 * 1024 * 1024,
});

const SITEMAPS = Object.freeze([
  "/sitemap-pages.xml",
  "/sitemap-jobs.xml",
  "/sitemap-blog.xml",
  "/sitemap-events.xml",
]);

const PUBLIC_PAGES = Object.freeze([
  "/",
  "/jobs",

  // SEO category landing pages
  "/jobs/government",
  "/jobs/private",
  "/jobs/work-from-home",
  "/jobs/internships",
  "/jobs/apprenticeships",
  "/jobs/part-time",

  // Main website pages
  "/events",
  "/about",
  "/blog",
  "/contact",
  "/register",
  "/privacy",
  "/terms",
]);
const RESERVED_JOB_SLUGS = new Set([
  "government",
  "private",
  "work-from-home",
  "internships",
  "apprenticeships",
  "part-time",
]);
const EVENT_CATEGORIES = Object.freeze([
  "Job Fair",
  "Skill Training",
  "Workshop",
  "Webinar",
  "Community Event",
  "Government Programme",
]);

// ==========================================
// MAIN WORKER
// ==========================================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response("Method not allowed", {
        status: 405,
        headers: {
          ...securityHeaders(),
          Allow: "GET, HEAD",
          "Cache-Control": "no-store",
        },
      });
    }

    if (url.pathname === "/health") {
      return jsonResponse(
        {
          success: true,
          service: "deafjobs-sitemap",
          version: CONFIG.VERSION,
          firebaseProject: CONFIG.FIREBASE_PROJECT,
          automaticSitemap: true,
          databaseWrites: false,
          authentication: "public-read-only",
          cacheSeconds: CONFIG.CACHE_SECONDS,
          timezone: CONFIG.TIMEZONE,
          firestoreConnectivity: "not-tested",
        },
        200,
        request.method,
      );
    }

    if (url.pathname !== "/sitemap.xml" && !SITEMAPS.includes(url.pathname)) {
      return new Response(request.method === "HEAD" ? null : "Not found", {
        status: 404,
        headers: {
          ...securityHeaders(),
          "Cache-Control": "no-store",
        },
      });
    }

    try {
      const freshBuild =
        url.pathname === "/sitemap-jobs.xml" &&
        Boolean(env.SEO_BUILD_TOKEN) &&
        request.headers.get("X-SEO-Build-Token") === env.SEO_BUILD_TOKEN;

      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}${url.pathname}?version=${CONFIG.VERSION}`, {
        method: "GET",
      });

      let cached = null;

      try {
        cached = freshBuild ? null : await cache.match(cacheKey);
      } catch {
        // Continue without cache.
      }

      if (cached) {
        return request.method === "HEAD"
          ? new Response(null, {
              status: cached.status,
              headers: cached.headers,
            })
          : cached;
      }

      let xml;

      switch (url.pathname) {
        case "/sitemap.xml":
          xml = createSitemapIndex();
          break;

        case "/sitemap-pages.xml":
          xml = createPagesSitemap();
          break;

        case "/sitemap-jobs.xml":
          xml = await createJobsSitemap(env);
          break;

        case "/sitemap-blog.xml":
          xml = await createBlogSitemap(env);
          break;

        case "/sitemap-events.xml":
          xml = await createEventsSitemap(env);
          break;

        default:
          throw new Error("Invalid sitemap route");
      }

      const response = new Response(xml, {
        status: 200,
        headers: {
          ...securityHeaders(),
          "Content-Type": "application/xml; charset=UTF-8",
          "Cache-Control": freshBuild ? "no-store" : `public, max-age=${CONFIG.CACHE_SECONDS}`,
          "X-SEO-Cache": freshBuild ? "BYPASS" : "MISS",
        },
      });

      if (!freshBuild) {
        ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
      }

      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: response.headers,
        });
      }

      return response;
    } catch (error) {
      console.error("Sitemap generation failed", {
        route: url.pathname,
        message: error.message,
      });

      return new Response(request.method === "HEAD" ? null : "Sitemap temporarily unavailable", {
        status: 503,
        headers: {
          ...securityHeaders(),
          "Content-Type": "text/plain; charset=UTF-8",
          "Cache-Control": "no-store",
          "Retry-After": "300",
        },
      });
    }
  },
};

// ==========================================
// RESPONSE SECURITY
// ==========================================

function securityHeaders() {
  return {
    "Access-Control-Allow-Origin": CONFIG.SITE_URL,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  };
}
function jsonResponse(data, status = 200, method = "GET") {
  return new Response(method === "HEAD" ? null : JSON.stringify(data, null, 2), {
    status,
    headers: {
      ...securityHeaders(),
      "Content-Type": "application/json; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

// ==========================================
// GENERAL VALIDATION
// ==========================================

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function validJobSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
  );
}

function validEventSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
  );
}

function validArticleSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
  );
}

function safeHttps(value) {
  try {
    const url = new URL(value);

    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

// ==========================================
// DATE VALIDATION
// ==========================================

function todayIndia() {
  return indiaDate(new Date());
}

function indiaDate(value) {
  if (!value) return "";

  try {
    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
      return "";
    }

    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: CONFIG.TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);

    const result = Object.fromEntries(parts.map((part) => [part.type, part.value]));

    return `${result.year}-${result.month}-${result.day}`;
  } catch {
    return "";
  }
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function deadlineIso(job) {
  const date = job.deadline ?? "";
  const time = job.deadlineTime ?? "";

  if (!validDate(date)) return "";

  if (typeof time !== "string" || (time !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return "";
  }

  return `${date}T${time ? `${time}:00` : "23:59:59"}+05:30`;
}
// ==========================================
// WALK-IN SCHEDULE VALIDATION
// ==========================================
function getWalkInSchedules(job) {
  const raw = job.walkInSchedules;

  if (raw !== undefined && (!Array.isArray(raw) || raw.length > 10)) {
    return null;
  }

  const rows = raw?.length
    ? raw
    : [
        {
          postName: "",
          date: job.walkInDate ?? "",
          time: job.walkInTime ?? "",
        },
      ];

  if (!raw?.length && rows[0].date === "" && rows[0].time === "") {
    return [];
  }

  const schedules = [];

  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return null;
    }

    const postName = row.postName ?? "";
    const date = row.date;
    const time = row.time ?? "";

    if (
      typeof postName !== "string" ||
      postName.length > 150 ||
      typeof date !== "string" ||
      !validDate(date) ||
      typeof time !== "string" ||
      (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    ) {
      return null;
    }

    schedules.push({
      postName: postName.trim(),
      date,
      time,
    });
  }

  return schedules;
}

function hasRemainingWalkInSchedule(job, now = Date.now()) {
  if (job.applicationMode !== "walk-in") {
    return true;
  }

  const schedules = getWalkInSchedules(job);

  if (!schedules?.length || !text(job.walkInVenue)) {
    return false;
  }

  const startDate = text(job.applicationStartDate);

  if (startDate && !validDate(startDate)) {
    return false;
  }

  if (startDate && job.deadline && startDate > job.deadline) {
    return false;
  }

  if (startDate && schedules.some((item) => startDate > item.date)) {
    return false;
  }

  return schedules.some((item) => {
    const expiresAt = deadlineIso({
      deadline: item.date,
      deadlineTime: item.time,
    });

    return Boolean(expiresAt) && Date.parse(expiresAt) > now;
  });
}
function lastModified(data) {
  const candidates = [data.updatedAt, data.publishedAt, data.createdAt, data.date];

  for (const value of candidates) {
    if (typeof value !== "string" || !value) {
      continue;
    }

    if (validDate(value)) {
      if (value <= todayIndia()) return value;
      continue;
    }

    const date = new Date(value);

    if (Number.isFinite(date.getTime()) && date.getTime() <= Date.now()) {
      return date.toISOString();
    }
  }

  return "";
}

// ==========================================
// FIRESTORE REST API
// ==========================================

async function loadPublishedDocuments(collectionName, env) {
  const allowedCollections = ["jobs", "articles", "events"];

  if (!allowedCollections.includes(collectionName)) {
    throw new Error("Collection not allowed");
  }

  const endpoint = new URL(
    `https://firestore.googleapis.com/v1/projects/` +
      `${CONFIG.FIREBASE_PROJECT}/databases/` +
      `(default)/documents:runQuery`,
  );

  // Optional public Firebase Web API key.
  // This is not an administrator credential.
  if (env.FIREBASE_API_KEY) {
    endpoint.searchParams.set("key", env.FIREBASE_API_KEY);
  }

  const fieldMasks = {
    jobs: [
      "slug",
      "title",
      "organization",
      "sector",
      "status",
      "demo",
      "deadline",
      "deadlineTime",
      "applicationMode",
      "applicationStartDate",
      "walkInDate",
      "walkInTime",
      "walkInSchedules",
      "walkInVenue",
      "publishedAt",
      "createdAt",
      "updatedAt",
    ],

    articles: ["slug", "title", "description", "status", "date", "contentUpdatedAt"],

    events: [
      "slug",
      "title",
      "organizer",
      "description",
      "category",
      "mode",
      "status",
      "startDate",
      "endDate",
      "sourceVerified",
      "sourceUrl",
      "publishedAt",
      "createdAt",
      "updatedAt",
    ],
  };

  const payload = {
    structuredQuery: {
      select: {
        fields: fieldMasks[collectionName].map((fieldPath) => ({ fieldPath })),
      },

      from: [
        {
          collectionId: collectionName,
        },
      ],

      where: {
        fieldFilter: {
          field: {
            fieldPath: "status",
          },
          op: "EQUAL",
          value: {
            stringValue: "published",
          },
        },
      },

      limit: CONFIG.MAX_DOCUMENTS + 1,
    },
  };

  const controller = new AbortController();

  const timeout = setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT);

  try {
    const response = await fetch(endpoint.href, {
      method: "POST",
      redirect: "manual",

      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },

      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.body) {
        await response.body.cancel().catch(() => {});
      }

      throw new Error(`Firestore ${collectionName}: HTTP ${response.status}`);
    }

    const rows = await readBoundedJson(response);

    if (!Array.isArray(rows)) {
      throw new Error("Invalid Firestore response");
    }

    const documents = [];

    const expectedPrefix =
      `projects/${CONFIG.FIREBASE_PROJECT}/` + `databases/(default)/documents/${collectionName}/`;

    for (const row of rows) {
      if (!row || typeof row !== "object" || row.error) {
        throw new Error("Invalid Firestore result");
      }

      if (!row.document) continue;

      const document = row.document;

      if (typeof document.name !== "string" || !document.name.startsWith(expectedPrefix)) {
        throw new Error("Unexpected document path");
      }

      const id = document.name.slice(expectedPrefix.length);

      if (!validId(id)) continue;

      const data = decodeFields(document.fields || {});

      if (data.status !== "published") continue;

      documents.push({
        ...data,
        id,
      });

      if (documents.length > CONFIG.MAX_DOCUMENTS) {
        throw new Error("Sitemap capacity exceeded; pagination required");
      }
    }

    return documents;
  } finally {
    clearTimeout(timeout);
  }
}

// ==========================================
// BOUNDED RESPONSE READER
// ==========================================

async function readBoundedJson(response) {
  const reader = response.body?.getReader();

  if (!reader) {
    throw new Error("Missing Firestore response body");
  }

  const decoder = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: false,
  });

  let totalBytes = 0;
  let result = "";

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > CONFIG.MAX_RESPONSE_BYTES) {
        throw new Error("Firestore response too large");
      }

      result += decoder.decode(value, {
        stream: true,
      });
    }

    result += decoder.decode();

    return JSON.parse(result);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

// ==========================================
// FIRESTORE FIELD DECODER
// ==========================================

function decodeFields(fields) {
  const result = Object.create(null);

  for (const [key, value] of Object.entries(fields)) {
    result[key] = decodeValue(value);
  }

  return result;
}
function decodeValue(value) {
  if (!value || typeof value !== "object") {
    return null;
  }

  if ("stringValue" in value) {
    return value.stringValue;
  }

  if ("booleanValue" in value) {
    return value.booleanValue;
  }

  if ("timestampValue" in value) {
    return value.timestampValue;
  }

  if ("integerValue" in value) {
    return Number(value.integerValue);
  }

  if ("doubleValue" in value) {
    return Number(value.doubleValue);
  }

  if ("arrayValue" in value) {
    return (value.arrayValue.values || []).map(decodeValue);
  }

  if ("mapValue" in value) {
    return decodeFields(value.mapValue.fields || {});
  }

  return null;
}

// ==========================================
// XML SAFETY
// ==========================================

function escapeXml(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function absoluteUrl(path) {
  const url = new URL(path, CONFIG.SITE_URL);

  if (url.origin !== CONFIG.SITE_URL || url.username || url.password || url.hash) {
    throw new Error("Invalid sitemap URL");
  }

  return url.href;
}

// ==========================================
// XML SITEMAP BUILDER
// ==========================================

function createUrlSet(entries) {
  const unique = new Map();

  for (const entry of entries) {
    const existing = unique.get(entry.loc);

    if (!existing || (entry.lastmod || "") > (existing.lastmod || "")) {
      unique.set(entry.loc, entry);
    }
  }

  const urls = [...unique.values()]
    .sort((a, b) => a.loc.localeCompare(b.loc))
    .map((entry) => {
      const lines = ["  <url>", `    <loc>${escapeXml(entry.loc)}</loc>`];

      if (entry.lastmod) {
        lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
      }

      lines.push("  </url>");

      return lines.join("\n");
    });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
  ].join("\n");
}

// ==========================================
// MAIN SITEMAP INDEX
// ==========================================

function createSitemapIndex() {
  const entries = SITEMAPS.map((path) => {
    return [
      "  <sitemap>",
      `    <loc>${escapeXml(new URL(path, CONFIG.WORKER_URL).href)}</loc>`,
      "  </sitemap>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    "</sitemapindex>",
  ].join("\n");
}

// ==========================================
// PUBLIC PAGES SITEMAP
// ==========================================

function createPagesSitemap() {
  return createUrlSet(
    PUBLIC_PAGES.map((path) => ({
      loc: absoluteUrl(path),
    })),
  );
}

// ==========================================
// JOBS SITEMAP
// ==========================================

async function createJobsSitemap(env) {
  const jobs = await loadPublishedDocuments("jobs", env);

  const today = todayIndia();

  const entries = [];

  for (const job of jobs) {
    if (job.demo === true) continue;

    if (RESERVED_JOB_SLUGS.has(job.slug)) {
      throw new Error(`Reserved job slug conflict: ${job.slug}`);
    }

    if (
      !text(job.title) ||
      !text(job.organization) ||
      !["government", "private"].includes(text(job.sector).toLowerCase())
    ) {
      continue;
    }

    const postedDate = indiaDate(job.publishedAt || job.createdAt);

    if (!validDate(postedDate) || postedDate > today) {
      continue;
    }

    const deadline = job.deadline ?? "";
    const closingTime = job.deadlineTime ?? "";

    if (deadline !== "" || closingTime !== "") {
      const expiresAt = deadlineIso(job);

      if (!expiresAt || deadline < postedDate || Date.now() >= Date.parse(expiresAt)) {
        continue;
      }
    }
    if (!hasRemainingWalkInSchedule(job)) {
      continue;
    }
    const path = validJobSlug(job.slug)
      ? `/jobs/${encodeURIComponent(job.slug)}`
      : `/job?id=${encodeURIComponent(job.id)}`;

    entries.push({
      loc: absoluteUrl(path),
      lastmod: lastModified(job),
    });
  }

  return createUrlSet(entries);
}

// ==========================================
// BLOG SITEMAP
// ==========================================

function articleLastModified(article) {
  const publishedDate = article.date;

  if (!validDate(publishedDate) || publishedDate > todayIndia()) {
    return "";
  }

  const value = article.contentUpdatedAt;

  if (typeof value === "string" && value) {
    const modified = new Date(value);

    const published = new Date(`${publishedDate}T00:00:00+05:30`);

    if (
      Number.isFinite(modified.getTime()) &&
      modified.getTime() >= published.getTime() &&
      modified.getTime() <= Date.now()
    ) {
      return modified.toISOString();
    }
  }

  return publishedDate;
}

async function createBlogSitemap(env) {
  const articles = await loadPublishedDocuments("articles", env);

  const today = todayIndia();
  const entries = [];

  for (const article of articles) {
    if (
      !text(article.title) ||
      !text(article.description) ||
      !validArticleSlug(article.slug) ||
      article.slug !== article.id ||
      !validDate(article.date) ||
      article.date > today
    ) {
      continue;
    }

    entries.push({
      loc: absoluteUrl(`/blog/${encodeURIComponent(article.slug)}`),

      lastmod: articleLastModified(article),
    });
  }

  return createUrlSet(entries);
}

// ==========================================
// EVENTS SITEMAP
// ==========================================

async function createEventsSitemap(env) {
  const events = await loadPublishedDocuments("events", env);

  const entries = [];

  for (const event of events) {
    if (
      !text(event.title) ||
      !text(event.organizer) ||
      !text(event.description) ||
      !validDate(event.startDate) ||
      !EVENT_CATEGORIES.includes(text(event.category)) ||
      !["online", "offline", "hybrid"].includes(text(event.mode)) ||
      event.sourceVerified !== true ||
      !safeHttps(event.sourceUrl)
    ) {
      continue;
    }

    const endDate = validDate(event.endDate) ? event.endDate : event.startDate;

    if (endDate < event.startDate) {
      continue;
    }

    const path = validEventSlug(event.slug)
      ? `/events/${encodeURIComponent(event.slug)}`
      : `/event?id=${encodeURIComponent(event.id)}`;

    entries.push({
      loc: absoluteUrl(path),
      lastmod: lastModified(event),
    });
  }

  return createUrlSet(entries);
}
