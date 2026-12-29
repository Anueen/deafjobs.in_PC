import { protectPage } from "../../../admin/js/guard.js";

import { initializeLayout, renderIcons } from "../../../admin/js/layout.js";

// ==========================================
// DEAFJOBS SEO & INDEXING v1.0
// ==========================================

const $ = (id) => document.getElementById(id);

const SITE_URL = "https://deafjobs.in";

const WORKER_URL = "https://deafjobs-sitemap.deafinjobs.workers.dev";

// ==========================================
// SITEMAP CONFIGURATION
// ==========================================

const sitemaps = [
  {
    name: "Public pages",
    description: "Public website page URLs",
    url: `${SITE_URL}/sitemap-pages.xml`,
    icon: "globe",
    counterId: "publicPageCount",
  },
  {
    name: "Jobs",
    description: "Automatic jobs sitemap",
    url: `${WORKER_URL}/sitemap-jobs.xml`,
    icon: "briefcase-business",
    counterId: "seoJobCount",
  },
  {
    name: "Articles",
    description: "Automatic blog sitemap",
    url: `${WORKER_URL}/sitemap-blog.xml`,
    icon: "newspaper",
    counterId: "seoArticleCount",
  },
  {
    name: "Events",
    description: "Automatic events sitemap",
    url: `${WORKER_URL}/sitemap-events.xml`,
    icon: "calendar-days",
    counterId: "seoEventCount",
  },
];

// ==========================================
// HELPERS
// ==========================================

function element(tag, classes = "", text) {
  const node = document.createElement(tag);

  if (classes) {
    node.className = classes;
  }

  if (text !== undefined) {
    node.textContent = String(text);
  }

  return node;
}

function icon(name, classes = "h-5 w-5") {
  const node = element("i", classes);

  node.setAttribute("data-lucide", name);
  node.setAttribute("aria-hidden", "true");

  return node;
}

// ==========================================
// SITEMAP ROW
// ==========================================

function createSitemapRow(sitemap, index) {
  const row = element("div", "flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5");

  const iconBox = element(
    "div",
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600",
  );

  iconBox.append(icon(sitemap.icon));

  const details = element("div", "min-w-0 flex-1");

  details.append(
    element("p", "text-sm font-bold text-slate-900", sitemap.name),

    element("p", "mt-1 text-xs text-slate-500", sitemap.description),
  );

  const status = element(
    "span",
    "rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600",
    "Not checked",
  );

  status.id = `sitemapStatus-${index}`;

  const count = element("span", "text-xs font-semibold text-slate-500", "— URLs");

  count.id = `sitemapCount-${index}`;

  const information = element("div", "flex shrink-0 flex-col items-end gap-1");

  information.append(status, count);

  const link = element(
    "a",
    "rounded-lg border border-slate-200 p-2 text-slate-500 transition hover:bg-blue-50 hover:text-blue-600",
  );

  link.href = sitemap.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";

  link.setAttribute("aria-label", `Open ${sitemap.name} sitemap`);

  link.append(icon("external-link", "h-4 w-4"));

  row.append(iconBox, details, information, link);

  return row;
}

// ==========================================
// RENDER SITEMAPS
// ==========================================

function renderSitemaps() {
  const container = $("sitemapList");

  const fragment = document.createDocumentFragment();

  sitemaps.forEach((sitemap, index) => {
    fragment.append(createSitemapRow(sitemap, index));
  });

  container.replaceChildren(fragment);

  renderIcons();
}
// ==========================================
// LIVE SITEMAP MONITORING
// ==========================================

const SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";

const REQUEST_TIMEOUT = 15000;

let isRefreshing = false;

function setSitemapStatus(index, label, state = "neutral") {
  const status = $(`sitemapStatus-${index}`);

  const colors = {
    neutral: "bg-slate-100 text-slate-600",
    loading: "bg-blue-50 text-blue-700",
    success: "bg-emerald-50 text-emerald-700",
    warning: "bg-amber-50 text-amber-700",
    error: "bg-red-50 text-red-700",
  };

  status.className =
    "rounded-full px-2.5 py-1 text-[11px] font-semibold " + (colors[state] || colors.neutral);

  status.textContent = label;
}

function setSitemapCount(sitemap, index, count) {
  const value = Number.isInteger(count) ? count.toLocaleString("en-IN") : "—";

  $(sitemap.counterId).textContent = value;

  $(`sitemapCount-${index}`).textContent = `${value} URLs`;
}

// ==========================================
// FETCH AND VALIDATE XML
// ==========================================

