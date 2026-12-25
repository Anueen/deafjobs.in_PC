// ==========================================
// DEAFJOBS.IN - STATIC ARTICLE GENERATOR
// VERSION 1.5.0
// BUILD TIME ONLY
// STATIC AEO CONTENT RENDERING
// ==========================================

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const { getEditorialModifiedDate, formatArticleDate } = require("./blog-dates.cjs");
const authorConfig = require("../public/data/blog-authors.json");
const { createArticleSchema, renderSchema } = require("./blog-schema.cjs");
const { loadPublishedArticles, validArticle, validSlug } = require("./blog-data.cjs");

// ==========================================
// CONFIGURATION
// ==========================================

const ROOT = path.resolve(__dirname, "..");

const CONFIG = Object.freeze({
  SITE_URL: "https://deafjobs.in",

  TEMPLATE: path.join(ROOT, "public", "article.html"),

  OUTPUT: path.join(ROOT, "public", "blog"),

  MARKER: "<!-- DEAFJOBS GENERATED ARTICLE -->",

  DEFAULT_IMAGE: "https://deafjobs.in/img/logo.png",
});

// ==========================================
// HTML SECURITY
// ==========================================

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
  const regex =
    typeof pattern === "string"
      ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")
      : new RegExp(
          pattern.source,
          pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g",
        );

  const matches = [...html.matchAll(regex)];

  if (matches.length !== 1) {
    throw new Error(`Template error: ${label}. ` + `Expected 1 match, found ${matches.length}.`);
  }

  return html.replace(regex, typeof replacement === "function" ? replacement : () => replacement);
}

function setElementContent(html, id, content) {
  const pattern = new RegExp(
    `(<([a-z][a-z0-9]*)\\b` + `[^>]*\\bid="${id}"[^>]*>)` + `[\\s\\S]*?(<\\/\\2>)`,
    "i",
  );

  return replaceOnce(html, pattern, (_, opening, tag, closing) => opening + content + closing, id);
}

function setMeta(html, attribute, name, value) {
  const pattern = new RegExp(
    `<meta\\s+${attribute}="${name}"` + `\\s+content="[^"]*"\\s*\\/?>`,
    "i",
  );

  return replaceOnce(
    html,
    pattern,
    `<meta ${attribute}="${name}" ` + `content="${escapeHtml(value)}" />`,
    name,
  );
}

function changeClasses(html, id, transform) {
  const pattern = new RegExp(`<[a-z][a-z0-9]*\\b` + `[^>]*\\bid="${id}"[^>]*>`, "i");

  return replaceOnce(
    html,
    pattern,
    (opening) => {
      if (!/\bclass="[^"]*"/.test(opening)) {
        throw new Error(`Missing class attribute: ${id}`);
      }

      return opening.replace(/\bclass="([^"]*)"/, (_, classes) => {
        const updated = transform(classes.split(/\s+/).filter(Boolean));

        return `class="${updated.join(" ")}"`;
      });
    },
    `${id} classes`,
  );
}

function hideElement(html, id) {
  return changeClasses(html, id, (classes) => [...new Set([...classes, "hidden"])]);
}

function showArticleLayout(html) {
  return changeClasses(html, "articleLayout", (classes) => [
    ...new Set([...classes.filter((name) => name !== "hidden"), "grid"]),
  ]);
}

// ==========================================
// DATE FORMATTING
// ==========================================

function formatDate(value) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(`${value}T00:00:00Z`));
}

// ==========================================
// ARTICLE CONTENT
// ==========================================

// ==========================================
// STATIC AEO CONTENT
// ==========================================

function renderKeyTakeaways(items) {
  return items.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n");
}

function renderFaqs(faqs) {
  return faqs
    .map(
      (faq) => `
        <details class="group rounded-xl border border-slate-200 bg-white">
          <summary class="flex cursor-pointer list-none items-center justify-between gap-4 p-4 font-bold text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600">
            <span class="min-w-0 break-words">
              ${escapeHtml(faq.question)}
            </span>

            <span
              class="shrink-0 text-xl text-blue-700 group-open:rotate-45"
              aria-hidden="true"
            >+</span>
          </summary>

          <p class="whitespace-pre-line break-words px-4 pb-4 leading-relaxed text-slate-700">
            ${escapeHtml(faq.answer)}
          </p>
        </details>
      `,
    )
    .join("\n");
}

