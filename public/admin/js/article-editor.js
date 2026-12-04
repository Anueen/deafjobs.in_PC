import { db } from "../../js/firebase-config.js";
import { openMediaPicker } from "./media-picker.js";
import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import { compressImage, formatBytes } from "./media.js";

import { uploadImage } from "./cloudinary.js";

import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const categories = [
  "Career Guidance",
  "Resume & Interview",
  "Government & UDID",
  "Skills & Training",
  "Inclusive Hiring",
  "Deaf Community",
];

const steps = [
  {
    title: "Basic information",
    icon: "file-text",
    description: "Enter the article title, URL and summary.",
  },
  {
    title: "Category & author",
    icon: "tags",
    description: "Organize your article and add author details.",
  },
  {
    title: "Cover image",
    icon: "image-plus",
    description: "Upload and automatically optimize your cover image.",
  },
  {
    title: "Article content",
    icon: "notebook-pen",
    description: "Build your article using content blocks.",
  },
  {
    title: "SEO settings",
    icon: "search",
    description: "Customize search engine information.",
  },
  {
    title: "Article preview",
    icon: "eye",
    description: "Review your article before publishing.",
  },
  {
    title: "Review & publish",
    icon: "circle-check",
    description: "Complete your final publishing checks.",
  },
];

const initialData = {
  title: "",
  slug: "",
  description: "",
  category: "Career Guidance",
  author: "DeafJobs Team",
  tags: "",
  featured: false,
  image: "",
  imagePublicId: "",
  imageBytes: 0,
  content: [],
  seoTitle: "",
  seoDescription: "",
};

let data = structuredClone(initialData);

let articleId = new URLSearchParams(location.search).get("id");

let currentStep = 0;
let currentUser = null;
let originalStatus = "draft";
let originalDate = "";
let busy = false;
let processing = false;
let dirty = false;
let ready = false;

let pendingImage = null;
let previewUrl = "";

const completedSteps = new Set();

// ==========================================
// DOM HELPERS
// ==========================================

function element(tag, classes = "", text = "") {
  const node = document.createElement(tag);

  node.className = classes;
  node.textContent = text;

  return node;
}

function icon(name, classes = "h-5 w-5") {
  const node = element("i", classes);

  node.dataset.lucide = name;
  node.setAttribute("aria-hidden", "true");

  return node;
}

function showMessage(message, error = false) {
  const node = $("editorMessage");

  node.className = `
    max-h-24 shrink-0 overflow-y-auto border-t px-4 py-3 text-sm
    ${
      error
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-700"
    }
  `;

  node.textContent = message;
}

function clearMessage() {
  $("editorMessage").classList.add("hidden");
}

function markDirty() {
  dirty = true;

  completedSteps.delete(currentStep);

  $("saveIndicatorText").textContent = "Unsaved changes";

  renderProgress();
  renderNavigation();
  renderIcons();
}

function slugify(value) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");
}

function todayIndia() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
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
// FIELD BUILDER
// ==========================================

function field({
  key,
  label,
  placeholder = "",
  type = "text",
  options = [],
  maxLength = 200,
  full = false,
  help = "",
  required = false,
}) {
  const wrapper = element("div", full ? "sm:col-span-2" : "");

  const fieldLabel = element(
    "label",
    "mb-2 block text-sm font-bold text-slate-700",
    label + (required ? " *" : ""),
  );

  fieldLabel.htmlFor = `field-${key}`;

  const classes =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50";

  let input;

  if (type === "textarea") {
    input = element("textarea", `${classes} min-h-28 resize-y`);

    input.rows = 4;
  } else if (type === "select") {
    input = element("select", classes);

    options.forEach((value) => {
      const option = element("option", "", value);

      option.value = value;

      input.append(option);
    });
  } else {
    input = element("input", classes);
    input.type = type;
  }

  input.id = `field-${key}`;
  input.value = data[key] ?? "";
  input.placeholder = placeholder;

  if (type !== "select") {
    input.maxLength = maxLength;
  }

  if (key === "slug" && articleId) {
    input.readOnly = true;
    input.classList.add("bg-slate-50");
  }

  input.addEventListener("input", () => {
    data[key] = input.value;

    if (key === "title" && !articleId) {
      data.slug = slugify(input.value);

      const slugInput = $("field-slug");

      if (slugInput) {
        slugInput.value = data.slug;
      }
    }

    markDirty();
  });

  wrapper.append(fieldLabel, input);

  if (help) {
    wrapper.append(element("p", "mt-1.5 text-xs leading-5 text-slate-500", help));
  }

  return wrapper;
}

