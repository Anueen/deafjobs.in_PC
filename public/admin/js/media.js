/**
 * DeafJobs Smart Image Compressor
 * Version 1.0
 *
 * Browser-based image optimization.
 * No Firebase, React or external API required.
 */

// ==========================================
// IMAGE PRESETS
// ==========================================

export const IMAGE_PRESETS = {
  logo: {
    label: "Company logo",
    maxWidth: 256,
    maxHeight: 256,
    targetKB: 30,
    minQuality: 0.65,
    minScale: 0.5,
  },

  job: {
    label: "Job cover",
    maxWidth: 1200,
    maxHeight: 675,
    targetKB: 100,
    minQuality: 0.55,
    minScale: 0.5,
  },

  blog: {
    label: "Blog cover",
    maxWidth: 1200,
    maxHeight: 675,
    targetKB: 100,
    minQuality: 0.55,
    minScale: 0.5,
  },

  event: {
    label: "Event image",
    maxWidth: 1200,
    maxHeight: 675,
    targetKB: 100,
    minQuality: 0.55,
    minScale: 0.5,
  },

  poster: {
    label: "Recruitment poster",
    maxWidth: 1600,
    maxHeight: 1600,
    targetKB: 200,
    minQuality: 0.8,
    minScale: 0.85,
  },

  profile: {
    label: "Profile photo",
    maxWidth: 400,
    maxHeight: 400,
    targetKB: 50,
    minQuality: 0.65,
    minScale: 0.5,
  },
};

const MAX_FILE_SIZE = 20 * 1024 * 1024;

const MAX_PIXELS = 40000000;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

// ==========================================
// FORMAT FILE SIZE
// ==========================================

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ==========================================
// VALIDATE FILE
// ==========================================

export function validateImage(file) {
  if (!(file instanceof File)) {
    throw new Error("Please select an image.");
  }

  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error("Only JPG, PNG and WebP images are supported.");
  }

  if (file.size === 0) {
    throw new Error("The selected image is empty.");
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new Error("Image size must not exceed 20 MB.");
  }

  return true;
}

// ==========================================
// LOAD IMAGE
// ==========================================

async function loadImage(file) {
  const url = URL.createObjectURL(file);

  try {
    const image = new Image();

    image.src = url;

    await image.decode();

    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("Invalid image dimensions.");
    }

    if (image.naturalWidth * image.naturalHeight > MAX_PIXELS) {
      throw new Error("Image resolution is too large. Maximum 40 megapixels.");
    }

    return image;
  } catch (error) {
    throw new Error(error.message || "Unable to read this image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ==========================================
// CANVAS TO BLOB
// ==========================================

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Image compression failed."));

          return;
        }

        if (blob.type !== "image/webp") {
          reject(new Error("Your browser does not support WebP encoding."));

          return;
        }

        resolve(blob);
      },

      "image/webp",

      quality,
    );
  });
}

// ==========================================
// CALCULATE DIMENSIONS
// ==========================================

function calculateDimensions(width, height, maxWidth, maxHeight) {
  const ratio = Math.min(
    maxWidth / width,

    maxHeight / height,

    1,
  );

  return {
    width: Math.max(1, Math.round(width * ratio)),

    height: Math.max(1, Math.round(height * ratio)),
  };
}

// ==========================================
// DRAW IMAGE
// ==========================================

function drawImage(image, width, height) {
  const canvas = document.createElement("canvas");

  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Canvas is not supported by your browser.");
  }

  context.imageSmoothingEnabled = true;

  context.imageSmoothingQuality = "high";

  context.drawImage(image, 0, 0, width, height);

  return canvas;
}

// ==========================================
// COMPRESS IMAGE
// ==========================================

