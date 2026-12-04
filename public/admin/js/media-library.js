import { db } from "../../js/firebase-config.js";

import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import { compressImage, formatBytes } from "./media.js";

import { uploadImage, checkMediaConnection } from "./cloudinary.js";

import {
  collection,
  doc,
  getDocsFromServer,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const PAGE_SIZE = 15;

const categories = {
  logo: {
    label: "Company logo",
    preset: "logo",
    icon: "building-2",
  },

  thumbnail: {
    label: "Job thumbnail",
    preset: "job",
    icon: "briefcase-business",
  },

  blog: {
    label: "Blog cover",
    preset: "blog",
    icon: "newspaper",
  },

  event: {
    label: "Event cover",
    preset: "event",
    icon: "calendar-days",
  },

  banner: {
    label: "Website banner",
    preset: "job",
    icon: "image",
  },
};

const state = {
  images: [],
  page: 1,
  loading: false,
  referencesComplete: false,
};

let currentUser = null;

let originalFile = null;
let optimizedImage = null;
let previewUrl = "";

let processing = false;
let uploading = false;

// Retain successful uploads if Firestore saving fails.

let pendingUpload = null;
let pendingDocumentId = null;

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

function button(label, symbol, callback, classes = "") {
  const node = element(
    "button",
    classes ||
      "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold hover:bg-slate-50",
  );

  node.type = "button";

  node.append(icon(symbol), element("span", "", label));

  node.addEventListener("click", callback);

  return node;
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

function uploadMessage(message, error = false) {
  const node = $("uploadMessage");

  node.className = error ? "text-sm text-red-600" : "text-sm text-slate-500";

  node.textContent = message;
}

// ==========================================
// VALIDATION
// ==========================================

function safeImage(value) {
  if (typeof value !== "string") return "";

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

function positiveNumber(value) {
  const number = Number(value);

  return Number.isFinite(number) && number > 0 ? number : 0;
}

function safeText(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function timestampValue(value) {
  try {
    return value?.toMillis?.() || 0;
  } catch {
    return 0;
  }
}

function categoryLabel(category) {
  return categories[category]?.label || "Image";
}

// ==========================================
// IMAGE CATALOGUE
// ==========================================

function createMediaRecord(snapshot) {
  const data = snapshot.data();

  const url = safeImage(data.url);

  if (!url) return null;

  return {
    id: snapshot.id,

    catalogueIds: [snapshot.id],

    name: safeText(data.name, "Untitled image"),

    category: Object.hasOwn(categories, data.category) ? data.category : "banner",

    url,

    publicId: safeText(data.publicId),

    bytes: positiveNumber(data.bytes),

    width: positiveNumber(data.width),

    height: positiveNumber(data.height),

    format: safeText(data.format),

    createdAt: timestampValue(data.createdAt),

    references: [],
  };
}

function mergeImage(map, image) {
  if (!image?.url) return;

  const existing = map.get(image.url);

  if (!existing) {
    map.set(image.url, image);

    return;
  }

  existing.references.push(...image.references);

  existing.catalogueIds = [...new Set([...existing.catalogueIds, ...image.catalogueIds])];

  if (!existing.bytes) {
    existing.bytes = image.bytes;
  }

  if (!existing.publicId) {
    existing.publicId = image.publicId;
  }

  if (!existing.width) {
    existing.width = image.width;
  }

  if (!existing.height) {
    existing.height = image.height;
  }

  if (!existing.id && image.id) {
    existing.id = image.id;
    existing.name = image.name;
    existing.category = image.category;
  }
}

// ==========================================
// DISCOVER EXISTING CMS IMAGES
// ==========================================

function addReference(map, snapshot, config) {
  const data = snapshot.data();

  const url = safeImage(data[config.urlField]);

  if (!url) return;

  const title = safeText(data.title, "Untitled content");

  const image = {
    id: "",

    catalogueIds: [],

    name: `${title} — ${categoryLabel(config.category)}`,

    category: config.category,

    url,

    publicId: safeText(data[config.publicIdField]),

    bytes: positiveNumber(data[config.bytesField]),

    width: 0,
    height: 0,
    format: "",

    createdAt: timestampValue(data.updatedAt),

    references: [
      {
        title,

        collection: config.collection,

        status: safeText(data.status, "Unknown"),

        href: `${config.editor}?id=${encodeURIComponent(snapshot.id)}`,
      },
    ],
  };

  mergeImage(map, image);
}

const referenceConfigs = {
  jobs: [
    {
      collection: "jobs",
      category: "logo",
      urlField: "logoUrl",
      publicIdField: "logoPublicId",
      bytesField: "logoBytes",
      editor: "job-editor.html",
    },

    {
      collection: "jobs",
      category: "thumbnail",
      urlField: "thumbnailUrl",
      publicIdField: "thumbnailPublicId",
      bytesField: "thumbnailBytes",
      editor: "job-editor.html",
    },
  ],

  articles: [
    {
      collection: "articles",
      category: "blog",
      urlField: "image",
      publicIdField: "imagePublicId",
      bytesField: "imageBytes",
      editor: "article-editor.html",
    },
  ],

  events: [
    {
      collection: "events",
      category: "event",
      urlField: "image",
      publicIdField: "imagePublicId",
      bytesField: "imageBytes",
      editor: "event-editor.html",
    },
  ],
};

// ==========================================
// LOAD MEDIA
// ==========================================

async function loadMedia() {
  if (state.loading) return;

  state.loading = true;
  state.referencesComplete = false;

  $("refreshButton").disabled = true;

  $("pageMessage").classList.add("hidden");

  $("mediaLoading").classList.remove("hidden");

  $("emptyState").classList.add("hidden");

  $("mediaGrid").replaceChildren();

  const collections = ["media", "jobs", "articles", "events"];

  try {
    const results = await Promise.allSettled(
      collections.map((name) => getDocsFromServer(collection(db, name))),
    );

    const map = new Map();

    const failed = [];

    results.forEach((result, index) => {
      const name = collections[index];

      if (result.status === "rejected") {
        failed.push(name);

        console.error(`Unable to load ${name}:`, result.reason);

        return;
      }

      if (name === "media") {
        result.value.docs.forEach((snapshot) => {
          mergeImage(map, createMediaRecord(snapshot));
        });

        return;
      }

      result.value.docs.forEach((snapshot) => {
        referenceConfigs[name].forEach((config) => {
          addReference(map, snapshot, config);
        });
      });
    });

    if (failed.length === collections.length) {
      throw new Error(
        "Unable to load the media library. Check your Firebase rules and internet connection.",
      );
    }

    state.referencesComplete = failed.length === 0;

    state.images = [...map.values()].sort((a, b) => b.createdAt - a.createdAt);

    state.page = 1;

    renderStatistics();
    renderMedia();

    if (failed.length) {
      showMessage(
        `Some collections could not be loaded: ${failed.join(", ")}. Image usage information may be incomplete.`,
        true,
      );
    }
  } catch (error) {
    console.error(error);

    state.images = [];

    renderStatistics();
    renderMedia();

    showMessage(error.message || "Unable to load media.", true);
  } finally {
    state.loading = false;

    $("refreshButton").disabled = false;

    $("mediaLoading").classList.add("hidden");

    renderIcons();
  }
}

// ==========================================
// STATISTICS
// ==========================================

function renderStatistics() {
  $("totalImages").textContent = state.images.length.toLocaleString("en-IN");

  const totalBytes = state.images.reduce((sum, image) => sum + image.bytes, 0);

  $("totalSize").textContent = formatBytes(totalBytes);

  $("usedImages").textContent = state.images.filter((image) => image.references.length > 0).length;
}

async function checkServer() {
  try {
    await checkMediaConnection();

    $("mediaStatus").textContent = "Online";

    $("mediaStatus").className = "text-sm font-extrabold text-emerald-600";
  } catch (error) {
    console.error(error);

    $("mediaStatus").textContent = "Unavailable";

    $("mediaStatus").className = "text-sm font-extrabold text-red-600";
  }
}

// ==========================================
// COPY IMAGE URL
// ==========================================

async function copyUrl(url) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);

      showMessage("Image URL copied.");

      return true;
    }
  } catch (error) {
    console.error(error);
  }

  window.prompt("Copy image URL:", url);

  return false;
}

