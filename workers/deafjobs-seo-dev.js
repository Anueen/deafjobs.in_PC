/**
 * DEAFJOBS.IN - SEO WORKER
 * VERSION: "1.6.4-dev.1",
 * Environment: Development
 * Access: Public published jobs only
 * Database writes: Disabled
 */

const CONFIG = Object.freeze({
  VERSION: "1.6.4-dev.1",
  TEMPLATE_URL: "https://deafjob.web.app/job",
  SITE_URL: "https://deafjobs.in",
  FIREBASE_PROJECT: "deafjob",
  TIMEZONE: "Asia/Kolkata",
  CACHE_SECONDS: 120,
  REQUEST_TIMEOUT: 15000,
  MAX_RESPONSE_BYTES: 2 * 1024 * 1024,
  DEVELOPMENT: true,
});
// Reserved SEO category routes
const RESERVED_JOB_SLUGS = new Set([
  "government",
  "private",
  "work-from-home",
  "internships",
  "apprenticeships",
  "part-time",
]);
const FIELDS = [
  "slug",
  "title",
  "organization",
  "sector",
  "status",
  "demo",
  "employmentType",
  "workMode",
  "location",
  "locationCity",
  "locationState",
  "locationCountry",
  "remoteApplicantCountry",
  "qualification",
  "experience",
  "salary",
  "salaryType",
  "salaryAmount",
  "salaryPeriod",
  "vacancies",
  "ageLimit",
  "applicationFee",
  "description",
  "responsibilities",
  "requirements",
  "skills",
  "deafEligible",
  "hhEligible",
  "pwbdReservation",
  "accessibilityNotes",
  "writtenInterview",
  "islSupport",
  "textCommunication",
  "applicationInstructions",
  "applyUrl",
  "notificationUrl",
  "sourceUrl",
  "sourceVerified",
  "seoTitle",
  "seoDescription",
  "logoUrl",
  "companyLogoUrl",
  "logo",
  "companyLogo",
  "thumbnailUrl",
  "jobThumbnailUrl",
  "thumbnail",
  "media",
  "publishedAt",
  "createdAt",
  "deadline",
  "deadlineTime",
  "applicationMode",
  "applicationStartDate",
  "walkInDate",
  "walkInTime",
  "walkInVenue",
  "walkInDocuments",
  "walkInSchedules",
];

