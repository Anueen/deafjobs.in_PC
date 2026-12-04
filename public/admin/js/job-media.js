import { compressImage, formatBytes } from "./media.js";
import { uploadImage } from "./cloudinary.js";
import { openMediaPicker } from "./media-picker.js";
// ==========================================
// CONFIGURATION
// ==========================================

const MAX_SIZE = 512 * 1024;

const settings = {
  logo: {
    title: "Company logo",
    preset: "logo",
    dimensions: "256 × 256 px",
    target: "30 KB",
    icon: "building-2",
  },

  thumbnail: {
    title: "Job thumbnail",
    preset: "job",
    dimensions: "1200 × 675 px",
    target: "100 KB",
    icon: "image-plus",
  },
};

const images = {
  logo: null,
  thumbnail: null,
};

let processing = false;
let uploading = false;
let changed = false;
let locked = false;
let picking = false;
// ==========================================
// PUBLIC FUNCTIONS
// ==========================================

export function isMediaProcessing() {
  return processing || uploading || picking;
}

export function hasPendingMedia() {
  return changed;
}

export function setMediaLocked(value) {
  locked = Boolean(value);
}

export function markMediaSaved() {
  changed = false;
}

export function getJobMedia() {
  return {
    logo: images.logo?.file || null,
    thumbnail: images.thumbnail?.file || null,
  };
}

// ==========================================
// HELPERS
// ==========================================

function create(tag, classes = "", text = "") {
  const node = document.createElement(tag);
  node.className = classes;
  node.textContent = text;
  return node;
}

function refreshIcons() {
  window.lucide?.createIcons();
}

function createIcon(name, classes) {
  const icon = create("i", classes);
  icon.setAttribute("data-lucide", name);
  return icon;
}

function validCloudinaryUrl(value) {
  try {
    const url = new URL(value);

    return (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/")
    );
  } catch {
    return false;
  }
}

function releasePreview(key) {
  const image = images[key];

  if (image?.previewUrl) {
    URL.revokeObjectURL(image.previewUrl);
  }
}

function clearImage(key) {
  releasePreview(key);
  images[key] = null;
}

function imageUrl(key) {
  return images[key]?.previewUrl || images[key]?.url || "";
}

function unavailable() {
  return processing || uploading || locked || picking;
}
// ==========================================
// LOAD EXISTING FIRESTORE IMAGES
// ==========================================

export function loadJobMedia(job = {}) {
  clearImage("logo");
  clearImage("thumbnail");

  const existing = {
    logo: {
      url: job.logoUrl,
      publicId: job.logoPublicId,
      bytes: job.logoBytes,
    },

    thumbnail: {
      url: job.thumbnailUrl,
      publicId: job.thumbnailPublicId,
      bytes: job.thumbnailBytes,
    },
  };

  for (const key of Object.keys(existing)) {
    const image = existing[key];

    if (validCloudinaryUrl(image.url)) {
      images[key] = {
        url: image.url,
        publicId: image.publicId || "",
        bytes: Number(image.bytes) || 0,
        file: null,
        previewUrl: null,
        saved: true,
      };
    }
  }

  changed = false;
}

// ==========================================
// AUTOMATIC CLOUDINARY UPLOAD
// ==========================================

export async function uploadJobMedia(onProgress) {
  if (processing || uploading || picking) {
    throw new Error("Image processing is already running.");
  }

  uploading = true;

  try {
    for (const key of ["logo", "thumbnail"]) {
      const image = images[key];

      // Skip empty or previously uploaded images.
      if (!image?.file) continue;

      onProgress?.(`Uploading ${settings[key].title.toLowerCase()}...`);

      const result = await uploadImage(image.file, key);

      releasePreview(key);

      images[key] = {
        url: result.url,
        publicId: result.publicId,
        bytes: result.bytes,
        width: result.width,
        height: result.height,
        format: result.format,
        file: null,
        previewUrl: null,
        saved: false,
      };
    }

    return {
      logoUrl: images.logo?.url || "",
      logoPublicId: images.logo?.publicId || "",
      logoBytes: images.logo?.bytes || 0,

      thumbnailUrl: images.thumbnail?.url || "",
      thumbnailPublicId: images.thumbnail?.publicId || "",
      thumbnailBytes: images.thumbnail?.bytes || 0,
    };
  } finally {
    uploading = false;
  }
}

