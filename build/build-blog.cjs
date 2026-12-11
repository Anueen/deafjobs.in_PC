// ==========================================
// DEAFJOBS.IN - COMBINED BLOG BUILD
// VERSION 1.0.0
// ==========================================

"use strict";

const { loadPublishedArticles } = require("./blog-data.cjs");

const { generateBlog } = require("./generate-blog.cjs");

const { generateBlogListing } = require("./generate-blog-listing.cjs");

async function buildBlog() {
  console.log("\nDEAFJOBS COMBINED BLOG BUILD v1.0.0");

  console.log("Loading published article snapshot...");

  const articles = await loadPublishedArticles();

  if (!Array.isArray(articles)) {
    throw new Error("Invalid article snapshot.");
  }

  console.log("Published articles:", articles.length);

  // Generate individual article pages.

  await generateBlog(articles);

  // Generate main blog listing using same data.

  await generateBlogListing(articles);

  console.log("\n================================");
  console.log("BLOG BUILD RESULTS");
  console.log("================================");

  console.log("Published articles:", articles.length);

  console.log("Individual article pages: PASS");
  console.log("Static blog listing: PASS");
  console.log("Shared article snapshot: PASS");

  console.log("\nCOMBINED BLOG BUILD: PASS");
}

if (require.main === module) {
  buildBlog().catch((error) => {
    console.error("\nCOMBINED BLOG BUILD: FAIL");
    console.error(error.message);

    process.exitCode = 1;
  });
}

module.exports = {
  buildBlog,
};