// ==========================================
// MAIN WORKER
// ==========================================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (!["GET", "HEAD"].includes(request.method)) {
      return respond(request, "Method not allowed", 405, {
        Allow: "GET, HEAD",
      });
    }

    if (url.pathname === "/health") {
      return respond(
        request,
        JSON.stringify(
          {
            success: true,
            service: "deafjobs-seo",
            version: CONFIG.VERSION,
            environment: CONFIG.DEVELOPMENT ? "development" : "production",
            firebaseProject: CONFIG.FIREBASE_PROJECT,
            serverRenderedHTML: true,
            databaseWrites: false,
            cacheSeconds: CONFIG.CACHE_SECONDS,
            firestoreConnectivity: "not-tested",
          },
          null,
          2,
        ),
        200,
        {
          "Content-Type": "application/json; charset=UTF-8",
        },
      );
    }

    if (url.pathname === "/") {
      return respond(request, "DeafJobs SEO Development Worker");
    }

    const match = url.pathname.match(/^\/jobs\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);

    if (!match || !validSlug(match[1])) {
      return respond(request, "Job not found", 404);
    }

    const slug = match[1];

    try {
      const freshBuild =
        !CONFIG.DEVELOPMENT &&
        Boolean(env.SEO_BUILD_TOKEN) &&
        request.headers.get("X-SEO-Build-Token") === env.SEO_BUILD_TOKEN;

      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/jobs/${slug}?version=${CONFIG.VERSION}`, {
        method: "GET",
      });

      const cached = freshBuild ? null : await cache.match(cacheKey).catch(() => null);

      if (cached) {
        const headers = new Headers(cached.headers);

        headers.set("X-SEO-Cache", "HIT");

        return new Response(request.method === "HEAD" ? null : cached.body, {
          status: cached.status,
          headers,
        });
      }

      const job = await loadJob(slug, env);

      if (!job || !validJob(job)) {
        return respond(request, "Job unavailable", 404);
      }

      const indexable =
        !CONFIG.DEVELOPMENT &&
        url.origin === CONFIG.SITE_URL &&
        !isExpired(job) &&
        Boolean(createSchema(job));

      const robots = indexable ? "index, follow" : "noindex, nofollow";

      const wasExpired = isExpired(job);
      const html = await renderOriginalDesign(job, robots);
      if (!wasExpired && isExpired(job)) {
        return respond(request, "Job status changed during rendering; retry", 503, {
          "Retry-After": "1",
        });
      }
      const deadline = effectiveClosingIso(job);

      const cacheSeconds = deadline
        ? Math.max(
            0,
            Math.min(CONFIG.CACHE_SECONDS, Math.floor((Date.parse(deadline) - Date.now()) / 1000)),
          )
        : CONFIG.CACHE_SECONDS;

      const response = new Response(html, {
        status: 200,
        headers: {
          ...securityHeaders(),
          "X-Robots-Tag": robots,
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control":
            freshBuild || cacheSeconds === 0 ? "no-store" : `public, max-age=${cacheSeconds}`,
          "X-SEO-Cache": freshBuild ? "BYPASS" : "MISS",
        },
      });

      if (!freshBuild && cacheSeconds > 0) {
        ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
      }
      return request.method === "HEAD"
        ? new Response(null, {
            status: 200,
            headers: response.headers,
          })
        : response;
    } catch (error) {
      console.error("SEO_RENDER_ERROR", {
        version: CONFIG.VERSION,
        slug,
        name: error?.name || "Error",
        message: String(error?.message || "Unknown error"),
      });

      return respond(request, "Job temporarily unavailable", 503, {
        "Retry-After": "120",
      });
    }
  },
};

// ==========================================
// SECURITY
// ==========================================

function securityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy":
      "default-src 'none'; " +
      "script-src https://deafjob.web.app https://deafjobs.in https://www.gstatic.com https://apis.google.com; " +
      "connect-src https://deafjob.web.app https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; " +
      "font-src https://deafjobs.in https://deafjob.web.app data:; " +
      "style-src 'unsafe-inline' https://deafjobs.in; " +
      "img-src https://res.cloudinary.com https://deafjobs.in; " +
      "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  };
}

function respond(request, body, status = 200, extra = {}) {
  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers: {
      ...securityHeaders(),
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      ...extra,
    },
  });
}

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

function safeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function safeUrl(value) {
  try {
    const url = new URL(value);

    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function validSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
    !RESERVED_JOB_SLUGS.has(value)
  );
}

// ==========================================
// DATE VALIDATION
// ==========================================

function indiaDate(value) {
  if (!value) return "";

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: CONFIG.TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const result = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${result.year}-${result.month}-${result.day}`;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function postedDate(job) {
  return indiaDate(job.publishedAt || job.createdAt);
}

function deadlineIso(job) {
  const date = job.deadline ?? "";
  const time = job.deadlineTime ?? "";

  if (typeof date !== "string" || !validDate(date)) {
    return "";
  }

  if (typeof time !== "string" || (time !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return "";
  }

  return `${date}T${time ? `${time}:00` : "23:59:59"}+05:30`;
}

function getDeadlineStatus(job, now = Date.now()) {
  if (!job || job.demo === true) return "unavailable";
  if ((job.deadline ?? "") === "" && (job.deadlineTime ?? "") === "") return "unspecified";
  const deadline = deadlineIso(job);
  const timestamp = Date.parse(deadline);
  if (!deadline || !Number.isFinite(timestamp)) return "invalid";
  return now >= timestamp ? "expired" : "recorded-active";
}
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

function getJobClosingInfo(job, now = Date.now()) {
  const status = getDeadlineStatus(job, now);

  if (status === "invalid" || status === "unavailable") {
    return { status };
  }

  const explicit = deadlineIso(job);

  let closing = explicit
    ? {
        source: "deadline",
        iso: explicit,
      }
    : null;

  if (job.applicationMode === "walk-in") {
    const schedules = getWalkInSchedules(job);

    if (!schedules?.length) {
      return status === "expired" ? { ...closing, status } : { status: "invalid" };
    }

    let last = null;

    for (const { date, time } of schedules) {
      const iso = deadlineIso({
        deadline: date,
        deadlineTime: time,
      });

      if (!last || Date.parse(iso) > Date.parse(last.iso)) {
        last = {
          source: "walk-in",
          iso,
        };
      }
    }

    if (!closing || Date.parse(last.iso) < Date.parse(closing.iso)) {
      closing = last;
    }
  }

  if (!closing) {
    return { status: "unspecified" };
  }

  return {
    ...closing,
    status: now >= Date.parse(closing.iso) ? "expired" : "recorded-active",
  };
}

function effectiveClosingIso(job) {
  return getJobClosingInfo(job).iso || "";
}
function isExpired(job) {
  return ["expired", "invalid", "unavailable"].includes(getJobClosingInfo(job).status);
}
function formatDeadline(job) {
  const deadline = deadlineIso(job);

  if (!deadline) return "";

  /** @type {Intl.DateTimeFormatOptions} */
  const options = {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: CONFIG.TIMEZONE,
  };

  if (job.deadlineTime) {
    options.hour = "numeric";
    options.minute = "2-digit";
    options.hour12 = true;
  }

  return (
    new Intl.DateTimeFormat("en-IN", options).format(new Date(deadline)) +
    (job.deadlineTime ? " IST" : "")
  );
}
function validJob(job) {
  const posted = postedDate(job);

  return (
    job.status === "published" &&
    job.demo !== true &&
    validSlug(job.slug) &&
    Boolean(text(job.title)) &&
    Boolean(text(job.organization)) &&
    ["government", "private"].includes(text(job.sector).toLowerCase()) &&
    validDate(posted) &&
    posted <= indiaDate(new Date()) &&
    (((job.deadline ?? "") === "" && (job.deadlineTime ?? "") === "") ||
      (Boolean(deadlineIso(job)) && job.deadline >= posted))
  );
}

// ==========================================
// CLOUDINARY IMAGES
// ==========================================

function getImage(...values) {
  for (const value of values) {
    const candidate =
      typeof value === "string" ? value : value?.secure_url || value?.secureUrl || value?.url;

    const safe = safeUrl(candidate);

    if (!safe) continue;

    const url = new URL(safe);

    if (
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/")
    ) {
      return url.href;
    }
  }

  return "";
}

function logoUrl(job) {
  return getImage(job.logoUrl, job.companyLogoUrl, job.logo, job.companyLogo, job.media?.logo);
}

function thumbnailUrl(job) {
  return getImage(job.thumbnailUrl, job.jobThumbnailUrl, job.thumbnail, job.media?.thumbnail);
}

// ==========================================
// FIRESTORE PUBLIC READ
// ==========================================

async function loadJob(slug, env) {
  const endpoint = new URL(
    "https://firestore.googleapis.com/v1/projects/" +
      `${CONFIG.FIREBASE_PROJECT}/databases/(default)/documents:runQuery`,
  );

  if (env.FIREBASE_API_KEY) {
    endpoint.searchParams.set("key", env.FIREBASE_API_KEY);
  }

  const filter = (fieldPath, value) => ({
    fieldFilter: {
      field: { fieldPath },
      op: "EQUAL",
      value: { stringValue: value },
    },
  });

  const payload = {
    structuredQuery: {
      select: {
        fields: FIELDS.map((fieldPath) => ({ fieldPath })),
      },
      from: [{ collectionId: "jobs" }],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [filter("status", "published"), filter("slug", slug)],
        },
      },
      limit: 2,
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
      await response.body?.cancel().catch(() => {});

      throw new Error(`Firestore HTTP ${response.status}`);
    }

    const rows = await readBoundedJson(response);

    if (!Array.isArray(rows)) {
      throw new Error("Invalid Firestore response");
    }

    const jobs = [];

    const prefix = `projects/${CONFIG.FIREBASE_PROJECT}/` + "databases/(default)/documents/jobs/";

    for (const row of rows) {
      if (!row || row.error) {
        throw new Error("Invalid Firestore result");
      }

      if (!row.document) continue;

      const document = row.document;

      if (!document.name?.startsWith(prefix)) {
        throw new Error("Unexpected document path");
      }

      const id = document.name.slice(prefix.length);

      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
        throw new Error("Invalid document ID");
      }

      const job = decodeFields(document.fields || {});

      if (job.status !== "published" || job.slug !== slug) {
        throw new Error("Unexpected job result");
      }

      jobs.push(job);
    }

    if (jobs.length > 1) {
      throw new Error("Duplicate job slug");
    }

    return jobs[0] || null;
  } finally {
    clearTimeout(timeout);
  }
}

// ==========================================
// BOUNDED JSON READER
// ==========================================

async function readBoundedText(response) {
  const reader = response.body?.getReader();

  if (!reader) {
    throw new Error("Missing response body");
  }

  const decoder = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: false,
  });
  let bytes = 0;
  let result = "";

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      bytes += value.byteLength;

      if (bytes > CONFIG.MAX_RESPONSE_BYTES) {
        throw new Error("Response too large");
      }

      result += decoder.decode(value, { stream: true });
    }

    result += decoder.decode();

    return result;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

// ==========================================
// FIRESTORE DECODER
// ==========================================

async function readBoundedJson(response) {
  return JSON.parse(await readBoundedText(response));
}

function decodeFields(fields) {
  const result = Object.create(null);

  for (const [key, value] of Object.entries(fields)) {
    result[key] = decodeValue(value);
  }

  return result;
}

function decodeValue(value) {
  if (!value || typeof value !== "object") return null;

  if ("stringValue" in value) return value.stringValue;

  if ("booleanValue" in value) return value.booleanValue;

  if ("timestampValue" in value) return value.timestampValue;

  if ("integerValue" in value) return Number(value.integerValue);

  if ("doubleValue" in value) return Number(value.doubleValue);

  if ("arrayValue" in value) {
    return (value.arrayValue.values || []).map(decodeValue);
  }

  if ("mapValue" in value) {
    return decodeFields(value.mapValue.fields || {});
  }

  return null;
}

// ==========================================
// TEXT AND ELIGIBILITY
// ==========================================
function jobSalaryText(job) {
  if (job.salaryType !== "stipend") {
    return text(job.salary) || "Salary not disclosed";
  }

  const raw = job.salaryAmount;

  const amount =
    (typeof raw === "number" || typeof raw === "string") && /^\d+$/.test(String(raw).trim())
      ? Number(raw)
      : null;

  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000) {
    return "Stipend — amount not disclosed";
  }

  const periods = {
    hourly: "per hour",
    daily: "per day",
    weekly: "per week",
    monthly: "per month",
    yearly: "per year",
  };

  const period = text(job.salaryPeriod);

  const suffix = Object.hasOwn(periods, period) ? ` ${periods[period]}` : "";

  return `₹${amount.toLocaleString("en-IN")}${suffix} (Stipend)`;
}
function plainText(value) {
  return text(value)
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1");
}

