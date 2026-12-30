import { db } from "./firebase-config.js";

import {
  collection,
  query,
  where,
  limit,
  documentId,
  getDocsFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
const RESERVED_JOB_SLUGS = new Set([
  "government",
  "private",
  "work-from-home",
  "internships",
  "apprenticeships",
  "part-time",
]);

function validJobSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
    !RESERVED_JOB_SLUGS.has(value)
  );
}
// ==========================================
// DEAFJOBS PUBLIC API v4.4
// TARGETED INDIVIDUAL JOB RETRIEVAL
// BOUNDED RELATED JOB RECOMMENDATIONS
// ADVANCED APPLICATION DEADLINE PROTECTION
// ADVANCED DISABILITY ELIGIBILITY
// DYNAMIC JOB SUMMARY AND FAQ SUPPORT
// RESERVED SEO SLUG PROTECTION
// PUBLIC NON-DEMO JOBS ONLY
// ==========================================
function text(value, fallback = "") {
  return typeof value === "string" ? value.trim() || fallback : fallback;
}

function label(value) {
  const valueText = text(value);

  return valueText ? valueText.charAt(0).toUpperCase() + valueText.slice(1) : "";
}

function stringList(value) {
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === "string" && item.trim());
  }

  return text(value)
    .split(/\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}
export function getWalkInSchedules(job) {
  if (!job) return null;

  const raw = job.walkInSchedules;

  if (raw !== undefined && (!Array.isArray(raw) || raw.length > 20)) {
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

  const result = [];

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
      !isValidJobDate(date) ||
      typeof time !== "string" ||
      (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    ) {
      return null;
    }

    result.push({
      postName: postName.trim(),
      date,
      time,
    });
  }

  return result;
}

export function getWalkInScheduleStatus(job, now = Date.now()) {
  const schedules = getWalkInSchedules(job);

  if (!schedules?.length) {
    return "invalid";
  }

  const upcoming = schedules.some(({ date, time }) => {
    const timestamp = Date.parse(`${date}T${time ? `${time}:00` : "23:59:59"}+05:30`);

    return Number.isFinite(timestamp) && timestamp > now;
  });

  return upcoming ? "active" : "expired";
}
// ==========================================
// DATE CONVERSION
// ==========================================

export function deadlineIso(job) {
  const date = job.deadline;
  const time = job.deadlineTime ?? "";

  if (!date) return "";

  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return "";
  }

  const parsed = new Date(`${date}T00:00:00Z`);

  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return "";
  }

  if (typeof time !== "string" || (time !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return "";
  }

  return `${date}T${time ? `${time}:00` : "23:59:59"}+05:30`;
}

export function hasDeadlineExpired(job) {
  const { status } = getJobClosingInfo(job);

  return ["expired", "invalid", "unavailable"].includes(status);
}

export function getDeadlineStatus(job, now = Date.now()) {
  if (!job || job.demo === true) {
    return "unavailable";
  }

  const date = job.deadline ?? "";
  const time = job.deadlineTime ?? "";

  if (date === "" && time === "") {
    return "unspecified";
  }

  const deadline = deadlineIso(job);

  if (!deadline) {
    return "invalid";
  }

  const timestamp = Date.parse(deadline);

  if (!Number.isFinite(timestamp)) {
    return "invalid";
  }

  if (now >= timestamp) {
    return "expired";
  }

  return "recorded-active";
}
export function getJobClosingInfo(job, now = Date.now()) {
  const status = getDeadlineStatus(job, now);

  if (status === "invalid" || status === "unavailable") {
    return { status };
  }

  let closing = null;

  const explicit = deadlineIso(job);

  if (explicit) {
    closing = {
      source: "deadline",
      date: job.deadline,
      time: job.deadlineTime || "",
      timestamp: Date.parse(explicit),
    };
  }

  if (job.applicationMode === "walk-in") {
    const schedules = getWalkInSchedules(job);

    if (!schedules?.length) {
      if (status === "expired") {
        return { ...closing, status };
      }

      return { status: "invalid" };
    }

    let last = null;

    for (const { date, time } of schedules) {
      const timestamp = Date.parse(`${date}T${time ? `${time}:00` : "23:59:59"}+05:30`);

      if (!last || timestamp > last.timestamp) {
        last = {
          source: "walk-in",
          date,
          time,
          timestamp,
        };
      }
    }

    if (!closing || last.timestamp < closing.timestamp) {
      closing = last;
    }
  }

  if (!closing) {
    return { status: "unspecified" };
  }

  return {
    ...closing,
    status: now >= closing.timestamp ? "expired" : "recorded-active",
  };
}