// ==========================================
// IMAGE CARD
// ==========================================

function createImageCard(key, onChange) {
  const config = settings[key];

  const card = create("section", "min-w-0 rounded-xl border border-slate-200 p-3");

  const heading = create("h3", "text-sm font-bold text-slate-900", config.title);

  const description = create(
    "p",
    "mt-1 text-xs text-slate-500",
    `${config.dimensions} · Target ${config.target}`,
  );

  const preview = create(
    "div",
    "mt-3 flex h-36 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 p-2",
  );

  const input = create("input", "sr-only");

  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.id = `job-media-${key}`;
  input.setAttribute("aria-label", config.title);

  const status = create("p", "mt-2 min-h-5 break-words text-xs text-slate-500");

  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const actions = create("div", "mt-3 flex flex-wrap items-center gap-2");

  const choose = create(
    "button",
    "flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50",
    "Choose image",
  );

  choose.type = "button";

  const remove = create(
    "button",
    "rounded-lg border border-red-200 px-3 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50",
    "Remove",
  );

  remove.type = "button";

  const library = create(
    "button",
    "flex flex-1 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50",
  );

  library.type = "button";

  library.append(createIcon("images", "h-4 w-4"), document.createTextNode("Media Library"));

  library.addEventListener("click", async () => {
    if (unavailable()) return;

    picking = true;

    library.disabled = true;
    choose.disabled = true;
    remove.disabled = true;
    input.disabled = true;

    try {
      const selected = await openMediaPicker({
        category: key,
        title: `Select ${config.title.toLowerCase()}`,
      });

      if (!selected || locked) return;

      if (!validCloudinaryUrl(selected.url)) {
        throw new Error("Invalid media image.");
      }

      clearImage(key);

      images[key] = {
        url: selected.url,
        publicId: selected.publicId || "",
        bytes: selected.bytes || 0,
        width: selected.width || 0,
        height: selected.height || 0,
        format: selected.format || "",
        file: null,
        previewUrl: null,
        saved: false,
      };

      changed = true;

      onChange?.();

      renderPreview();

      status.textContent =
        "Selected from Media Library" + (selected.bytes ? ` · ${formatBytes(selected.bytes)}` : "");
    } catch (error) {
      console.error(error);

      status.className = "mt-2 min-h-5 text-xs font-medium text-red-600";

      status.textContent = error.message || "Unable to select image.";
    } finally {
      picking = false;

      library.disabled = locked;
      choose.disabled = locked;
      remove.disabled = locked;
      input.disabled = locked;
    }
  });

  // ========================================
  // PREVIEW
  // ========================================

  function renderPreview() {
    preview.replaceChildren();

    const image = images[key];
    const url = imageUrl(key);

    if (image && url) {
      const img = create("img", "h-full max-w-full rounded-md object-contain");

      img.src = url;
      img.alt = config.title;

      preview.append(img);

      choose.textContent = "Replace image";
      remove.classList.remove("hidden");

      if (image.file) {
        status.className = "mt-2 min-h-5 text-xs font-medium text-blue-600";

        status.textContent =
          `${formatBytes(image.originalSize)} → ` +
          `${formatBytes(image.compressedSize)} · ` +
          "Ready to upload";

        if (!image.targetReached) {
          status.textContent += " · Above target";
        }
      } else {
        status.className = "mt-2 min-h-5 text-xs font-medium text-emerald-600";

        status.textContent =
          "Cloudinary uploaded" + (image.bytes ? ` · ${formatBytes(image.bytes)}` : "");
      }
    } else {
      const placeholder = create("div", "flex flex-col items-center gap-2 text-center");

      placeholder.append(
        createIcon(config.icon, "h-8 w-8 text-slate-400"),

        create(
          "p",
          "text-xs font-medium text-slate-500",
          `No ${config.title.toLowerCase()} selected`,
        ),
      );

      preview.append(placeholder);

      status.className = "mt-2 min-h-5 text-xs text-slate-500";

      status.textContent = "Optional image";

      choose.textContent = "Choose image";

      remove.classList.add("hidden");
    }

    refreshIcons();
  }

  // ========================================
  // COMPRESS IMAGE
  // ========================================

  async function processImage(file) {
    if (!file || unavailable()) return;

    processing = true;

    choose.disabled = true;
    remove.disabled = true;
    input.disabled = true;
    library.disabled = true;
    status.className = "mt-2 min-h-5 text-xs font-medium text-blue-600";

    status.textContent = "Optimizing image...";

    try {
      const result = await compressImage(file, {
        preset: config.preset,
      });

      if (result.file.size > MAX_SIZE) {
        throw new Error("Image exceeds 512 KB after compression. Choose a smaller image.");
      }

      const previewUrl = URL.createObjectURL(result.file);

      clearImage(key);

      images[key] = {
        ...result,
        previewUrl,
        url: "",
        publicId: "",
        saved: false,
      };

      changed = true;

      onChange?.();

      renderPreview();
    } catch (error) {
      console.error(error);

      status.className = "mt-2 min-h-5 text-xs font-medium text-red-600";

      status.textContent = error.message || "Unable to optimize image.";
    } finally {
      processing = false;

      choose.disabled = locked;
      remove.disabled = locked;
      input.disabled = locked;
      library.disabled = locked;
      input.value = "";
    }
  }

  // ========================================
  // EVENTS
  // ========================================

  choose.addEventListener("click", () => {
    if (!unavailable()) {
      input.click();
    }
  });

  input.addEventListener("change", (event) => {
    processImage(event.target.files[0]);
  });

  remove.addEventListener("click", () => {
    if (unavailable()) return;

    clearImage(key);

    changed = true;

    onChange?.();

    renderPreview();
  });

  preview.addEventListener("dragover", (event) => {
    event.preventDefault();

    if (!unavailable()) {
      preview.classList.add("border-blue-500", "bg-blue-50");
    }
  });

  preview.addEventListener("dragleave", () => {
    preview.classList.remove("border-blue-500", "bg-blue-50");
  });

  preview.addEventListener("drop", (event) => {
    event.preventDefault();

    preview.classList.remove("border-blue-500", "bg-blue-50");

    if (!unavailable()) {
      processImage(event.dataTransfer.files[0]);
    }
  });

  actions.append(choose, library, remove);

  card.append(heading, description, preview, input, status, actions);

  renderPreview();

  return card;
}

