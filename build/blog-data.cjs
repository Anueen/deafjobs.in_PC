// ==========================================
// DEAFJOBS.IN - BLOG BUILD DATA LOADER
// VERSION 1.1.0
// AEO CONTENT NORMALIZATION
// PUBLIC READ ONLY
// ==========================================

"use strict";

const CONFIG = Object.freeze({
  PROJECT_ID: "deafjob",
  COLLECTION: "articles",
  TIMEZONE: "Asia/Kolkata",
  REQUEST_TIMEOUT: 30000,
  MAX_ARTICLES: 5000,
});

const FIELDS = [
  "slug",
  "title",
  "description",
  "answerSummary",
  "keyTakeaways",
  "faqs",
  "category",
  "author",
  "date",
  "updatedAt",
  "contentUpdatedAt",
  "readTime",
  "image",
  "featured",
  "tags",
  "content",
  "seoTitle",
  "seoDescription",
  "status",
];

// ==========================================
// VALIDATION
// ==========================================

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

function todayIndia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CONFIG.TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return `${date.year}-${date.month}-${date.day}`;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const timestamp = Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    return false;
  }

  return new Date(timestamp).toISOString().slice(0, 10) === value && value <= todayIndia();
}

function safeImage(value) {
  if (!text(value)) return "";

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
// FIRESTORE REST VALUE DECODER
// ==========================================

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

  if ("integerValue" in value) {
    return Number(value.integerValue);
  }

  if ("doubleValue" in value) {
    return Number(value.doubleValue);
  }

  if ("timestampValue" in value) {
    return value.timestampValue;
  }

  if ("arrayValue" in value) {
    return (value.arrayValue.values || []).map(decodeValue);
  }

  if ("mapValue" in value) {
    return decodeFields(value.mapValue.fields || {});
  }

  return null;
}

function decodeFields(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]),
  );
}

// ==========================================
// ARTICLE CONTENT NORMALIZATION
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
  if (!Array.isArray(value)) return [];

  const content = [];

  for (const block of value) {
    if (!block || typeof block !== "object") {
      continue;
    }

    if (["heading", "paragraph", "tip"].includes(block.type)) {
      const contentText = text(block.text);

      if (contentText) {
        content.push({
          type: block.type,
          text: contentText,
        });
      }

      continue;
    }

    if (block.type === "list") {
      const items = Array.isArray(block.items) ? block.items.map(text).filter(Boolean) : [];

      if (items.length) {
        content.push({
          type: "list",
          items,
        });
      }
    }
  }

  return content;
}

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

function normalizeArticle(document) {
  const prefix = `projects/${CONFIG.PROJECT_ID}` + "/databases/(default)/documents/articles/";

  if (typeof document.name !== "string" || !document.name.startsWith(prefix)) {
    throw new Error("Invalid document path.");
  }

  const id = document.name.slice(prefix.length);

  const data = decodeFields(document.fields || {});

  const content = normalizeContent(data.content);

  return {
    id,
    slug: data.slug,
    title: text(data.title),
    description: text(data.description),

    answerSummary: normalizeAnswerSummary(data.answerSummary),
    keyTakeaways: normalizeKeyTakeaways(data.keyTakeaways),
    faqs: normalizeFaqs(data.faqs),
    category: text(data.category) || "Career Guidance",
    author: text(data.author) || "DeafJobs Team",
    authorSourceName: text(data.author),
    date: text(data.date),

    contentUpdatedAt:
      typeof document.fields?.contentUpdatedAt?.timestampValue === "string"
        ? document.fields.contentUpdatedAt.timestampValue
        : null,
    updatedAt:
      typeof data.updatedAt === "string" && Number.isFinite(Date.parse(data.updatedAt))
        ? data.updatedAt
        : null,
    readTime: normalizeReadTime(data.readTime, content),
    image: safeImage(data.image),
    featured: data.featured === true,
    tags: Array.isArray(data.tags) ? [...new Set(data.tags.map(text).filter(Boolean))] : [],
    content,
    seoTitle: text(data.seoTitle),
    seoDescription: text(data.seoDescription),
    status: data.status,
  };
}

function validArticle(article) {
  return Boolean(
    article &&
    article.status === "published" &&
    validSlug(article.slug) &&
    article.id === article.slug &&
    article.title &&
    article.description &&
    validDate(article.date) &&
    article.content.some((block) => ["paragraph", "list", "tip"].includes(block.type)),
  );
}

// ==========================================
// PUBLIC FIRESTORE QUERY
// ==========================================

async function loadPublishedArticles() {
  const endpoint =
    "https://firestore.googleapis.com/v1/" +
    `projects/${CONFIG.PROJECT_ID}/` +
    "databases/(default)/documents:runQuery";

  const response = await fetch(endpoint, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
    },

    redirect: "error",

    signal: AbortSignal.timeout(CONFIG.REQUEST_TIMEOUT),

    body: JSON.stringify({
      structuredQuery: {
        select: {
          fields: FIELDS.map((fieldPath) => ({
            fieldPath,
          })),
        },

        from: [
          {
            collectionId: CONFIG.COLLECTION,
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

        limit: CONFIG.MAX_ARTICLES + 1,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Firestore request failed: HTTP ${response.status}`);
  }

  const result = await response.json();

  if (!Array.isArray(result)) {
    throw new Error("Invalid Firestore response.");
  }

  if (result.some((row) => row.error)) {
    throw new Error("Firestore query returned an error.");
  }

  const documents = result.filter((row) => row.document).map((row) => row.document);

  if (documents.length > CONFIG.MAX_ARTICLES) {
    throw new Error("Article limit exceeded.");
  }

  const articles = documents.map(normalizeArticle);

  const seen = new Set();

  for (const article of articles) {
    if (!validArticle(article)) {
      throw new Error(`Invalid published article: ${article.id}`);
    }

    if (seen.has(article.slug)) {
      throw new Error(`Duplicate article slug: ${article.slug}`);
    }

    seen.add(article.slug);
  }

  return articles.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  loadPublishedArticles,
  validArticle,
  validSlug,
  validDate,
  todayIndia,
};

// ==========================================
// STANDALONE VERIFICATION
// ==========================================

if (require.main === module) {
  (async () => {
    console.log("\nDEAFJOBS BLOG DATA LOADER v1.1.0");

    console.log("Firebase project:", CONFIG.PROJECT_ID);

    console.log("Access: Public read only");

    const articles = await loadPublishedArticles();

    console.table(
      articles.map((article) => ({
        slug: article.slug,
        category: article.category,
        date: article.date,
        blocks: article.content.length,
        quickAnswer: Boolean(article.answerSummary),
        takeaways: article.keyTakeaways.length,
        faqs: article.faqs.length,
        valid: validArticle(article),
      })),
    );

    console.log("Published articles:", articles.length);

    console.log("BLOG DATA LOADER: PASS");
  })().catch((error) => {
    console.error("BLOG DATA LOADER: FAIL", error.message);

    process.exitCode = 1;
  });
}