// ==========================================
// STEP 1 — BASIC INFORMATION
// ==========================================

function renderBasic(container) {
  container.append(
    field({
      key: "title",
      label: "Article title",
      placeholder: "How to prepare for a job interview",
      maxLength: 150,
      required: true,
      full: true,
    }),

    field({
      key: "slug",
      label: "Article URL slug",
      placeholder: "how-to-prepare-for-an-interview",
      maxLength: 100,
      required: true,
      full: true,
      help: "The URL becomes permanent after the first save.",
    }),

    field({
      key: "description",
      label: "Short summary",
      type: "textarea",
      placeholder: "Write a short introduction to your article...",
      maxLength: 350,
      required: true,
      full: true,
      help: "Displayed on the public blog listing.",
    }),
  );
}

// ==========================================
// STEP 2 — CATEGORY & AUTHOR
// ==========================================

function renderCategory(container) {
  container.append(
    field({
      key: "category",
      label: "Category",
      type: "select",
      options: categories,
      required: true,
    }),

    field({
      key: "author",
      label: "Author name",
      maxLength: 100,
      required: true,
    }),

    field({
      key: "tags",
      label: "Article tags",
      placeholder: "career, interview, resume",
      maxLength: 300,
      full: true,
      help: "Separate each tag with a comma.",
    }),
  );

  const label = element(
    "label",
    "flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2",
  );

  const checkbox = element("input", "mt-1 h-5 w-5 shrink-0 accent-blue-600");

  checkbox.type = "checkbox";
  checkbox.checked = data.featured;

  checkbox.addEventListener("change", () => {
    data.featured = checkbox.checked;
    markDirty();
  });

  const text = element("div");

  text.append(
    element("p", "text-sm font-bold", "Featured article"),

    element("p", "mt-1 text-xs text-slate-500", "Highlight this article on the public blog page."),
  );

  label.append(checkbox, text);

  container.append(label);
}

// ==========================================
// STEP 3 — COVER IMAGE
// ==========================================

function releasePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = "";
  }
}

