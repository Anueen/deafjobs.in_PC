// Blog data module is loaded inside loadArticles().
document.addEventListener("DOMContentLoaded", () => {
  const PAGE_SIZE = 6;

  const categories = {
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

  const fallbackCategory = {
    icon: "book-open",
    style: "bg-slate-100 text-slate-700",
  };

  const elements = {
    search: document.getElementById("blogSearch"),
    filters: document.getElementById("categoryFilters"),
    loading: document.getElementById("blogLoading"),
    error: document.getElementById("blogError"),
    retry: document.getElementById("retryBlog"),
    featuredSection: document.getElementById("featuredSection"),
    featured: document.getElementById("featuredArticle"),
    section: document.getElementById("articlesSection"),
    heading: document.getElementById("articlesHeading"),
    count: document.getElementById("articleCount"),
    sort: document.getElementById("blogSort"),
    grid: document.getElementById("articleGrid"),
    empty: document.getElementById("blogEmpty"),
    clear: document.getElementById("clearFilters"),
    more: document.getElementById("loadMore"),
  };

  if (Object.values(elements).some((element) => !element)) {
    return;
  }

  const state = {
    articles: [],
    category: "All",
    search: "",
    sort: "newest",
    visible: PAGE_SIZE,
    loading: false,
  };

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

  function createIcon(name, className = "h-4 w-4") {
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

  function setVisible(element, visible) {
    element.classList.toggle("hidden", !visible);
  }

  function formatDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(date);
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

  function getImageUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
      return null;
    }

    try {
      const url = new URL(value, window.location.href);

      const isLocal =
        url.origin === window.location.origin && ["http:", "https:"].includes(url.protocol);

      const isCloudinary =
        url.protocol === "https:" &&
        url.hostname === "res.cloudinary.com" &&
        url.pathname.startsWith("/o4qwec2e/image/upload/");

      if ((isLocal || isCloudinary) && !url.username && !url.password) {
        return url.href;
      }
    } catch {
      return null;
    }

    return null;
  }

  function createCover(article, featured = false) {
    const category = categories[article.category] || fallbackCategory;

    const cover = createElement(
      "div",
      `${category.style} relative flex items-center justify-center overflow-hidden ${
        featured ? "min-h-56 lg:min-h-80" : "aspect-[16/9]"
      }`,
    );

    const decoration = createElement(
      "div",
      "absolute -top-12 -right-12 h-40 w-40 rounded-full border-24 border-current opacity-5",
    );

    decoration.setAttribute("aria-hidden", "true");

    const decorationTwo = createElement(
      "div",
      "absolute -bottom-16 -left-10 h-48 w-48 rounded-full border-24 border-current opacity-5",
    );

    decorationTwo.setAttribute("aria-hidden", "true");

    const illustration = createElement(
      "div",
      "relative flex h-24 w-24 items-center justify-center rounded-3xl bg-white/80 shadow-sm sm:h-28 sm:w-28",
    );

    illustration.append(createIcon(category.icon, "h-12 w-12 sm:h-14 sm:w-14"));

    cover.append(decoration, decorationTwo, illustration);

    const imageUrl = getImageUrl(article.image);

    if (imageUrl) {
      const image = createElement("img", "absolute inset-0 h-full w-full object-cover");

      image.alt = "";
      image.loading = featured ? "eager" : "lazy";
      image.decoding = "async";

      image.addEventListener("error", () => image.remove());

      image.src = imageUrl;

      cover.append(image);
    }

    return cover;
  }

  function createMetadata(article) {
    const metadata = createElement(
      "div",
      "flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500",
    );

    const date = createElement("span", "flex items-center gap-1.5");

    date.append(createIcon("calendar-days"), createElement("span", "", formatDate(article.date)));

    const readingTime = createElement("span", "flex items-center gap-1.5");

    readingTime.append(
      createIcon("clock"),
      createElement("span", "", `${Math.max(1, Number(article.readTime) || 1)} min read`),
    );

    const author = createElement("span", "flex items-center gap-1.5");

    author.append(
      createIcon("user-round"),
      createElement("span", "", article.author || "DeafJobs Team"),
    );

    metadata.append(author, date, readingTime);
    return metadata;
  }

  function createArticleCard(article, featured = false) {
    const card = createElement(
      "article",
      featured
        ? "grid overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm lg:grid-cols-2"
        : "group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-300 hover:shadow-md",
    );

    const url = `/blog/${encodeURIComponent(article.slug)}`;
    const coverLink = createElement("a", "block");

    coverLink.href = url;
    coverLink.setAttribute("aria-label", `Read ${article.title}`);
    coverLink.append(createCover(article, featured));

    const body = createElement(
      "div",
      featured ? "flex flex-col justify-center p-6 sm:p-8 lg:p-10" : "flex flex-1 flex-col p-5",
    );

    const category = categories[article.category] || fallbackCategory;

    const categoryLabel = createElement(
      "span",
      `mb-3 self-start rounded-lg px-3 py-1.5 text-xs font-bold ${category.style}`,
      article.category,
    );

    const heading = createElement(
      "h3",
      featured
        ? "text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl"
        : "text-lg font-extrabold leading-snug",
    );

    const titleLink = createElement(
      "a",
      "hover:text-blue-700 focus-visible:underline",
      article.title,
    );

    titleLink.href = url;

    heading.append(titleLink);

    const description = createElement(
      "p",
      "mt-3 mb-5 text-sm leading-relaxed text-slate-600",
      article.description,
    );

    const bottom = createElement("div", "mt-auto");

    const readLink = createElement(
      "a",
      "mt-5 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-blue-700 hover:underline",
      "Read Article",
    );

    readLink.href = url;
    readLink.setAttribute("aria-label", `Read article: ${article.title}`);

    readLink.append(createIcon("arrow-right"));

    bottom.append(createMetadata(article), readLink);

    body.append(categoryLabel, heading, description, bottom);

    card.append(coverLink, body);

    return card;
  }

  function renderFilters() {
    elements.filters.replaceChildren();

    const availableCategories = [...new Set(state.articles.map((article) => article.category))];

    const orderedCategories = [
      ...Object.keys(categories).filter((category) => availableCategories.includes(category)),
      ...availableCategories.filter((category) => !Object.hasOwn(categories, category)),
    ];

    ["All", ...orderedCategories].forEach((category) => {
      const active = state.category === category;

      const button = createElement(
        "button",
        `inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
          active
            ? "border-blue-700 bg-blue-700 text-white"
            : "border-slate-200 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700"
        }`,
      );

      button.type = "button";
      button.setAttribute("aria-pressed", String(active));

      button.append(
        createIcon(
          category === "All" ? "layout-grid" : (categories[category] || fallbackCategory).icon,
        ),
        createElement("span", "", category),
      );

      button.addEventListener("click", () => {
        state.category = category;
        state.visible = PAGE_SIZE;

        renderFilters();
        renderArticles();

        const selected = elements.filters.querySelector('[aria-pressed="true"]');

        selected?.focus();
      });

      elements.filters.append(button);
    });
  }

  function getFilteredArticles() {
    const search = state.search.toLowerCase().trim();

    const filtered = state.articles.filter((article) => {
      const categoryMatches = state.category === "All" || article.category === state.category;

      const searchableText = [
        article.title,
        article.description,
        article.category,
        ...(Array.isArray(article.tags) ? article.tags : []),
      ]
        .join(" ")
        .toLowerCase();

      const searchMatches = search.split(/\s+/).every((word) => searchableText.includes(word));

      return categoryMatches && searchMatches;
    });

    return filtered.sort((a, b) => {
      if (state.sort === "title") {
        return a.title.localeCompare(b.title);
      }

      if (state.sort === "oldest") {
        return new Date(a.date) - new Date(b.date);
      }

      return new Date(b.date) - new Date(a.date);
    });
  }

  function renderArticles() {
    const filtered = getFilteredArticles();

    const defaultView = state.category === "All" && !state.search.trim() && state.sort === "newest";

    const featured = defaultView ? filtered.find((article) => article.featured === true) : null;

    elements.featured.replaceChildren();

    setVisible(elements.featuredSection, Boolean(featured));

    if (featured) {
      elements.featured.append(createArticleCard(featured, true));
    }

    const remaining = featured
      ? filtered.filter((article) => article.slug !== featured.slug)
      : filtered;

    elements.heading.textContent = state.search.trim()
      ? "Search Results"
      : state.category === "All"
        ? "Latest Articles"
        : state.category;

    elements.count.textContent = `${filtered.length} article${filtered.length === 1 ? "" : "s"} found`;

    elements.grid.replaceChildren();

    remaining.slice(0, state.visible).forEach((article) => {
      elements.grid.append(createArticleCard(article));
    });

    setVisible(elements.empty, filtered.length === 0);
    setVisible(elements.more, remaining.length > state.visible);

    refreshIcons();
  }

  // ==========================================
  // STATIC AND DYNAMIC BLOG LOADER
  // VERSION 2.0.0
  // ==========================================

  async function loadArticles() {
    if (state.loading) return;

    state.loading = true;

    // Detect generated static blog.

    const hasStaticBlog = document.documentElement.dataset.blogRender === "static";

    const hasExistingArticles = hasStaticBlog || state.articles.length > 0;

    // Disable interactive controls while loading.

    const controls = [elements.search, elements.sort, elements.clear, elements.more];

    controls.forEach((element) => {
      element.disabled = true;
    });

    elements.filters.querySelectorAll("button").forEach((button) => {
      button.disabled = true;
    });

    setVisible(elements.error, false);

    // Preserve existing static content.

    if (hasExistingArticles) {
      setVisible(elements.loading, false);
      setVisible(elements.section, true);

      console.info("DeafJobs Blog: Static listing ready.");

      refreshIcons();
    } else {
      setVisible(elements.loading, true);
      setVisible(elements.section, false);
      setVisible(elements.featuredSection, false);
    }

    try {
      // Load Firebase module safely.

      const { loadPublishedArticles, isPublicArticle } = await import("./blog-data.js");

      const data = await loadPublishedArticles();

      if (!Array.isArray(data)) {
        throw new Error("Invalid blog data.");
      }

      // Validate and prevent duplicate articles.

      const unique = new Map();

      for (const article of data) {
        if (!isPublicArticle(article)) {
          throw new Error("Invalid published article.");
        }

        if (unique.has(article.slug)) {
          throw new Error(`Duplicate article: ${article.slug}`);
        }

        unique.set(article.slug, article);
      }

      state.articles = [...unique.values()];

      // Reset unavailable category.

      if (
        state.category !== "All" &&
        !state.articles.some((article) => article.category === state.category)
      ) {
        state.category = "All";
      }

      state.visible = PAGE_SIZE;

      setVisible(elements.section, true);

      renderFilters();
      renderArticles();

      // Enable interactive controls.

      controls.forEach((element) => {
        element.disabled = false;
      });

      console.info("DeafJobs Blog: Live listing verified.");

      console.info("Published articles:", state.articles.length);
    } catch (error) {
      console.error("Blog loading failed:", error);

      const errorTitle = elements.error.querySelector("h2");

      const errorMessage = elements.error.querySelector("p");

      if (hasExistingArticles) {
        // Keep static articles visible.

        setVisible(elements.section, true);

        if (errorTitle) {
          errorTitle.textContent = "Showing saved articles";
        }

        if (errorMessage) {
          errorMessage.textContent =
            "Live updates are temporarily unavailable. You can still browse the existing articles. Try again to enable search and filters.";
        }

        console.warn("DeafJobs Blog: Using static listing fallback.");
      } else {
        if (errorTitle) {
          errorTitle.textContent = "Unable to load articles";
        }

        if (errorMessage) {
          errorMessage.textContent = "Please check your connection and try again.";
        }
      }

      setVisible(elements.error, true);
    } finally {
      state.loading = false;

      setVisible(elements.loading, false);

      refreshIcons();
    }
  }

  elements.search.addEventListener("input", (event) => {
    state.search = event.target.value;
    state.visible = PAGE_SIZE;

    renderArticles();
  });

  elements.sort.addEventListener("change", (event) => {
    state.sort = event.target.value;
    state.visible = PAGE_SIZE;

    renderArticles();
  });

  elements.clear.addEventListener("click", () => {
    state.search = "";
    state.category = "All";
    state.sort = "newest";
    state.visible = PAGE_SIZE;

    elements.search.value = "";
    elements.sort.value = "newest";

    renderFilters();
    renderArticles();

    elements.search.focus();
  });

  elements.more.addEventListener("click", () => {
    const previousCount = elements.grid.children.length;

    state.visible += PAGE_SIZE;

    renderArticles();

    elements.grid.children[previousCount]?.querySelector("a")?.focus();
  });

  elements.retry.addEventListener("click", loadArticles);

  loadArticles();
});