export async function compressImage(file, options = {}) {
  validateImage(file);

  const preset = IMAGE_PRESETS[options.preset] || IMAGE_PRESETS.job;

  const settings = {
    ...preset,

    ...options,
  };

  const targetBytes = Number(settings.targetKB) * 1024;

  if (!Number.isFinite(targetBytes) || targetBytes < 10 * 1024 || targetBytes > 5000 * 1024) {
    throw new Error("Invalid compression target.");
  }

  const image = await loadImage(file);

  const originalWidth = image.naturalWidth;

  const originalHeight = image.naturalHeight;

  const dimensions = calculateDimensions(
    originalWidth,

    originalHeight,

    settings.maxWidth,

    settings.maxHeight,
  );

  let width = dimensions.width;

  let height = dimensions.height;

  let bestBlob = null;

  let bestWidth = width;

  let bestHeight = height;

  let bestQuality = 0;

  let targetReached = false;

  const minWidth = Math.max(
    1,

    Math.round(width * settings.minScale),
  );

  const minHeight = Math.max(
    1,

    Math.round(height * settings.minScale),
  );

  // Reduce quality first.
  // Reduce dimensions only if necessary.

  for (let attempt = 0; attempt < 12; attempt++) {
    const canvas = drawImage(image, width, height);

    try {
      let quality = 0.92;

      while (true) {
        const blob = await canvasToBlob(
          canvas,

          quality,
        );

        if (!bestBlob || blob.size < bestBlob.size) {
          bestBlob = blob;

          bestWidth = width;

          bestHeight = height;

          bestQuality = quality;
        }

        if (blob.size <= targetBytes) {
          bestBlob = blob;

          bestWidth = width;

          bestHeight = height;

          bestQuality = quality;

          targetReached = true;

          break;
        }

        if (quality <= settings.minQuality) {
          break;
        }

        quality = Math.max(
          settings.minQuality,

          quality - 0.07,
        );
      }
    } finally {
      // Release canvas memory.

      canvas.width = 0;

      canvas.height = 0;
    }

    if (targetReached) break;

    const nextWidth = Math.max(
      minWidth,

      Math.floor(width * 0.85),
    );

    const nextHeight = Math.max(
      minHeight,

      Math.floor(height * 0.85),
    );

    if (nextWidth === width && nextHeight === height) {
      break;
    }

    width = nextWidth;

    height = nextHeight;
  }

  if (!bestBlob) {
    throw new Error("Unable to optimize this image.");
  }

  // Avoid increasing the original file size.
  // Keep the original if it already fits the
  // required dimensions and is smaller.

  if (
    bestBlob.size >= file.size &&
    originalWidth <= settings.maxWidth &&
    originalHeight <= settings.maxHeight
  ) {
    bestBlob = file;

    bestWidth = originalWidth;

    bestHeight = originalHeight;

    bestQuality = null;
  }

  const extension =
    {
      "image/jpeg": "jpg",

      "image/png": "png",

      "image/webp": "webp",
    }[bestBlob.type] || "webp";

  const baseName =
    file.name

      .replace(/\.[^.]+$/, "")

      .replace(/[^a-zA-Z0-9_-]/g, "-")

      .slice(0, 80) || "image";

  const optimizedFile = new File(
    [bestBlob],

    `${baseName}-optimized.${extension}`,

    {
      type: bestBlob.type,

      lastModified: Date.now(),
    },
  );

  const savedBytes = file.size - optimizedFile.size;

  const reduction = Math.round((savedBytes / file.size) * 100);

  return {
    file: optimizedFile,

    originalSize: file.size,

    compressedSize: optimizedFile.size,

    originalWidth,

    originalHeight,

    width: bestWidth,

    height: bestHeight,

    quality: bestQuality,

    savedBytes,

    reduction,

    targetKB: settings.targetKB,

    targetReached: optimizedFile.size <= targetBytes,

    format: extension.toUpperCase(),
  };
}

// ==========================================
// DOWNLOAD OPTIMIZED IMAGE
// ==========================================

export function downloadImage(file) {
  const url = URL.createObjectURL(file);

  const link = document.createElement("a");

  link.href = url;

  link.download = file.name;

  document.body.append(link);

  link.click();

  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