function renderMedia(container) {
  const wrapper = element("div", "space-y-4 sm:col-span-2");

  const preview = element(
    "div",
    "relative mx-auto flex aspect-video w-full max-w-xl items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50",
  );

  const source = previewUrl || (validImage(data.image) ? data.image : "");

  if (source) {
    const image = element("img", "h-full w-full object-contain");

    image.alt = "Article cover preview";
    image.src = source;

    preview.append(image);
  } else {
    const placeholder = element(
      "div",
      "flex flex-col items-center gap-3 p-5 text-center text-slate-400",
    );

    placeholder.append(
      icon("image-plus", "h-12 w-12"),

      element("p", "text-sm font-semibold", "Choose an article cover image"),

      element("p", "text-xs", "Recommended: 1200 × 675 px"),
    );

    preview.append(placeholder);
  }

  const input = element("input", "sr-only");

  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.id = "coverInput";

  const actions = element("div", "flex flex-wrap justify-center gap-2");

  const choose = element(
    "button",
    "inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-bold text-white disabled:opacity-50",
  );

  choose.type = "button";

  choose.append(icon("upload", "h-4 w-4"), document.createTextNode("Choose image"));

  choose.addEventListener("click", () => {
    if (!busy && !processing) {
      input.click();
    }
  });

  const remove = element(
    "button",
    "inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-200 px-4 text-sm font-bold text-red-600 disabled:opacity-50",
  );

  remove.type = "button";

  remove.append(icon("trash-2", "h-4 w-4"), document.createTextNode("Remove"));

  remove.disabled = !source;

  remove.addEventListener("click", () => {
    if (busy || processing) return;

    releasePreview();

    pendingImage = null;

    data.image = "";
    data.imagePublicId = "";
    data.imageBytes = 0;

    markDirty();
    renderStep(false);
  });

  const library = element(
    "button",
    "inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 text-sm font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50",
  );

  library.type = "button";

  library.append(icon("images", "h-4 w-4"), document.createTextNode("Media Library"));

  library.addEventListener("click", async () => {
    if (busy || processing) return;

    setBusy(true);

    let message = "";
    let failed = false;

    try {
      const selected = await openMediaPicker({
        category: "blog",
        title: "Select article cover",
      });

      if (!selected) return;

      if (!validImage(selected.url)) {
        throw new Error("Invalid media image.");
      }

      releasePreview();

      pendingImage = null;

      data.image = selected.url;
      data.imagePublicId = selected.publicId || "";
      data.imageBytes = selected.bytes || 0;

      markDirty();

      message = "Cover selected from Media Library. No new upload required.";
    } catch (error) {
      console.error(error);

      failed = true;

      message = error.message || "Unable to select cover image.";
    } finally {
      setBusy(false);

      renderStep(false);

      if (message) {
        showMessage(message, failed);
      }
    }
  });

  actions.append(choose, library, remove);

  const info = element("p", "text-center text-xs leading-5 text-slate-500");

  if (pendingImage) {
    info.textContent =
      `${formatBytes(pendingImage.originalSize)} → ` +
      `${formatBytes(pendingImage.compressedSize)} · ` +
      `${pendingImage.reduction.toFixed(1)}% smaller` +
      (pendingImage.targetReached ? "" : " · Above 100 KB target");
  } else if (data.image) {
    info.textContent = `Cloudinary image · ${formatBytes(data.imageBytes)}`;
  } else {
    info.textContent = "JPG, PNG or WebP · Automatic compression · 100 KB target";
  }

  async function processFile(file) {
    if (!file || busy || processing) return;

    processing = true;

    setBusy(true);

    showMessage("Optimizing your cover image...");

    try {
      const result = await compressImage(file, {
        preset: "blog",
      });

      if (result.file.size > 512 * 1024) {
        throw new Error("Image remains above the 512 KB upload limit.");
      }

      releasePreview();

      pendingImage = result;

      previewUrl = URL.createObjectURL(result.file);

      markDirty();
    } catch (error) {
      showMessage(error.message || "Unable to optimize image.", true);

      return;
    } finally {
      processing = false;
      setBusy(false);
      input.value = "";
    }

    renderStep(false);

    showMessage("Image optimized. It will upload when you save.");
  }

  input.addEventListener("change", () => {
    processFile(input.files[0]);
  });

  preview.addEventListener("dragover", (event) => {
    event.preventDefault();
  });

  preview.addEventListener("drop", (event) => {
    event.preventDefault();

    processFile(event.dataTransfer.files[0]);
  });

  wrapper.append(
    preview,
    input,
    actions,
    info,

    element(
      "div",
      "rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-800",
      "Cover images are optional. Upload a new optimized image or reuse an existing image from Media Library. Existing images do not require another upload.",
    ),
  );

  container.append(wrapper);
}

// ==========================================
// STEP 4 — CONTENT BLOCK BUILDER
// ==========================================

const blockTypes = {
  heading: {
    label: "Heading",
    icon: "heading",
    placeholder: "Enter a section heading...",
  },
  paragraph: {
    label: "Paragraph",
    icon: "align-left",
    placeholder: "Write your article paragraph...",
  },
  list: {
    label: "Bullet list",
    icon: "list",
    placeholder: "Enter one list item per line...",
  },
  tip: {
    label: "Helpful tip",
    icon: "lightbulb",
    placeholder: "Write a helpful tip...",
  },
};

