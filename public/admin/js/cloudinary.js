import { auth } from "../../js/firebase-config.js";

export const MEDIA_API_URL = "https://deafjobs-media.deafinjobs.workers.dev";

const MAX_IMAGE_SIZE = 512 * 1024;

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const ALLOWED_CATEGORIES = new Set(["logo", "thumbnail", "blog", "event", "banner"]);

// Check media server connection
export async function checkMediaConnection() {
  const response = await fetch(`${MEDIA_API_URL}/health`, { cache: "no-store" });

  if (!response.ok) {
    throw new Error("Media server is unavailable.");
  }

  const result = await response.json();

  if (!result.success || !result.configured) {
    throw new Error("Media server is not configured.");
  }

  return result;
}

// Secure automatic image upload
export async function uploadImage(file, type) {
  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please sign in again.");
  }

  if (!(file instanceof File) || !file.size) {
    throw new Error("Please select an image.");
  }

  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("Only JPG, PNG and WebP are supported.");
  }

  if (!ALLOWED_CATEGORIES.has(type)) {
    throw new Error("Invalid image category.");
  }

  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error("Please compress the image below 512 KB.");
  }

  const token = await user.getIdToken();

  const formData = new FormData();

  formData.append("file", file);
  formData.append("type", type);

  const controller = new AbortController();

  const timeout = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(`${MEDIA_API_URL}/upload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
      signal: controller.signal,
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Image upload failed.");
    }

    const image = result.image;

    if (!image?.url || !image?.publicId) {
      throw new Error("Invalid image response.");
    }

    const url = new URL(image.url);

    if (
      url.protocol !== "https:" ||
      url.hostname !== "res.cloudinary.com" ||
      !url.pathname.startsWith("/o4qwec2e/")
    ) {
      throw new Error("Unexpected image URL.");
    }

    return {
      url: image.url,
      publicId: image.publicId,
      width: image.width,
      height: image.height,
      bytes: image.bytes,
      format: image.format,
    };
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Upload timed out. Check your connection.");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