function listText(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === "string").join("\n")
    : text(value);
}

function eligibility(job) {
  if (job.deafEligible === true && job.hhEligible === true) {
    return "Deaf & Hard-of-Hearing candidates eligible";
  }

  if (job.deafEligible === true) {
    return "Deaf candidates eligible";
  }

  if (job.hhEligible === true) {
    return "Hard-of-Hearing candidates eligible";
  }

  return "Eligibility not confirmed";
}

// ==========================================
// ADVANCED VACANCY CONTENT
// PHASE 12F.4 / 12F.5 / 12F.6
// ==========================================

function jobContentText(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return plainText(value).trim();
}

function getAccessibilitySupport(job) {
  if (job.demo === true) return [];

  const support = [];

  if (job.writtenInterview === true) {
    support.push("Written interview available");
  }

  if (job.islSupport === true) {
    support.push("Indian Sign Language support");
  }

  if (job.textCommunication === true) {
    support.push("Text-based communication");
  }

  return support;
}

function eligibilityStatus(value) {
  return value === true ? "Eligible" : "Not confirmed";
}

function reservationStatus(value) {
  return value === true ? "Available" : "Not confirmed";
}
function getApplicationStatus(job) {
  const closing = getJobClosingInfo(job);
  const status = closing.status;

  if (status === "unavailable") {
    return "Application unavailable";
  }

  if (status === "invalid") {
    return "Application schedule could not be verified";
  }

  if (status === "expired") {
    return "Applications closed";
  }

  if (job.applicationMode === "walk-in") {
    const schedules = getWalkInSchedules(job);

    if (!schedules?.length || !text(job.walkInVenue)) {
      return "Check official interview details";
    }

    const startDate = text(job.applicationStartDate);

    if (
      startDate &&
      (!validDate(startDate) ||
        (job.deadline && startDate > job.deadline) ||
        schedules.some((item) => startDate > item.date))
    ) {
      return "Application schedule could not be verified";
    }

    if (startDate && startDate > indiaDate(new Date())) {
      return `Applications open on ${startDate}`;
    }

    return "Walk-in interview scheduled";
  }

  if (!safeUrl(job.applyUrl)) {
    return "Application link unavailable";
  }

  return status === "unspecified"
    ? "Check current availability"
    : "Confirm your applicable deadline";
}
function renderDeadlineNotice(job) {
  const closing = getJobClosingInfo(job);
  const status = closing.status;

  const closingLabel = closing.iso
    ? formatDeadline({
        deadline: closing.iso.slice(0, 10),
        deadlineTime: closing.iso.slice(11, 19) === "23:59:59" ? "" : closing.iso.slice(11, 16),
      })
    : "";
  const blocked = ["expired", "invalid", "unavailable"].includes(status);
  const messages = {
    expired:
      "The recorded application deadline or final applicable interview schedule has passed. Applications are marked as closed.",
    invalid:
      "The application deadline or interview schedule could not be verified. Application actions have been disabled.",
    unavailable: "Applications are unavailable for this vacancy.",
    unspecified:
      "No application deadline has been specified. Check the official recruitment source.",
    "recorded-active":
      closing.source === "walk-in"
        ? `Last recorded walk-in schedule: ${closingLabel}.`
        : `Recorded deadline: ${closingLabel}.`,
  };
  const notification = safeUrl(job.notificationUrl);
  return `
    <section data-job-deadline-notice="true" class="space-y-3 rounded-xl border p-4 ${blocked ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}">
      <h2 class="flex items-center gap-2 font-extrabold"><i data-lucide="${blocked ? "calendar-x" : "calendar-clock"}" class="h-5 w-5 shrink-0" aria-hidden="true"></i>Important Application Dates</h2>
      <p class="break-words text-sm font-bold leading-6">${escapeHtml(messages[status])}</p>
      ${status === "recorded-active" ? '<p class="text-sm leading-6 text-amber-900">Earlier deadlines may apply to particular candidate groups, regions or recruitment conditions. Confirm your applicable deadline before applying.</p>' : ""}
      ${text(job.applicationInstructions) ? `<details class="group rounded-lg border border-slate-200 bg-white p-3"><summary class="cursor-pointer text-sm font-bold text-slate-900">Check official application instructions</summary><p class="mt-3 whitespace-pre-line break-words text-sm leading-7 text-slate-600">${escapeHtml(plainText(job.applicationInstructions))}</p></details>` : ""}
      ${notification ? `<a href="${escapeHtml(notification)}" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-700">Read Official Notification</a>` : ""}
    </section>`;
}
// ==========================================
// WALK-IN INTERVIEW SCHEDULES — SSR
// ==========================================

function renderWalkInSchedules(job) {
  if (job.applicationMode !== "walk-in") {
    return "";
  }

  const schedules = getWalkInSchedules(job);

  if (!schedules?.length) {
    return `
      <section class="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <h2 class="font-bold text-amber-900">
          Walk-in interview
        </h2>
        <p class="mt-2 text-sm text-amber-800">
          Interview schedules could not be confirmed.
          Check the official notification.
        </p>
      </section>
    `;
  }

  const venue = text(job.walkInVenue);
  const documents = text(job.walkInDocuments);

  return `
    <section
      aria-labelledby="walkInScheduleHeading"
      class="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <h2
        id="walkInScheduleHeading"
        class="flex items-center gap-2 text-xl font-extrabold text-slate-900"
      >
        <i data-lucide="calendar-days"
           class="h-6 w-6 text-blue-700"
           aria-hidden="true"></i>
        Walk-in Interview Schedule
      </h2>

      <div class="grid gap-3 sm:grid-cols-2">
        ${schedules
          .map((schedule) => {
            const formattedDate = formatDeadline({
              deadline: schedule.date,
              deadlineTime: "",
            });

            return `
              <article class="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                ${
                  schedule.postName
                    ? `<h3 class="break-words font-bold text-slate-900">
                        ${escapeHtml(schedule.postName)}
                       </h3>`
                    : ""
                }

                <div>
                  <p class="text-xs font-semibold text-slate-500">
                    Interview date
                  </p>
                  <p class="mt-1 font-bold text-slate-900">
                    ${escapeHtml(formattedDate)}
                  </p>
                </div>

                <div>
                  <p class="text-xs font-semibold text-slate-500">
                    Reporting time
                  </p>
                  <p class="mt-1 text-sm text-slate-700">
                    ${escapeHtml(schedule.time ? `${schedule.time} IST` : "Not specified")}
                  </p>
                </div>
              </article>
            `;
          })
          .join("")}
      </div>

      <div class="rounded-xl bg-blue-50 p-4">
        <h3 class="flex items-center gap-2 font-bold text-blue-900">
          <i data-lucide="map-pin"
             class="h-5 w-5"
             aria-hidden="true"></i>
          Interview venue
        </h3>
        <p class="mt-2 whitespace-pre-line break-words text-sm leading-6 text-blue-900">
          ${escapeHtml(venue || "Check the official notification.")}
        </p>
      </div>

      ${
        documents
          ? `
            <div class="rounded-xl bg-slate-50 p-4">
              <h3 class="flex items-center gap-2 font-bold">
                <i data-lucide="file-text"
                   class="h-5 w-5 text-blue-700"
                   aria-hidden="true"></i>
                Documents to bring
              </h3>
              <p class="mt-2 whitespace-pre-line break-words text-sm leading-6 text-slate-700">
                ${escapeHtml(documents)}
              </p>
            </div>
          `
          : ""
      }

      <p class="text-xs leading-6 text-slate-600">
        Confirm the applicable post, reporting time and venue
        in the official recruitment notification before attending.
      </p>
    </section>
  `;
}
function renderRelatedCategoryLinks(job) {
  const government = text(job.sector).toLowerCase() === "government";
  const category = government ? "government" : "private";
  const label = government ? "Government Jobs" : "Private Jobs";
  return `<section aria-labelledby="relatedCategoryHeading" class="space-y-4 border-t border-slate-200 pt-6">
    <h2 id="relatedCategoryHeading" class="text-lg font-extrabold text-slate-900">Explore More Job Opportunities</h2>
    <p class="text-sm leading-6 text-slate-600">Discover other employment opportunities for Deaf and Hard-of-Hearing candidates.</p>
    <div class="flex flex-wrap gap-3">
      <a href="${CONFIG.SITE_URL}/jobs/${category}" class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-blue-700 hover:bg-blue-50">${label}</a>
      <a href="${CONFIG.SITE_URL}/jobs" class="inline-flex min-h-11 items-center rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white hover:bg-blue-800">Browse All Jobs</a>
    </div></section>`;
}

// ==========================================
// 12F.4 — ADVANCED ELIGIBILITY SSR
// ==========================================

function renderAdvancedEligibility(job) {
  const deafConfirmed = job.deafEligible === true && job.demo !== true;

  const hhConfirmed = job.hhEligible === true && job.demo !== true;

  const reservationConfirmed = job.pwbdReservation === true && job.demo !== true;

  const support = getAccessibilitySupport(job);

  const row = (label, status, confirmed) => `
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-white p-3">

      <div class="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-700">

        <i
          data-lucide="${confirmed ? "check-circle" : "info"}"
          class="h-5 w-5 shrink-0 ${confirmed ? "text-emerald-700" : "text-slate-500"}"
          aria-hidden="true"
        ></i>

        <span class="break-words">
          ${escapeHtml(label)}
        </span>

      </div>

      <span class="rounded-md px-3 py-1 text-xs font-bold ${
        confirmed ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"
      }">

        ${escapeHtml(status)}

      </span>

    </div>
  `;

  return `
    <section
      aria-labelledby="jobEligibilityHeading"
      class="space-y-4 rounded-2xl border border-blue-200 bg-blue-50 p-5 sm:p-6"
    >

      <h2
        id="jobEligibilityHeading"
        class="flex items-center gap-3 text-lg font-extrabold text-blue-950"
      >
        <i
          data-lucide="accessibility"
          class="h-7 w-7 shrink-0 text-blue-700"
          aria-hidden="true"
        ></i>

        Deaf, HH and PwBD Eligibility
      </h2>

      <p class="text-sm leading-6 text-blue-900">
        Check disability eligibility separately from
        workplace accessibility arrangements.
      </p>

      <div class="grid gap-3">

        ${row("Deaf candidates", eligibilityStatus(deafConfirmed), deafConfirmed)}

        ${row("Hard-of-Hearing candidates", eligibilityStatus(hhConfirmed), hhConfirmed)}

        ${row("PwBD reservation", reservationStatus(reservationConfirmed), reservationConfirmed)}

      </div>

      <div class="space-y-3 rounded-xl border border-blue-100 bg-white p-4">

        <h3 class="flex items-center gap-2 font-extrabold text-slate-900">

          <i
            data-lucide="hand-helping"
            class="h-5 w-5 text-blue-700"
            aria-hidden="true"
          ></i>

          Accessibility Arrangements

        </h3>

        ${
          support.length
            ? `
              <p class="text-sm font-semibold text-emerald-800">
                Support recorded for this vacancy:
              </p>

              <ul class="space-y-3 text-sm text-slate-700">
                ${support
                  .map(
                    (item) => `
                      <li class="flex items-start gap-2">

                        <i
                          data-lucide="check-circle"
                          class="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                          aria-hidden="true"
                        ></i>

                        <span class="break-words">
                          ${escapeHtml(item)}
                        </span>

                      </li>
                    `,
                  )
                  .join("")}
              </ul>
            `
            : `
              <p class="text-sm leading-6 text-slate-600">
                Specific accessibility arrangements have
                not been confirmed. Contact the recruiting
                employer or check the official notification.
              </p>
            `
        }

        ${
          text(job.accessibilityNotes)
            ? `
              <div class="space-y-2 rounded-lg bg-slate-50 p-3">

                <h4 class="text-sm font-bold text-slate-900">
                  Additional Accessibility Information
                </h4>

                <p class="whitespace-pre-line break-words text-sm leading-6 text-slate-700">
                  ${escapeHtml(jobContentText(job.accessibilityNotes))}
                </p>

              </div>
            `
            : ""
        }

      </div>

      <p class="text-xs leading-6 text-blue-900">
        Eligibility is subject to the official recruitment
        requirements. A disability reservation or recorded
        accessibility arrangement does not guarantee
        selection or every workplace accommodation.
      </p>

    </section>
  `;
}

// ==========================================
// 12F.5 — QUICK VACANCY SUMMARY SSR
// ==========================================

function renderQuickVacancySummary(job) {
  const label = (value) => {
    const result = text(value);

    return result ? result.charAt(0).toUpperCase() + result.slice(1) : "";
  };

  const facts = [
    ["Hiring Organization", job.organization, "building-2"],
    ["Job Sector", label(job.sector), "landmark"],
    ["Employment Type", label(job.employmentType), "briefcase-business"],
    ["Work Mode", label(job.workMode), "laptop"],
    ["Job Location", job.location, "map-pin"],
    ["Total Vacancies", job.vacancies, "users"],
    [job.salaryType === "stipend" ? "Stipend" : "Salary / Pay", jobSalaryText(job), "wallet"],
    ["Experience", text(job.experience) || "Check official requirements", "briefcase"],
    ["Age Limit", job.ageLimit, "user-round"],
    ["Application Fee", job.applicationFee, "indian-rupee"],
    ["Published On DeafJobs.in", postedDate(job), "calendar-days"],
    ["Listed Application Deadline", formatDeadline(job) || "Not specified", "calendar-clock"],
  ];

  const expired = isExpired(job);

  const verified = job.sourceVerified === true && job.demo !== true;

  return `
    <section
      aria-labelledby="quickJobSummaryHeading"
      class="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >

      <h2
        id="quickJobSummaryHeading"
        class="flex items-center gap-3 text-xl font-extrabold tracking-tight text-slate-900"
      >

        <i
          data-lucide="clipboard-list"
          class="h-6 w-6 shrink-0 text-blue-700"
          aria-hidden="true"
        ></i>

        Quick Vacancy Summary

      </h2>

      <p class="text-sm leading-6 text-slate-600">
        Review the important vacancy information before
        checking the complete eligibility and application
        requirements.
      </p>

      <dl class="grid grid-cols-1 gap-3 sm:grid-cols-2">

        ${facts
          .map(
            ([name, value, iconName]) => `

              <div class="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-4">

                <dt class="flex items-center gap-2 text-xs font-semibold text-slate-600 sm:text-sm">

                  <i
                    data-lucide="${iconName}"
                    class="h-4 w-4 shrink-0 text-blue-700"
                    aria-hidden="true"
                  ></i>

                  ${escapeHtml(name)}

                </dt>

                <dd class="mt-2 whitespace-pre-line break-words text-sm font-bold leading-6 text-slate-900">

                  ${escapeHtml(jobContentText(value) || "Not specified")}

                </dd>

              </div>
            `,
          )
          .join("")}

      </dl>

      ${
        text(job.qualification)
          ? `
            <div class="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">

              <h3 class="flex items-center gap-2 text-sm font-extrabold text-slate-900">

                <i
                  data-lucide="graduation-cap"
                  class="h-5 w-5 shrink-0 text-blue-700"
                  aria-hidden="true"
                ></i>

                Educational Qualification

              </h3>

              <p class="whitespace-pre-line break-words text-sm leading-7 text-slate-600">
                ${escapeHtml(jobContentText(job.qualification))}
              </p>

            </div>
          `
          : ""
      }

      <div class="space-y-2 rounded-xl border p-4 ${
        expired ? "border-red-200 bg-red-50" : "border-blue-200 bg-blue-50"
      }">

        <h3 class="flex items-center gap-2 text-sm font-extrabold ${
          expired ? "text-red-900" : "text-blue-950"
        }">

          <i
            data-lucide="${expired ? "calendar-x" : "calendar-check"}"
            class="h-5 w-5 shrink-0"
            aria-hidden="true"
          ></i>

          Application Status

        </h3>

        <p class="text-sm font-bold ${expired ? "text-red-800" : "text-blue-900"}">
          ${escapeHtml(getApplicationStatus(job))}
        </p>

        <p class="text-xs leading-6 ${expired ? "text-red-800" : "text-blue-800"}">
          ${
            expired
              ? `${getApplicationStatus(job)}. Check the official recruitment notification.`
              : "Application deadlines may differ by candidate category, location or recruitment conditions. Always check the applicable deadline in the official notification."
          }
        </p>

      </div>

      <div class="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">

        <i
          data-lucide="${verified ? "shield-check" : "shield-alert"}"
          class="mt-0.5 h-6 w-6 shrink-0 ${verified ? "text-emerald-700" : "text-amber-700"}"
          aria-hidden="true"
        ></i>

        <div class="min-w-0 space-y-1">

          <p class="text-sm font-bold text-slate-900">
            ${verified ? "Source checked" : "Source verification not confirmed"}
          </p>

          <p class="text-xs leading-6 text-slate-600">
            ${
              verified
                ? "The job record is marked as source checked. Confirm current availability and requirements before applying."
                : "Review the original recruitment source before sharing personal information or submitting an application."
            }
          </p>

        </div>

      </div>

    </section>
  `;
}

// ==========================================
// 12F.6 — DYNAMIC FAQ HTML SSR
// ==========================================

function renderJobFaqs(job) {
  if (job.demo === true) return "";

  const faqs = getJobFaqs(job);

  if (!faqs.length) return "";

  return `
    <section
      aria-labelledby="singleJobFaqHeading"
      class="space-y-5 border-t border-slate-200 pt-6"
    >

      <h2
        id="singleJobFaqHeading"
        class="flex items-center gap-3 text-xl font-extrabold tracking-tight text-slate-900"
      >

        <i
          data-lucide="message-square-text"
          class="h-6 w-6 shrink-0 text-blue-700"
          aria-hidden="true"
        ></i>

        Frequently Asked Questions

      </h2>

      <p class="text-sm leading-6 text-slate-600">

        Common questions about the
        ${escapeHtml(job.title)}
        vacancy, including disability eligibility,
        qualifications and application requirements.

      </p>

      <div class="space-y-3">

        ${faqs
          .map(
            (faq) => `
              <details class="group overflow-hidden rounded-xl border border-slate-200 bg-white">

                <summary class="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-4 py-4 font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700 [&::-webkit-details-marker]:hidden sm:px-5">

                  <span class="min-w-0 break-words text-sm leading-6 sm:text-base">
                    ${escapeHtml(faq.question)}
                  </span>

                  <i
                    data-lucide="chevron-down"
                    class="h-5 w-5 shrink-0 text-blue-700 motion-safe:transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  ></i>

                </summary>

                <div class="space-y-3 border-t border-slate-100 px-4 py-4 sm:px-5">

                  <p class="whitespace-pre-line break-words text-sm leading-7 text-slate-600">
                    ${escapeHtml(faq.answer)}
                  </p>

                </div>

              </details>
            `,
          )
          .join("")}

      </div>

      <div class="flex flex-col items-start justify-between gap-4 rounded-xl border border-blue-100 bg-blue-50 p-4 sm:flex-row sm:items-center">

        <div class="min-w-0 space-y-1">

          <h3 class="font-extrabold text-blue-950">
            Still have questions?
          </h3>

          <p class="text-sm leading-6 text-blue-900">
            Contact DeafJobs.in for text-based assistance
            or refer to the official recruitment notification.
          </p>

        </div>

        <a
          href="${CONFIG.SITE_URL}/contact"
          class="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white hover:bg-blue-800"
        >

          <i
            data-lucide="mail"
            class="h-4 w-4 shrink-0"
            aria-hidden="true"
          ></i>

          Contact Us

        </a>

      </div>

    </section>
  `;
}

// ==========================================
// 12F.6 — DYNAMIC FAQ DATA
// ==========================================

function getJobFaqs(job) {
  const faqs = [];

  function add(question, answer) {
    const cleanQuestion = text(question);
    const cleanAnswer = jobContentText(answer);

    if (!cleanQuestion || !cleanAnswer) return;

    if (faqs.some((faq) => faq.question === cleanQuestion)) {
      return;
    }

    faqs.push({
      question: cleanQuestion,
      answer: cleanAnswer,
    });
  }

  const title = text(job.title) || "this vacancy";

  const company = text(job.organization) || "the recruiting employer";

  const deafEligible = job.deafEligible === true && job.demo !== true;

  const hhEligible = job.hhEligible === true && job.demo !== true;

  const reservationAvailable = job.pwbdReservation === true && job.demo !== true;

  // FAQ 1 — Overview
  add(
    `What is the ${title} job?`,
    `${title} is a vacancy listed on DeafJobs.in for ${company}. Review the job description, qualifications, disability eligibility and official application requirements before applying.`,
  );

  // FAQ 2 — Deaf eligibility
  add(
    "Can Deaf candidates apply for this job?",
    deafEligible
      ? `Yes. Deaf candidates are listed as eligible for the ${title} vacancy, subject to the official educational, disability and other recruitment requirements.`
      : "Eligibility for Deaf candidates has not been confirmed in the available job record. Check the official recruitment notification or contact the recruiting authority.",
  );

  // FAQ 3 — HH eligibility
  add(
    "Can Hard-of-Hearing candidates apply?",
    hhEligible
      ? `Yes. Hard-of-Hearing candidates are listed as eligible for the ${title} vacancy, subject to the official recruitment requirements.`
      : "Eligibility for Hard-of-Hearing candidates has not been confirmed in the available job record. Review the official notification before applying.",
  );

  // FAQ 4 — Reservation
  add(
    "Is PwBD reservation available?",
    reservationAvailable
      ? "The vacancy record indicates that PwBD reservation is available. Check the official notification for eligible disability categories, applicable reservation details and certificate requirements."
      : "PwBD reservation has not been confirmed in the available job record. Refer to the official recruitment notification for accurate reservation information.",
  );

  // FAQ 5 — Salary
  add(
    job.salaryType === "stipend"
      ? "What is the stipend for this apprenticeship?"
      : "What is the salary for this job?",
    jobSalaryText(job),
  );

  // FAQ 6 — Vacancies
  if (jobContentText(job.vacancies)) {
    add(
      "How many vacancies are available?",
      `The published vacancy information lists: ${jobContentText(job.vacancies)}. Check the official vacancy distribution for category-specific posts.`,
    );
  }

  // FAQ 7 — Location
  if (text(job.location)) {
    const mode = text(job.workMode);

    const workMode = mode ? mode.charAt(0).toUpperCase() + mode.slice(1) : "";

    add(
      "Where is this job located?",
      `The listed job location is ${text(job.location)}.${
        workMode ? ` Work mode: ${workMode}.` : ""
      } Confirm the actual posting location with the recruiting employer.`,
    );
  }

  // FAQ 8 — Qualification
  if (jobContentText(job.qualification)) {
    add("What educational qualifications are required?", job.qualification);
  }

  // FAQ 9 — Experience
  if (jobContentText(job.experience)) {
    add("Is previous work experience required?", job.experience);
  }

  // FAQ 10 — Age limit
  if (jobContentText(job.ageLimit)) {
    add(
      "What is the age limit?",
      `${jobContentText(job.ageLimit)}\nCheck the official notification for applicable age relaxations and eligibility conditions.`,
    );
  }

  // FAQ 11 — Application fee
  if (jobContentText(job.applicationFee)) {
    add(
      "Is there an application fee?",
      `${jobContentText(job.applicationFee)}\nVerify all fees using the official recruitment source. DeafJobs.in does not charge candidates to browse jobs.`,
    );
  }

  // FAQ 12 — Deadline

  if (isExpired(job)) {
    add(
      "Can I still apply for this vacancy?",
      `${getApplicationStatus(job)}. Check the official recruitment notification.`,
    );
  } else if (job.applicationMode === "walk-in") {
    const schedules = getWalkInSchedules(job);

    add(
      "When is the walk-in interview?",
      [
        getApplicationStatus(job),

        ...(schedules || []).map((item) =>
          [
            item.postName,
            item.date,
            item.time ? `${item.time} IST` : "Reporting time not specified",
          ]
            .filter(Boolean)
            .join(" | "),
        ),

        job.deadline ? `Application deadline: ${formatDeadline(job)}` : "",

        "Confirm your applicable schedule in the official notification.",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  } else if (job.deadline) {
    add(
      "What is the listed application deadline?",
      `The recorded application deadline is ${formatDeadline(job)}. Check the official notification for applicable conditions.`,
    );
  } else {
    add(
      "What is the application deadline?",
      "The application deadline has not been specified. Check the official recruitment source.",
    );
  }

  // FAQ 13 — Accessibility
  const support = getAccessibilitySupport(job);

  add(
    "What accessibility arrangements are available?",
    support.length
      ? `The vacancy record lists the following accessibility arrangements:\n\n${support
          .map((item) => `- ${item}`)
          .join(
            "\n",
          )}\n\nConfirm your individual communication and accommodation requirements with the recruiting employer.`
      : "Specific workplace or recruitment accessibility arrangements have not been confirmed. Contact the recruiting employer to ask about written interviews, Indian Sign Language support, text communication or other required accommodations.",
  );

  // FAQ 14 — Application instructions

  if (job.demo === true) {
    add(
      "How can I apply for this job?",
      "This is a demonstration vacancy and does not accept real applications.",
    );
  } else if (isExpired(job)) {
    add(
      "How can I apply for this job?",
      `${getApplicationStatus(job)}. Check the official recruitment notification.`,
    );
  } else if (job.applicationMode === "walk-in") {
    add(
      "How can I apply for this job?",
      [
        getApplicationStatus(job),

        text(job.walkInVenue)
          ? `Interview venue: ${text(job.walkInVenue)}`
          : "Interview venue not confirmed.",

        text(job.walkInDocuments) ? `Documents to bring: ${text(job.walkInDocuments)}` : "",

        jobContentText(job.applicationInstructions),

        "Confirm your applicable interview date, reporting time and eligibility in the official notification before attending.",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  } else {
    add(
      "How can I apply for this job?",
      jobContentText(job.applicationInstructions) ||
        "Review the official recruitment notification and follow the application instructions provided by the recruiting authority. Confirm eligibility and current application availability before submitting your application.",
    );
  }
  // FAQ 15 — Registration
  add(
    "Do I need to register on DeafJobs.in to apply?",
    "No registration is required to browse vacancy information on DeafJobs.in. Follow the recruiting employer's official application process. Any registration required by the recruiting authority is separate.",
  );

  // FAQ 16 — Selection
  add(
    "Does DeafJobs.in guarantee job selection?",
    "No. DeafJobs.in provides employment information. Eligibility verification, interviews, selection and appointments are managed by the recruiting employer or authority.",
  );

  return faqs;
}

function canonicalUrl(job) {
  return `${CONFIG.SITE_URL}/jobs/${job.slug}`;
}

// ==========================================
// 12F.8 — SERVER RENDERED BREADCRUMBS
// ==========================================

function getJobBreadcrumbs(job) {
  const sector = text(job.sector).toLowerCase();

  const items = [
    {
      name: "Home",
      url: `${CONFIG.SITE_URL}/`,
    },
    {
      name: "Jobs",
      url: `${CONFIG.SITE_URL}/jobs`,
    },
  ];

  if (sector === "government") {
    items.push({
      name: "Government Jobs",
      url: `${CONFIG.SITE_URL}/jobs/government`,
    });
  } else if (sector === "private") {
    items.push({
      name: "Private Jobs",
      url: `${CONFIG.SITE_URL}/jobs/private`,
    });
  }

  items.push({
    name: job.title,
    url: canonicalUrl(job),
  });

  return items;
}

function createBreadcrumbSchema(job) {
  return {
    "@context": "https://schema.org",

    "@type": "BreadcrumbList",

    "@id": `${canonicalUrl(job)}#breadcrumb`,

    itemListElement: getJobBreadcrumbs(job).map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