function smallButton(name, label, handler, disabled = false) {
  const button = element(
    "button",
    "rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-30",
  );

  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.disabled = disabled;

  button.append(icon(name, "h-4 w-4"));

  button.addEventListener("click", handler);

  return button;
}

function rerenderBlocks() {
  const scrollTop = $("editorContent").scrollTop;

  renderStep(false);

  $("editorContent").scrollTop = scrollTop;
}

function moveBlock(index, direction) {
  if (busy) return;

  const target = index + direction;

  if (target < 0 || target >= data.content.length) {
    return;
  }

  [data.content[index], data.content[target]] = [data.content[target], data.content[index]];

  markDirty();
  rerenderBlocks();
}

function renderContent(container) {
  const wrapper = element("div", "space-y-3 sm:col-span-2");

  const toolbar = element(
    "div",
    "flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3",
  );

  toolbar.append(element("p", "mr-1 text-xs font-bold text-slate-500", "ADD BLOCK"));

  Object.entries(blockTypes).forEach(([type, config]) => {
    const button = element(
      "button",
      "inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold hover:border-blue-300 hover:text-blue-600",
    );

    button.type = "button";

    button.append(icon(config.icon, "h-4 w-4"), document.createTextNode(config.label));

    button.addEventListener("click", () => {
      if (busy) return;

      if (data.content.length >= 100) {
        showMessage("Maximum 100 content blocks per article.", true);

        return;
      }

      data.content.push(type === "list" ? { type, items: [""] } : { type, text: "" });

      markDirty();
      rerenderBlocks();

      const fields = document.querySelectorAll("[data-content-input]");

      fields[fields.length - 1]?.focus();
    });

    toolbar.append(button);
  });

  wrapper.append(toolbar);

  if (!data.content.length) {
    wrapper.append(
      element(
        "div",
        "rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500",
        "Start writing by adding a content block above.",
      ),
    );
  }

  data.content.forEach((block, index) => {
    const config = blockTypes[block.type];

    if (!config) return;

    const card = element("div", "overflow-hidden rounded-xl border border-slate-200");

    const header = element(
      "div",
      "flex items-center gap-2 border-b border-slate-200 bg-slate-50 p-2.5",
    );

    header.append(
      icon(config.icon, "h-4 w-4 text-blue-600"),

      element("span", "min-w-0 flex-1 text-xs font-bold", `${index + 1}. ${config.label}`),

      smallButton("arrow-up", "Move block up", () => moveBlock(index, -1), index === 0),

      smallButton(
        "arrow-down",
        "Move block down",
        () => moveBlock(index, 1),
        index === data.content.length - 1,
      ),

      smallButton("trash-2", "Remove block", () => {
        if (busy) return;

        if (!confirm("Remove this content block?")) {
          return;
        }

        data.content.splice(index, 1);

        markDirty();
        rerenderBlocks();
      }),
    );

    const body = element("div", "p-3");

    const input = element(
      block.type === "heading" ? "input" : "textarea",

      "w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100",
    );

    input.dataset.contentInput = "true";
    input.setAttribute("aria-label", `${config.label} ${index + 1}`);

    input.placeholder = config.placeholder;
    input.maxLength = block.type === "heading" ? 200 : 10000;

    if (block.type !== "heading") {
      input.rows = 4;
      input.classList.add("resize-y");
    }

    input.value = block.type === "list" ? (block.items || []).join("\n") : block.text || "";

    input.addEventListener("input", () => {
      if (block.type === "list") {
        block.items = input.value.split("\n");
      } else {
        block.text = input.value;
      }

      markDirty();
    });

    body.append(input);
    card.append(header, body);
    wrapper.append(card);
  });

  wrapper.append(
    element(
      "p",
      "text-xs text-slate-500",
      `${data.content.length} content blocks · ${getWordCount()} words · ${getReadTime()} min read`,
    ),
  );

  container.append(wrapper);
}

// ==========================================
// CONTENT CLEANUP
// ==========================================