export function isJobClosingSoon(job, now = Date.now()) {
  if (job?.status !== "published") {
    return false;
  }

  const info = getJobClosingInfo(job, now);

  if (info.status !== "recorded-active") {
    return false;
  }

  const today = indiaDate(new Date(now));

  const end = new Date(`${today}T00:00:00Z`);

  end.setUTCDate(end.getUTCDate() + 7);

  const cutoff = end.toISOString().slice(0, 10);

  return info.date <= cutoff;
}

export function formatJobClosing(job) {
  const info = getJobClosingInfo(job);

  if (info.status === "invalid") {
    return "Date not confirmed";
  }

  if (!info.date) {
    return "Not specified";
  }

  const formatted = formatDeadline({
    deadline: info.date,
    deadlineTime: info.time,
  });

  return info.source === "walk-in" ? `Last walk-in: ${formatted}` : formatted;
}
export function formatDeadline(job) {
  const deadline = deadlineIso(job);

  if (!deadline) return "Not specified";

  const date = new Date(deadline);

  /** @type {Intl.DateTimeFormatOptions} */
  const options = { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" };

  if (job.deadlineTime) {
    options.hour = "numeric";
    options.minute = "2-digit";
    options.hour12 = true;
  }

  return new Intl.DateTimeFormat("en-IN", options).format(date) + (job.deadlineTime ? " IST" : "");
}

function indiaDate(value) {
  if (!value) return "";

  try {
    const date = value?.toDate ? value.toDate() : new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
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

// ==========================================
// CLOUDINARY IMAGE VALIDATION
// ==========================================

function imageUrl(value) {
  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.hostname !== "res.cloudinary.com" ||
      !url.pathname.startsWith("/o4qwec2e/image/upload/") ||
      url.username ||
      url.password
    ) {
      return "";
    }

    return url.href;
  } catch {
    return "";
  }
}

function getImage(...values) {
  for (const value of values) {
    const url = imageUrl(
      typeof value === "string" ? value : value?.secure_url || value?.secureUrl || value?.url,
    );

    if (url) return url;
  }

  return "";
}

// ==========================================
// ELIGIBILITY
// ==========================================

function eligibility(data) {
  if (data.deafEligible === true && data.hhEligible === true) {
    return "Deaf & Hard-of-Hearing candidates eligible";
  }

  if (data.deafEligible === true) {
    return "Deaf candidates eligible";
  }

  if (data.hhEligible === true) {
    return "Hard-of-Hearing candidates eligible";
  }

  return "Eligibility not confirmed";
}
const APPLICATION_MODE_LABELS = Object.freeze({
  "": "Not Specified",
  online: "Online",
  offline: "Offline",
  "walk-in": "Walk-in Interview",
  "online-offline": "Online & Offline",
});

function normalizeApplicationMode(value) {
  if (typeof value !== "string") {
    return "";
  }

  const mode = value.trim().toLowerCase();

  return Object.hasOwn(APPLICATION_MODE_LABELS, mode) ? mode : "";
}
// ==========================================
// NORMALIZE FIRESTORE DOCUMENT
// ==========================================
function normalizeAccessibilityStatus(value, schemaVersion) {
  if (value === true) {
    return true;
  }

  if (schemaVersion === 2 && value === false) {
    return false;
  }

  return null;
}

function normalizeAccessibilityCount(value, max = 1000000) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value !== "number" && typeof value !== "string") {
    return null;
  }

  const text = String(value).trim();

  if (!/^\d+$/.test(text)) {
    return null;
  }

  const number = Number(text);

  return Number.isInteger(number) && number >= 1 && number <= max ? number : null;
}