function renderJobBreadcrumbs(job) {
  const items = getJobBreadcrumbs(job);

  return `
    <nav
      id="jobBreadcrumb"
      aria-label="Breadcrumb"
      class="mb-5 text-sm text-slate-600"
    >
      <ol class="flex flex-wrap items-center gap-2">

        ${items
          .map((item, index) => {
            const last = index === items.length - 1;

            return `
            ${index > 0 ? '<li aria-hidden="true">/</li>' : ""}

            <li>
              ${
                last
                  ? `
                    <span
                      aria-current="page"
                      class="break-words font-semibold text-slate-900"
                    >
                      ${escapeHtml(item.name)}
                    </span>
                  `
                  : `
                    <a
                      href="${escapeHtml(item.url)}"
                      class="hover:text-blue-700 hover:underline"
                    >
                      ${escapeHtml(item.name)}
                    </a>
                  `
              }
            </li>
          `;
          })
          .join("")}

      </ol>
    </nav>
  `;
}

// ==========================================
// JOBPOSTING STRUCTURED DATA
// ==========================================
// ==========================================
// WALK-IN JOBPOSTING ELIGIBILITY
// ==========================================

function hasValidWalkInApplication(job) {
  if (job.applicationMode !== "walk-in") {
    return false;
  }

  const schedules = getWalkInSchedules(job);

  if (!schedules?.length || !text(job.walkInVenue)) {
    return false;
  }

  if (isExpired(job)) {
    return false;
  }

  const startDate = text(job.applicationStartDate);

  if (startDate) {
    if (!validDate(startDate)) {
      return false;
    }

    if (startDate > indiaDate(new Date())) {
      return false;
    }

    if (job.deadline && startDate > job.deadline) {
      return false;
    }

    if (schedules.some((item) => startDate > item.date)) {
      return false;
    }
  }

  return true;
}