function cleanContent() {
  return data.content
    .map((block) => {
      if (block.type === "list") {
        return {
          type: "list",
          items: (block.items || []).map((item) => String(item).trim()).filter(Boolean),
        };
      }

      return {
        type: block.type,
        text: String(block.text || "").trim(),
      };
    })
    .filter((block) => {
      if (!Object.hasOwn(blockTypes, block.type)) {
        return false;
      }

      return block.type === "list" ? block.items.length > 0 : Boolean(block.text);
    });
}

function getWordCount() {
  const content = cleanContent()
    .map((block) => (block.type === "list" ? block.items.join(" ") : block.text))
    .join(" ")
    .trim();

  return content ? content.split(/\s+/).length : 0;
}

function getReadTime() {
  return Math.max(1, Math.ceil(getWordCount() / 200));
}

// ==========================================
// STEP 5 — SEO SETTINGS
// ==========================================

function renderSEO(container) {
  container.append(
    field({
      key: "seoTitle",
      label: "SEO title",
      placeholder: data.title || "Article title",
      maxLength: 70,
      full: true,
      help: "Optional. Leave blank to use the article title.",
    }),

    field({
      key: "seoDescription",
      label: "Meta description",
      type: "textarea",
      placeholder: data.description || "Article summary",
      maxLength: 160,
      full: true,
      help: "Recommended length: 120–160 characters.",
    }),
  );

  const preview = element("div", "rounded-xl border border-slate-200 p-4 sm:col-span-2");

  preview.append(
    element("p", "mb-3 text-xs font-bold text-slate-500", "SEARCH RESULT PREVIEW"),

    element(
      "p",
      "break-all text-xs text-emerald-700",
      `deafjobs.in/article.html?slug=${data.slug}`,
    ),

    element(
      "p",
      "mt-2 text-lg font-medium text-blue-700",
      data.seoTitle || data.title || "Article title",
    ),

    element(
      "p",
      "mt-2 text-sm leading-6 text-slate-600",
      data.seoDescription || data.description || "Your article description.",
    ),
  );

  container.append(preview);
}

// ==========================================
// STEP 6 — ARTICLE PREVIEW
// ==========================================

function renderPreview(container) {
  const article = element(
    "article",
    "mx-auto w-full max-w-3xl space-y-5 rounded-xl border border-slate-200 p-4 sm:col-span-2 sm:p-8",
  );

  article.append(
    element(
      "span",
      "inline-flex rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700",
      data.category,
    ),

    element(
      "h1",
      "break-words text-3xl font-extrabold leading-tight tracking-tight",
      data.title || "Untitled article",
    ),

    element("p", "break-words leading-7 text-slate-600", data.description),

    element(
      "p",
      "border-y border-slate-100 py-3 text-xs text-slate-500",
      `${data.author} · ${getReadTime()} min read`,
    ),
  );

  const source = previewUrl || (validImage(data.image) ? data.image : "");

  if (source) {
    const image = element("img", "aspect-video w-full rounded-xl bg-slate-50 object-contain");

    image.src = source;
    image.alt = "Article cover";

    article.append(image);
  }

  cleanContent().forEach((block) => {
    switch (block.type) {
      case "heading":
        article.append(element("h2", "break-words pt-3 text-xl font-extrabold", block.text));
        break;

      case "paragraph":
        article.append(
          element("p", "whitespace-pre-line break-words leading-7 text-slate-700", block.text),
        );
        break;

      case "list": {
        const list = element(
          "ul",
          "list-disc space-y-2 pl-6 leading-7 text-slate-700 marker:text-blue-600",
        );

        block.items.forEach((item) => {
          list.append(element("li", "break-words", item));
        });

        article.append(list);
        break;
      }

      case "tip": {
        const tip = element(
          "aside",
          "rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-900",
        );

        tip.append(
          element("p", "mb-2 font-bold", "Helpful Tip"),

          element("p", "break-words leading-7", block.text),
        );

        article.append(tip);
        break;
      }
    }
  });

  container.append(article);
}

// ==========================================
// STEP 7 — REVIEW
// ==========================================

