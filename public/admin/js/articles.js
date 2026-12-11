import { db } from "../../js/firebase-config.js";

import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  doc,
  getDocsFromServer,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const PAGE_SIZE = 8;

const state = {
  articles: [],
  page: 1,
  busy: false,
  user: null,
};

// ==========================================
// DOM HELPERS
// ==========================================

function element(tag, classes = "", text = "") {
  const node = document.createElement(tag);

  node.className = classes;
  node.textContent = text;

  return node;
}

function icon(name, classes = "h-4 w-4") {
  const node = element("i", classes);

  node.dataset.lucide = name;
  node.setAttribute("aria-hidden", "true");

  return node;
}

function visible(id, show, flex = false) {
  $(id).classList.toggle("hidden", !show);

  if (flex) {
    $(id).classList.toggle("flex", show);
  }
}

function showMessage(message, error = false) {
  const node = $("pageMessage");

  node.className = `
    shrink-0 rounded-lg border p-3 text-sm
    ${
      error
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-700"
    }
  `;

  node.textContent = message;
}

function clearMessage() {
  $("pageMessage").classList.add("hidden");
}

function formatDate(value) {
  try {
    const date = value?.toDate ? value.toDate() : new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Not specified";
    }

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(date);
  } catch {
    return "Not specified";
  }
}

