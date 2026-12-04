const HOSTNAME = location.hostname;

const IS_DEVELOPMENT = ["localhost", "127.0.0.1"].includes(HOSTNAME);

const IS_PRODUCTION =
  ["deafjobs.in", "www.deafjobs.in", "deafjob.web.app", "deafjob.firebaseapp.com"].includes(
    HOSTNAME,
  ) && location.protocol === "https:";

if (!IS_DEVELOPMENT && !IS_PRODUCTION) {
  throw new Error("Unsupported candidate environment.");
}

export const CANDIDATE_CONFIG = Object.freeze({
  environment: IS_DEVELOPMENT ? "development" : "production",

  isDevelopment: IS_DEVELOPMENT,

  collection: IS_DEVELOPMENT ? "candidates_test" : "candidates",

  documentsEnabled: IS_DEVELOPMENT,

  pageSize: 8,

  statuses: ["new", "reviewing", "verified", "archived"],

  placementStatuses: ["not-placed", "shortlisted", "interviewing", "placed"],
});