function renderReview(container) {
  const wrapper = element("div", "space-y-3 sm:col-span-2");

  const checks = [
    ["Article information", !validateStep(0), 0],
    ["Category and author", !validateStep(1), 1],
    ["Cover image", true, 2],
    ["Article content", !validateStep(3), 3],
    ["SEO settings", true, 4],
    ["Preview article", true, 5],
  ];

  checks.forEach(([label, valid, step]) => {
    const row = element(
      "button",
      "flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50",
    );

    row.type = "button";

    row.append(
      icon(
        valid ? "circle-check" : "alert-circle",
        `h-5 w-5 ${valid ? "text-emerald-600" : "text-amber-600"}`,
      ),

      element("span", "flex-1 text-sm font-semibold", label),

      element("span", "text-xs text-slate-500", valid ? "Ready" : "Required"),

      icon("chevron-right", "h-4 w-4 text-slate-400"),
    );

    row.addEventListener("click", () => {
      goToStep(step);
    });

    wrapper.append(row);
  });

  wrapper.append(
    element(
      "div",
      "rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-900",
      "Publishing makes this article available through Firestore. It will appear on the public blog after the public Firebase integration is completed.",
    ),
  );

  container.append(wrapper);
}

// ==========================================
// VALIDATION
// ==========================================

function validateStep(index) {
  switch (index) {
    case 0:
      if (!data.title.trim()) {
        return "Please enter an article title.";
      }

      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug) || data.slug.length > 100) {
        return "Please enter a valid URL slug.";
      }

      if (!data.description.trim()) {
        return "Please enter a short summary.";
      }

      break;

    case 1:
      if (!categories.includes(data.category)) {
        return "Please select a valid category.";
      }

      if (!data.author.trim()) {
        return "Please enter the author name.";
      }

      break;

    case 3:
      if (!cleanContent().some((block) => block.type === "paragraph" || block.type === "list")) {
        return "Please add article content.";
      }

      if (getWordCount() < 30) {
        return "Please write at least 30 words before publishing.";
      }

      break;
  }

  return "";
}

// ==========================================
// PROGRESS & NAVIGATION
// ==========================================

function renderProgress() {
  $("stepCounter").textContent = `Step ${currentStep + 1} of ${steps.length}`;

  $("progressText").textContent = `${Math.round(
    (completedSteps.size / steps.length) * 100,
  )}% completed`;

  const progress = $("progressBar");

  progress.replaceChildren();

  steps.forEach((step, index) => {
    const button = element(
      "button",
      `h-2.5 rounded-full transition ${
        index === currentStep
          ? "bg-blue-600"
          : completedSteps.has(index)
            ? "bg-emerald-500"
            : "bg-slate-200"
      }`,
    );

    button.type = "button";
    button.title = step.title;

    button.setAttribute("aria-label", `Step ${index + 1}: ${step.title}`);

    button.disabled = busy || processing;

    button.addEventListener("click", () => {
      goToStep(index);
    });

    progress.append(button);
  });
}

function renderNavigation() {
  const navigation = $("stepNavigation");

  navigation.replaceChildren();

  steps.forEach((step, index) => {
    const active = index === currentStep;

    const button = element(
      "button",
      `flex w-full items-center gap-3 rounded-lg p-3 text-left text-xs font-semibold ${
        active ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"
      }`,
    );

    button.type = "button";
    button.disabled = busy || processing;

    button.append(
      icon(step.icon, "h-4 w-4 shrink-0"),

      element("span", "min-w-0 flex-1", `${index + 1}. ${step.title}`),
    );

    if (completedSteps.has(index)) {
      button.append(icon("circle-check", "h-4 w-4 shrink-0 text-emerald-600"));
    }

    button.addEventListener("click", () => {
      goToStep(index);
    });

    navigation.append(button);
  });
}

function goToStep(index) {
  if (!ready || busy || processing || index < 0 || index >= steps.length) {
    return;
  }

  currentStep = index;

  renderStep();
}

