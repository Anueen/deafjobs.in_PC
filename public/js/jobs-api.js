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
  const status = getDeadlineStatus(job);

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

// ==========================================
// NORMALIZE FIRESTORE DOCUMENT
// ==========================================

function normalizeJob(snapshot) {
  const data = snapshot.data();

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

    salary: text(data.salary),
    vacancies: data.vacancies ?? null,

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

    deafEligible: typeof data.deafEligible === "boolean" ? data.deafEligible : null,

    hhEligible: typeof data.hhEligible === "boolean" ? data.hhEligible : null,

    pwbdReservationAvailable:
      typeof data.pwbdReservation === "boolean" ? data.pwbdReservation : null,

    // Preserve existing compatibility
    deafEligibility: eligibility(data),

    pwbdReservation: data.pwbdReservation === true ? "Available" : "",

    // ==========================================
    // ACCESSIBILITY SUPPORT
    // ==========================================

    writtenInterview: data.writtenInterview === true,

    islSupport: data.islSupport === true,

    textCommunication: data.textCommunication === true,

    accessibilityConfirmed: accessibility.length > 0,

    accessibility,

    accessibilityNotes: text(data.accessibilityNotes),

    applicationFee: text(data.applicationFee),

    applyUrl: text(data.applyUrl),
    notificationUrl: text(data.notificationUrl),
    sourceUrl: text(data.sourceUrl),

    applicationInstructions: text(data.applicationInstructions),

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