// ==========================================
// IMAGE CARD
// ==========================================

function createCard(image) {
  const card = element(
    "article",
    "min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:border-blue-300 hover:shadow-sm",
  );

  const preview = element(
    "button",
    "relative flex aspect-video w-full items-center justify-center overflow-hidden bg-slate-100",
  );

  preview.type = "button";

  preview.setAttribute("aria-label", `Preview ${image.name}`);

  preview.append(icon(categories[image.category]?.icon || "image", "h-10 w-10 text-slate-300"));

  const img = element("img", "absolute inset-0 h-full w-full object-contain");

  img.alt = image.name;
  img.loading = "lazy";
  img.decoding = "async";

  img.addEventListener("error", () => img.remove());

  img.src = image.url;

  preview.append(img);

  preview.addEventListener("click", () => {
    showDetails(image);
  });

  const body = element("div", "space-y-2 p-3");

  const title = element("p", "truncate text-xs font-bold sm:text-sm", image.name);

  title.title = image.name;

  const category = element("p", "text-[11px] text-slate-500", categoryLabel(image.category));

  const info = element("div", "flex flex-wrap items-center justify-between gap-1");

  info.append(
    element(
      "span",
      "text-[11px] text-slate-500",
      image.bytes ? formatBytes(image.bytes) : "Size unknown",
    ),

    element(
      "span",
      `rounded-md px-1.5 py-1 text-[10px] font-bold ${
        image.references.length ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
      }`,
      image.references.length
        ? `Used ${image.references.length}×`
        : state.referencesComplete
          ? "No CMS refs"
          : "Usage unknown",
    ),
  );

  const actions = element(
    "div",
    "flex items-center justify-between gap-2 border-t border-slate-100 pt-2",
  );

  const copy = button(
    "Copy URL",
    "copy",
    () => copyUrl(image.url),
    "inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline",
  );

  const details = element("button", "rounded-md p-1.5 text-slate-500 hover:bg-slate-100");

  details.type = "button";

  details.setAttribute("aria-label", `Details for ${image.name}`);

  details.append(icon("ellipsis", "h-5 w-5"));

  details.addEventListener("click", () => {
    showDetails(image);
  });

  actions.append(copy, details);

  body.append(title, category, info, actions);

  card.append(preview, body);

  return card;
}