function renderStep(focus = true) {
  const step = steps[currentStep];

  $("stepTitle").textContent = step.title;

  $("stepDescription").textContent = step.description;

  $("stepIcon").replaceChildren(icon(step.icon, "h-6 w-6"));

  const container = $("stepFields");

  container.replaceChildren();

  const renderers = [
    renderBasic,
    renderCategory,
    renderMedia,
    renderContent,
    renderSEO,
    renderPreview,
    renderReview,
  ];

  renderers[currentStep](container);

  const last = currentStep === steps.length - 1;

  $("backStep").disabled = currentStep === 0;

  $("nextStep").classList.toggle("hidden", last);

  $("publishArticle").classList.toggle("hidden", !last);

  $("publishArticle").classList.toggle("inline-flex", last);

  $("editorContent").scrollTop = 0;

  clearMessage();
  renderProgress();
  renderNavigation();
  renderIcons();

  if (focus) {
    $("stepTitle").focus();
  }
}

function setBusy(value) {
  busy = value;

  document
    .querySelectorAll(
      "#articleForm input, #articleForm textarea, #articleForm select, #articleForm button, #stepNavigation button, #progressBar button",
    )
    .forEach((node) => {
      node.disabled = value;
    });

  if (!value) {
    $("backStep").disabled = currentStep === 0;

    renderProgress();
    renderNavigation();
    renderIcons();
  }
}

function updateStatus() {
  const styles = {
    draft: "bg-amber-50 text-amber-700",
    published: "bg-emerald-50 text-emerald-700",
    archived: "bg-slate-100 text-slate-600",
  };

  $("editorStatus").className = `rounded-md px-2 py-1 text-xs font-bold ${
    styles[originalStatus] || styles.draft
  }`;

  $("editorStatus").textContent = originalStatus.charAt(0).toUpperCase() + originalStatus.slice(1);
}

// ==========================================
// SAVE TO FIRESTORE
// ==========================================

async function saveArticle(status) {
  if (!ready || busy || processing) return;

  clearMessage();

  if (!data.title.trim()) {
    goToStep(0);

    showMessage("Enter an article title before saving.", true);

    return;
  }

  data.slug = articleId || slugify(data.slug || data.title);

  if (!data.slug) {
    goToStep(0);

    showMessage("Enter a valid URL slug.", true);

    return;
  }

  if (status === "published") {
    for (let index = 0; index < 5; index++) {
      const error = validateStep(index);

      if (error) {
        goToStep(index);
        showMessage(error, true);
        return;
      }
    }
  }

  if (
    originalStatus === "published" &&
    status === "draft" &&
    !confirm("Save as draft? This will unpublish the article.")
  ) {
    return;
  }

  const content = cleanContent();

  if (JSON.stringify(content).length > 200000) {
    showMessage("Article content is too large. Please shorten it.", true);

    return;
  }

  const targetId = articleId || data.slug;

  const reference = doc(db, "articles", targetId);

  setBusy(true);

  let saved = false;
  let resultMessage = "";

  try {
    // Check for duplicate article URLs.

    if (!articleId) {
      const existing = await getDocFromServer(reference);

      if (existing.exists()) {
        throw new Error("This article URL already exists. Choose another slug.");
      }
    }

    // Upload optimized cover image.

    if (pendingImage) {
      $("saveIndicatorText").textContent = "Uploading cover image...";

      showMessage("Uploading image to Cloudinary...");

      const uploaded = await uploadImage(pendingImage.file, "blog");

      data.image = uploaded.url;
      data.imagePublicId = uploaded.publicId;
      data.imageBytes = uploaded.bytes;

      pendingImage = null;

      releasePreview();
    }

    $("saveIndicatorText").textContent = "Saving article to Firebase...";

    const date =
      status === "published" && originalStatus !== "published"
        ? todayIndia()
        : originalDate || todayIndia();

    const payload = {
      title: data.title.trim(),
      slug: targetId,
      description: data.description.trim(),
      category: data.category,
      author: data.author.trim(),

      tags: [
        ...new Set(
          data.tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ].slice(0, 20),

      featured: data.featured === true,

      image: data.image,
      imagePublicId: data.imagePublicId,
      imageBytes: data.imageBytes,

      content,

      seoTitle: data.seoTitle.trim(),
      seoDescription: data.seoDescription.trim(),

      date,
      readTime: getReadTime(),
      status,

      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    };

    // Transaction prevents duplicate slug overwrites.

    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(reference);

      if (!articleId && snapshot.exists()) {
        throw new Error("Article URL already exists.");
      }

      if (articleId && !snapshot.exists()) {
        throw new Error("This article no longer exists.");
      }

      if (!articleId) {
        payload.createdAt = serverTimestamp();
        payload.createdBy = currentUser.uid;
      }

      if (status === "published" && originalStatus !== "published") {
        payload.publishedAt = serverTimestamp();
      }

      transaction.set(reference, payload, {
        merge: true,
      });
    });

    articleId = targetId;
    originalStatus = status;
    originalDate = date;

    dirty = false;
    saved = true;

    history.replaceState(null, "", `?id=${encodeURIComponent(articleId)}`);

    $("editorTitle").textContent = "Edit article";

    $("saveIndicatorText").textContent = "All changes saved";

    if (status === "published") {
      steps.forEach((_, index) => {
        completedSteps.add(index);
      });
    }

    resultMessage =
      status === "published"
        ? "Article published successfully."
        : "Article draft saved successfully.";
  } catch (error) {
    console.error(error);

    $("saveIndicatorText").textContent = "Save failed — please retry";

    resultMessage = error.message || "Unable to save article.";
  } finally {
    setBusy(false);

    updateStatus();

    renderStep(false);

    showMessage(resultMessage, !saved);
  }
}