function normalizeSalary(data) {
  const allowedTypes = [
    "",
    "fixed",
    "range",
    "pay-level",
    "stipend",
    "negotiable",
    "not-disclosed",
  ];

  const periodLabels = {
    hourly: "per hour",
    daily: "per day",
    weekly: "per week",
    monthly: "per month",
    yearly: "per year",
  };

  const rawType = text(data.salaryType).toLowerCase();
  const rawPeriod = text(data.salaryPeriod).toLowerCase();

  const salaryType = allowedTypes.includes(rawType) ? rawType : "";

  const salaryPeriod =
    ["fixed", "range", "stipend"].includes(salaryType) && Object.hasOwn(periodLabels, rawPeriod)
      ? rawPeriod
      : "";

  const salaryAmount = ["fixed", "stipend"].includes(salaryType)
    ? normalizeAccessibilityCount(data.salaryAmount, 100000000)
    : null;

  let salaryMin =
    salaryType === "range" ? normalizeAccessibilityCount(data.salaryMin, 100000000) : null;

  let salaryMax =
    salaryType === "range" ? normalizeAccessibilityCount(data.salaryMax, 100000000) : null;

  if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
    salaryMin = null;
    salaryMax = null;
  }

  const salaryPayLevel = salaryType === "pay-level" ? text(data.salaryPayLevel) : "";

  const formatAmount = (value) => `₹${value.toLocaleString("en-IN")}`;

  const suffix = salaryPeriod ? ` ${periodLabels[salaryPeriod]}` : "";

  let salary = "";

  switch (salaryType) {
    case "fixed":
      if (salaryAmount !== null && salaryPeriod) {
        salary = `${formatAmount(salaryAmount)}${suffix}`;
      }
      break;

    case "range":
      if (salaryMin !== null && salaryMax !== null && salaryPeriod) {
        salary = `${formatAmount(salaryMin)}–${formatAmount(salaryMax)}${suffix}`;
      }
      break;

    case "stipend":
      salary =
        salaryAmount !== null
          ? `${formatAmount(salaryAmount)}${suffix} (Stipend)`
          : "Stipend — amount not disclosed";
      break;

    case "pay-level":
      salary = salaryPayLevel;
      break;

    case "negotiable":
      salary = "Negotiable";
      break;

    case "not-disclosed":
      salary = "Not disclosed";
      break;

    default:
      salary = text(data.salary);
  }

  return {
    salary,
    salaryType,
    salaryAmount,
    salaryMin,
    salaryMax,
    salaryPeriod,
    salaryPayLevel,
  };
}

function normalizePostVacancies(data, reservationConfirmed) {
  if (!Array.isArray(data.postVacancies)) {
    return [];
  }

  return data.postVacancies
    .slice(0, 50)
    .filter(
      (post) => post && typeof post === "object" && !Array.isArray(post) && text(post.postName),
    )
    .map((post) => {
      const vacancies = normalizeAccessibilityCount(post.vacancies);

      let pwbdVacancies = reservationConfirmed
        ? normalizeAccessibilityCount(post.pwbdVacancies)
        : null;

      let deafHhVacancies = reservationConfirmed
        ? normalizeAccessibilityCount(post.deafHhVacancies)
        : null;

      if (vacancies !== null && pwbdVacancies !== null && pwbdVacancies > vacancies) {
        pwbdVacancies = null;
      }

      if (
        deafHhVacancies !== null &&
        ((vacancies !== null && deafHhVacancies > vacancies) ||
          (pwbdVacancies !== null && deafHhVacancies > pwbdVacancies))
      ) {
        deafHhVacancies = null;
      }

      return {
        postName: text(post.postName),
        vacancies,
        pwbdVacancies,
        deafHhVacancies,
      };
    });
}