// ==========================================
// FILTERS & PAGINATION
// ==========================================

function filteredImages() {
  const search = $("searchInput").value.trim().toLowerCase();

  const category = $("categoryFilter").value;

  const usage = $("usageFilter").value;

  return state.images.filter((image) => {
    const text = [
      image.name,
      image.publicId,
      categoryLabel(image.category),
      ...image.references.map((ref) => ref.title),
    ]
      .join(" ")
      .toLowerCase();

    const searchMatches = text.includes(search);

    const categoryMatches = category === "all" || image.category === category;

    const usageMatches =
      usage === "all" ||
      (usage === "used" && image.references.length > 0) ||
      (usage === "unused" && state.referencesComplete && image.references.length === 0);

    return searchMatches && categoryMatches && usageMatches;
  });
}

function renderMedia() {
  const images = filteredImages();

  const pages = Math.max(1, Math.ceil(images.length / PAGE_SIZE));

  state.page = Math.min(Math.max(1, state.page), pages);

  const start = (state.page - 1) * PAGE_SIZE;

  const grid = $("mediaGrid");

  grid.replaceChildren();

  images.slice(start, start + PAGE_SIZE).forEach((image) => {
    grid.append(createCard(image));
  });

  $("emptyState").classList.toggle("hidden", images.length > 0);

  $("resultCount").textContent = images.length
    ? `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, images.length)} of ${images.length} images`
    : "0 images";

  $("pageNumber").textContent = `${state.page} / ${pages}`;

  $("previousPage").disabled = state.page <= 1;

  $("nextPage").disabled = state.page >= pages;

  renderIcons();
}