// ==========================================
// LOAD EXISTING ARTICLE
// ==========================================

async function loadArticle() {
  if (!articleId) return;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(articleId) || articleId.length > 100) {
    throw new Error("Invalid article ID.");
  }

  const snapshot = await getDocFromServer(doc(db, "articles", articleId));

  if (!snapshot.exists()) {
    throw new Error("Article not found.");
  }

  const article = snapshot.data();

  Object.keys(initialData).forEach((key) => {
    if (article[key] !== undefined) {
      data[key] = article[key];
    }
  });

  data.slug = articleId;

  data.tags = Array.isArray(article.tags) ? article.tags.join(", ") : "";

  data.content = Array.isArray(article.content)
    ? article.content.filter((block) => block && Object.hasOwn(blockTypes, block.type))
    : [];

  originalStatus = article.status || "draft";
  originalDate = article.date || "";

  $("editorTitle").textContent = "Edit article";

  $("saveIndicatorText").textContent = "Article loaded";

  if (originalStatus === "published") {
    steps.forEach((_, index) => {
      completedSteps.add(index);
    });
  }
}

// ==========================================
// EVENTS
// ==========================================

function initializeEvents() {
  $("articleForm").addEventListener("submit", (event) => event.preventDefault());

  $("backStep").addEventListener("click", () => {
    goToStep(currentStep - 1);
  });

  $("nextStep").addEventListener("click", () => {
    if (busy || processing || !ready) return;

    const error = validateStep(currentStep);

    if (error) {
      showMessage(error, true);
      return;
    }

    completedSteps.add(currentStep);

    goToStep(currentStep + 1);
  });

  $("saveDraft").addEventListener("click", () => {
    saveArticle("draft");
  });

  $("publishArticle").addEventListener("click", () => saveArticle("published"));

  window.addEventListener("beforeunload", (event) => {
    if (dirty || busy || processing || pendingImage) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

// ==========================================
// INITIALIZATION
// ==========================================

protectPage(async (user, admin) => {
  currentUser = user;

  initializeLayout(user, admin);

  try {
    await loadArticle();

    ready = true;

    initializeEvents();

    updateStatus();

    renderStep(false);
  } catch (error) {
    console.error(error);

    $("stepTitle").textContent = "Unable to open article";

    $("stepDescription").textContent = error.message || "Please try again.";

    setBusy(true);

    showMessage("Return to All Articles and try again.", true);
  }
});
