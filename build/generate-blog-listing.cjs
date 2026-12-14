// ==========================================
// DEAFJOBS.IN - STATIC BLOG LISTING
// VERSION 1.0.0
// BUILD TIME ONLY
// ==========================================

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const { loadPublishedArticles, validArticle, validSlug } = require("./blog-data.cjs");

const { escapeHtml } = require("./generate-blog.cjs");

const { createBlogListingSchema, renderSchema } = require("./blog-schema.cjs");
// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  FILE: path.resolve(__dirname, "../public/blog.html"),

  MARKER: "<!-- DEAFJOBS GENERATED BLOG LISTING -->",
});

const CATEGORIES = {
  "Career Guidance": {
    icon: "briefcase-business",
    style: "bg-blue-50 text-blue-700",
  },

  "Resume & Interview": {
    icon: "file-text",
    style: "bg-violet-50 text-violet-700",
  },

  "Government & UDID": {
    icon: "landmark",
    style: "bg-emerald-50 text-emerald-700",
  },

  "Skills & Training": {
    icon: "graduation-cap",
    style: "bg-amber-50 text-amber-700",
  },

  "Inclusive Hiring": {
    icon: "building-2",
    style: "bg-cyan-50 text-cyan-700",
  },

  "Deaf Community": {
    icon: "heart-handshake",
    style: "bg-rose-50 text-rose-700",
  },
};

function getCategory(name) {
  return Object.hasOwn(CATEGORIES, name)
    ? CATEGORIES[name]
    : {
        icon: "book-open",
        style: "bg-slate-100 text-slate-700",
      };
}

// ==========================================
// SAFE IMAGE URL
// ==========================================