// ==========================================
// IMAGE DETAILS
// ==========================================

function detailField(label, value) {
  const node = element("div", "min-w-0 rounded-lg bg-slate-50 p-3");

  node.append(
    element("p", "text-xs text-slate-500", label),

    element("p", "mt-1 break-all text-sm font-semibold", value),
  );

  return node;
}

function showDetails(image) {
  const content = $("detailsContent");

  content.replaceChildren();

  const preview = element(
    "img",
    "max-h-64 w-full rounded-xl border border-slate-200 bg-slate-50 object-contain",
  );

  preview.alt = image.name;
  preview.src = image.url;

  const title = element("h3", "break-words text-lg font-extrabold", image.name);

  const metadata = element("div", "grid grid-cols-2 gap-2");

  metadata.append(
    detailField("Category", categoryLabel(image.category)),

    detailField("File size", image.bytes ? formatBytes(image.bytes) : "Unknown"),

    detailField(
      "Dimensions",
      image.width && image.height ? `${image.width} × ${image.height}` : "Unknown",
    ),

    detailField("Format", image.format.toUpperCase() || "Unknown"),
  );

  const urlLabel = element("label", "block text-xs font-bold text-slate-500", "Image URL");

  urlLabel.htmlFor = "detailImageUrl";

  const urlInput = element(
    "input",
    "mt-2 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs",
  );

  urlInput.id = "detailImageUrl";
  urlInput.value = image.url;
  urlInput.readOnly = true;

  urlInput.addEventListener("click", () => {
    urlInput.select();
  });

  const urlSection = element("div");

  urlSection.append(urlLabel, urlInput);

  const actions = element("div", "flex flex-wrap gap-2");

  const copyButton = button("Copy URL", "copy", async () => {
    const copied = await copyUrl(image.url);

    if (copied) {
      copyButton.querySelector("span").textContent = "Copied!";
    }
  });

  const open = element(
    "a",
    "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold hover:bg-slate-50",
    "Open original",
  );

  open.href = image.url;
  open.target = "_blank";
  open.rel = "noopener noreferrer";

  open.prepend(icon("external-link"));

  actions.append(copyButton, open);

  const usage = element("section", "space-y-2 border-t border-slate-200 pt-4");

  usage.append(
    element("h3", "text-sm font-extrabold", `CMS references (${image.references.length})`),
  );

  image.references.forEach((reference) => {
    const link = element(
      "a",
      "flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-xs font-semibold hover:bg-blue-50",
    );

    link.href = reference.href;

    link.append(
      element("span", "min-w-0 break-words", reference.title),

      element("span", "shrink-0 text-slate-500", reference.status),
    );

    usage.append(link);
  });

  if (!image.references.length) {
    usage.append(
      element(
        "p",
        "text-xs leading-relaxed text-slate-500",
        state.referencesComplete
          ? "No references found in Jobs, Articles or Events. This does not prove the image is unused elsewhere."
          : "Image usage could not be fully checked.",
      ),
    );
  }

  content.append(preview, title, metadata, urlSection, actions, usage);

  // Only remove catalogue entries.
  // Never physically delete Cloudinary images.

  if (image.catalogueIds.length && !image.references.length && state.referencesComplete) {
    const remove = button(
      "Remove from library",
      "trash-2",
      () => removeFromLibrary(image, remove),
      "inline-flex items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50",
    );

    content.append(remove);

    content.append(
      element(
        "p",
        "text-xs leading-relaxed text-slate-500",
        "Removing a catalogue entry does not delete the original Cloudinary file.",
      ),
    );
  }

  $("detailsDialog").showModal();

  renderIcons();
}