// ==========================================
// MEDIA & BRANDING STEP
// ==========================================

export function renderJobMedia(container, onChange) {
  container.append(createImageCard("logo", onChange), createImageCard("thumbnail", onChange));

  const note = create(
    "div",
    "flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 sm:col-span-2",
  );

  const content = create("div", "min-w-0");

  content.append(
    create("p", "text-xs font-bold text-emerald-800", "Automatic Cloudinary uploads"),

    create(
      "p",
      "mt-1 text-xs leading-5 text-emerald-700",
      "Upload and automatically compress new images, or reuse existing images from Media Library. New images upload securely when you save or publish.",
    ),
  );

  note.append(createIcon("cloud-upload", "mt-0.5 h-5 w-5 shrink-0 text-emerald-600"), content);

  container.append(note);

  refreshIcons();
}

// ==========================================
// REVIEW PREVIEW
// ==========================================

export function renderJobMediaReview(container) {
  const wrapper = create(
    "div",
    "grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 rounded-xl border border-slate-200 p-3 sm:col-span-2",
  );

  const logoBox = create(
    "div",
    "flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg bg-slate-100",
  );

  const logoUrl = imageUrl("logo");

  if (logoUrl) {
    const logo = create("img", "h-full w-full object-contain p-1");

    logo.src = logoUrl;
    logo.alt = "Company logo";

    logoBox.append(logo);
  } else {
    logoBox.append(createIcon("building-2", "h-7 w-7 text-slate-400"));
  }

  const thumbnailBox = create(
    "div",
    "flex h-24 items-center justify-center overflow-hidden rounded-lg bg-slate-100",
  );

  const thumbnailUrl = imageUrl("thumbnail");

  if (thumbnailUrl) {
    const thumbnail = create("img", "h-full w-full object-contain");

    thumbnail.src = thumbnailUrl;
    thumbnail.alt = "Job thumbnail";

    thumbnailBox.append(thumbnail);
  } else {
    thumbnailBox.append(create("p", "text-xs text-slate-400", "No thumbnail selected"));
  }

  wrapper.append(logoBox, thumbnailBox);

  container.append(wrapper);

  refreshIcons();
}

// ==========================================
// CLEANUP
// ==========================================

window.addEventListener("pagehide", (event) => {
  if (!event.persisted) {
    releasePreview("logo");
    releasePreview("thumbnail");
  }
});
