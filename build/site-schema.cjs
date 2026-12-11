// ==========================================
// DEAFJOBS.IN - SHARED SITE IDENTITY
// VERSION 1.0.0
// BUILD TIME ONLY
// ==========================================

"use strict";

const identity = require("../public/data/site-identity.json");

// ==========================================
// CONFIGURATION
// ==========================================

const CONFIG = Object.freeze({
  SITE_URL: identity.site.url.replace(/\/$/, ""),
  SITE_NAME: identity.site.name,
  LANGUAGE: identity.site.language,

  LOGO: identity.organization.logo.url,

  ORGANIZATION_ID: identity.organization["@id"],

  WEBSITE_ID: `${identity.site.url}#website`,

  FOUNDER_ID: identity.founder["@id"],
});

// ==========================================
// VALIDATE SHARED IDENTITY
// ==========================================

function validateIdentity() {
  if (identity.version !== "1.0.0") {
    throw new Error("Unsupported site identity version.");
  }

  if (
    identity.site.url !== "https://deafjobs.in/" ||
    CONFIG.SITE_NAME !== "DeafJobs.in" ||
    CONFIG.LANGUAGE !== "en-IN"
  ) {
    throw new Error("Invalid website identity.");
  }

  if (
    identity.organization["@type"] !== "Organization" ||
    CONFIG.ORGANIZATION_ID !== `${CONFIG.SITE_URL}/#organization` ||
    identity.organization.name !== CONFIG.SITE_NAME ||
    identity.organization.url !== identity.site.url
  ) {
    throw new Error("Invalid organization identity.");
  }

  if (
    identity.founder["@type"] !== "Person" ||
    CONFIG.FOUNDER_ID !== `${CONFIG.SITE_URL}/about#founder` ||
    identity.organization.founder["@id"] !== CONFIG.FOUNDER_ID ||
    identity.founder.worksFor["@id"] !== CONFIG.ORGANIZATION_ID
  ) {
    throw new Error("Invalid founder relationship.");
  }

  if (
    identity.organization.logo["@type"] !== "ImageObject" ||
    CONFIG.LOGO !== `${CONFIG.SITE_URL}/img/logo.png`
  ) {
    throw new Error("Invalid organization logo.");
  }

  return true;
}

validateIdentity();

// ==========================================
// ORGANIZATION
// ==========================================

function createOrganization() {
  return structuredClone(identity.organization);
}

// ==========================================
// WEBSITE
// ==========================================

function createWebsite() {
  return {
    "@type": "WebSite",

    "@id": CONFIG.WEBSITE_ID,

    name: CONFIG.SITE_NAME,

    url: identity.site.url,

    inLanguage: CONFIG.LANGUAGE,

    publisher: {
      "@id": CONFIG.ORGANIZATION_ID,
    },
  };
}

// ==========================================
// FOUNDER
// ==========================================

function createFounder() {
  return structuredClone(identity.founder);
}

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  CONFIG,
  validateIdentity,
  createOrganization,
  createWebsite,
  createFounder,
};
