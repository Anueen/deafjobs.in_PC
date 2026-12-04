import { db } from "../../js/firebase-config.js";

import { renderIcons } from "./layout.js";

import { formatBytes } from "./media.js";

import {
  collection,
  getDocsFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const categories = {
  logo: "Company logos",
  thumbnail: "Job thumbnails",
  blog: "Blog covers",
  event: "Event covers",
  banner: "Website banners",
};

const PAGE_SIZE = 18;

let activePicker = false;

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

function button(label, classes, symbol) {
  const node = element("button", classes);

  node.type = "button";

  if (symbol) {
    node.append(icon(symbol));
  }

  node.append(element("span", "", label));

  return node;
}

// ==========================================
// URL VALIDATION
// ==========================================

function safeImage(value) {
  if (typeof value !== "string") {
    return "";
  }

  try {
    const url = new URL(value);

    if (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/") &&
      !url.username &&
      !url.password
    ) {
      return url.href;
    }
  } catch {
    return "";
  }

  return "";
}

function safeText(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function safeNumber(value) {
  const number = Number(value);

  return Number.isFinite(number) && number > 0 ? number : 0;
}

// ==========================================
// NORMALIZE MEDIA
// ==========================================

function normalizeImage(data) {
  const url = safeImage(data.url);

  if (!url) return null;

  if (!Object.hasOwn(categories, data.category)) {
    return null;
  }

  return {
    name: safeText(data.name, "Untitled image"),

    category: data.category,

    url,

    publicId: safeText(data.publicId),

    bytes: safeNumber(data.bytes),

    width: safeNumber(data.width),

    height: safeNumber(data.height),

    format: safeText(data.format),
  };
}

// ==========================================
// LOAD MEDIA SOURCES
// ==========================================

async function loadImages() {
  const sources = ["media", "jobs", "articles", "events"];

  const results = await Promise.allSettled(
    sources.map((name) => getDocsFromServer(collection(db, name))),
  );

  const images = new Map();

  const failed = [];

  function add(data) {
    const image = normalizeImage(data);

    if (!image) return;

    const key = `${image.category}:${image.url}`;

    const existing = images.get(key);

    if (!existing) {
      images.set(key, image);

      return;
    }

    existing.bytes ||= image.bytes;
    existing.width ||= image.width;
    existing.height ||= image.height;
    existing.publicId ||= image.publicId;
    existing.format ||= image.format;
  }

  results.forEach((result, index) => {
    const source = sources[index];

    if (result.status === "rejected") {
      failed.push(source);

      console.error(`Unable to load ${source}:`, result.reason);

      return;
    }

    result.value.docs.forEach((snapshot) => {
      const data = snapshot.data();

      const title = safeText(data.title, "Untitled content");

      if (source === "media") {
        add(data);
      }

      if (source === "jobs") {
        add({
          name: `${title} — Logo`,
          category: "logo",
          url: data.logoUrl,
          publicId: data.logoPublicId,
          bytes: data.logoBytes,
        });

        add({
          name: `${title} — Thumbnail`,
          category: "thumbnail",
          url: data.thumbnailUrl,
          publicId: data.thumbnailPublicId,
          bytes: data.thumbnailBytes,
        });
      }

      if (source === "articles") {
        add({
          name: title,
          category: "blog",
          url: data.image,
          publicId: data.imagePublicId,
          bytes: data.imageBytes,
        });
      }

      if (source === "events") {
        add({
          name: title,
          category: "event",
          url: data.image,
          publicId: data.imagePublicId,
          bytes: data.imageBytes,
        });
      }
    });
  });

  if (failed.length === sources.length) {
    throw new Error("Unable to load Media Library.");
  }

  return {
    images: [...images.values()].sort((a, b) => a.name.localeCompare(b.name)),

    failed,
  };
}

// ==========================================
// UNIVERSAL MEDIA PICKER
// ==========================================

export async function openMediaPicker(options = {}) {
  if (activePicker) {
    return null;
  }

  const category = options.category || "all";

  if (category !== "all" && !Object.hasOwn(categories, category)) {
    throw new Error("Invalid media category.");
  }

  activePicker = true;

  return new Promise((resolve) => {
    let images = [];
    let selected = null;
    let visibleCount = PAGE_SIZE;
    let loading = true;
    let finished = false;

    const dialog = element(
      "dialog",
      "fixed inset-0 m-auto h-[85dvh] max-h-[760px] w-[calc(100%-24px)] max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/60",
    );

    dialog.setAttribute("aria-labelledby", "mediaPickerTitle");

    const wrapper = element("div", "flex h-full min-h-0 flex-col");

    // ======================================
    // HEADER
    // ======================================

    const header = element(
      "div",
      "flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 p-4",
    );

    const heading = element("div");

    const title = element("h2", "text-lg font-extrabold", options.title || "Select image");

    title.id = "mediaPickerTitle";

    heading.append(
      title,

      element(
        "p",
        "mt-1 text-xs text-slate-500",
        "Choose an existing image from your Media Library.",
      ),
    );

    const closeButton = button(
      "Close",
      "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold hover:bg-slate-50",
      "x",
    );

    header.append(heading, closeButton);

    // ======================================
    // TOOLBAR
    // ======================================

    const toolbar = element(
      "div",
      "flex shrink-0 flex-wrap gap-2 border-b border-slate-200 p-3 sm:p-4",
    );

    const search = element(
      "input",
      "h-11 min-w-32 flex-1 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500",
    );

    search.type = "search";

    search.placeholder = "Search images...";

    search.setAttribute("aria-label", "Search media images");

    const filter = element(
      "select",
      "h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm",
    );

    filter.setAttribute("aria-label", "Image category");

    const allOption = element("option", "", "All categories");

    allOption.value = "all";

    filter.append(allOption);

    Object.entries(categories).forEach(([value, label]) => {
      const option = element("option", "", label);

      option.value = value;

      filter.append(option);
    });

    filter.value = category;

    // Restrict the picker to the requested
    // category when used inside an editor.

    filter.disabled = category !== "all";

    const refreshButton = button(
      "Refresh",
      "inline-flex h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-bold hover:bg-slate-50",
      "refresh-cw",
    );

    toolbar.append(search, filter, refreshButton);

    // ======================================
    // CONTENT
    // ======================================

    const content = element("div", "min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4");

    const message = element("p", "mb-3 text-sm text-slate-500", "Loading images...");

    message.setAttribute("role", "status");

    message.setAttribute("aria-live", "polite");

    const grid = element("div", "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4");

    const moreButton = button(
      "Load more images",
      "mx-auto mt-4 hidden rounded-lg border border-slate-200 px-4 py-3 text-sm font-bold text-blue-700",
      "chevron-down",
    );

    content.append(message, grid, moreButton);

    // ======================================
    // FOOTER
    // ======================================

    const footer = element(
      "div",
      "flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4",
    );

    const selectionText = element(
      "p",
      "min-w-0 flex-1 truncate text-xs text-slate-500",
      "No image selected",
    );

    selectionText.setAttribute("aria-live", "polite");

    const actions = element("div", "flex flex-wrap gap-2");

    const cancelButton = button(
      "Cancel",
      "rounded-lg border border-slate-200 px-4 py-3 text-sm font-bold hover:bg-slate-50",
    );

    const useButton = button(
      "Use selected image",
      "inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-40",
      "check",
    );

    useButton.disabled = true;

    actions.append(cancelButton, useButton);

    footer.append(selectionText, actions);

    wrapper.append(header, toolbar, content, footer);

    dialog.append(wrapper);

    document.body.append(dialog);

    // ======================================
    // CLOSE & CLEANUP
    // ======================================

    function finish(result = null) {
      if (finished) return;

      finished = true;

      activePicker = false;

      if (dialog.open) {
        dialog.close();
      }

      dialog.remove();

      resolve(result);
    }

    closeButton.addEventListener("click", () => finish());

    cancelButton.addEventListener("click", () => finish());

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();

      finish();
    });

    dialog.addEventListener("close", () => finish());

    useButton.addEventListener("click", () => {
      if (selected && !loading) {
        finish({ ...selected });
      }
    });

    // ======================================
    // SELECT IMAGE
    // ======================================

    function updateSelection() {
      selectionText.textContent = selected ? selected.name : "No image selected";

      useButton.disabled = !selected || loading;

      grid.querySelectorAll("[data-image-url]").forEach((card) => {
        const active =
          selected?.url === card.dataset.imageUrl && selected?.category === card.dataset.category;

        card.setAttribute("aria-pressed", String(active));

        card.classList.toggle("border-blue-600", active);

        card.classList.toggle("ring-2", active);

        card.classList.toggle("ring-blue-100", active);

        card.classList.toggle("border-slate-200", !active);
      });
    }

    // ======================================
    // IMAGE CARD
    // ======================================

    function createCard(image) {
      const card = element(
        "button",
        "min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-blue-400",
      );

      card.type = "button";

      card.dataset.imageUrl = image.url;

      card.dataset.category = image.category;

      card.setAttribute("aria-pressed", "false");

      const preview = element(
        "div",
        "relative flex aspect-video items-center justify-center overflow-hidden bg-slate-100",
      );

      preview.append(icon("image", "h-9 w-9 text-slate-300"));

      const img = element("img", "absolute inset-0 h-full w-full object-contain");

      img.src = image.url;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";

      img.addEventListener("error", () => img.remove());

      preview.append(img);

      const body = element("div", "space-y-1 p-3");

      const name = element("p", "truncate text-xs font-bold sm:text-sm", image.name);

      name.title = image.name;

      body.append(
        name,

        element("p", "text-[11px] text-slate-500", categories[image.category]),

        element(
          "p",
          "text-[11px] text-slate-500",
          image.bytes ? formatBytes(image.bytes) : "Size unknown",
        ),
      );

      card.append(preview, body);

      card.addEventListener("click", () => {
        selected = image;

        updateSelection();
      });

      return card;
    }

    // ======================================
    // FILTER & RENDER
    // ======================================

    let failedSources = [];

    function render() {
      if (finished || loading) return;

      const term = search.value.trim().toLowerCase();

      const selectedCategory = filter.value;

      const filtered = images.filter((image) => {
        const categoryMatches = selectedCategory === "all" || image.category === selectedCategory;

        const text = [image.name, image.publicId, categories[image.category]]
          .join(" ")
          .toLowerCase();

        return categoryMatches && text.includes(term);
      });

      if (
        selected &&
        !filtered.some(
          (image) => image.url === selected.url && image.category === selected.category,
        )
      ) {
        selected = null;
      }

      grid.replaceChildren();

      filtered.slice(0, visibleCount).forEach((image) => {
        grid.append(createCard(image));
      });

      message.textContent = filtered.length
        ? `${filtered.length} image${filtered.length === 1 ? "" : "s"} found`
        : "No matching images. Upload an image in Media Library first.";

      if (failedSources.length) {
        message.textContent += ` Some sources could not be loaded: ${failedSources.join(", ")}.`;
      }

      moreButton.classList.toggle("hidden", filtered.length <= visibleCount);

      updateSelection();

      renderIcons();
    }

    // ======================================
    // LOAD FIRESTORE
    // ======================================

    async function refresh() {
      if (finished) return;

      loading = true;

      selected = null;

      refreshButton.disabled = true;

      grid.replaceChildren();

      moreButton.classList.add("hidden");

      message.textContent = "Loading Media Library...";

      updateSelection();

      try {
        const result = await loadImages();

        if (finished) return;

        images = result.images;

        failedSources = result.failed;

        visibleCount = PAGE_SIZE;

        loading = false;

        render();
      } catch (error) {
        if (finished) return;

        console.error(error);

        images = [];

        loading = false;

        message.textContent = "Unable to load images. Check your connection and try Refresh.";
      } finally {
        if (!finished) {
          refreshButton.disabled = false;

          updateSelection();
        }
      }
    }

    // ======================================
    // EVENTS
    // ======================================

    search.addEventListener("input", () => {
      visibleCount = PAGE_SIZE;

      render();
    });

    filter.addEventListener("change", () => {
      visibleCount = PAGE_SIZE;

      render();
    });

    moreButton.addEventListener("click", () => {
      visibleCount += PAGE_SIZE;

      render();
    });

    refreshButton.addEventListener("click", refresh);

    try {
      dialog.showModal();

      renderIcons();

      refresh();
    } catch (error) {
      console.error(error);

      finish();
    }
  });
}