function safeImage(value) {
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
// TEMPLATE HELPERS
// ==========================================

function replaceOnce(html, pattern, replacement, label) {
  const regex = new RegExp(
    pattern.source,
    pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g",
  );

  const matches = [...html.matchAll(regex)];

  if (matches.length !== 1) {
    throw new Error(`Template error: ${label}. ` + `Expected 1 match, found ${matches.length}.`);
  }

  return html.replace(regex, typeof replacement === "function" ? replacement : () => replacement);
}

function replaceBlock(html, name, content) {
  const start = `<!-- ${name} START -->`;
  const end = `<!-- ${name} END -->`;

  if (html.split(start).length !== 2 || html.split(end).length !== 2) {
    throw new Error(`Missing or duplicate markers: ${name}`);
  }

  const startIndex = html.indexOf(start);
  const endIndex = html.indexOf(end);

  if (endIndex < startIndex) {
    throw new Error(`Invalid marker order: ${name}`);
  }

  return html.slice(0, startIndex + start.length) + "\n" + content + "\n" + html.slice(endIndex);
}

function setVisible(html, id, visible) {
  const pattern = new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\bid="${id}"[^>]*>`, "i");

  return replaceOnce(
    html,
    pattern,
    (opening) => {
      if (!/\bclass="[^"]*"/.test(opening)) {
        throw new Error(`Missing classes: ${id}`);
      }

      return opening.replace(/\bclass="([^"]*)"/, (_, value) => {
        const classes = value
          .split(/\s+/)
          .filter(Boolean)
          .filter((name) => name !== "hidden");

        if (!visible) {
          classes.push("hidden");
        }

        return `class="${classes.join(" ")}"`;
      });
    },
    id,
  );
}

// ==========================================
// DATE FORMAT
// ==========================================

function formatDate(value) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(`${value}T00:00:00Z`));
}

// ==========================================
// ICON
// ==========================================

function icon(name, classes = "h-4 w-4") {
  return `
    <i
      data-lucide="${escapeHtml(name)}"
      class="${escapeHtml(classes)}"
      aria-hidden="true"
    ></i>
  `;
}

// ==========================================
// ARTICLE COVER
// ==========================================

function renderCover(article, featured) {
  const category = getCategory(article.category);

  const image = safeImage(article.image);

  return `
    <div class="${category.style} relative flex items-center justify-center overflow-hidden ${
      featured ? "min-h-56 lg:min-h-80" : "aspect-[16/9]"
    }">

      <div
        class="absolute -top-12 -right-12 h-40 w-40 rounded-full border-24 border-current opacity-5"
        aria-hidden="true"
      ></div>

      <div
        class="absolute -bottom-16 -left-10 h-48 w-48 rounded-full border-24 border-current opacity-5"
        aria-hidden="true"
      ></div>

      <div class="relative flex h-24 w-24 flex-col items-center justify-center gap-2 rounded-3xl bg-white/80 shadow-sm sm:h-28 sm:w-28">
        ${icon(category.icon, "h-12 w-12")}
        <span class="px-2 text-center text-xs font-semibold">
          ${escapeHtml(article.category)}
        </span>
      </div>

      ${
        image
          ? `
            <img
              src="${escapeHtml(image)}"
              alt=""
              loading="${featured ? "eager" : "lazy"}"
              decoding="async"
              class="absolute inset-0 h-full w-full object-cover"
            />
          `
          : ""
      }

    </div>
  `;
}

// ==========================================
// ARTICLE CARD
// ==========================================

function renderArticleCard(article, featured = false) {
  const category = getCategory(article.category);

  const url = `/blog/${encodeURIComponent(article.slug)}`;

  const title = escapeHtml(article.title);

  return `
    <article
      data-static-blog-article="${escapeHtml(article.slug)}"
      class="${
        featured
          ? "grid overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm lg:grid-cols-2"
          : "group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-300 hover:shadow-md"
      }"
    >

      <a
        href="${url}"
        class="block"
        aria-label="Read ${title}"
      >
        ${renderCover(article, featured)}
      </a>

      <div class="${
        featured ? "flex flex-col justify-center p-6 sm:p-8 lg:p-10" : "flex flex-1 flex-col p-5"
      }">

        <span class="mb-3 self-start rounded-lg px-3 py-1.5 text-xs font-bold ${category.style}">
          ${escapeHtml(article.category)}
        </span>

        <h3 class="${
          featured
            ? "text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl"
            : "text-lg font-extrabold leading-snug"
        }">
          <a
            href="${url}"
            class="hover:text-blue-700 focus-visible:underline"
          >
            ${title}
          </a>
        </h3>

        <p class="mt-3 mb-5 text-sm leading-relaxed text-slate-600">
          ${escapeHtml(article.description)}
        </p>

        <div class="mt-auto">

          <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">

            <span class="flex items-center gap-1.5">
              ${icon("user-round")}
              ${escapeHtml(article.author)}
            </span>

            <span class="flex items-center gap-1.5">
              ${icon("calendar-days")}

              <time datetime="${escapeHtml(article.date)}">
                ${escapeHtml(formatDate(article.date))}
              </time>
            </span>

            <span class="flex items-center gap-1.5">
              ${icon("clock")}
              ${Math.max(1, Number(article.readTime) || 1)} min read
            </span>

          </div>

          <a
            href="${url}"
            aria-label="Read article: ${title}"
            class="mt-5 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-blue-700 hover:underline"
          >
            Read Article
            ${icon("arrow-right")}
          </a>

        </div>

      </div>

    </article>
  `;
}

// ==========================================
// STATIC CATEGORY FILTERS
// ==========================================

function renderFilters(articles) {
  const available = [...new Set(articles.map((article) => article.category))];

  const ordered = [
    ...Object.keys(CATEGORIES).filter((category) => available.includes(category)),

    ...available.filter((category) => !Object.hasOwn(CATEGORIES, category)),
  ];

  return ["All", ...ordered]
    .map((category, index) => {
      const active = index === 0;

      return `
        <span class="inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold ${
          active
            ? "border-blue-700 bg-blue-700 text-white"
            : "border-slate-200 bg-white text-slate-600"
        }">

          ${icon(active ? "layout-grid" : getCategory(category).icon)}

          ${escapeHtml(category)}

        </span>
      `;
    })
    .join("\n");
}

// ==========================================
// RENDER BLOG LISTING
// ==========================================

function renderBlogListing(template, articles) {
  let html = template;

  // ==========================================
  // BLOG LISTING STRUCTURED DATA
  // ==========================================

  const schema = createBlogListingSchema(articles);

  html = replaceBlock(html, "BLOG SCHEMA", renderSchema(schema));
  const featured = articles.find((article) => article.featured === true);

  const remaining = featured
    ? articles.filter((article) => article.slug !== featured.slug)
    : articles;

  // Allow repeated generation.

  html = replaceOnce(
    html,
    /data-blog-render="(?:dynamic|static)"/,
    'data-blog-render="static"',
    "blog render mode",
  );

  // Featured article.

  html = replaceBlock(
    html,
    "STATIC FEATURED ARTICLE",
    featured ? renderArticleCard(featured, true) : "",
  );

  // Article count.

  html = replaceBlock(
    html,
    "STATIC ARTICLE COUNT",
    `${articles.length} article${articles.length === 1 ? "" : "s"} found`,
  );

  // All published article cards.

  html = replaceBlock(
    html,
    "STATIC BLOG ARTICLES",
    remaining.map((article) => renderArticleCard(article)).join("\n"),
  );

  // Category labels.

  html = replaceBlock(html, "STATIC BLOG FILTERS", renderFilters(articles));

  // Static article visibility.

  html = setVisible(html, "blogLoading", false);

  html = setVisible(html, "blogError", false);

  html = setVisible(html, "featuredSection", Boolean(featured));

  html = setVisible(html, "articlesSection", true);

  html = setVisible(html, "blogEmpty", articles.length === 0);

  html = setVisible(html, "loadMore", false);

  // JavaScript-disabled message.

  html = replaceBlock(
    html,
    "BLOG NOSCRIPT",
    `
      <noscript>
        <p class="mt-5 rounded-xl bg-blue-50 p-5 text-sm text-blue-900">
          You can browse and read articles without JavaScript.
          Enable JavaScript to use search, category filters and sorting.
        </p>
      </noscript>
    `,
  );

  // Generated listing identification.

  if (!html.includes(CONFIG.MARKER)) {
    html = replaceOnce(
      html,
      /<!doctype html>/i,
      `<!doctype html>\n${CONFIG.MARKER}`,
      "generated listing marker",
    );
  }

  return html;
}

// ==========================================
// HTML VALIDATION
// ==========================================

function validateHtml(html, articles) {
  const scripts = [
    ...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi),
  ];

  if (scripts.length !== 1) {
    throw new Error("Expected exactly one blog listing JSON-LD script.");
  }

  const actualSchema = JSON.parse(scripts[0][1]);

  const expectedSchema = createBlogListingSchema(articles);

  const assert = require("node:assert/strict");

  assert.deepEqual(actualSchema, expectedSchema, "Blog listing schema mismatch.");

  console.log("Blog structured data: PASS");
  if (!html.includes(CONFIG.MARKER)) {
    throw new Error("Generated listing marker missing.");
  }

  if (!html.includes('data-blog-render="static"')) {
    throw new Error("Static blog render mode missing.");
  }

  const h1Count = (html.match(/<h1\b/gi) || []).length;

  if (h1Count !== 1) {
    throw new Error(`Expected 1 H1, found ${h1Count}.`);
  }

  const cards = [...html.matchAll(/data-static-blog-article="([^"]+)"/g)].map((match) => match[1]);

  const uniqueCards = new Set(cards);

  if (cards.length !== articles.length || uniqueCards.size !== articles.length) {
    throw new Error("Missing or duplicate article cards.");
  }

  for (const article of articles) {
    if (!uniqueCards.has(article.slug) || !html.includes(`href="/blog/${article.slug}"`)) {
      throw new Error(`Article missing: ${article.slug}`);
    }
  }
}

// ==========================================
// MAIN GENERATOR
// ==========================================

async function generateBlogListing(suppliedArticles) {
  console.log("\nDEAFJOBS STATIC BLOG LISTING v1.0.0");

  const template = fs.readFileSync(CONFIG.FILE, "utf8");

  const articles =
    suppliedArticles === undefined ? await loadPublishedArticles() : suppliedArticles;

  if (!Array.isArray(articles)) {
    throw new Error("Invalid published article data.");
  }

  const seen = new Set();

  for (const article of articles) {
    if (!validArticle(article) || !validSlug(article.slug)) {
      throw new Error("Invalid published article.");
    }

    if (seen.has(article.slug)) {
      throw new Error(`Duplicate article: ${article.slug}`);
    }

    seen.add(article.slug);
  }

  const sorted = [...articles].sort(
    (a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug),
  );

  const html = renderBlogListing(template, sorted);

  validateHtml(html, sorted);

  // Write only after successful validation.

  fs.writeFileSync(CONFIG.FILE, html.replace(/^[ \t]+$/gm, ""), "utf8");
  console.log("\n================================");

  console.log("STATIC BLOG LISTING RESULTS");

  console.log("================================");

  console.log("Published articles:", sorted.length);

  console.log(
    "Featured article:",
    sorted.find((article) => article.featured === true)?.title || "None",
  );

  console.log("Generated cards:", sorted.length);

  console.log("Categories:", new Set(sorted.map((article) => article.category)).size);

  console.log("Output: public/blog.html");

  console.log("STATIC BLOG LISTING: PASS");
}

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  generateBlogListing,
  renderBlogListing,
  renderArticleCard,
};

// ==========================================
// EXECUTION
// ==========================================

if (require.main === module) {
  generateBlogListing().catch((error) => {
    console.error("\nSTATIC BLOG LISTING: FAIL");

    console.error(error.message);

    process.exitCode = 1;
  });
}