function walkInSchemaText(job) {
  if (!hasValidWalkInApplication(job)) {
    return "";
  }

  const schedules = getWalkInSchedules(job);

  return [
    "Walk-in interview schedules:",

    ...schedules.map((item) =>
      [item.postName, item.date, item.time ? `${item.time} IST` : "Reporting time not specified"]
        .filter(Boolean)
        .join(" | "),
    ),

    `Interview venue: ${text(job.walkInVenue)}`,

    text(job.walkInDocuments) ? `Documents required: ${text(job.walkInDocuments)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
function createSchema(job) {
  if (
    !validJob(job) ||
    job.sourceVerified !== true ||
    isExpired(job) ||
    !text(job.description) ||
    !(job.applicationMode === "walk-in" ? hasValidWalkInApplication(job) : safeUrl(job.applyUrl)) ||
    !safeUrl(job.sourceUrl)
  ) {
    return null;
  }

  const mode = text(job.workMode).toLowerCase();

  const remote = mode === "remote";

  const nationwide =
    mode === "on-site" &&
    text(job.location).toLowerCase() === "across india" &&
    job.locationCountry === "IN" &&
    !text(job.locationCity) &&
    !text(job.locationState);

  const statewide =
    mode === "on-site" &&
    job.locationCountry === "IN" &&
    !text(job.locationCity) &&
    Boolean(text(job.locationState)) &&
    text(job.location).toLowerCase() === `across ${text(job.locationState).toLowerCase()}`;

  const validLocation = remote
    ? job.remoteApplicantCountry === "IN"
    : nationwide ||
      statewide ||
      (["on-site", "hybrid"].includes(mode) &&
        job.locationCountry === "IN" &&
        Boolean(text(job.locationCity)) &&
        Boolean(text(job.locationState)));

  if (!validLocation) return null;

  const description = [
    plainText(job.description),
    text(job.qualification) ? `Qualifications:\n${plainText(job.qualification)}` : "",
    text(job.experience) ? `Experience:\n${plainText(job.experience)}` : "",
    listText(job.responsibilities) ? `Responsibilities:\n${listText(job.responsibilities)}` : "",
    listText(job.skills) ? `Required skills:\n${listText(job.skills)}` : "",
    listText(job.requirements) ? `Requirements:\n${listText(job.requirements)}` : "",
    walkInSchemaText(job),
  ]
    .filter(Boolean)
    .join("\n\n");

  const schema = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    "@id": `${canonicalUrl(job)}#jobposting`,
    title: text(job.title),
    description: escapeHtml(description).replace(/\n/g, "<br>"),
    datePosted: postedDate(job),
    url: canonicalUrl(job),
    hiringOrganization: {
      "@type": "Organization",
      name: job.organization,
    },
  };

  const logo = logoUrl(job);

  if (logo) {
    schema.hiringOrganization.logo = logo;
  }

  if (remote) {
    schema.jobLocationType = "TELECOMMUTE";

    schema.applicantLocationRequirements = {
      "@type": "Country",
      name: "India",
    };
  } else {
    schema.jobLocation = {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressCountry: "IN",
        ...(text(job.locationCity) ? { addressLocality: job.locationCity } : {}),

        ...(text(job.locationState) ? { addressRegion: job.locationState } : {}),
      },
    };
  }

  const employmentTypes = {
    "full-time": "FULL_TIME",
    "part-time": "PART_TIME",
    internship: "INTERN",
    apprenticeship: "OTHER",
    contract: "CONTRACTOR",
  };

  const employmentType = employmentTypes[text(job.employmentType).toLowerCase()];

  if (employmentType) {
    schema.employmentType = employmentType;
  }

  const deadline = effectiveClosingIso(job);

  if (deadline) {
    schema.validThrough = deadline;
  }

  // Add vacancy count only when explicitly provided.
  const rawVacancies = job.vacancies;

  const totalOpenings =
    typeof rawVacancies === "number"
      ? rawVacancies
      : typeof rawVacancies === "string" && /^\d+$/.test(rawVacancies.trim())
        ? Number(rawVacancies.trim())
        : null;

  if (Number.isSafeInteger(totalOpenings) && totalOpenings > 0) {
    schema.totalJobOpenings = totalOpenings;
  }

  return schema;
}

