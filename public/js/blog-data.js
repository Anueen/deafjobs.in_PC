/**
 * DeafJobs.in - Public Article API
 * Version: 2.1.0
 * AEO content normalization
 *
 * Published articles only
 * Strict slug validation
 * Duplicate slug protection
 * Safe content normalization
 * Targeted article queries
 * Read-only Firestore integration
 */

import { db } from "./firebase-config.js";

import {
  collection,
  query,
  where,
  limit,
  getDocsFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const COLLECTION = "articles";

const DEFAULT_CATEGORY = "Career Guidance";
const DEFAULT_AUTHOR = "DeafJobs Team";

// ==========================================
// TEXT VALIDATION
// ==========================================

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

// ==========================================
// SLUG VALIDATION
// ==========================================

export function validArticleSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

// ==========================================
// DATE VALIDATION
// ==========================================

function validPublicationDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const timestamp = Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    return false;
  }

  if (new Date(timestamp).toISOString().slice(0, 10) !== value) {
    return false;
  }

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const parts = Object.fromEntries(today.map(({ type, value }) => [type, value]));

  const todayIndia = `${parts.year}-${parts.month}-${parts.day}`;

  return value <= todayIndia;
}

// ==========================================
// SAFE IMAGE URL
// ==========================================

function safeImage(value) {
  if (typeof value !== "string" || !value.trim()) {
    return "";
  }

  try {
    const url = new URL(value);

    if (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/") &&
      !url.username &&
      !url.password &&
      !url.port
    ) {
      return url.href;
    }
  } catch {
    return "";
  }

  return "";
}

// ==========================================
// TAG NORMALIZATION
// ==========================================

function normalizeTags(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return [...new Set(value.map(text).filter(Boolean))];
}

// ==========================================
// CONTENT BLOCK NORMALIZATION
// ==========================================

// ==========================================
// AEO CONTENT NORMALIZATION
// ==========================================

function normalizeAnswerSummary(value) {
  if (typeof value !== "string" || value.length > 600) {
    return "";
  }

  return value.trim();
}

function normalizeKeyTakeaways(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item) => typeof item === "string" && item.length <= 200)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function normalizeFaqs(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const faqs = [];
  const seen = new Set();

  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }

    const keys = Object.keys(item);

    if (keys.length !== 2 || !keys.includes("question") || !keys.includes("answer")) {
      continue;
    }

    if (
      typeof item.question !== "string" ||
      typeof item.answer !== "string" ||
      item.question.length > 200 ||
      item.answer.length > 1000
    ) {
      continue;
    }

    const question = item.question.trim();
    const answer = item.answer.trim();

    if (!question || !answer) {
      continue;
    }

    const key = question.toLowerCase();

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    faqs.push({
      question,
      answer,
    });

    if (faqs.length === 10) {
      break;
    }
  }

  return faqs;
}

function normalizeContent(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const content = [];

  for (const block of value) {
    if (!block || typeof block !== "object") {
      continue;
    }

    switch (block.type) {
      case "heading":
      case "paragraph":
      case "tip": {
        const value = text(block.text);

        if (value) {
          content.push({
            type: block.type,
            text: value,
          });
        }

        break;
      }

      case "list": {
        const items = Array.isArray(block.items) ? block.items.map(text).filter(Boolean) : [];

        if (items.length) {
          content.push({
            type: "list",
            items,
          });
        }

        break;
      }

      default:
        break;
    }
  }

  return content;
}

// ==========================================
// READ TIME
// ==========================================

function normalizeReadTime(value, content) {
  if (typeof value === "number" && Number.isFinite(value) && value >= 1) {
    return Math.ceil(value);
  }

  const words = content
    .map((block) => (block.type === "list" ? block.items.join(" ") : block.text))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;

  return Math.max(1, Math.ceil(words / 200));
}

// ==========================================
// MODIFICATION TIMESTAMP
// ==========================================

function safeUpdatedAt(value) {
  try {
    if (value && typeof value.toDate === "function" && Number.isFinite(value.toDate().getTime())) {
      return value;
    }
  } catch {
    return null;
  }

  return null;
}

// ==========================================
// PUBLIC ARTICLE MODEL
// ==========================================

function normalizeArticle(snapshot) {
  const article = snapshot.data();

  const content = normalizeContent(article.content);

  return {
    id: snapshot.id,
    slug: text(article.slug),

    title: text(article.title),
    description: text(article.description),

    answerSummary: normalizeAnswerSummary(article.answerSummary),
    keyTakeaways: normalizeKeyTakeaways(article.keyTakeaways),
    faqs: normalizeFaqs(article.faqs),

    category: text(article.category) || DEFAULT_CATEGORY,
    author: text(article.author) || DEFAULT_AUTHOR,
    authorSourceName: text(article.author),

    date: text(article.date),
    updatedAt: safeUpdatedAt(article.updatedAt),

    contentUpdatedAt: safeUpdatedAt(article.contentUpdatedAt),
    readTime: normalizeReadTime(article.readTime, content),

    image: safeImage(article.image),

    featured: article.featured === true,

    tags: normalizeTags(article.tags),
    content,

    seoTitle: text(article.seoTitle),
    seoDescription: text(article.seoDescription),

    status: text(article.status),
  };
}

// ==========================================
// PUBLICATION VALIDATION
// ==========================================

export function isPublicArticle(article) {
  return Boolean(
    article &&
    article.status === "published" &&
    validArticleSlug(article.slug) &&
    article.title &&
    article.description &&
    validPublicationDate(article.date) &&
    Array.isArray(article.content) &&
    article.content.some((block) => ["paragraph", "list", "tip"].includes(block.type)),
  );
}

// ==========================================
// LOAD ALL PUBLISHED ARTICLES
// ==========================================

export async function loadPublishedArticles() {
  const reference = collection(db, COLLECTION);

  const publishedQuery = query(reference, where("status", "==", "published"));

  const snapshot = await getDocsFromServer(publishedQuery);

  const articles = snapshot.docs.map(normalizeArticle);

  const slugCounts = new Map();

  for (const article of articles) {
    if (validArticleSlug(article.slug)) {
      slugCounts.set(article.slug, (slugCounts.get(article.slug) || 0) + 1);
    }
  }

  const published = articles.filter(
    (article) => isPublicArticle(article) && slugCounts.get(article.slug) === 1,
  );

  const excluded = articles.length - published.length;

  if (excluded > 0) {
    console.warn(`DeafJobs Blog: ${excluded} invalid or duplicate articles excluded.`);
  }

  return published.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

// ==========================================
// LOAD ONE PUBLISHED ARTICLE
// ==========================================

export async function loadPublishedArticle(slug) {
  if (!validArticleSlug(slug)) {
    return null;
  }

  const reference = collection(db, COLLECTION);

  const articleQuery = query(
    reference,
    where("status", "==", "published"),
    where("slug", "==", slug),
    limit(2),
  );

  const snapshot = await getDocsFromServer(articleQuery);

  if (snapshot.empty) {
    return null;
  }

  if (snapshot.size > 1) {
    throw new Error("Duplicate article slug detected.");
  }

  const article = normalizeArticle(snapshot.docs[0]);

  return isPublicArticle(article) ? article : null;
}
