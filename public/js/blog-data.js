import { db } from "./firebase-config.js";

import {
  collection,
  query,
  where,
  getDocsFromServer,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

function safeImage(value) {
  if (!value) return "";

  try {
    const url = new URL(value);

    if (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      url.pathname.startsWith("/o4qwec2e/image/upload/")
    ) {
      return url.href;
    }
  } catch {
    return "";
  }

  return "";
}

export async function loadPublishedArticles() {
  const reference = collection(db, "articles");

  const publishedQuery = query(reference, where("status", "==", "published"));

  const snapshot = await getDocsFromServer(publishedQuery);

  return snapshot.docs.map((document) => {
    const article = document.data();

    return {
      ...article,

      id: document.id,
      slug: article.slug || document.id,

      title: article.title || "",
      description: article.description || "",
      category: article.category || "Career Guidance",
      author: article.author || "DeafJobs Team",

      date: article.date || "",
      readTime: Number(article.readTime) || 1,

      image: safeImage(article.image),

      featured: article.featured === true,

      tags: Array.isArray(article.tags) ? article.tags : [],

      content: Array.isArray(article.content) ? article.content : [],
    };
  });
}