// ==========================================
// REMOVE CATALOGUE ENTRY
// ==========================================

async function removeFromLibrary(image, trigger) {
  if (!state.referencesComplete || image.references.length || !image.catalogueIds.length) {
    return;
  }

  if (
    !confirm(
      "Remove this image from the media catalogue? The Cloudinary file will remain available.",
    )
  ) {
    return;
  }

  trigger.disabled = true;

  try {
    for (const id of image.catalogueIds) {
      await deleteDoc(doc(db, "media", id));
    }

    $("detailsDialog").close();

    await loadMedia();

    showMessage("Image removed from the catalogue. Original file retained.");
  } catch (error) {
    console.error(error);

    $("detailsDialog").close();

    await loadMedia();

    showMessage("Unable to remove all catalogue entries.", true);
  } finally {
    trigger.disabled = false;
  }
}

// ==========================================
// UPLOAD DIALOG
// ==========================================

function releasePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);

    previewUrl = "";
  }
}

function resetUpload() {
  releasePreview();

  originalFile = null;
  optimizedImage = null;

  pendingUpload = null;
  pendingDocumentId = null;

  $("uploadForm").reset();

  $("previewImage").removeAttribute("src");

  $("uploadPreview").classList.add("hidden");

  uploadMessage("Images are automatically compressed before uploading.");

  updateUploadControls();
}

function updateUploadControls() {
  const locked = processing || uploading;

  $("imageName").disabled = locked;

  $("imageCategory").disabled = locked || Boolean(pendingUpload);

  $("imageFile").disabled = locked || Boolean(pendingUpload);

  $("closeUpload").disabled = locked;

  $("uploadButton").disabled = locked || (!optimizedImage && !pendingUpload);

  $("uploadButtonText").textContent = uploading
    ? "Saving image..."
    : processing
      ? "Optimizing image..."
      : pendingUpload
        ? "Retry saving to library"
        : "Upload to library";
}

function openUpload() {
  if (processing || uploading) return;

  resetUpload();

  $("uploadDialog").showModal();

  renderIcons();
}

function closeUpload() {
  if (processing || uploading) return;

  if (
    pendingUpload &&
    !confirm(
      "The image is already uploaded to Cloudinary but is not saved in the catalogue. Close anyway?",
    )
  ) {
    return;
  }

  $("uploadDialog").close();

  resetUpload();
}

// ==========================================
// AUTOMATIC COMPRESSION
// ==========================================

async function prepareImage(file) {
  if (!file || processing || uploading || pendingUpload) {
    return;
  }

  originalFile = file;

  optimizedImage = null;

  releasePreview();

  $("uploadPreview").classList.add("hidden");

  processing = true;

  updateUploadControls();

  uploadMessage("Optimizing image...");

  try {
    const category = $("imageCategory").value;

    const preset = categories[category]?.preset;

    if (!preset) {
      throw new Error("Invalid image category.");
    }

    const result = await compressImage(file, {
      preset,
    });

    if (result.file.size > 512 * 1024) {
      throw new Error("The optimized image exceeds 512 KB. Please choose a smaller image.");
    }

    optimizedImage = result;

    previewUrl = URL.createObjectURL(result.file);

    $("previewImage").src = previewUrl;

    $("originalSize").textContent = formatBytes(result.originalSize);

    $("optimizedSize").textContent = formatBytes(result.compressedSize);

    $("sizeReduction").textContent = `${result.reduction.toFixed(1)}%`;

    $("uploadPreview").classList.remove("hidden");

    if (!$("imageName").value.trim()) {
      $("imageName").value = file.name
        .replace(/\.[^.]+$/, "")
        .replace(/[-_]+/g, " ")
        .slice(0, 150);
    }

    uploadMessage(
      result.targetReached
        ? "Image optimized and ready to upload."
        : "Image optimized. Compression target was not reached, but the image is within the upload limit.",
    );
  } catch (error) {
    console.error(error);

    uploadMessage(error.message || "Unable to optimize image.", true);
  } finally {
    processing = false;

    updateUploadControls();
  }
}

