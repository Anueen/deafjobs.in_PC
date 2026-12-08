import { loadPublishedArticles } from "./blog-data.js";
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
    return new URL(`article.html?slug=${encodeURIComponent(article.slug)}`, window.location.href)
      .href;
  }

  function setMeta(selector, value) {
    const meta = document.querySelector(selector);

    if (meta) {
      meta.setAttribute("content", value);
    }
  }

  function updateSEO(article) {
    const title = `${article.seoTitle || article.title} | DeafJobs.in`;

    const description = article.seoDescription || article.description;
    const canonical = new URL(
      `article.html?slug=${encodeURIComponent(article.slug)}`,
      "https://deafjobs.in/",
    ).href;

    document.title = title;

    elements.canonical.href = canonical;

    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:url"]', canonical);

    setMeta('meta[property="og:image"]', article.image || "https://deafjobs.in/img/logo.png");
    const structuredData = document.createElement("script");

    structuredData.type = "application/ld+json";

    structuredData.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: article.title,
      description: article.description,
      datePublished: article.date,
      url: canonical,
      inLanguage: "en-IN",
      articleSection: article.category,

      ...(article.image
        ? { image: [article.image] }
        : {}),

      ...(article.updatedAt?.toDate
        ? {
          dateModified:
            article.updatedAt.toDate().toISOString(),
        }
        : {}),

      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": canonical,
      },
      author: {
        "@type": "Organization",
        name: article.author || "DeafJobs Team",
      },
      publisher: {
        "@type": "Organization",
        name: "DeafJobs.in",
        logo: {
          "@type": "ImageObject",
          url: "https://deafjobs.in/img/logo.png",
        },
      },
    });

    document.head.append(structuredData);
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
    const related = articles
      .filter((article) => article.slug !== current.slug)
      .sort((a, b) => {
        const aMatch = Number(a.category === current.category);
        const bMatch = Number(b.category === current.category);

        return bMatch - aMatch || new Date(b.date) - new Date(a.date);
      })
      .slice(0, 3);

    elements.related.replaceChildren();

    elements.relatedSection.classList.toggle("hidden", related.length === 0);

    related.forEach((article) => {
      const card = createElement(
        "a",
        "flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-blue-400",
      );

      card.href = `article.html?slug=${encodeURIComponent(article.slug)}`;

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

    const progressClass = `w-[${Math.round(percentage)}%]`;

    elements.progress.className = `h-full bg-blue-600 ${progressClass}`;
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

  async function loadArticle() {
    const params = new URLSearchParams(window.location.search);

    const slug = params.get("slug");

    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      showError("Article not found", "Please select an article from our blog.");

      return;
    }

    try {
      const data = await loadPublishedArticles();

      if (!Array.isArray(data)) {
        throw new Error("Invalid article data");
      }

      const articles = data.filter(isPublishedArticle);

      const article = articles.find((item) => item.slug === slug);

      if (!article) {
        showError("Article not found", "This article is unavailable or has not been published.");

        return;
      }

      renderArticle(article, articles);
    } catch (error) {
      console.error("Article loading failed:", error);

      showError("Unable to load article", "Please check your internet connection and try again.");
    }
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