function normalizeJob(snapshot) {
  const data = snapshot.data();

  const schemaVersion = data.accessibilitySchemaVersion;

  const accessibilityStatus = {
    deafEligible: normalizeAccessibilityStatus(data.deafEligible, schemaVersion),

    hhEligible: normalizeAccessibilityStatus(data.hhEligible, schemaVersion),

    pwbdReservation: normalizeAccessibilityStatus(data.pwbdReservation, schemaVersion),

    writtenInterview: normalizeAccessibilityStatus(data.writtenInterview, schemaVersion),

    islSupport: normalizeAccessibilityStatus(data.islSupport, schemaVersion),

    textCommunication: normalizeAccessibilityStatus(data.textCommunication, schemaVersion),

    disabilityCertificateRequired: normalizeAccessibilityStatus(
      data.disabilityCertificateRequired,
      schemaVersion,
    ),
  };

  const salaryInformation = normalizeSalary(data);

  const postVacancies = normalizePostVacancies(data, accessibilityStatus.pwbdReservation === true);

  const applicationMode = normalizeApplicationMode(data.applicationMode);
  const accessibility = [];

  if (data.writtenInterview === true) {
    accessibility.push("Written interview available");
  }

  if (data.islSupport === true) {
    accessibility.push("Indian Sign Language support");
  }

  if (data.textCommunication === true) {
    accessibility.push("Text-based communication");
  }

  const experience = text(data.experience);

  let experienceCategory = "";

  const fresherPattern =
    /\bfreshers?\b|no (?:prior |work )?experience|entry[-\s]?level|experience is not mandatory|experience (?:is )?not required|without experience|zero experience/i;

  if (fresherPattern.test(experience)) {
    experienceCategory = "Fresher";
  } else if (experience) {
    experienceCategory = "Experienced";
  }

  return {
    id: snapshot.id,

    slug: validJobSlug(data.slug) ? data.slug : "",
    title: text(data.title),
    company: text(data.organization),
    sector: label(data.sector),

    employmentType: label(data.employmentType),
    workMode: label(data.workMode),

    city: text(data.location),
    state: "",

    // Structured location for automatic SEO
    locationCity: String(data.locationCity || "").trim(),
    locationState: String(data.locationState || "").trim(),
    locationCountry: String(data.locationCountry || "").trim(),
    remoteApplicantCountry: String(data.remoteApplicantCountry || "").trim(),

    experience,
    experienceCategory,

    qualification: text(data.qualification),
    ageLimit: text(data.ageLimit),

    // Structured salary information
    ...salaryInformation,

    // Vacancy information
    vacancies: normalizeAccessibilityCount(data.vacancies),

    postVacancies,

    description: text(data.description),

    // Optional custom SEO
    seoTitle: text(data.seoTitle),
    seoDescription: text(data.seoDescription),

    skills: stringList(data.skills),
    responsibilities: stringList(data.responsibilities),
    requirements: stringList(data.requirements),

    // ==========================================
    // DISABILITY ELIGIBILITY
    // ==========================================

    deafEligible: accessibilityStatus.deafEligible,

    hhEligible: accessibilityStatus.hhEligible,

    pwbdReservationAvailable: accessibilityStatus.pwbdReservation,

    // Preserve existing public compatibility
    deafEligibility: eligibility(data),

    pwbdReservation: accessibilityStatus.pwbdReservation === true ? "Available" : "",

    // Reserved vacancy information
    pwbdVacancies:
      accessibilityStatus.pwbdReservation === true
        ? normalizeAccessibilityCount(data.pwbdVacancies)
        : null,

    deafHhVacancies:
      accessibilityStatus.pwbdReservation === true
        ? normalizeAccessibilityCount(data.deafHhVacancies)
        : null,

    // Disability certificate requirements
    disabilityCertificateRequired: accessibilityStatus.disabilityCertificateRequired,

    minimumDisabilityPercentage:
      accessibilityStatus.disabilityCertificateRequired === true
        ? normalizeAccessibilityCount(data.minimumDisabilityPercentage, 100)
        : null,

    // ==========================================
    // ACCESSIBILITY SUPPORT
    // ==========================================

    // Preserve existing public Boolean properties
    writtenInterview: accessibilityStatus.writtenInterview === true,

    islSupport: accessibilityStatus.islSupport === true,

    textCommunication: accessibilityStatus.textCommunication === true,

    // Complete three-state accessibility information
    accessibilityStatus,

    accessibilitySchemaVersion: schemaVersion === 2 ? 2 : 1,

    accessibilityConfirmed: accessibility.length > 0,

    accessibility,

    accessibilityNotes: text(data.accessibilityNotes),

    // ==========================================
    // APPLICATION INFORMATION
    // ==========================================

    applicationMode,

    applicationModeLabel: APPLICATION_MODE_LABELS[applicationMode],

    applicationFee: text(data.applicationFee),

    applicationStartDate: text(data.applicationStartDate),

    // Application links
    applyUrl: text(data.applyUrl),

    officialWebsiteUrl: text(data.officialWebsiteUrl),

    notificationUrl: text(data.notificationUrl),

    applicationFormUrl: text(data.applicationFormUrl),

    sourceUrl: text(data.sourceUrl),

    // Offline application
    applicationAddress: text(data.applicationAddress),

    applicationInstructions: text(data.applicationInstructions),

    // Walk-in interview
    // Walk-in interview
    walkInDate: text(data.walkInDate),

    walkInTime: text(data.walkInTime),

    walkInVenue: text(data.walkInVenue),

    walkInDocuments: text(data.walkInDocuments),

    walkInSchedules: applicationMode === "walk-in" ? getWalkInSchedules(data) : [],

    // Official source verification
    verified: data.sourceVerified === true,

    postedDate: indiaDate(data.publishedAt || data.createdAt),

    deadline: data.deadline ?? "",
    deadlineTime: data.deadlineTime ?? "",
    status: data.status,

    demo: data.demo === true,
    logoUrl: getImage(
      data.logoUrl,
      data.companyLogoUrl,
      data.logo,
      data.companyLogo,
      data.media?.logo,
    ),

    thumbnailUrl: getImage(
      data.thumbnailUrl,
      data.jobThumbnailUrl,
      data.thumbnail,
      data.media?.thumbnail,
    ),
  };
}

