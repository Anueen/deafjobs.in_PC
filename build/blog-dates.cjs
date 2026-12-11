// ==========================================
// DEAFJOBS ARTICLE DATE UTILITIES
// VERSION 1.0.0
// ==========================================

"use strict";

function getEditorialModifiedDate(article) {
  try {
    const value = article.contentUpdatedAt;

    if (!value) return "";

    const modified =
      typeof value.toDate === "function"
        ? value.toDate()
        : typeof value === "string"
          ? new Date(value)
          : null;

    if (!modified) return "";

    const published = new Date(`${article.date}T00:00:00+05:30`);

    if (
      !Number.isFinite(modified.getTime()) ||
      !Number.isFinite(published.getTime()) ||
      modified.getTime() < published.getTime() ||
      modified.getTime() > Date.now()
    ) {
      return "";
    }

    return modified.toISOString();
  } catch {
    return "";
  }
}

function formatArticleDate(value) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

module.exports = {
  getEditorialModifiedDate,
  formatArticleDate,
};