function renderAEOSection(html, sectionId, contentId, content) {
  html = setElementContent(html, contentId, content);

  return changeClasses(html, sectionId, (classes) => {
    const visibleClasses = classes.filter((name) => name !== "hidden");

    return content.trim() ? visibleClasses : [...visibleClasses, "hidden"];
  });
}

function renderAEO(html, article) {
  const answerSummary = article.answerSummary || "";

  const keyTakeaways = Array.isArray(article.keyTakeaways) ? article.keyTakeaways : [];

  const faqs = Array.isArray(article.faqs) ? article.faqs : [];

  html = renderAEOSection(
    html,
    "articleQuickAnswerSection",
    "articleQuickAnswer",
    escapeHtml(answerSummary),
  );

  html = renderAEOSection(
    html,
    "articleTakeawaysSection",
    "articleTakeaways",
    renderKeyTakeaways(keyTakeaways),
  );

  html = renderAEOSection(html, "articleFaqSection", "articleFaqs", renderFaqs(faqs));

  return html;
}

// ==========================================
// STATIC AUTHOR PROFILE
// ==========================================

function getAuthorProfile(authorName) {
  if (typeof authorName !== "string" || !authorName.trim()) {
    return null;
  }

  return (
    authorConfig.authors.find(
      (author) =>
        author.type === "Organization" &&
        Array.isArray(author.aliases) &&
        author.aliases.includes(authorName.trim()),
    ) || null
  );
}

function setAuthorAttribute(html, id, attribute, value) {
  const pattern = new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\bid="${id}"[^>]*>`, "i");

  return replaceOnce(
    html,
    pattern,
    (opening) => {
      const existing = new RegExp(`\\s${attribute}="[^"]*"`, "i");

      const updated = opening.replace(existing, "");

      return updated.replace(/\s*\/?>$/, ` ${attribute}="${escapeHtml(value)}">`);
    },
    `${id} ${attribute}`,
  );
}

function renderAuthorProfile(html, article) {
  const author = getAuthorProfile(article.authorSourceName);

  if (!author) {
    return hideElement(html, "articleAuthorProfile");
  }

  // Only trusted local author assets and links.
  const allowedImages = [
    "/img/logo.webp",
    "/img/logo.png",
    "/img/logo.svg",
    "/img/logo.jpg",
    "/img/logo.jpeg",
  ];

  if (
    !allowedImages.includes(author.image) ||
    author.profileUrl !== "/about" ||
    author.contactUrl !== "/contact"
  ) {
    throw new Error("Invalid author profile configuration.");
  }

  const imagePath = path.join(ROOT, "public", author.image.slice(1));

  if (!fs.existsSync(imagePath)) {
    throw new Error(`Author image missing: ${author.image}`);
  }

  html = setElementContent(html, "articleAuthorName", escapeHtml(author.name));

  html = setElementContent(html, "articleAuthorRole", escapeHtml(author.role));

  html = setElementContent(html, "articleAuthorBio", escapeHtml(author.bio));

  html = setAuthorAttribute(html, "articleAuthorImage", "src", author.image);

  html = setAuthorAttribute(html, "articleAuthorLink", "href", author.profileUrl);

  html = setAuthorAttribute(html, "articleAuthorContact", "href", author.contactUrl);

  return changeClasses(html, "articleAuthorProfile", (classes) =>
    classes.filter((name) => name !== "hidden"),
  );
}

// ==========================================
// STATIC EDITORIAL DATE
// ==========================================

function renderEditorialDate(html, article) {
  const modified = getEditorialModifiedDate(article);

  if (!modified) {
    return hideElement(html, "articleUpdatedRow");
  }

  html = setElementContent(html, "articleUpdatedDate", escapeHtml(formatArticleDate(modified)));

  html = setAuthorAttribute(html, "articleUpdatedDate", "datetime", modified);

  return changeClasses(html, "articleUpdatedRow", (classes) => [
    ...classes.filter((name) => name !== "hidden" && name !== "flex"),
    "flex",
  ]);
}

function renderContent(content) {
  return content
    .map((block, index) => {
      switch (block.type) {
        case "heading":
          return `
            <h2
              id="section-${index + 1}"
              class="scroll-mt-28 pt-4 text-xl font-extrabold text-slate-900 sm:text-2xl"
            >
              ${escapeHtml(block.text)}
            </h2>
          `;

        case "paragraph":
          return `
            <p class="leading-relaxed whitespace-pre-line">
              ${escapeHtml(block.text)}
            </p>
          `;

        case "list":
          return `
            <ul class="list-disc space-y-2 pl-6">
              ${block.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n")}
            </ul>
          `;

        case "tip":
          return `
            <aside class="rounded-xl border border-blue-200 bg-blue-50 p-5">
              <p class="font-bold text-blue-900">
                Helpful Tip
              </p>

              <p class="mt-2 leading-relaxed text-blue-800">
                ${escapeHtml(block.text)}
              </p>
            </aside>
          `;

        default:
          return "";
      }
    })
    .join("\n");
}