// ==========================================
// LOAD PUBLISHED JOBS ONLY
// ==========================================

// ==========================================
// TARGETED INDIVIDUAL VACANCY API
// ==========================================

function isValidJobDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isPublicJob(job) {
  if (!job) return false;

  const today = indiaDate(new Date());

  const validDeadline =
    ((job.deadline ?? "") === "" && (job.deadlineTime ?? "") === "") ||
    (Boolean(deadlineIso(job)) && job.deadline >= job.postedDate);

  return (
    typeof job.id === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(job.id) &&
    job.status === "published" &&
    job.demo !== true &&
    Boolean(text(job.title)) &&
    Boolean(text(job.company)) &&
    ["Government", "Private"].includes(job.sector) &&
    isValidJobDate(job.postedDate) &&
    job.postedDate <= today &&
    validDeadline
  );
}

export async function loadPublishedJob({ slug = "", id = "" } = {}) {
  if (id && !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    return null;
  }

  if (!id && !validJobSlug(slug)) {
    return null;
  }

  const jobsQuery = query(
    collection(db, "jobs"),

    where("status", "==", "published"),

    id ? where(documentId(), "==", id) : where("slug", "==", slug),

    limit(2),
  );

  const snapshot = await getDocsFromServer(jobsQuery);

  if (snapshot.size > 1) {
    throw new Error("Duplicate job record");
  }

  if (snapshot.empty) {
    return null;
  }

  const job = normalizeJob(snapshot.docs[0]);

  return isPublicJob(job) ? job : null;
}

// ==========================================
// BOUNDED RELATED VACANCIES
// ==========================================

// ==========================================
// BOUNDED RELATED VACANCIES v2.0
// ==========================================

export async function loadRelatedPublishedJobs(currentJob, count = 3) {
  if (!isPublicJob(currentJob)) {
    return [];
  }

  const maxResults = Number.isSafeInteger(count) ? Math.max(1, Math.min(count, 6)) : 3;

  const normalize = (value) => text(value).toLowerCase();

  const currentSkills = new Set(stringList(currentJob.skills).map(normalize));

  const jobsQuery = query(collection(db, "jobs"), where("status", "==", "published"), limit(24));

  const snapshot = await getDocsFromServer(jobsQuery);

  const jobs = snapshot.docs
    .map(normalizeJob)
    .filter(
      (job) =>
        isPublicJob(job) &&
        Boolean(job.slug) &&
        job.id !== currentJob.id &&
        job.slug !== currentJob.slug &&
        !hasDeadlineExpired(job),
    );

  function score(job) {
    let points = 0;

    // Same sector
    if (normalize(job.sector) === normalize(currentJob.sector)) {
      points += 5;
    }

    // Same organization
    if (normalize(job.company) === normalize(currentJob.company)) {
      points += 3;
    }

    // Same employment type
    if (
      job.employmentType &&
      normalize(job.employmentType) === normalize(currentJob.employmentType)
    ) {
      points += 3;
    }

    // Same work mode
    if (job.workMode && normalize(job.workMode) === normalize(currentJob.workMode)) {
      points += 2;
    }

    // Deaf eligibility
    if (job.deafEligible === true && currentJob.deafEligible === true) {
      points += 2;
    }

    // HH eligibility
    if (job.hhEligible === true && currentJob.hhEligible === true) {
      points += 2;
    }

    // Accessibility arrangements
    if (job.accessibilityConfirmed === true) {
      points += 1;
    }

    // Source verification
    if (job.verified === true) {
      points += 2;
    }

    // Matching skills
    const skills = new Set(stringList(job.skills).map(normalize));

    skills.forEach((skill) => {
      if (currentSkills.has(skill)) {
        points += 1;
      }
    });

    return points;
  }

  // Calculate relevance once per candidate.
  return jobs
    .map((job) => ({
      job,
      score: score(job),
    }))
    .sort((a, b) => b.score - a.score || b.job.postedDate.localeCompare(a.job.postedDate))
    .slice(0, maxResults)
    .map((item) => item.job);
}

export async function loadPublishedJobs() {
  const jobsQuery = query(collection(db, "jobs"), where("status", "==", "published"));

  const snapshot = await getDocsFromServer(jobsQuery);

  return snapshot.docs
    .map(normalizeJob)
    .filter(
      (job) =>
        job.status === "published" &&
        job.demo !== true &&
        job.title &&
        job.company &&
        ["Government", "Private"].includes(job.sector),
    )
    .sort((a, b) => b.postedDate.localeCompare(a.postedDate));
}
