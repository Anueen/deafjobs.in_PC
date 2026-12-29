"use strict";

// ==========================================
// DEAFJOBS INDEXNOW SUBMISSION v1.0.0
// ==========================================

const fs = require("node:fs");
const path = require("node:path");

const { createManifest } = require("./indexnow-manifest.cjs");

const CONFIG = Object.freeze({
  HOST: "deafjobs.in",
  SITE: "https://deafjobs.in",
  ENDPOINT: "https://api.indexnow.org/indexnow",
  PUBLIC: path.resolve(__dirname, "../public"),
  STATE: path.resolve(__dirname, "../.indexnow/history.json"),
  TIMEOUT: 30000,
  BATCH_SIZE: 1000,
});
const runReport = {
  pending: null,
  accepted: 0,
  validationPending: 0,
  historySaved: false,
};
// ==========================================
// VALIDATE MANIFEST
// ==========================================

function validateManifest(manifest) {
  if (
    !manifest ||
    manifest.version !== 1 ||
    manifest.host !== CONFIG.HOST ||
    !Array.isArray(manifest.entries)
  ) {
    throw new Error("Invalid IndexNow manifest");
  }

  const seen = new Set();

  for (const entry of manifest.entries) {
    if (
      typeof entry.url !== "string" ||
      typeof entry.hash !== "string" ||
      !/^[a-f0-9]{64}$/.test(entry.hash)
    ) {
      throw new Error("Invalid manifest entry");
    }

    const url = new URL(entry.url);

    if (
      url.origin !== CONFIG.SITE ||
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      !/^\/(jobs|blog)\/[a-z0-9]+(-[a-z0-9]+)*$/.test(url.pathname) ||
      entry.url !== CONFIG.SITE + url.pathname
    ) {
      throw new Error(`Unsafe URL: ${entry.url}`);
    }

    if (seen.has(entry.url)) {
      throw new Error(`Duplicate URL: ${entry.url}`);
    }

    seen.add(entry.url);
  }

  return manifest;
}

// ==========================================
// LOAD PREVIOUS SUBMISSION HISTORY
// ==========================================

function loadHistory() {
  if (!fs.existsSync(CONFIG.STATE)) {
    return {
      version: 1,
      host: CONFIG.HOST,
      entries: [],
    };
  }

  return validateManifest(JSON.parse(fs.readFileSync(CONFIG.STATE, "utf8")));
}

// ==========================================
// DETECT CHANGES
// ==========================================

function detectChanges(previous, current) {
  validateManifest(previous);
  validateManifest(current);

  const oldMap = new Map(previous.entries.map((entry) => [entry.url, entry.hash]));

  const newMap = new Map(current.entries.map((entry) => [entry.url, entry.hash]));

  const added = [];
  const modified = [];
  const removed = [];
  const unchanged = [];

  for (const [url, hash] of newMap) {
    if (!oldMap.has(url)) {
      added.push(url);
    } else if (oldMap.get(url) !== hash) {
      modified.push(url);
    } else {
      unchanged.push(url);
    }
  }

  for (const url of oldMap.keys()) {
    if (!newMap.has(url)) {
      removed.push(url);
    }
  }

  return {
    added,
    modified,
    removed,
    unchanged,
    urls: [...added, ...modified, ...removed].sort(),
  };
}

// ==========================================
// FIND INDEXNOW KEY
// ==========================================

function findKey() {
  const files = fs
    .readdirSync(CONFIG.PUBLIC, {
      withFileTypes: true,
    })
    .filter((file) => file.isFile() && /^[a-f0-9]{32}\.txt$/.test(file.name))
    .map((file) => file.name)
    .filter((filename) => {
      const key = filename.slice(0, -4);

      const content = fs.readFileSync(path.join(CONFIG.PUBLIC, filename), "utf8").trim();

      return content === key;
    });

  if (files.length !== 1) {
    throw new Error("Expected exactly one IndexNow key file");
  }

  return files[0].slice(0, -4);
}

// ==========================================
// VERIFY LIVE KEY
// ==========================================

async function verifyKey(key) {
  const response = await fetch(`${CONFIG.SITE}/${key}.txt`, {
    redirect: "error",
    signal: AbortSignal.timeout(CONFIG.TIMEOUT),
  });

  if (!response.ok) {
    throw new Error(`Key verification HTTP ${response.status}`);
  }

  const content = (await response.text()).trim();

  if (content !== key) {
    throw new Error("Production IndexNow key mismatch");
  }

  console.log("Production key: VERIFIED");
}