// ==========================================
// TABLE OF CONTENTS
// ==========================================

function renderContents(content) {
  return content
    .map((block, index) => {
      if (block.type !== "heading") {
        return "";
      }

      return `
        <a
          href="#section-${index + 1}"
          class="font-medium hover:text-blue-700 hover:underline"
        >
          ${escapeHtml(block.text)}
        </a>
      `;
    })
    .filter(Boolean)
    .join("\n");
}

// ==========================================
// ARTICLE COVER
// ==========================================

function renderCover(article) {
  const image = safeImage(article.image);

  if (!image) {
    return `
      <div class="flex flex-col items-center gap-3 p-6 text-center text-blue-700">
        <i
          data-lucide="book-open"
          class="h-12 w-12"
          aria-hidden="true"
        ></i>

        <span class="font-bold">
          ${escapeHtml(article.category)}
        </span>
      </div>
    `;
  }

  return `
    <img
      src="${escapeHtml(image)}"
      alt=""
      width="1200"
      height="525"
      loading="eager"
      decoding="async"
      class="h-full w-full object-cover"
    />
  `;
}
// ==========================================
// STATIC RELATED ARTICLES
// ==========================================

function getRelatedArticles(articles, current) {
  const currentTags = new Set((current.tags || []).map((tag) => tag.trim().toLowerCase()));

  return articles
    .filter((article) => validArticle(article) && article.slug !== current.slug)
    .map((article) => {
      const tags = new Set((article.tags || []).map((tag) => tag.trim().toLowerCase()));

      const categoryMatch = article.category.toLowerCase() === current.category.toLowerCase();

      const sharedTags = [...tags].filter((tag) => currentTags.has(tag)).length;

      return {
        article,
        score: (categoryMatch ? 5 : 0) + sharedTags * 2,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.article.date.localeCompare(a.article.date) ||
        a.article.slug.localeCompare(b.article.slug),
    )
    .slice(0, 3)
    .map(({ article }) => article);
}

function renderRelatedArticles(html, articles, current) {
  const related = getRelatedArticles(articles, current);

  const cards = related
    .map(
      (article) => `
        <a
          href="/blog/${escapeHtml(article.slug)}"
          class="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <div class="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <i
              data-lucide="book-open"
              class="h-6 w-6"
              aria-hidden="true"
            ></i>
          </div>

          <span class="text-xs font-bold text-blue-700">
            ${escapeHtml(article.category)}
          </span>

          <h3 class="mt-2 text-lg font-extrabold">
            ${escapeHtml(article.title)}
          </h3>

          <p class="mt-2 mb-4 text-sm leading-relaxed text-slate-600">
            ${escapeHtml(article.description)}
          </p>

          <span class="mt-auto flex items-center gap-2 text-sm font-bold text-blue-700">
            Read Article
            <i
              data-lucide="arrow-right"
              class="h-4 w-4"
              aria-hidden="true"
            ></i>
          </span>
        </a>
      `,
    )
    .join("\n");

  html = setElementContent(html, "relatedArticles", cards);

  return changeClasses(html, "relatedSection", (classes) => {
    const visible = classes.filter((name) => name !== "hidden");

    return related.length ? visible : [...visible, "hidden"];
  });
}
// ==========================================
// ARTICLE TAGS
// ==========================================

function renderTags(tags) {
  return tags
    .map(
      (tag) => `
        <span class="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
          ${escapeHtml(tag)}
        </span>
      `,
    )
    .join("\n");
}

// ==========================================
// SEO METADATA
// ==========================================

function renderSEO(html, article) {
  const canonical = `${CONFIG.SITE_URL}/blog/${article.slug}`;

  const title = article.seoTitle || article.title;

  const pageTitle = title.endsWith("| DeafJobs.in") ? title : `${title} | DeafJobs.in`;

  const description = article.seoDescription || article.description;

  const image = safeImage(article.image) || CONFIG.DEFAULT_IMAGE;

  html = replaceOnce(
    html,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(pageTitle)}</title>`,
    "page title",
  );

  html = setMeta(html, "name", "description", description);

  html = setMeta(html, "name", "robots", "index, follow");

  html = replaceOnce(
    html,
    /<link\s+id="articleCanonical"\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link id="articleCanonical" rel="canonical" href="${escapeHtml(canonical)}" />`,
    "canonical",
  );

  html = setMeta(html, "property", "og:title", pageTitle);

  html = setMeta(html, "property", "og:description", description);

  html = setMeta(html, "property", "og:url", canonical);

  html = setMeta(html, "property", "og:image", image);

  return html;
}

// ==========================================
// STATIC ARTICLE RENDERER
// ==========================================
function renderArticleWithoutSchema(template, article) {
  if (!validArticle(article)) {
    throw new Error(`Invalid article: ${article.slug}`);
  }

  let html = template;

  // Static page identification

  html = replaceOnce(
    html,
    'data-article-render="dynamic"',
    'data-article-render="static"',
    "article render mode",
  );

  // SEO metadata

  html = renderSEO(html, article);

  // Main article information

  html = setElementContent(html, "articleTitle", escapeHtml(article.title));

  html = setElementContent(html, "articleDescription", escapeHtml(article.description));

  html = setElementContent(html, "articleCategory", escapeHtml(article.category));

  html = setElementContent(html, "breadcrumbCategory", escapeHtml(article.category));

  html = setElementContent(html, "articleAuthor", escapeHtml(article.author));

  html = setElementContent(html, "articleDate", escapeHtml(formatDate(article.date)));

  html = replaceOnce(
    html,
    '<time id="articleDate">',
    `<time id="articleDate" datetime="${escapeHtml(article.date)}">`,
    "publication datetime",
  );

  html = setElementContent(html, "articleReadTime", `${article.readTime} min read`);

  // Cover and full article content

  html = setElementContent(html, "articleCover", renderCover(article));

  html = renderAEO(html, article);

  html = setElementContent(html, "articleBody", renderContent(article.content));

  html = setElementContent(html, "articleTags", renderTags(article.tags));

  html = renderAuthorProfile(html, article);

  html = renderEditorialDate(html, article); // Desktop and mobile contents

  const contents = renderContents(article.content);

  html = setElementContent(html, "desktopToc", contents);

  html = setElementContent(html, "mobileToc", contents);

  if (!contents) {
    html = hideElement(html, "mobileContents");

    html = changeClasses(html, "desktopContents", (classes) =>
      classes.filter((name) => name !== "lg:block"),
    );
  }

  // Display static article immediately

  html = hideElement(html, "articleLoading");

  html = showArticleLayout(html);

  // Remove JavaScript-required warning

  html = replaceOnce(
    html,
    /<!-- ARTICLE NOSCRIPT START -->[\s\S]*?<!-- ARTICLE NOSCRIPT END -->/,
    "",
    "noscript warning",
  );

  // Generated file ownership marker

  html = replaceOnce(
    html,
    /<!doctype html>/i,
    `<!doctype html>\n${CONFIG.MARKER}`,
    "generated article marker",
  );

  return html;
}

// ==========================================
// GENERATED HTML VALIDATION
// ==========================================

function validateGeneratedHtml(html, article) {
  const canonical = `${CONFIG.SITE_URL}/blog/${article.slug}`;

  const checks = {
    marker: html.includes(CONFIG.MARKER),

    staticMode: html.includes('data-article-render="static"'),

    canonical: html.includes(`href="${canonical}"`),

    title: html.includes(escapeHtml(article.title)),

    indexable: html.includes('name="robots" content="index, follow"'),

    singleH1: (html.match(/<h1\b/gi) || []).length === 1,

    articleContent: html.includes('id="articleBody"'),

    noJavascriptWarning: !html.includes("Please enable JavaScript to read this article."),
  };

  const failed = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);

  if (failed.length) {
    throw new Error(`${article.slug}: ` + `HTML validation failed: ${failed.join(", ")}`);
  }
}