function validImage(value) {
  try {
    const url = new URL(value);

    return (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

// ==========================================
// STATISTICS
// ==========================================

function renderStats() {
  $("totalCount").textContent = state.articles.length;

  $("publishedCount").textContent = state.articles.filter(
    (article) => article.status === "published",
  ).length;

  $("draftCount").textContent = state.articles.filter(
    (article) => article.status === "draft",
  ).length;

  $("archivedCount").textContent = state.articles.filter(
    (article) => article.status === "archived",
  ).length;
}

// ==========================================
// FILTERS
// ==========================================

function getFilteredArticles() {
  const search = $("searchInput").value.trim().toLowerCase();

  const category = $("categoryFilter").value;
  const status = $("statusFilter").value;

  return state.articles.filter((article) => {
    const searchable = [
      article.title,
      article.description,
      article.category,
      article.author,
      ...(Array.isArray(article.tags) ? article.tags : []),
    ]
      .join(" ")
      .toLowerCase();

    return (
      (!search || searchable.includes(search)) &&
      (!category || article.category === category) &&
      (!status || article.status === status)
    );
  });
}

// ==========================================
// ARTICLE STATUS
// ==========================================

function statusBadge(status) {
  const styles = {
    published: "bg-emerald-50 text-emerald-700",
    draft: "bg-amber-50 text-amber-700",
    archived: "bg-slate-100 text-slate-600",
  };

  const label = status ? status.charAt(0).toUpperCase() + status.slice(1) : "Unknown";

  return element(
    "span",
    `inline-flex rounded-md px-2 py-1 text-[11px] font-bold ${styles[status] || styles.archived}`,
    label,
  );
}

// ==========================================
// ACTION BUTTON
// ==========================================

function actionButton(name, label, handler, danger = false) {
  const button = element(
    "button",
    `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold disabled:opacity-40 ${
      danger
        ? "border-red-200 text-red-600 hover:bg-red-50"
        : "border-slate-200 text-slate-600 hover:bg-slate-50"
    }`,
  );

  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.disabled = state.busy;

  button.append(icon(name), element("span", "hidden sm:inline", label));

  button.addEventListener("click", handler);

  return button;
}

// ==========================================
// ARTICLE ROW
// ==========================================

function createArticleRow(article) {
  const row = element(
    "article",
    "flex flex-col gap-3 p-3 transition hover:bg-slate-50 sm:flex-row sm:items-center sm:p-4",
  );

  const information = element("div", "flex min-w-0 flex-1 items-start gap-3");

  const cover = element(
    "div",
    "flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-blue-50 text-blue-600 sm:h-18 sm:w-28",
  );

  function fallback() {
    cover.replaceChildren(icon("newspaper", "h-7 w-7"));

    renderIcons();
  }

  if (validImage(article.image)) {
    const image = element("img", "h-full w-full object-cover");

    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";

    image.addEventListener("error", fallback, { once: true });

    image.src = article.image;

    cover.append(image);
  } else {
    fallback();
  }

  const details = element("div", "min-w-0 flex-1");

  const title = element(
    "a",
    "block truncate text-sm font-bold hover:text-blue-600",
    article.title || "Untitled article",
  );

  title.href = `article-editor.html?id=${encodeURIComponent(article.id)}`;

  const category = element(
    "p",
    "mt-1 truncate text-xs text-slate-500",
    article.category || "Uncategorized",
  );

  const metadata = element("div", "mt-2 flex flex-wrap items-center gap-2");

  metadata.append(
    statusBadge(article.status),
    element("span", "text-[11px] text-slate-500", formatDate(article.updatedAt || article.date)),
  );

  if (article.featured === true) {
    const featured = element(
      "span",
      "inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600",
    );

    featured.append(icon("star", "h-3 w-3"), document.createTextNode("Featured"));

    metadata.append(featured);
  }

  details.append(title, category, metadata);
  information.append(cover, details);

  const actions = element("div", "flex shrink-0 flex-wrap items-center gap-2");

  const edit = element(
    "a",
    "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-50",
  );

  edit.href = title.href;

  edit.append(icon("pencil"), document.createTextNode("Edit"));

  actions.append(edit);

  if (article.status === "published") {
    actions.append(actionButton("archive", "Archive", () => changeStatus(article, "archived")));
  }

  if (article.status === "archived") {
    actions.append(
      actionButton("rotate-ccw", "Restore draft", () => changeStatus(article, "draft")),
    );
  }

  actions.append(actionButton("trash-2", "Delete", () => removeArticle(article), true));

  row.append(information, actions);

  return row;
}

// ==========================================
// RENDER ARTICLES
// ==========================================

function renderArticles() {
  const filtered = getFilteredArticles();

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  state.page = Math.min(Math.max(1, state.page), totalPages);

  const start = (state.page - 1) * PAGE_SIZE;

  const current = filtered.slice(start, start + PAGE_SIZE);

  const list = $("articleList");

  list.replaceChildren();

  current.forEach((article) => {
    list.append(createArticleRow(article));
  });

  visible("listLoading", false, true);
  visible("emptyState", current.length === 0, true);
  visible("articleList", current.length > 0);

  $("resultCount").textContent = filtered.length
    ? `Showing ${start + 1}–${start + current.length} of ${filtered.length} articles`
    : "0 articles";

  $("pageNumber").textContent = `${state.page} / ${totalPages}`;

  $("previousPage").disabled = state.page <= 1 || state.busy;

  $("nextPage").disabled = state.page >= totalPages || state.busy;

  renderStats();
  renderIcons();
}

// ==========================================
// BUSY STATE
// ==========================================

function setBusy(value) {
  state.busy = value;

  $("refreshButton").disabled = value;

  document.querySelectorAll("#articleList button").forEach((button) => {
    button.disabled = value;
  });

  if (value) {
    $("previousPage").disabled = true;
    $("nextPage").disabled = true;
  }
}

// ==========================================
// FIRESTORE LOADING
// ==========================================

function timestamp(value) {
  if (value?.toMillis) {
    return value.toMillis();
  }

  return Date.parse(value) || 0;
}

async function loadArticles() {
  if (state.busy) return;

  setBusy(true);
  clearMessage();

  visible("listLoading", true, true);
  visible("articleList", false);
  visible("emptyState", false, true);

  try {
    const snapshot = await getDocsFromServer(collection(db, "articles"));

    state.articles = snapshot.docs
      .map((item) => ({
        ...item.data(),
        id: item.id,
      }))
      .sort((a, b) => timestamp(b.updatedAt || b.date) - timestamp(a.updatedAt || a.date));
  } catch (error) {
    console.error(error);

    showMessage("Unable to load articles. Check your connection and Firestore rules.", true);
  } finally {
    setBusy(false);
    renderArticles();
  }
}

// ==========================================
// PERMANENT ARTICLE SLUG PROTECTION
// VERSION 1.0.0
// ==========================================

function validArticleSlug(value) {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

async function verifyArticleOwnership(transaction, articleId) {
  if (!validArticleSlug(articleId)) {
    throw new Error("Invalid article ID.");
  }

  const reference = doc(db, "articles", articleId);

  const reservation = doc(db, "article_slugs", articleId);

  const snapshot = await transaction.get(reference);
  const reserved = await transaction.get(reservation);

  if (!snapshot.exists()) {
    throw new Error("Article no longer exists.");
  }

  if (snapshot.data().slug !== articleId) {
    throw new Error("Article slug ownership mismatch.");
  }

  if (!reserved.exists() || reserved.data().articleId !== articleId) {
    throw new Error("Permanent URL reservation is missing or invalid.");
  }

  return {
    reference,
    data: snapshot.data(),
  };
}

// ==========================================
// ARCHIVE / RESTORE
// ==========================================

async function changeStatus(article, status) {
  if (state.busy) return;

  if (!["draft", "archived"].includes(status)) {
    showMessage("Invalid article status.", true);
    return;
  }

  const action =
    status === "archived" ? "Archive this article?" : "Restore this article as a draft?";

  if (!window.confirm(action)) return;

  setBusy(true);
  clearMessage();

  try {
    await runTransaction(db, async (transaction) => {
      const { reference, data } = await verifyArticleOwnership(transaction, article.id);

      if (data.status !== article.status) {
        throw new Error("Article status has changed. Refresh the list.");
      }

      if (status === "archived" && !["draft", "published"].includes(data.status)) {
        throw new Error("Article cannot be archived.");
      }

      if (status === "draft" && data.status !== "archived") {
        throw new Error("Only archived articles can be restored.");
      }

      const updates = {
        status,
        updatedAt: serverTimestamp(),
        updatedBy: state.user.uid,
      };

      // Preserve publication history for legacy articles.

      if (
        data.status === "published" ||
        data.hasBeenPublished === true ||
        typeof data.publishedAt?.toDate === "function"
      ) {
        updates.hasBeenPublished = true;
      }

      transaction.update(reference, updates);
    });

    article.status = status;
    article.updatedAt = new Date();

    showMessage(
      status === "archived" ? "Article archived successfully." : "Article restored as a draft.",
    );
  } catch (error) {
    console.error(error);

    showMessage(error.message || "Unable to update the article.", true);
  } finally {
    setBusy(false);
    renderArticles();
  }
}

// ==========================================
// DELETE ARTICLE
// ==========================================

async function removeArticle(article) {
  if (state.busy) return;

  const confirmed = window.confirm(
    `Permanently delete "${article.title}"?\n\n` +
      "This cannot be undone.\n\n" +
      "The article URL will remain permanently reserved.",
  );

  if (!confirmed) return;

  setBusy(true);
  clearMessage();

  try {
    await runTransaction(db, async (transaction) => {
      const { reference, data } = await verifyArticleOwnership(transaction, article.id);

      if (data.status !== article.status) {
        throw new Error("Article status has changed. Refresh the list.");
      }

      // Delete only the article.
      // Never delete its permanent slug reservation.

      transaction.delete(reference);
    });

    state.articles = state.articles.filter((item) => item.id !== article.id);

    showMessage("Article deleted. Its URL remains permanently reserved.");
  } catch (error) {
    console.error(error);

    showMessage(error.message || "Unable to delete the article.", true);
  } finally {
    setBusy(false);
    renderArticles();
  }
}

// ==========================================
// EVENTS
// ==========================================

function initializeEvents() {
  $("searchInput").addEventListener("input", () => {
    state.page = 1;
    renderArticles();
  });

  ["categoryFilter", "statusFilter"].forEach((id) => {
    $(id).addEventListener("change", () => {
      state.page = 1;
      renderArticles();
    });
  });

  $("previousPage").addEventListener("click", () => {
    if (state.busy) return;

    state.page--;
    renderArticles();

    $("articleList").scrollTop = 0;
  });

  $("nextPage").addEventListener("click", () => {
    if (state.busy) return;

    state.page++;
    renderArticles();

    $("articleList").scrollTop = 0;
  });

  $("refreshButton").addEventListener("click", loadArticles);
}

// ==========================================
// INITIALIZATION
// ==========================================

protectPage(async (user, admin) => {
  state.user = user;

  initializeLayout(user, admin);

  initializeEvents();

  await loadArticles();
});