// ==========================================
// SERVER RENDERED HTML
// ==========================================

async function renderOriginalDesign(job, robots) {
  const canonical = canonicalUrl(job);

  const title = text(job.seoTitle) || `${job.title} | ${job.organization} | DeafJobs.in`;

  const description = (
    text(job.seoDescription) ||
    plainText(job.description) ||
    `${job.title} at ${job.organization}`
  )
    .replace(/\s+/g, " ")
    .slice(0, 160);

  const thumbnailImage = thumbnailUrl(job);
  const companyImage = logoUrl(job);

  const image = thumbnailImage || companyImage || `${CONFIG.SITE_URL}/img/og-image-jobs.png`;

  const imageAlt = thumbnailImage
    ? `${job.title} recruitment image`
    : companyImage
      ? `${job.organization} logo`
      : "DeafJobs.in — Find Your Next Opportunity";

  const schema = createSchema(job);

  const expired = isExpired(job);

  // PUBLIC JOB LISTING SEO BUILD METADATA
  const homeMetadata = {
    version: 1,

    slug: job.slug,

    title: text(job.title),

    company: text(job.organization),

    sector: text(job.sector).toLowerCase(),

    employmentType: text(job.employmentType).toLowerCase(),

    workMode: text(job.workMode).toLowerCase(),

    location: text(job.location),

    salary: jobSalaryText(job),

    qualification: text(job.qualification),

    eligibility: eligibility(job),

    postedDate: postedDate(job),

    deadline: text(job.deadline),
    expiresAt: effectiveClosingIso(job),

    verified: job.sourceVerified === true,

    status: job.status,

    demo: job.demo === true,

    expired,
  };

  const controller = new AbortController();

  const timeout = setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT);

  try {
    const template = await fetch(CONFIG.TEMPLATE_URL, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        Accept: "text/html",
      },
    });

    if (!template.ok || !template.headers.get("Content-Type")?.includes("text/html")) {
      throw new Error("Invalid Firebase HTML template");
    }

    const section = (heading, value) => {
      if (!text(value)) return "";

      return `
        <section class="space-y-3 border-t border-slate-100 pt-5">
          <h2 class="text-lg font-extrabold text-slate-900">
            ${escapeHtml(heading)}
          </h2>

          <p class="whitespace-pre-line break-words text-sm leading-7 text-slate-600">
            ${escapeHtml(plainText(value))}
          </p>
        </section>
      `;
    };

    const externalLink = (label, value) => {
      const url = safeUrl(value);

      if (!url) return "";

      return `
        <a href="${escapeHtml(url)}"
           target="_blank"
           rel="noopener noreferrer"
           class="inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-blue-700">
          ${escapeHtml(label)}
        </a>
      `;
    };

    const thumbnail = thumbnailUrl(job);
    const logo = logoUrl(job);

    const content = `
      <div class="min-w-0 space-y-6 p-4 sm:p-7">

        <div class="flex items-start gap-4">
          ${
            logo
              ? `<img src="${escapeHtml(logo)}"
                      alt="${escapeHtml(job.organization)} logo"
                      class="h-16 w-16 shrink-0 rounded-xl border border-slate-100 object-contain p-2">`
              : ""
          }

          <div class="min-w-0 flex-1">
            <h1 class="break-words text-2xl font-extrabold tracking-tight sm:text-3xl">
              ${escapeHtml(job.title)}
            </h1>

            <p class="mt-2 font-medium text-slate-600">
              ${escapeHtml(job.organization)}
            </p>

            <p class="mt-1 text-sm text-slate-500">
              ${escapeHtml(job.location)}
            </p>
          </div>
        </div>

        ${
          thumbnail
            ? `<img src="${escapeHtml(thumbnail)}"
                    alt="${escapeHtml(job.title)} recruitment image"
                    class="aspect-video w-full rounded-xl border border-slate-100 object-contain">`
            : ""
        }

        <div class="flex flex-wrap gap-2">
          ${[job.sector, job.employmentType, job.workMode]
            .filter(Boolean)
            .map(
              (value) => `
                <span class="rounded-md bg-blue-50 px-3 py-1 text-xs font-semibold capitalize text-blue-700">
                  ${escapeHtml(value)}
                </span>
              `,
            )
            .join("")}
        </div>

        <p class="text-xl font-extrabold text-slate-900">
          ${escapeHtml(jobSalaryText(job))}
        </p>

        ${renderQuickVacancySummary(job)}
        ${renderAdvancedEligibility(job)}
        ${renderDeadlineNotice(job)}
        ${renderWalkInSchedules(job)}

        ${
          expired
            ? `<p class="rounded-xl bg-red-50 p-4 font-bold text-red-700">${escapeHtml(getApplicationStatus(job))}</p>`
            : `<p data-job-apply-placeholder="true" class="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900">Enable JavaScript to refresh vacancy information before accessing the application action. You can still read the official notification below.</p>`
        }

        <div class="flex flex-wrap gap-2">
          ${externalLink("Official Notification", job.notificationUrl)}
          ${externalLink("Original Source", job.sourceUrl)}
        </div>

        ${section("Job Description", job.description)}
        ${section("Responsibilities", listText(job.responsibilities))}
        ${section("Requirements", listText(job.requirements))}
        ${section("Required Skills", listText(job.skills))}
        ${section("How to Apply", job.applicationInstructions)}
        ${renderJobFaqs(job)}
        ${renderRelatedCategoryLinks(job)}
        <div class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Always verify the original vacancy and application requirements.
          DeafJobs.in does not guarantee selection or employment.
        </div>

        <a href="${escapeHtml(canonical)}"
           class="text-sm font-bold text-blue-700">
          Open interactive job page
        </a>

      </div>
    `;

    const rewriter = new HTMLRewriter();
    const managedSelectors = [
      "title",
      'meta[name="description"]',
      'meta[name="robots"]',
      'link[rel="canonical"]',
      'meta[property="og:type"]',
      'meta[property="og:title"]',
      'meta[property="og:description"]',
      'meta[property="og:url"]',
      'meta[property="og:image"]',
      'meta[property="og:site_name"]',
      'meta[property="og:locale"]',
      'meta[property="og:image:alt"]',
      'meta[name="twitter:card"]',
      'meta[name="twitter:title"]',
      'meta[name="twitter:description"]',
      'meta[name="twitter:image"]',
      'meta[name="twitter:image:alt"]',
      'script[id="homeJobMetadata"]',
      'script[id="jobBreadcrumbSchema"]',
      'script[id="jobPostingSchema"]',
    ];
    for (const selector of managedSelectors) {
      rewriter.on(selector, {
        element(node) {
          node.remove();
        },
      });
    }
    rewriter
      .on("head", {
        element(node) {
          node.append(
            `
        <title>${escapeHtml(title)}</title>
        <meta name="description" content="${escapeHtml(description)}">
        <meta name="robots" content="${escapeHtml(robots)}">
        <link id="jobCanonical" rel="canonical" href="${escapeHtml(canonical)}">
        <meta property="og:type" content="website">
        <meta property="og:title" content="${escapeHtml(title)}">
        <meta property="og:description" content="${escapeHtml(description)}">
        <meta property="og:url" content="${escapeHtml(canonical)}">
        <meta property="og:image" content="${escapeHtml(image)}">
        <meta property="og:site_name"
              content="DeafJobs.in">

        <meta property="og:locale"
              content="en_IN">

        <meta property="og:image:alt"
              content="${escapeHtml(imageAlt)}">

        <meta name="twitter:card"
              content="summary_large_image">

        <meta name="twitter:title"
              content="${escapeHtml(title)}">

        <meta name="twitter:description"
              content="${escapeHtml(description)}">

        <meta name="twitter:image"
              content="${escapeHtml(image)}">

        <meta name="twitter:image:alt"
              content="${escapeHtml(imageAlt)}">

        <script id="homeJobMetadata" type="application/json">${safeJson(homeMetadata)}</script>
        <script id="jobBreadcrumbSchema" type="application/ld+json">${safeJson(createBreadcrumbSchema(job))}</script>
        ${
          schema
            ? `<script id="jobPostingSchema" type="application/ld+json">${safeJson(schema)}</script>`
            : ""
        }
      `,
            { html: true },
          );
        },
      })

      .on("link[href]", {
        element(node) {
          const href = node.getAttribute("href");

          if (href?.startsWith("/") && !href.startsWith("//")) {
            node.setAttribute("href", new URL(href, CONFIG.SITE_URL).href);
          }
        },
      })

      .on("img[src]", {
        element(node) {
          const src = node.getAttribute("src");

          if (src?.startsWith("/") && !src.startsWith("//")) {
            node.setAttribute("src", new URL(src, CONFIG.SITE_URL).href);
          }
        },
      })

      .on("a[href]", {
        element(node) {
          const href = node.getAttribute("href");

          if (href?.startsWith("/") && !href.startsWith("//")) {
            node.setAttribute("href", new URL(href, CONFIG.SITE_URL).href);
          }
        },
      })

      .on("script[src]", {
        element(node) {
          const src = node.getAttribute("src");

          if (!src) return;

          const scriptOrigin = robots === "index, follow" ? CONFIG.SITE_URL : CONFIG.TEMPLATE_URL;

          const url = new URL(src, scriptOrigin);

          node.setAttribute("src", url.href);
        },
      })

      .on("#singleJobLoading", {
        element(node) {
          const classes = node.getAttribute("class") || "";

          node.setAttribute("class", `${classes} hidden`.trim());
        },
      })

      .on("#jobBreadcrumb", {
        element(node) {
          node.remove();
        },
      })

      .on("#main-content", {
        element(node) {
          node.prepend(renderJobBreadcrumbs(job), { html: true });
        },
      })

      .on("#singleJobDetails", {
        element(node) {
          const classes = node.getAttribute("class") || "";

          node.setAttribute(
            "class",
            classes
              .split(/\s+/)
              .filter((name) => name !== "hidden")
              .join(" "),
          );
          node.setAttribute("data-ssr", "true");

          node.setInnerContent(content, { html: true });
        },
      })

      .on("noscript", {
        element(node) {
          node.remove();
        },
      });

    // Bound both template input and final output, including HTMLRewriter expansion.
    const templateText = await readBoundedText(template);
    const transformed = rewriter.transform(
      new Response(templateText, {
        headers: { "Content-Type": "text/html; charset=UTF-8" },
      }),
    );
    const html = await readBoundedText(transformed);
    if (
      !html.includes('data-ssr="true"') ||
      !html.includes('id="singleJobDetails"') ||
      !html.includes('id="jobBreadcrumb"') ||
      !html.includes('id="homeJobMetadata"')
    ) {
      throw new Error("Incomplete rendered job template");
    }
    return html;
  } finally {
    clearTimeout(timeout);
  }
}