// ==========================================
// MAIN GENERATOR
// ==========================================

function cleanupStaleArticles(publishedSlugs) {
  const entries = fs.readdirSync(CONFIG.OUTPUT, { withFileTypes: true });

  let removed = 0;
  let preserved = 0;

  for (const entry of entries) {
    // Ignore directories and symbolic links.

    if (!entry.isFile()) continue;

    if (!entry.name.endsWith(".html")) {
      continue;
    }

    const slug = entry.name.slice(0, -5);

    if (!validSlug(slug)) continue;

    // Preserve currently published articles.

    if (publishedSlugs.has(slug)) {
      continue;
    }

    const filename = path.join(CONFIG.OUTPUT, entry.name);

    const html = fs.readFileSync(filename, "utf8");

    // Only remove files owned by this generator.

    const generatedHeader = /^<!doctype html>\r?\n<!-- DEAFJOBS GENERATED ARTICLE -->\r?\n/i;

    if (!generatedHeader.test(html)) {
      preserved++;

      console.log(`PRESERVED MANUAL PAGE: ${entry.name}`);

      continue;
    }

    fs.unlinkSync(filename);

    removed++;

    console.log(`REMOVED STALE ARTICLE: ${entry.name}`);
  }

  return {
    removed,
    preserved,
  };
}