// ==========================================
// SUBMIT URL BATCH
// ==========================================

async function submitBatch(key, urls) {
  const response = await fetch(CONFIG.ENDPOINT, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(CONFIG.TIMEOUT),
    body: JSON.stringify({
      host: CONFIG.HOST,
      key,
      keyLocation: `${CONFIG.SITE}/${key}.txt`,
      urlList: urls,
    }),
  });

  console.log(`IndexNow HTTP: ${response.status}`);

  if (response.status !== 200 && response.status !== 202) {
    throw new Error(`IndexNow rejected submission: HTTP ${response.status}`);
  }

  if (response.status === 202) {
    console.log("Received; key validation pending");
  }

  console.log(`Received URLs: ${urls.length}`);

  return response.status;
}

// ==========================================
// SAVE ACCEPTED SUBMISSION HISTORY
// ==========================================

function saveHistory(manifest) {
  validateManifest(manifest);

  fs.mkdirSync(path.dirname(CONFIG.STATE), { recursive: true });

  const temporary = `${CONFIG.STATE}.tmp`;

  fs.writeFileSync(temporary, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  fs.renameSync(temporary, CONFIG.STATE);

  console.log("Submission history: SAVED");
}
function writeRunSummary(status) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;

  if (!summaryPath) return;

  const lines = [
    "## DeafJobs IndexNow Report",
    "",
    "| Metric | Result |",
    "|---|---|",
    `| Status | ${status} |`,
    `| Pending at start | ${runReport.pending ?? "Unavailable"} |`,
    `| Accepted (HTTP 200) | ${runReport.accepted} |`,
    `| Received, key validation pending (HTTP 202) | ${runReport.validationPending} |`,
    `| History saved | ${runReport.historySaved ? "Yes" : "No"} |`,
    `| Report time (UTC) | ${new Date().toISOString()} |`,
    "",
    "Submission does not guarantee search engine indexing.",
    "",
  ];

  try {
    fs.appendFileSync(summaryPath, lines.join("\n"), "utf8");
  } catch {
    console.warn("Unable to write IndexNow run summary.");
  }
}
// ==========================================
// MAIN
// ==========================================

async function main() {
  const live = process.argv.includes("--submit");

  console.log("\nDEAFJOBS INDEXNOW v1.0.0");

  console.log(live ? "Mode: LIVE" : "Mode: DRY RUN");

  const previous = loadHistory();

  const current = validateManifest(createManifest());

  const changes = detectChanges(previous, current);
  runReport.pending = changes.urls.length;
  console.log("Previous URLs:", previous.entries.length);
  console.log("Current URLs:", current.entries.length);
  console.log("New:", changes.added.length);
  console.log("Modified:", changes.modified.length);
  console.log("Removed:", changes.removed.length);
  console.log("Unchanged:", changes.unchanged.length);
  console.log("Pending submissions:", changes.urls.length);

  for (const url of changes.urls) {
    console.log(`PENDING: ${url}`);
  }

  if (!live) {
    console.log("\nDRY RUN: PASS");
    console.log("No API requests or history writes");
    return;
  }

  if (process.env.INDEXNOW_DEPLOYMENT_CONFIRMED !== "true") {
    throw new Error("Successful production deployment required");
  }

  if (changes.urls.length === 0) {
    console.log("No changes. API request skipped.");

    writeRunSummary("Skipped — no changes");

    return;
  }

  const key = findKey();

  await verifyKey(key);

  for (let i = 0; i < changes.urls.length; i += CONFIG.BATCH_SIZE) {
    const batch = changes.urls.slice(i, i + CONFIG.BATCH_SIZE);

    const status = await submitBatch(key, batch);

    if (status === 200) {
      runReport.accepted += batch.length;
    } else if (status === 202) {
      runReport.validationPending += batch.length;
    }
  }

  // Save only after every batch is accepted.
  saveHistory(current);
  runReport.historySaved = true;

  writeRunSummary(
    runReport.validationPending > 0 ? "Received — some key validation pending" : "Successful",
  );
  console.log("\nINDEXNOW SUBMISSION: PASS");
}

module.exports = {
  validateManifest,
  detectChanges,
};

if (require.main === module) {
  main().catch((error) => {
    console.error("\nINDEXNOW: FAIL");
    console.error(error.message);
    if (process.argv.includes("--submit")) {
      writeRunSummary("Failed");
    }
    process.exitCode = 1;
  });
}
