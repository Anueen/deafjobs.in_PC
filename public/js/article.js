import { loadPublishedArticles, isPublicArticle, validArticleSlug } from "./blog-data.js";

import { getEditorialModifiedDate, formatArticleDate } from "./blog-dates.js";

import { createOrganization, createWebsite, createFounder } from "./site-schema.js";
document.addEventListener("DOMContentLoaded", () => {
  const elements = {
    loading: document.getElementById("articleLoading"),
    error: document.getElementById("articleError"),
    errorTitle: document.getElementById("articleErrorTitle"),
    errorMessage: document.getElementById("articleErrorMessage"),
    layout: document.getElementById("articleLayout"),
    card: document.getElementById("articleCard"),
    category: document.getElementById("articleCategory"),
    title: document.getElementById("articleTitle"),
    description: document.getElementById("articleDescription"),
    author: document.getElementById("articleAuthor"),
    date: document.getElementById("articleDate"),
    readTime: document.getElementById("articleReadTime"),
    cover: document.getElementById("articleCover"),
    body: document.getElementById("articleBody"),
    tags: document.getElementById("articleTags"),
    breadcrumb: document.getElementById("breadcrumbCategory"),
    desktopContents: document.getElementById("desktopContents"),
    mobileContents: document.getElementById("mobileContents"),
    desktopToc: document.getElementById("desktopToc"),
    mobileToc: document.getElementById("mobileToc"),
    relatedSection: document.getElementById("relatedSection"),
    related: document.getElementById("relatedArticles"),
    increase: document.getElementById("increaseText"),
    decrease: document.getElementById("decreaseText"),
    share: document.getElementById("shareArticle"),
    shareStatus: document.getElementById("shareStatus"),
    progress: document.getElementById("readingProgress"),
    canonical: document.getElementById("articleCanonical"),
  };

  if (Object.values(elements).some((element) => !element)) {
    return;
  }

  const categoryIcons = {
    "Career Guidance": "briefcase-business",
    "Resume & Interview": "file-text",
    "Government & UDID": "landmark",
    "Skills & Training": "graduation-cap",
    "Inclusive Hiring": "building-2",
    "Deaf Community": "heart-handshake",
  };

  const textSizes = ["text-base", "text-lg", "text-xl", "text-2xl"];

  let currentArticle = null;
  let textSizeIndex = 1;
  let progressScheduled = false;

  function createElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) {
      element.className = className;
    }

    if (text) {
      element.textContent = text;
    }

    return element;
  }

  function createIcon(name, className = "h-5 w-5") {
    const icon = document.createElement("i");

    icon.dataset.lucide = name;
    icon.className = className;
    icon.setAttribute("aria-hidden", "true");

    return icon;
  }

  function refreshIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  function isPublishedArticle(article) {
    return (
      article &&
      article.status === "published" &&
      typeof article.slug === "string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug) &&
      typeof article.title === "string" &&
      typeof article.description === "string" &&
      typeof article.category === "string" &&
      Array.isArray(article.content) &&
      Number.isFinite(Date.parse(article.date)) &&
      Date.parse(article.date) <= Date.now()
    );
  }

  function formatDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(date);
  }

  function getArticleUrl(article) {
    return new URL(`/blog/${encodeURIComponent(article.slug)}`, window.location.origin).href;
  }

  function setMeta(selector, value) {
    const meta = document.querySelector(selector);

    if (meta) {
      meta.setAttribute("content", value);
    }
  }

  // ==========================================
  // SAFE ARTICLE IMAGE
  // ==========================================

  function getSafeSchemaImage(value) {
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
  // REMOVE EXISTING ARTICLE SCHEMA
  // ==========================================

  function removeArticleSchema() {
    document.head.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
      if (script.id === "blogStructuredData") {
        script.remove();
        return;
      }

      try {
        const schema = JSON.parse(script.textContent);

        const nodes = Array.isArray(schema)
          ? schema
          : Array.isArray(schema["@graph"])
            ? schema["@graph"]
            : [schema];

        const containsArticle = nodes.some(
          (node) => node && [node["@type"]].flat().includes("BlogPosting"),
        );

        if (containsArticle) {
          script.remove();
        }
      } catch {
        // Preserve unrelated structured data.
      }
    });
  }

  // ==========================================
  // ARTICLE SEO AND STRUCTURED DATA
  // VERSION 2.0.0
  // ==========================================

  function updateSEO(article) {
    const site = "https://deafjobs.in";

    const organizationId = `${site}/#organization`;

    const websiteId = `${site}/#website`;

    const canonical = `${site}/blog/${encodeURIComponent(article.slug)}`;

    const baseTitle = article.seoTitle || article.title;

    const title = baseTitle.endsWith(" | DeafJobs.in") ? baseTitle : `${baseTitle} | DeafJobs.in`;

    const description = article.seoDescription || article.description;

    const image = getSafeSchemaImage(article.image);

    // Update standard SEO metadata.

    document.title = title;

    elements.canonical.href = canonical;

    setMeta('meta[name="description"]', description);

    setMeta('meta[property="og:title"]', title);

    setMeta('meta[property="og:description"]', description);

    setMeta('meta[property="og:url"]', canonical);

    setMeta('meta[property="og:image"]', image || `${site}/img/logo.png`);

    // Preserve the dynamic template's noindex.

    const isStatic = document.documentElement.dataset.articleRender === "static";

    setMeta('meta[name="robots"]', isStatic ? "index, follow" : "noindex, follow");

    // Organization identity.

    // Shared site identity.

    const organization = createOrganization();

    const website = createWebsite();

    const founder = createFounder();

    // Article webpage.

    const webpage = {
      "@type": "WebPage",
      "@id": `${canonical}#webpage`,

      url: canonical,

      name: article.title,

      description: article.description,

      inLanguage: "en-IN",

      isPartOf: {
        "@id": websiteId,
      },

      breadcrumb: {
        "@id": `${canonical}#breadcrumb`,
      },

      mainEntity: {
        "@id": `${canonical}#article`,
      },
    };

    // BlogPosting.

    const posting = {
      "@type": "BlogPosting",
      "@id": `${canonical}#article`,

      url: canonical,

      headline: article.title,

      description: article.description,

      datePublished: article.date,

      inLanguage: "en-IN",

      articleSection: article.category,

      publisher: {
        "@id": organizationId,
      },

      mainEntityOfPage: {
        "@id": `${canonical}#webpage`,
      },

      isPartOf: {
        "@id": `${site}/blog#webpage`,
      },
    };

    // Known organizational authors.

    const authorName = String(article.author || "").trim();

    if (["DeafJobs Team", "DeafJobs.in"].includes(authorName)) {
      posting.author = {
        "@type": "Organization",
        name: authorName,
        url: `${site}/`,
      };
    }

    // Actual article cover.

    if (image) {
      posting.image = [image];
    }

    // Valid editorial modification date.

    const modified = getEditorialModifiedDate(article);

    if (modified) {
      posting.dateModified = modified;
    }

    // Article keywords.

    if (Array.isArray(article.tags)) {
      const tags = article.tags.filter((tag) => typeof tag === "string" && tag.trim());

      if (tags.length > 0) {
        posting.keywords = tags.join(", ");
      }
    }

    // Breadcrumb navigation.

    const breadcrumb = {
      "@type": "BreadcrumbList",

      "@id": `${canonical}#breadcrumb`,

      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: `${site}/`,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Blog",
          item: `${site}/blog`,
        },
        {
          "@type": "ListItem",
          position: 3,
          name: article.title,
          item: canonical,
        },
      ],
    };

    // Complete structured data graph.

    const schema = {
      "@context": "https://schema.org",

      "@graph": [organization, website, founder, webpage, posting, breadcrumb],
    };

    const structuredData = document.createElement("script");

    structuredData.id = "blogStructuredData";

    structuredData.type = "application/ld+json";

    structuredData.textContent = JSON.stringify(schema)
      .replace(/</g, "\\u003c")
      .replace(/>/g, "\\u003e")
      .replace(/&/g, "\\u0026")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");

    // Remove old schema before adding new.

    removeArticleSchema();

    document.head.append(structuredData);

    console.info("DeafJobs Blog: Article schema synchronized.");
  }

  function renderCover(article) {
    elements.cover.replaceChildren();

    const illustration = createElement(
      "div",
      "flex h-24 w-24 items-center justify-center rounded-3xl bg-white text-blue-700 shadow-sm sm:h-32 sm:w-32",
    );

    illustration.append(
      createIcon(categoryIcons[article.category] || "book-open", "h-12 w-12 sm:h-16 sm:w-16"),
    );

    elements.cover.append(illustration);

    if (!article.image || typeof article.image !== "string") {
      return;
    }

    try {
      const url = new URL(article.image, window.location.href);

      const isLocal =
        url.origin === window.location.origin && ["http:", "https:"].includes(url.protocol);

      const isCloudinary =
        url.protocol === "https:" &&
        url.hostname === "res.cloudinary.com" &&
        url.pathname.startsWith("/o4qwec2e/image/upload/");

      if ((!isLocal && !isCloudinary) || url.username || url.password) {
        return;
      }

      const image = createElement("img", "absolute inset-0 h-full w-full object-cover");

      image.alt = "";
      image.decoding = "async";

      image.addEventListener("error", () => {
        image.remove();
      });

      image.src = url.href;

      elements.cover.append(image);
    } catch (error) {
      console.warn("Invalid article cover");
    }
  }

  function renderTableOfContents(headings) {
    elements.desktopToc.replaceChildren();
    elements.mobileToc.replaceChildren();

    headings.forEach((heading) => {
      const desktopLink = createElement(
        "a",
        "border-l-2 border-slate-200 pl-3 leading-relaxed hover:border-blue-600 hover:text-blue-700",
        heading.text,
      );

      desktopLink.href = `#${heading.id}`;

      const mobileLink = createElement("a", "leading-relaxed hover:underline", heading.text);

      mobileLink.href = `#${heading.id}`;

      elements.desktopToc.append(desktopLink);
      elements.mobileToc.append(mobileLink);
    });

    elements.mobileContents.classList.toggle("hidden", headings.length === 0);

    elements.desktopContents.classList.toggle("lg:block", headings.length > 0);
  }

  function renderContent(article) {
    elements.body.replaceChildren();

    const headings = [];

    article.content.forEach((block, index) => {
      if (!block || typeof block !== "object") {
        return;
      }

      switch (block.type) {
        case "heading": {
          if (typeof block.text !== "string") return;

          const heading = createElement(
            "h2",
            "mt-8 scroll-mt-28 text-[1.35em] leading-tight font-extrabold tracking-tight text-slate-900",
            block.text,
          );

          heading.id = `section-${index + 1}`;

          headings.push({
            id: heading.id,
            text: block.text,
          });

          elements.body.append(heading);

          break;
        }

        case "paragraph": {
          if (typeof block.text !== "string") return;

          elements.body.append(createElement("p", "leading-relaxed", block.text));

          break;
        }

        case "list": {
          if (!Array.isArray(block.items)) return;

          const list = createElement("ul", "list-disc space-y-3 pl-6 marker:text-blue-600");

          block.items.forEach((item) => {
            if (typeof item !== "string") return;

            list.append(createElement("li", "pl-1 leading-relaxed", item));
          });

          elements.body.append(list);

          break;
        }

        case "tip": {
          if (typeof block.text !== "string") return;

          const tip = createElement(
            "aside",
            "my-6 rounded-xl border border-blue-200 bg-blue-50 p-5 text-blue-950",
          );

          const title = createElement("div", "mb-2 flex items-center gap-2 font-bold");

          title.append(
            createIcon("lightbulb", "h-5 w-5 text-blue-700"),
            createElement("span", "", "Helpful Tip"),
          );

          tip.append(title, createElement("p", "leading-relaxed", block.text));

          elements.body.append(tip);

          break;
        }

        default:
          break;
      }
    });

    renderTableOfContents(headings);
  }

  function renderTags(article) {
    elements.tags.replaceChildren();

    if (!Array.isArray(article.tags)) return;

    article.tags.forEach((tag) => {
      if (typeof tag !== "string") return;

      elements.tags.append(
        createElement(
          "span",
          "rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600",
          `#${tag}`,
        ),
      );
    });
  }

  function renderRelated(articles, current) {
    const normalize = (value) =>
      String(value ?? "")
        .trim()
        .toLowerCase();

    const currentTags = new Set((current.tags || []).map(normalize).filter(Boolean));

    const related = articles
      .filter((article) => isPublicArticle(article) && article.slug !== current.slug)
      .map((article) => {
        const tags = new Set((article.tags || []).map(normalize).filter(Boolean));

        const categoryMatch = normalize(article.category) === normalize(current.category);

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

    elements.related.replaceChildren();

    elements.relatedSection.classList.toggle("hidden", related.length === 0);

    related.forEach((article) => {
      const card = createElement(
        "a",
        "flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-blue-400",
      );

      card.href = `/blog/${encodeURIComponent(article.slug)}`;

      const iconBox = createElement(
        "div",
        "mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700",
      );

      iconBox.append(createIcon(categoryIcons[article.category] || "book-open", "h-6 w-6"));

      const heading = createElement("h3", "mt-2 text-lg font-extrabold", article.title);

      const description = createElement(
        "p",
        "mt-2 mb-4 text-sm leading-relaxed text-slate-600",
        article.description,
      );

      const read = createElement(
        "span",
        "mt-auto flex items-center gap-2 text-sm font-bold text-blue-700",
        "Read Article",
      );

      read.append(createIcon("arrow-right", "h-4 w-4"));

      card.append(
        iconBox,
        createElement("span", "text-xs font-bold text-blue-700", article.category),
        heading,
        description,
        read,
      );

      elements.related.append(card);
    });
  }

  function updateTextSize() {
    elements.body.classList.remove(...textSizes, "sm:text-lg");

    elements.body.classList.add(textSizes[textSizeIndex]);

    elements.decrease.disabled = textSizeIndex === 0;

    elements.increase.disabled = textSizeIndex === textSizes.length - 1;

    updateReadingProgress();
  }

  function updateReadingProgress() {
    if (!currentArticle) return;

    const rect = elements.body.getBoundingClientRect();

    const headerHeight = document.querySelector("header")?.offsetHeight || 0;

    const viewportHeight = window.innerHeight - headerHeight;

    const total = rect.height - viewportHeight;

    let percentage;

    if (total <= 0) {
      percentage = rect.bottom <= window.innerHeight ? 100 : 0;
    } else {
      percentage = ((headerHeight - rect.top) / total) * 100;
    }

    percentage = Math.min(100, Math.max(0, percentage));

    elements.progress.style.width = `${Math.round(percentage)}%`;
  }

  function scheduleProgress() {
    if (progressScheduled) return;

    progressScheduled = true;

    requestAnimationFrame(() => {
      updateReadingProgress();

      progressScheduled = false;
    });
  }

  async function shareArticle() {
    if (!currentArticle) return;

    const url = getArticleUrl(currentArticle);

    elements.shareStatus.textContent = "";

    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: currentArticle.title,
          text: currentArticle.description,
          url,
        });

        return;
      }

      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);

        elements.shareStatus.textContent = "Article link copied!";

        return;
      }

      elements.shareStatus.textContent = `Copy this link: ${url}`;
    } catch (error) {
      if (error.name === "AbortError") return;

      elements.shareStatus.textContent = `Copy this link: ${url}`;
    }
  }

  function showError(title, message) {
    renderAEO({});
    renderAuthorProfile({});
    renderEditorialDate({});
    currentArticle = null;

    removeArticleSchema();

    elements.body.replaceChildren();
    elements.related.replaceChildren();

    elements.relatedSection.classList.add("hidden");
    elements.loading.classList.add("hidden");
    elements.layout.classList.add("hidden");
    elements.layout.classList.remove("grid");

    elements.errorTitle.textContent = title;
    elements.errorMessage.textContent = message;

    elements.error.classList.remove("hidden");

    document.title = `${title} | DeafJobs.in`;

    setMeta('meta[name="robots"]', "noindex, follow");

    refreshIcons();
  }

  // ==========================================
  // DYNAMIC AEO CONTENT RENDERING
  // VERSION 1.0.0
  // ==========================================

  function renderAEO(article) {
    const quickSection = document.getElementById("articleQuickAnswerSection");

    const quickAnswer = document.getElementById("articleQuickAnswer");

    const takeawaysSection = document.getElementById("articleTakeawaysSection");

    const takeawaysList = document.getElementById("articleTakeaways");

    const faqSection = document.getElementById("articleFaqSection");

    const faqList = document.getElementById("articleFaqs");

    // Support older cached article templates.
    if (
      !quickSection ||
      !quickAnswer ||
      !takeawaysSection ||
      !takeawaysList ||
      !faqSection ||
      !faqList
    ) {
      return;
    }

    const answerSummary =
      typeof article.answerSummary === "string" ? article.answerSummary.trim() : "";

    const keyTakeaways = Array.isArray(article.keyTakeaways) ? article.keyTakeaways : [];

    const faqs = Array.isArray(article.faqs) ? article.faqs : [];

    // ==========================================
    // QUICK ANSWER
    // ==========================================

    quickAnswer.textContent = answerSummary;

    quickSection.classList.toggle("hidden", !answerSummary);

    // ==========================================
    // KEY TAKEAWAYS
    // ==========================================

    takeawaysList.replaceChildren();

    for (const item of keyTakeaways) {
      const li = createElement("li", "", item);

      takeawaysList.append(li);
    }

    takeawaysSection.classList.toggle("hidden", keyTakeaways.length === 0);

    // ==========================================
    // FREQUENTLY ASKED QUESTIONS
    // ==========================================

    const openedQuestions = new Set(
      Array.from(faqList.querySelectorAll("details[open] summary > span:first-child"), (node) =>
        node.textContent.trim(),
      ),
    );

    faqList.replaceChildren();

    for (const faq of faqs) {
      const details = createElement("details", "group rounded-xl border border-slate-200 bg-white");

      const summary = createElement(
        "summary",
        "flex cursor-pointer list-none items-center justify-between gap-4 p-4 font-bold text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600",
      );

      const question = createElement("span", "min-w-0 break-words", faq.question);

      const indicator = createElement(
        "span",
        "shrink-0 text-xl text-blue-700 group-open:rotate-45",
        "+",
      );

      indicator.setAttribute("aria-hidden", "true");

      const answer = createElement(
        "p",
        "whitespace-pre-line break-words px-4 pb-4 leading-relaxed text-slate-700",
        faq.answer,
      );

      summary.append(question, indicator);

      details.append(summary, answer);

      details.open = openedQuestions.has(faq.question);

      faqList.append(details);
    }

    faqSection.classList.toggle("hidden", faqs.length === 0);
  }

  // ==========================================
  // DYNAMIC AUTHOR PROFILE
  // VERSION 1.0.0
  // ==========================================

  let authorProfileRequest = 0;

  async function renderAuthorProfile(article) {
    const requestId = ++authorProfileRequest;

    const section = document.getElementById("articleAuthorProfile");

    const image = document.getElementById("articleAuthorImage");

    const name = document.getElementById("articleAuthorName");

    const role = document.getElementById("articleAuthorRole");

    const bio = document.getElementById("articleAuthorBio");

    const profileLink = document.getElementById("articleAuthorLink");

    const contactLink = document.getElementById("articleAuthorContact");

    // Support older cached HTML templates.
    if (!section || !image || !name || !role || !bio || !profileLink || !contactLink) {
      return;
    }

    // Clear stale author information.
    section.classList.add("hidden");

    name.textContent = "";
    role.textContent = "";
    bio.textContent = "";

    image.removeAttribute("src");
    profileLink.removeAttribute("href");
    contactLink.removeAttribute("href");

    const authorName =
      typeof article?.authorSourceName === "string" ? article.authorSourceName.trim() : "";

    if (!authorName) {
      return;
    }

    try {
      const response = await fetch("/data/blog-authors.json", {
        credentials: "same-origin",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        throw new Error("Author configuration unavailable.");
      }

      const config = await response.json();

      // Prevent an outdated request from rendering.
      if (requestId !== authorProfileRequest) {
        return;
      }

      if (!Array.isArray(config.authors)) {
        throw new Error("Invalid author configuration.");
      }

      const author = config.authors.find(
        (item) =>
          item &&
          item.type === "Organization" &&
          Array.isArray(item.aliases) &&
          item.aliases.includes(authorName),
      );

      if (!author) {
        return;
      }

      // Allow only trusted local assets and links.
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
        author.contactUrl !== "/contact" ||
        typeof author.name !== "string" ||
        typeof author.role !== "string" ||
        typeof author.bio !== "string"
      ) {
        throw new Error("Invalid author profile.");
      }

      // Safe DOM rendering.
      name.textContent = author.name;
      role.textContent = author.role;
      bio.textContent = author.bio;

      image.src = author.image;
      profileLink.href = author.profileUrl;
      contactLink.href = author.contactUrl;

      section.classList.remove("hidden");

      console.info("DeafJobs Blog: Author profile synchronized.");
    } catch (error) {
      if (requestId === authorProfileRequest) {
        console.warn("DeafJobs Blog: Author profile unavailable.", error);
      }
    }
  }

  // ==========================================
  // DYNAMIC EDITORIAL DATE
  // ==========================================

  function renderEditorialDate(article) {
    const row = document.getElementById("articleUpdatedRow");

    const date = document.getElementById("articleUpdatedDate");

    if (!row || !date) return;

    row.classList.add("hidden");
    row.classList.remove("flex");

    date.textContent = "";
    date.removeAttribute("datetime");

    const modified = getEditorialModifiedDate(article);

    if (!modified) return;

    date.textContent = formatArticleDate(modified);
    date.dateTime = modified;

    row.classList.remove("hidden");
    row.classList.add("flex");
  }

  function renderArticle(article, articles) {
    currentArticle = article;

    elements.category.textContent = article.category;
    elements.breadcrumb.textContent = article.category;
    elements.title.textContent = article.title;
    elements.description.textContent = article.description;
    elements.author.textContent = article.author || "DeafJobs Team";

    elements.date.textContent = formatDate(article.date);
    elements.date.dateTime = article.date;

    elements.readTime.textContent = `${Math.max(1, Number(article.readTime) || 1)} min read`;

    updateSEO(article);
    renderCover(article);
    renderAEO(article);
    renderAuthorProfile(article);
    renderEditorialDate(article);
    renderContent(article);
    renderTags(article);
    renderRelated(articles, article);

    elements.loading.classList.add("hidden");

    elements.layout.classList.remove("hidden");
    elements.layout.classList.add("grid");

    updateTextSize();
    refreshIcons();
    scheduleProgress();

    if (window.location.hash) {
      const id = window.location.hash.slice(1);

      if (/^section-\d+$/.test(id)) {
        document.getElementById(id)?.scrollIntoView();
      }
    }
  }

  // ==========================================
  // STATIC AND DYNAMIC ARTICLE LOADER
  // VERSION 2.0.0
  // ==========================================

  async function loadArticle() {
    const pathname = window.location.pathname;

    const params = new URLSearchParams(window.location.search);

    let slug = "";

    const cleanRoute = pathname.match(/^\/blog\/([a-z0-9-]+)\/?$/);

    const legacyRoute = pathname === "/article" || pathname === "/article.html";

    if (cleanRoute) {
      slug = cleanRoute[1];
    } else if (legacyRoute) {
      const values = params.getAll("slug");

      if (values.length === 1) {
        slug = values[0];
      }
    }

    if (!validArticleSlug(slug)) {
      showError("Article not found", "Please select an article from our blog.");

      return;
    }

    // Legacy URL compatibility

    if (legacyRoute) {
      window.location.replace(`/blog/${encodeURIComponent(slug)}` + window.location.hash);

      return;
    }

    // ==========================================
    // STATIC ARTICLE DETECTION
    // ==========================================

    const expectedCanonical = `https://deafjobs.in/blog/${slug}`;

    const hasStaticArticle =
      document.documentElement.dataset.articleRender === "static" &&
      elements.canonical.href === expectedCanonical &&
      Boolean(elements.title.textContent.trim()) &&
      elements.body.children.length > 0;

    if (hasStaticArticle) {
      currentArticle = {
        slug,
        title: elements.title.textContent.trim(),
        description: elements.description.textContent.trim(),
        category: elements.category.textContent.trim(),
        author: elements.author.textContent.trim(),
        date: elements.date.dateTime,
      };

      elements.loading.classList.add("hidden");
      elements.error.classList.add("hidden");

      elements.layout.classList.remove("hidden");
      elements.layout.classList.add("grid");

      updateTextSize();
      refreshIcons();
      scheduleProgress();

      console.info("DeafJobs Blog: Static article ready.");
    }

    // ==========================================
    // LIVE ARTICLE VERIFICATION
    // ==========================================

    let articles;

    try {
      const data = await loadPublishedArticles();

      if (!Array.isArray(data)) {
        throw new Error("Invalid article data.");
      }

      articles = data.filter(isPublicArticle);
    } catch (error) {
      console.error("Article verification failed:", error);

      // Keep existing static content
      // during a temporary network failure.

      if (hasStaticArticle) {
        console.warn("DeafJobs Blog: Using static article fallback.");

        return;
      }

      showError("Unable to load article", "Please check your internet connection and try again.");

      return;
    }

    const article = articles.find((item) => item.slug === slug);

    // Confirmed unavailable article

    if (!article) {
      currentArticle = null;

      elements.body.replaceChildren();
      elements.related.replaceChildren();
      elements.relatedSection.classList.add("hidden");

      showError("Article not found", "This article is unavailable or has not been published.");

      return;
    }

    // Refresh article using current published data

    renderArticle(article, articles);

    console.info("DeafJobs Blog: Live article verified.");
  }

  elements.increase.addEventListener("click", () => {
    if (textSizeIndex < textSizes.length - 1) {
      textSizeIndex++;

      updateTextSize();
    }
  });

  elements.decrease.addEventListener("click", () => {
    if (textSizeIndex > 0) {
      textSizeIndex--;

      updateTextSize();
    }
  });

  elements.share.addEventListener("click", shareArticle);

  window.addEventListener("scroll", scheduleProgress, {
    passive: true,
  });

  window.addEventListener("resize", scheduleProgress);

  loadArticle();
});
