// ==========================================
// DEAFJOBS.IN - BLOG STRUCTURED DATA
// VERSION 1.0.0
// BUILD TIME ONLY
// ==========================================

"use strict";

const { validArticle, validSlug } = require("./blog-data.cjs");

// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  SITE_URL: "https://deafjobs.in",
  SITE_NAME: "DeafJobs.in",
  LANGUAGE: "en-IN",

  LOGO: "https://deafjobs.in/img/logo.png",

  ORGANIZATION_ID: "https://deafjobs.in/#organization",

  WEBSITE_ID: "https://deafjobs.in/#website",
});

// ==========================================
// SAFE JSON-LD SERIALIZATION
// ==========================================

function safeJson(value) {
  return JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function renderSchema(schema) {
  return `<script id="blogStructuredData" type="application/ld+json">
${safeJson(schema)}
</script>`;
}

// ==========================================
// CANONICAL ARTICLE URL
// ==========================================

function articleUrl(slug) {
  if (!validSlug(slug)) {
    throw new Error("Invalid article slug.");
  }

  return `${CONFIG.SITE_URL}/blog/${slug}`;
}

// ==========================================
// SAFE ARTICLE IMAGE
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
// ORGANIZATION
// ==========================================

function createOrganization() {
  return {
    "@type": "Organization",

    "@id": CONFIG.ORGANIZATION_ID,

    name: CONFIG.SITE_NAME,

    url: `${CONFIG.SITE_URL}/`,

    logo: {
      "@type": "ImageObject",
      url: CONFIG.LOGO,
    },
  };
}

// ==========================================
// WEBSITE
// ==========================================

function createWebsite() {
  return {
    "@type": "WebSite",

    "@id": CONFIG.WEBSITE_ID,

    url: `${CONFIG.SITE_URL}/`,

    name: CONFIG.SITE_NAME,

    inLanguage: CONFIG.LANGUAGE,

    publisher: {
      "@id": CONFIG.ORGANIZATION_ID,
    },
  };
}

// ==========================================
// BREADCRUMB
// ==========================================

function createBreadcrumb(canonical, items) {
  return {
    "@type": "BreadcrumbList",

    "@id": `${canonical}#breadcrumb`,

    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",

      position: index + 1,

      name: item.name,

      item: item.url,
    })),
  };
}

// ==========================================
// MODIFIED DATE
// ==========================================

function getModifiedDate(article) {
  const { getEditorialModifiedDate } = require("./blog-dates.cjs");

  return getEditorialModifiedDate(article);
}

// ==========================================
// INDIVIDUAL ARTICLE SCHEMA
// ==========================================

function createArticleSchema(article) {
  if (!validArticle(article)) {
    throw new Error("Cannot create schema for invalid article.");
  }

  const canonical = articleUrl(article.slug);

  const image = safeImage(article.image);

  const modified = getModifiedDate(article);

  const posting = {
    "@type": "BlogPosting",

    "@id": `${canonical}#article`,

    url: canonical,

    headline: article.title,

    description: article.description,

    inLanguage: CONFIG.LANGUAGE,

    articleSection: article.category,

    datePublished: article.date,

    publisher: {
      "@id": CONFIG.ORGANIZATION_ID,
    },

    mainEntityOfPage: {
      "@id": `${canonical}#webpage`,
    },

    isPartOf: {
      "@id": `${CONFIG.SITE_URL}/blog#webpage`,
    },
  };

  // Add known organizational authors only.
  // Individual author identity will be
  // handled in Phase 12G.9.

  const authorName = String(article.author || "").trim();

  if (["DeafJobs Team", "DeafJobs.in"].includes(authorName)) {
    posting.author = {
      "@type": "Organization",
      name: authorName,
      url: `${CONFIG.SITE_URL}/`,
    };
  }

  // Add modification date only when valid.

  if (modified) {
    posting.dateModified = modified;
  }

  // Add actual article image only.

  if (image) {
    posting.image = [image];
  }

  // Add article keywords.

  if (Array.isArray(article.tags)) {
    const tags = article.tags.filter((tag) => typeof tag === "string" && tag.trim());

    if (tags.length > 0) {
      posting.keywords = tags.join(", ");
    }
  }

  const webpage = {
    "@type": "WebPage",

    "@id": `${canonical}#webpage`,

    url: canonical,

    name: article.title,

    description: article.description,

    inLanguage: CONFIG.LANGUAGE,

    isPartOf: {
      "@id": CONFIG.WEBSITE_ID,
    },

    breadcrumb: {
      "@id": `${canonical}#breadcrumb`,
    },

    mainEntity: {
      "@id": `${canonical}#article`,
    },
  };

  const breadcrumb = createBreadcrumb(canonical, [
    {
      name: "Home",
      url: `${CONFIG.SITE_URL}/`,
    },
    {
      name: "Blog",
      url: `${CONFIG.SITE_URL}/blog`,
    },
    {
      name: article.title,
      url: canonical,
    },
  ]);

  return {
    "@context": "https://schema.org",

    "@graph": [createOrganization(), createWebsite(), webpage, posting, breadcrumb],
  };
}

// ==========================================
// BLOG LISTING SCHEMA
// ==========================================

function createBlogListingSchema(articles) {
  if (!Array.isArray(articles)) {
    throw new Error("Invalid blog article collection.");
  }

  const seen = new Set();

  for (const article of articles) {
    if (!validArticle(article)) {
      throw new Error("Invalid article in blog schema.");
    }

    if (seen.has(article.slug)) {
      throw new Error(`Duplicate article: ${article.slug}`);
    }

    seen.add(article.slug);
  }

  const canonical = `${CONFIG.SITE_URL}/blog`;

  const collection = {
    "@type": "CollectionPage",

    "@id": `${canonical}#webpage`,

    url: canonical,

    name: "Deaf Career Advice & Resources in India",

    description:
      "Explore career guidance, resume tips, accessible interviews, UDID resources and skills training for Deaf and Hard-of-Hearing job seekers in India.",

    inLanguage: CONFIG.LANGUAGE,

    isPartOf: {
      "@id": CONFIG.WEBSITE_ID,
    },

    breadcrumb: {
      "@id": `${canonical}#breadcrumb`,
    },
  };

  const breadcrumb = createBreadcrumb(canonical, [
    {
      name: "Home",
      url: `${CONFIG.SITE_URL}/`,
    },
    {
      name: "Blog",
      url: canonical,
    },
  ]);

  const graph = [createOrganization(), createWebsite(), collection, breadcrumb];

  // Match the featured-first listing order.

  const featured = articles.find((article) => article.featured === true);

  const ordered = featured
    ? [featured, ...articles.filter((article) => article.slug !== featured.slug)]
    : articles;

  // Add ItemList only when articles exist.

  if (ordered.length > 0) {
    collection.mainEntity = {
      "@id": `${canonical}#articles`,
    };

    graph.push({
      "@type": "ItemList",

      "@id": `${canonical}#articles`,

      numberOfItems: ordered.length,

      itemListElement: ordered.map((article, index) => ({
        "@type": "ListItem",

        position: index + 1,

        url: articleUrl(article.slug),

        name: article.title,
      })),
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  safeJson,
  renderSchema,
  articleUrl,
  createOrganization,
  createWebsite,
  createBreadcrumb,
  createArticleSchema,
  createBlogListingSchema,
};