// ==========================================
// SECURE CLOUDINARY UPLOAD
// ==========================================

async function saveImage(event) {
  event.preventDefault();

  if (uploading || processing || (!optimizedImage && !pendingUpload)) {
    return;
  }

  const name = $("imageName").value.trim();

  const category = $("imageCategory").value;

  if (!name || !Object.hasOwn(categories, category)) {
    uploadMessage("Enter an image name and valid category.", true);

    return;
  }

  uploading = true;

  updateUploadControls();

  try {
    // Upload only once, even when retrying
    // after a Firestore save failure.

    if (!pendingUpload) {
      uploadMessage("Uploading securely to Cloudinary...");

      pendingUpload = await uploadImage(optimizedImage.file, category);
    }

    if (!pendingDocumentId) {
      pendingDocumentId = doc(collection(db, "media")).id;
    }

    uploadMessage("Saving image to Firestore catalogue...");

    const image = pendingUpload;

    const url = safeImage(image.url);

    if (!url) {
      throw new Error("Invalid uploaded image URL.");
    }

    await setDoc(doc(db, "media", pendingDocumentId), {
      name,

      category,

      url,

      publicId: image.publicId,

      bytes: positiveNumber(image.bytes),

      width: positiveNumber(image.width),

      height: positiveNumber(image.height),

      format: safeText(image.format),

      originalBytes: optimizedImage?.originalSize || 0,

      source: "media-library",

      createdBy: currentUser.uid,

      createdAt: serverTimestamp(),

      updatedAt: serverTimestamp(),
    });

    pendingUpload = null;

    $("uploadDialog").close();

    resetUpload();

    await loadMedia();

    showMessage("Image uploaded and saved successfully.");
  } catch (error) {
    console.error("Media upload failed:", error);

    uploadMessage(
      pendingUpload
        ? "Image uploaded, but catalogue saving failed. Retry saving without uploading again."
        : error.message || "Image upload failed.",
      true,
    );
  } finally {
    uploading = false;

    updateUploadControls();
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function bindEvents() {
  $("openUpload").addEventListener("click", openUpload);

  $("closeUpload").addEventListener("click", closeUpload);

  $("closeDetails").addEventListener("click", () => $("detailsDialog").close());

  $("uploadDialog").addEventListener("cancel", (event) => {
    event.preventDefault();

    closeUpload();
  });

  $("uploadForm").addEventListener("submit", saveImage);

  $("imageFile").addEventListener("change", (event) => {
    prepareImage(event.target.files?.[0]);

    event.target.value = "";
  });

  $("imageCategory").addEventListener("change", () => {
    if (originalFile) {
      prepareImage(originalFile);
    }
  });

  const dropZone = $("dropZone");

  dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();

    if (!processing && !uploading && !pendingUpload) {
      dropZone.classList.add("border-blue-500");
    }
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("border-blue-500");
  });

  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();

    dropZone.classList.remove("border-blue-500");

    prepareImage(event.dataTransfer.files?.[0]);
  });

  ["searchInput", "categoryFilter", "usageFilter"].forEach((id) => {
    $(id).addEventListener(id === "searchInput" ? "input" : "change", () => {
      state.page = 1;

      renderMedia();
    });
  });

  $("previousPage").addEventListener("click", () => {
    state.page--;

    renderMedia();
  });

  $("nextPage").addEventListener("click", () => {
    state.page++;

    renderMedia();
  });

  $("refreshButton").addEventListener("click", () => {
    loadMedia();
    checkServer();
  });

  window.addEventListener("beforeunload", (event) => {
    if (processing || uploading || pendingUpload) {
      event.preventDefault();

      event.returnValue = "";
    }
  });

  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      releasePreview();
    }
  });
}

// ==========================================
// INITIALIZATION
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;

  initializeLayout(user, admin);

  bindEvents();

  await Promise.allSettled([loadMedia(), checkServer()]);

  renderIcons();
});
