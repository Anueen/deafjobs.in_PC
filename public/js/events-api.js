import { db } from "./firebase-config.js";

import {
  collection,
  query,
  where,
  doc,
  getDocsFromServer,
  getDocFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// EVENT CATEGORIES
// ==========================================

export const EVENT_CATEGORIES = [
  "Job Fair",
  "Skill Training",
  "Workshop",
  "Webinar",
  "Community Event",
  "Government Programme",
];

export const CATEGORY_ICONS = {
  "Job Fair": "briefcase-business",
  "Skill Training": "graduation-cap",
  Workshop: "presentation",
  Webinar: "video",
  "Community Event": "users",
  "Government Programme": "landmark",
};

// ==========================================
// URL VALIDATION
// ==========================================

export function safeHttps(value) {
  if (typeof value !== "string" || !value.trim()) {
    return "";
  }

  try {
    const url = new URL(value);

    if (url.protocol === "https:" && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return "";
  }

  return "";
}

export function safeImage(value) {
  const valid = safeHttps(value);

  if (!valid) return "";

  const url = new URL(valid);

  return url.hostname === "res.cloudinary.com" && url.pathname.startsWith("/o4qwec2e/image/upload/")
    ? url.href
    : "";
}

// ==========================================
// DATE HELPERS
// ==========================================

export function todayIndia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function formatDate(value) {
  if (!validDate(value)) {
    return "Date not specified";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(`${value}T00:00:00+05:30`));
}

export function formatEventDates(event) {
  if (event.endDate && event.endDate !== event.startDate) {
    return `${formatDate(event.startDate)} – ${formatDate(event.endDate)}`;
  }

  return formatDate(event.startDate);
}

export function formatTime(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || "")) {
    return "";
  }

  const [hour, minute] = value.split(":").map(Number);

  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}

// ==========================================
// EVENT LIFECYCLE
// ==========================================

export function getEventStatus(event) {
  const today = todayIndia();

  const endDate = event.endDate || event.startDate;

  if (endDate < today) {
    return "completed";
  }

  if (event.startDate > today) {
    return "upcoming";
  }

  return "ongoing";
}

export function registrationClosed(event) {
  return (
    getEventStatus(event) === "completed" ||
    (validDate(event.registrationDeadline) && event.registrationDeadline < todayIndia())
  );
}

// ==========================================
// NORMALIZE FIRESTORE DOCUMENT
// ==========================================

export function validEventSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

function normalizeEvent(snapshot) {
  const data = snapshot.data();

  const text = (key) => (typeof data[key] === "string" ? data[key].trim() : "");

  const event = {
    id: snapshot.id,

    slug: validEventSlug(data.slug) ? data.slug : "",

    title: text("title"),
    organizer: text("organizer"),
    category: text("category"),

    startDate: text("startDate"),
    endDate: text("endDate"),
    startTime: text("startTime"),
    endTime: text("endTime"),

    registrationDeadline: text("registrationDeadline"),

    mode: text("mode"),
    location: text("location"),

    venueName: text("venueName"),
    streetAddress: text("streetAddress"),
    venueCity: text("venueCity"),
    venueState: text("venueState"),
    venuePostalCode: text("venuePostalCode"),
    venueCountry: text("venueCountry"),

    description: text("description"),

    seoTitle: text("seoTitle"),
    seoDescription: text("seoDescription"),

    eligibility: text("eligibility"),
    fee: text("fee"),

    certificate: data.certificate === true,

    islSupport: data.islSupport === true,
    liveCaptions: data.liveCaptions === true,
    textSupport: data.textSupport === true,

    accessibilityNotes: text("accessibilityNotes"),

    registrationUrl: safeHttps(data.registrationUrl),
    sourceUrl: safeHttps(data.sourceUrl),

    sourceVerified: data.sourceVerified === true,

    image: safeImage(data.image),

    status: text("status"),
  };

  if (
    event.status !== "published" ||
    !event.title ||
    !event.organizer ||
    !event.description ||
    !validDate(event.startDate) ||
    !EVENT_CATEGORIES.includes(event.category) ||
    !["online", "offline", "hybrid"].includes(event.mode) ||
    !event.sourceVerified ||
    !event.sourceUrl
  ) {
    return null;
  }

  if (!validDate(event.endDate)) {
    event.endDate = event.startDate;
  }

  if (event.endDate < event.startDate) {
    return null;
  }

  return event;
}

// ==========================================
// LOAD PUBLISHED EVENTS
// ==========================================

export async function loadPublishedEvents() {
  const reference = collection(db, "events");

  const publishedQuery = query(reference, where("status", "==", "published"));

  const snapshot = await getDocsFromServer(publishedQuery);

  return snapshot.docs
    .map(normalizeEvent)
    .filter(Boolean)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

// ==========================================
// LOAD INDIVIDUAL EVENT
// ==========================================

export async function loadEventById(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return null;
  }

  try {
    const snapshot = await getDocFromServer(doc(db, "events", id));

    if (!snapshot.exists()) {
      return null;
    }

    return normalizeEvent(snapshot);
  } catch (error) {
    if (error.code === "permission-denied") {
      return null;
    }

    throw error;
  }
}

export async function loadEventBySlug(slug) {
  if (!validEventSlug(slug)) {
    return null;
  }

  const reference = collection(db, "events");

  const publishedQuery = query(
    reference,
    where("status", "==", "published"),
    where("slug", "==", slug),
  );

  const snapshot = await getDocsFromServer(publishedQuery);

  if (snapshot.size !== 1) {
    return null;
  }

  return normalizeEvent(snapshot.docs[0]);
}

export function eventUrl(event) {
  if (validEventSlug(event.slug)) {
    return `/events/${encodeURIComponent(event.slug)}`;
  }

  return `/event.html?id=${encodeURIComponent(event.id)}`;
}