async function checkSitemap(sitemap, index) {
  setSitemapStatus(index, "Checking...", "loading");

  setSitemapCount(sitemap, index, null);

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT);

  try {
    const response = await fetch(sitemap.url, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      setSitemapStatus(index, `HTTP ${response.status}`, "error");

      return false;
    }

    const xml = await response.text();

    const document = new DOMParser().parseFromString(xml, "application/xml");

    const root = document.documentElement;

    if (
      document.getElementsByTagName("parsererror").length ||
      root.localName !== "urlset" ||
      root.namespaceURI !== SITEMAP_NAMESPACE
    ) {
      setSitemapStatus(index, "Invalid XML", "error");

      return false;
    }

    const urls = new Set();

    const entries = Array.from(root.children).filter(
      (node) => node.localName === "url" && node.namespaceURI === SITEMAP_NAMESPACE,
    );

    for (const entry of entries) {
      const location = Array.from(entry.children).find(
        (node) => node.localName === "loc" && node.namespaceURI === SITEMAP_NAMESPACE,
      );

      try {
        const url = new URL(location?.textContent.trim() || "");

        if (url.origin !== SITE_URL || url.username || url.password || url.hash) {
          throw new Error("Invalid sitemap URL");
        }

        urls.add(url.href);
      } catch {
        setSitemapStatus(index, "Invalid URL", "error");

        return false;
      }
    }

    setSitemapCount(sitemap, index, urls.size);

    setSitemapStatus(index, urls.size === 0 ? "Valid · Empty" : "XML available", "success");

    return true;
  } catch (error) {
    console.warn("Sitemap check:", sitemap.name, error);

    setSitemapStatus(
      index,
      error.name === "AbortError" ? "Timed out" : "Check unavailable",
      "warning",
    );

    return false;
  } finally {
    clearTimeout(timeout);
  }
}

// ==========================================
// REFRESH ALL SITEMAPS
// ==========================================
async function checkSitemapIndex() {
  const status = $("sitemapIndexStatus");

  if (!status) return;

  status.textContent = "Checking sitemap index...";

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT);

  try {
    const response = await fetch(`${SITE_URL}/sitemap.xml`, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const xml = await response.text();

    const parsed = new DOMParser().parseFromString(xml, "application/xml");

    const root = parsed.documentElement;

    if (
      parsed.getElementsByTagName("parsererror").length ||
      root.localName !== "sitemapindex" ||
      root.namespaceURI !== SITEMAP_NAMESPACE
    ) {
      throw new Error("Invalid sitemap index");
    }

    const entries = Array.from(root.children).filter(
      (node) => node.localName === "sitemap" && node.namespaceURI === SITEMAP_NAMESPACE,
    );

    const urls = new Set();

    for (const entry of entries) {
      const loc = Array.from(entry.children).find(
        (node) => node.localName === "loc" && node.namespaceURI === SITEMAP_NAMESPACE,
      );

      const url = new URL(loc?.textContent.trim() || "");

      if (url.origin !== SITE_URL || url.username || url.password || url.hash) {
        throw new Error("Invalid sitemap reference");
      }

      urls.add(url.href);
    }

    if (!urls.size) {
      throw new Error("Sitemap index is empty");
    }

    const expected = ["sitemap-pages.xml", "sitemap-jobs.xml", "sitemap-blog.xml"];

    const missing = expected.filter((file) => !urls.has(`${SITE_URL}/${file}`));

    const hasEvents = urls.has(`${SITE_URL}/sitemap-events.xml`);

    status.className =
      missing.length || !hasEvents
        ? "mt-1 text-xs font-medium text-amber-700"
        : "mt-1 text-xs font-medium text-emerald-700";

    status.textContent = missing.length
      ? `${urls.size} references · Missing: ${missing.join(", ")}`
      : `${urls.size} references · ${
          hasEvents ? "All expected sitemaps listed" : "Events not listed"
        }`;
  } catch (error) {
    status.className = "mt-1 text-xs font-medium text-red-700";

    status.textContent =
      error.name === "AbortError" ? "Index check timed out" : "Unable to verify sitemap index";
  } finally {
    clearTimeout(timeout);
  }
}
async function refreshSitemaps() {
  if (isRefreshing) {
    return;
  }

  isRefreshing = true;

  const button = $("refreshSeo");

  const errorBox = $("seoError");

  button.disabled = true;

  errorBox.classList.add("hidden");

  $("seoLastChecked").textContent = "Checking production sitemaps...";

  try {
    const [results] = await Promise.all([
      Promise.allSettled(sitemaps.map((sitemap, index) => checkSitemap(sitemap, index))),
      checkSitemapIndex(),
    ]);
    const successful = results.filter(
      (result) => result.status === "fulfilled" && result.value === true,
    ).length;

    const checkedAt = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date());

    $("seoLastChecked").textContent =
      `${successful}/${sitemaps.length} sitemaps verified · ${checkedAt} IST`;

    if (successful !== sitemaps.length) {
      errorBox.textContent =
        "Some sitemaps could not be verified. Browser security, network access or server errors may prevent monitoring. Use the external links to inspect them directly.";

      errorBox.classList.remove("hidden");
    }
  } finally {
    isRefreshing = false;

    button.disabled = false;

    renderIcons();
  }
}

// ==========================================
// INITIALIZE SECURE SEO WORKSPACE
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  renderSitemaps();

  $("refreshSeo").addEventListener("click", refreshSitemaps);

  await refreshSitemaps();
});