// ==========================================
// ARTICLE STRUCTURED DATA INTEGRATION
// ==========================================

function renderArticle(template, article, articles = []) {
  let html = renderArticleWithoutSchema(template, article);

  html = renderRelatedArticles(html, articles, article);

  const schema = createArticleSchema(article);

  const schemaHtml = renderSchema(schema);

  // Prevent duplicate structured data.

  if (html.includes('id="blogStructuredData"')) {
    throw new Error(`Duplicate article schema: ${article.slug}`);
  }

  // Validate HTML head.

  const headMatches = html.match(/<\/head>/gi) || [];

  if (headMatches.length !== 1) {
    throw new Error(`Invalid HTML head: ${article.slug}`);
  }

  // Insert JSON-LD inside the document head.

  html = html.replace(/<\/head>/i, () => `${schemaHtml}\n</head>`);

  return html;
}

async function generateBlog(suppliedArticles) {
  console.log("\nDEAFJOBS STATIC ARTICLE GENERATOR v1.5.0");

  console.log("Loading article template...");

  const template = fs.readFileSync(CONFIG.TEMPLATE, "utf8");

  if (!template.includes('data-article-render="dynamic"')) {
    throw new Error("Dynamic article template marker missing.");
  }

  console.log("Loading published articles...");

  const articles =
    suppliedArticles === undefined ? await loadPublishedArticles() : suppliedArticles;

  if (!Array.isArray(articles)) {
    throw new Error("Invalid published article data.");
  }
  console.log("Published articles:", articles.length);

  const prepared = [];
  const seen = new Set();

  // Prepare and validate everything
  // before writing generated files.

  for (const article of articles) {
    if (!validSlug(article.slug)) {
      throw new Error("Unsafe article slug.");
    }

    if (seen.has(article.slug)) {
      throw new Error(`Duplicate slug: ${article.slug}`);
    }

    seen.add(article.slug);

    const html = renderArticle(template, article, articles);
    validateGeneratedHtml(html, article);

    const filename = `${article.slug}.html`;

    const destination = path.join(CONFIG.OUTPUT, filename);

    // Never overwrite manually created pages.

    if (fs.existsSync(destination)) {
      const existing = fs.readFileSync(destination, "utf8");

      if (!existing.includes(CONFIG.MARKER)) {
        throw new Error(`Refusing to overwrite: ${filename}`);
      }
    }

    prepared.push({
      filename,
      destination,
      html,
    });
  }

  fs.mkdirSync(CONFIG.OUTPUT, {
    recursive: true,
  });

  for (const page of prepared) {
    fs.writeFileSync(page.destination, page.html.replace(/^[ \t]+(?=\r?$)/gm, ""), "utf8");

    console.log(`GENERATED: ${page.filename}`);
  }

  const cleanup = cleanupStaleArticles(seen);

  console.log("\n================================");
  console.log("STATIC BLOG GENERATION RESULTS");
  console.log("================================");

  console.log("Published articles:", articles.length);

  console.log("Generated pages:", prepared.length);

  console.log("Stale articles removed:", cleanup.removed);

  console.log("Manual pages preserved:", cleanup.preserved);

  console.log("Output: public/blog/");
  console.log("STATIC ARTICLE GENERATION: PASS");
}

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  generateBlog,
  renderArticle,
  renderContent,
  renderContents,
  escapeHtml,
};

// ==========================================
// EXECUTION
// ==========================================

if (require.main === module) {
  generateBlog().catch((error) => {
    console.error("\nSTATIC ARTICLE GENERATION: FAIL");

    console.error(error.message);

    process.exitCode = 1;
  });
}
