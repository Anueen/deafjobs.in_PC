/**
 * DeafJobs.in
 * Private Document Worker
 * Version 1.5.0
 * Development only
 */

const VERSION = "1.5.0";

const STORAGE_VERSION = "1.4.1";

const DOCUMENT_RETENTION_DAYS = 7;

const MAX_FILE_SIZE = 1024 * 1024;

const DOCUMENT_TYPES = new Set(["resume", "education", "disability", "udid"]);
const PROJECT_ID = "deafjob";

const ALLOWED_ORIGINS = new Set(["http://127.0.0.1:5500", "http://localhost:5500"]);

// ==========================================
// PROTECTED DOCUMENT ENDPOINTS
// VERSION 1.4.1
// ==========================================

const PROTECTED_ENDPOINTS = new Set([
  "/admin/connection-test",

  "/admin/upload-document",

  "/admin/recover-document",

  "/admin/download-document",

  "/admin/audit-logs",

  "/admin/review-document",

  "/admin/delete-document",

  "/admin/restore-document",

  "/admin/deleted-documents",

  "/admin/reconcile-document",

  "/admin/purge-document",
]);

// ==========================================
// CONFIGURATION
// ==========================================

function isConfigured(env) {
  return Boolean(
    env.FIREBASE_PROJECT_ID === PROJECT_ID &&
    env.ENVIRONMENT === "development" &&
    ["true", "false"].includes(env.DOCUMENT_UPLOADS_ENABLED) &&
    typeof env.DOCUMENT_API_SECRET === "string" &&
    env.DOCUMENT_API_SECRET.length >= 32 &&
    /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(
      env.DOCUMENT_SCRIPT_URL || "",
    ),
  );
}

// ==========================================
// CORS AND JSON
// ==========================================

function headers(origin) {
  const result = {
    "Content-Type": "application/json; charset=utf-8",

    "Cache-Control": "private, no-store, max-age=0",

    Pragma: "no-cache",

    "X-Content-Type-Options": "nosniff",

    "X-Frame-Options": "DENY",

    "Referrer-Policy": "no-referrer",

    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",

    Vary: "Origin",
  };

  if (ALLOWED_ORIGINS.has(origin)) {
    result["Access-Control-Allow-Origin"] = origin;

    result["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";

    result["Access-Control-Allow-Headers"] = "Authorization, Content-Type";

    result["Access-Control-Max-Age"] = "600";
  }

  return result;
}

function json(data, status, origin) {
  return new Response(
    JSON.stringify(data),

    {
      status,

      headers: headers(origin),
    },
  );
}

// ==========================================
// FIREBASE ADMIN VERIFICATION
// ==========================================

function decodeJWT(token) {
  const parts = token.split(".");

  if (parts.length !== 3) {
    throw new Error("Invalid token.");
  }

  const base64 = parts[1]

    .replace(/-/g, "+")

    .replace(/_/g, "/");

  const padded = base64.padEnd(
    Math.ceil(base64.length / 4) * 4,

    "=",
  );

  const bytes = Uint8Array.from(
    atob(padded),

    (character) => character.charCodeAt(0),
  );

  return JSON.parse(new TextDecoder().decode(bytes));
}

async function verifyAdmin(request) {
  const authorization = request.headers.get("Authorization") || "";

  if (!authorization.startsWith("Bearer ") || authorization.length > 8192) {
    return false;
  }

  const token = authorization.slice(7);

  let claims;

  try {
    claims = decodeJWT(token);
  } catch {
    return false;
  }

  if (
    claims.aud !== PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    claims.sub.length > 128 ||
    claims.sub.includes("/") ||
    typeof claims.exp !== "number" ||
    claims.exp <= Date.now() / 1000
  ) {
    return false;
  }

  // Firestore validates the Firebase ID token.
  // The decoded claims alone are not trusted.

  const url =
    "https://firestore.googleapis.com/v1/" +
    `projects/${PROJECT_ID}/` +
    "databases/(default)/documents/admins/" +
    encodeURIComponent(claims.sub);

  const response = await fetch(url, {
    method: "GET",

    headers: {
      Authorization: `Bearer ${token}`,
    },

    redirect: "manual",

    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    return false;
  }

  const admin = await response.json();

  return (
    admin.fields?.active?.booleanValue === true && admin.fields?.role?.stringValue === "superadmin"
  );
}

// ==========================================
// HMAC SIGNATURE
// ==========================================

async function createSignature(message, secret) {
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",

    encoder.encode(secret),

    {
      name: "HMAC",

      hash: "SHA-256",
    },

    false,

    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",

    key,

    encoder.encode(message),
  );

  return Array.from(
    new Uint8Array(signature),

    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

// ==========================================
// SIGNED GOOGLE SCRIPT REQUEST
// ==========================================

async function signedStorageRequest(env, action, data = {}) {
  const timestamp = Date.now();

  const nonce = crypto.randomUUID();

  const payload = JSON.stringify(data);

  const message = [action, String(timestamp), nonce, payload].join("\n");

  const signature = await createSignature(
    message,

    env.DOCUMENT_API_SECRET,
  );

  const response = await fetch(
    env.DOCUMENT_SCRIPT_URL,

    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        action,

        timestamp,

        nonce,

        payload,

        signature,
      }),

      redirect: "manual",

      signal: AbortSignal.timeout(30000),
    },
  );

  let finalResponse = response;

  if (response.status === 302 || response.status === 303) {
    const location = response.headers.get("Location");

    if (!location) {
      throw new Error("Missing redirect.");
    }

    const target = new URL(location);

    if (
      target.protocol !== "https:" ||
      target.hostname !== "script.googleusercontent.com" ||
      target.username ||
      target.password ||
      target.port
    ) {
      throw new Error("Unexpected redirect.");
    }

    finalResponse = await fetch(
      target.href,

      {
        method: "GET",

        redirect: "manual",

        signal: AbortSignal.timeout(15000),
      },
    );
  }

  if (!finalResponse.ok) {
    throw new Error("Apps Script HTTP status: " + finalResponse.status);
  }

  const result = await finalResponse.json();

  if (
    !result ||
    result.success !== true ||
    result.version !== STORAGE_VERSION ||
    result.environment !== "development"
  ) {
    throw new Error("STORAGE_RESPONSE_UNCONFIRMED");
  }

  return result;
}

async function testPrivateStorage(env) {
  const result = await signedStorageRequest(
    env,

    "connection-test",
  );

  if (
    result.signatureVerified !== true ||
    result.driveConnected !== true ||
    result.folderRestricted !== true ||
    result.uploadsEnabled !== (env.DOCUMENT_UPLOADS_ENABLED === "true") ||
    result.fileWritten !== false
  ) {
    throw new Error("Storage verification failed.");
  }

  return result;
}

async function verifyTestCandidate(request, candidateId) {
  if (!/^[a-f0-9-]{36}$/.test(candidateId)) {
    return false;
  }

  const url =
    "https://firestore.googleapis.com/v1/" +
    `projects/${PROJECT_ID}/` +
    "databases/(default)/documents/" +
    "candidates_test/" +
    encodeURIComponent(candidateId);

  const response = await fetch(url, {
    headers: {
      Authorization: request.headers.get("Authorization"),
    },

    redirect: "manual",

    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    return false;
  }

  const candidate = await response.json();

  return candidate.fields?.testOnly?.booleanValue === true;
}

// ==========================================
// BASE64 ENCODING
// ==========================================

function encodeBase64(bytes) {
  let binary = "";

  const chunkSize = 8192;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(
        offset,

        offset + chunkSize,
      ),
    );
  }

  return btoa(binary);
}

// ==========================================
// BOUNDED REQUEST BODY
// ==========================================

async function readUploadBody(request) {
  const maximum = MAX_FILE_SIZE + 32768;

  const reader = request.body?.getReader();

  if (!reader) {
    throw new Error("Missing request body.");
  }

  const chunks = [];

  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > maximum) {
        await reader.cancel();

        throw new Error("Request too large.");
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return new Response(
    new Blob(chunks),

    {
      headers: {
        "Content-Type": request.headers.get("Content-Type") || "",
      },
    },
  ).formData();
}

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const FIRESTORE_DOCUMENTS =
  "https://firestore.googleapis.com/v1/" + `projects/${PROJECT_ID}/databases/(default)/documents`;

// ==========================================
// FIRESTORE REQUEST
// ==========================================

async function documentDatabase(request, path, options = {}) {
  return fetch(FIRESTORE_DOCUMENTS + path, {
    ...options,

    headers: {
      "Content-Type": "application/json",

      Authorization: request.headers.get("Authorization"),
    },

    redirect: "manual",

    signal: AbortSignal.timeout(15000),
  });
}

// ==========================================
// VALIDATE DOCUMENT IDENTITY
// ==========================================

function validDocumentIdentity(data) {
  return Boolean(
    data &&
    typeof data.candidateId === "string" &&
    UUID_PATTERN.test(data.candidateId) &&
    typeof data.documentId === "string" &&
    UUID_PATTERN.test(data.documentId) &&
    DOCUMENT_TYPES.has(data.category),
  );
}

// ==========================================
// VERIFY PRIVATE STORAGE METADATA
// ==========================================

function validStorageDocument(data, identity) {
  return Boolean(
    data &&
    data.documentId === identity.documentId &&
    data.candidateId === identity.candidateId &&
    data.category === identity.category &&
    typeof data.driveFileId === "string" &&
    /^[A-Za-z0-9_-]{10,200}$/.test(data.driveFileId) &&
    data.filename === `${identity.category}_${identity.documentId}.pdf` &&
    data.mimeType === "application/pdf" &&
    Number.isInteger(data.bytes) &&
    data.bytes >= 8 &&
    data.bytes <= MAX_FILE_SIZE &&
    typeof data.uploadedAt === "string" &&
    Number.isFinite(Date.parse(data.uploadedAt)),
  );
}

// ==========================================
// FIRESTORE FIELD CONVERSION
// ==========================================

function documentFirestoreFields(data) {
  const fields = {};

  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "boolean") {
      fields[key] = {
        booleanValue: value,
      };
    } else if (Number.isInteger(value)) {
      fields[key] = {
        integerValue: String(value),
      };
    } else {
      fields[key] = {
        stringValue: String(value),
      };
    }
  }

  return fields;
}

function validLifecycleMetadataFields(fields) {
  if (!fields || typeof fields !== "object") {
    return false;
  }

  const lifecycleFields = [
    "lifecycleStatus",
    "lifecycleOperationId",
    "deletedAt",
    "deletedBy",
    "deletionReason",
    "purgeEligibleAt",
    "restoredAt",
    "restoredBy",
    "purgedAt",
    "purgedBy",
  ];

  const version = fields.schemaVersion?.integerValue;

  // Legacy documents must not contain lifecycle fields.

  if (version === "1") {
    return lifecycleFields.every((key) => !Object.hasOwn(fields, key));
  }

  // Reject unknown schema versions.

  if (version !== "2") {
    return false;
  }

  // Schema version 2 requires every lifecycle field.

  if (!lifecycleFields.every((key) => Object.hasOwn(fields, key))) {
    return false;
  }

  const isNull = (key) => fields[key]?.nullValue === null;

  const validUid = (key) => {
    const value = fields[key]?.stringValue;

    return (
      typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/")
    );
  };

  const validTimestamp = (key) =>
    typeof fields[key]?.timestampValue === "string" &&
    Number.isFinite(Date.parse(fields[key].timestampValue));

  const validOperation = () =>
    typeof fields.lifecycleOperationId?.stringValue === "string" &&
    UUID_PATTERN.test(fields.lifecycleOperationId.stringValue);

  const status = fields.lifecycleStatus?.stringValue;

  if (status === "active") {
    if (
      !isNull("deletedAt") ||
      !isNull("deletedBy") ||
      fields.deletionReason?.stringValue !== "" ||
      !isNull("purgeEligibleAt") ||
      !isNull("purgedAt") ||
      !isNull("purgedBy")
    ) {
      return false;
    }

    // Newly migrated active document.

    if (isNull("lifecycleOperationId")) {
      return isNull("restoredAt") && isNull("restoredBy");
    }

    // Previously restored active document.

    return validOperation() && validTimestamp("restoredAt") && validUid("restoredBy");
  }

  if (["deleting", "trashed", "restoring"].includes(status)) {
    return (
      validOperation() &&
      validTimestamp("deletedAt") &&
      validUid("deletedBy") &&
      validLifecycleReason(fields.deletionReason?.stringValue) &&
      isNull("purgeEligibleAt") &&
      isNull("restoredAt") &&
      isNull("restoredBy") &&
      isNull("purgedAt") &&
      isNull("purgedBy")
    );
  }

  // Purging, purged and unknown states are not
  // supported by the current development service.

  return false;
}

// ==========================================
// READ EXISTING DOCUMENT METADATA
// ==========================================

async function getDocumentMetadata(request, documentId) {
  const response = await documentDatabase(
    request,

    "/candidate_documents_test/" + encodeURIComponent(documentId),
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error("METADATA_READ_FAILED");
  }

  const result = await response.json();

  const fields = result.fields || {};

  if (!validLifecycleMetadataFields(fields)) {
    throw new Error("INVALID_LIFECYCLE_METADATA");
  }

  return {
    lifecycleFieldsVerified: true,

    documentId: fields.documentId?.stringValue,

    candidateId: fields.candidateId?.stringValue,

    category: fields.category?.stringValue,
    schemaVersion: Number(fields.schemaVersion?.integerValue),

    lifecycleStatus: fields.lifecycleStatus?.stringValue,

    deletedAt: fields.deletedAt?.timestampValue ?? null,

    deletedBy: fields.deletedBy?.stringValue ?? null,

    deletionReason: fields.deletionReason?.stringValue ?? "",

    restoredAt: fields.restoredAt?.timestampValue ?? null,

    restoredBy: fields.restoredBy?.stringValue ?? null,

    purgedAt: fields.purgedAt?.timestampValue ?? null,

    purgedBy: fields.purgedBy?.stringValue ?? null,

    reviewStatus: fields.reviewStatus?.stringValue,

    uploadedAt: fields.uploadedAt?.timestampValue,

    lifecycleOperationId: fields.lifecycleOperationId?.stringValue ?? null,

    updatedAt: fields.updatedAt?.timestampValue,

    updateTime: result.updateTime,
    driveFileId: fields.driveFileId?.stringValue,

    filename: fields.filename?.stringValue,

    mimeType: fields.mimeType?.stringValue,

    bytes: Number(fields.bytes?.integerValue),

    environment: fields.environment?.stringValue,

    testOnly: fields.testOnly?.booleanValue === true,
  };
}

function isActiveDocumentMetadata(metadata) {
  if (
    !metadata ||
    metadata.lifecycleFieldsVerified !== true ||
    metadata.testOnly !== true ||
    metadata.environment !== "development"
  ) {
    return false;
  }

  if (!validDocumentIdentity(metadata)) {
    return false;
  }

  if (!validStorageDocument(metadata, metadata)) {
    return false;
  }

  if (
    !REVIEW_STATUSES.has(metadata.reviewStatus) ||
    typeof metadata.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(metadata.updatedAt)) ||
    typeof metadata.updateTime !== "string" ||
    !Number.isFinite(Date.parse(metadata.updateTime))
  ) {
    return false;
  }

  // Validated legacy document.

  if (metadata.schemaVersion === 1) {
    return metadata.lifecycleStatus === undefined;
  }

  // Validated lifecycle-enabled document.

  return metadata.schemaVersion === 2 && metadata.lifecycleStatus === "active";
}

// ==========================================
// COMPARE STORAGE AND DATABASE IDENTITY
// ==========================================

function sameStoredDocument(first, second) {
  return [
    "documentId",
    "candidateId",
    "category",
    "driveFileId",
    "filename",
    "mimeType",
    "bytes",
  ].every((key) => first[key] === second[key]);
}

// ==========================================
// SAVE VERIFIED DOCUMENT METADATA
// ==========================================

// ==========================================
// SAVE VERIFIED DOCUMENT METADATA
// VERSION 1.5.0
// ==========================================

async function saveDocumentMetadata(request, document) {
  const existing = await getDocumentMetadata(request, document.documentId);

  if (existing) {
    if (!isActiveDocumentMetadata(existing) || !sameStoredDocument(existing, document)) {
      throw new Error("METADATA_CONFLICT");
    }

    return false;
  }

  const token = request.headers.get("Authorization").slice(7);

  const uid = decodeJWT(token).sub;

  const fields = documentFirestoreFields({
    documentId: document.documentId,

    candidateId: document.candidateId,

    category: document.category,

    driveFileId: document.driveFileId,

    filename: document.filename,

    mimeType: document.mimeType,

    bytes: document.bytes,

    reviewStatus: "pending",

    reviewNotes: "",

    createdBy: uid,

    updatedBy: uid,

    environment: "development",

    testOnly: true,

    schemaVersion: 1,
  });

  fields.uploadedAt = {
    timestampValue: new Date(document.uploadedAt).toISOString(),
  };

  const name =
    `projects/${PROJECT_ID}/databases/(default)/` +
    "documents/candidate_documents_test/" +
    document.documentId;

  if (!(await verifyAdmin(request))) {
    throw new Error("ADMIN_VERIFICATION_FAILED");
  }

  const response = await documentDatabase(
    request,

    ":commit",

    {
      method: "POST",

      body: JSON.stringify({
        writes: [
          {
            update: {
              name,
              fields,
            },

            currentDocument: {
              exists: false,
            },

            updateTransforms: [
              {
                fieldPath: "createdAt",
                setToServerValue: "REQUEST_TIME",
              },

              {
                fieldPath: "updatedAt",
                setToServerValue: "REQUEST_TIME",
              },
            ],
          },
        ],
      }),
    },
  );

  if (!response.ok) {
    const latest = await getDocumentMetadata(request, document.documentId);

    if (isActiveDocumentMetadata(latest) && sameStoredDocument(latest, document)) {
      return false;
    }

    throw new Error("METADATA_WRITE_FAILED");
  }

  const committed = await response.json();

  if (
    !Array.isArray(committed.writeResults) ||
    committed.writeResults.length !== 1 ||
    typeof committed.commitTime !== "string"
  ) {
    throw new Error("METADATA_WRITE_UNCONFIRMED");
  }

  return true;
}

// ==========================================
// BOUNDED JSON REQUEST
// ==========================================

async function readDocumentRequest(request) {
  const contentType = request.headers.get("Content-Type") || "";

  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new Error("INVALID_REQUEST");
  }

  const reader = request.body?.getReader();

  if (!reader) {
    throw new Error("INVALID_REQUEST");
  }

  const chunks = [];

  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > 16384) {
        await reader.cancel();

        throw new Error("INVALID_REQUEST");
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return JSON.parse(await new Blob(chunks).text());
}

// ==========================================
// INTEGRATED DOCUMENT UPLOAD
// VERSION 1.5.0
// ==========================================

async function handleIntegratedUpload(request, env, origin, audit = {}) {
  if (!isConfigured(env)) {
    return json(
      {
        success: false,
        message: "Invalid configuration.",
      },
      503,
      origin,
    );
  }

  if (!uploadsAllowed(env)) {
    audit.knownBlocked = true;
    return json(
      {
        success: false,
        message: "Development uploads are disabled.",
      },
      503,
      origin,
    );
  }

  let identity = null;

  try {
    // Verify administrator.

    if (!(await verifyAdmin(request))) {
      return json(
        {
          success: false,
          message: "Administrator access required.",
        },
        403,
        origin,
      );
    }

    const contentType = request.headers.get("Content-Type") || "";

    if (!contentType.startsWith("multipart/form-data;")) {
      return json(
        {
          success: false,
          message: "Invalid upload format.",
        },
        400,
        origin,
      );
    }

    let form;

    try {
      form = await readUploadBody(request);
    } catch {
      return json(
        {
          success: false,
          message: "Invalid upload request.",
        },
        400,
        origin,
      );
    }

    identity = {
      candidateId: String(form.get("candidateId") || ""),

      documentId: String(form.get("documentId") || ""),

      category: String(form.get("category") || ""),
    };

    const file = form.get("file");

    // Validate document identity and file.

    if (
      form.get("testOnly") !== "true" ||
      !validDocumentIdentity(identity) ||
      !(file instanceof File) ||
      file.type !== "application/pdf" ||
      file.size < 8 ||
      file.size > MAX_FILE_SIZE
    ) {
      return json(
        {
          success: false,
          message: "Select a valid test PDF up to 1 MiB.",
        },
        400,
        origin,
      );
    }

    // Verify development candidate.

    if (!(await verifyTestCandidate(request, identity.candidateId))) {
      return json(
        {
          success: false,
          message: "Test candidate not found.",
        },
        404,
        origin,
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    const header = new TextDecoder().decode(bytes.slice(0, 5));

    if (header !== "%PDF-") {
      return json(
        {
          success: false,
          message: "Invalid PDF file.",
        },
        400,
        origin,
      );
    }
    audit.documentId = identity.documentId;
    audit.candidateId = identity.candidateId;
    // Check whether metadata already exists.
    // If metadata exists, verify the stored PDF

    const existing = await getDocumentMetadata(request, identity.documentId);

    if (
      existing &&
      (!isActiveDocumentMetadata(existing) ||
        existing.candidateId !== identity.candidateId ||
        existing.documentId !== identity.documentId ||
        existing.category !== identity.category)
    ) {
      audit.knownBlocked = true;

      return json(
        {
          success: false,
          message: "Document identity conflict or inactive lifecycle status.",
        },
        409,
        origin,
      );
    }

    // If metadata exists, verify the stored PDF
    // without creating a replacement file.

    let result;

    if (existing) {
      result = await signedStorageRequest(
        env,

        "download-test",

        {
          ...identity,
          testOnly: true,
        },
      );

      if (
        result.testOnly !== true ||
        result.fileWritten !== false ||
        result.productionWritten !== false ||
        !validStorageDocument(result.document, identity) ||
        !sameStoredDocument(existing, result.document) ||
        typeof result.base64 !== "string" ||
        result.base64.length > Math.ceil(MAX_FILE_SIZE / 3) * 4
      ) {
        throw new Error("EXISTING_DOCUMENT_VERIFICATION_FAILED");
      }

      const storedBytes = Uint8Array.from(
        atob(result.base64),

        (character) => character.charCodeAt(0),
      );

      if (
        storedBytes.length !== existing.bytes ||
        storedBytes.length !== bytes.length ||
        !storedBytes.every((byte, index) => byte === bytes[index])
      ) {
        return json(
          {
            success: false,
            message: "Document content conflict.",
          },
          409,
          origin,
        );
      }

      const latest = await getDocumentMetadata(request, identity.documentId);

      if (
        !isActiveDocumentMetadata(latest) ||
        typeof existing.updateTime !== "string" ||
        latest.updateTime !== existing.updateTime ||
        !sameStoredDocument(latest, existing) ||
        !(await verifyAdmin(request))
      ) {
        audit.knownBlocked = true;

        return json(
          {
            success: false,

            message: "Document changed during verification. Refresh and retry.",
          },
          409,
          origin,
        );
      }

      return json(
        {
          success: true,

          version: VERSION,

          environment: "development",

          testOnly: true,

          documentId: identity.documentId,

          fileWritten: false,

          alreadyStored: true,

          metadataWritten: false,

          metadataConfirmed: true,

          productionWritten: false,

          message: "Document already registered.",
        },
        200,
        origin,
      );
    }

    // Store the PDF using the stable document ID.
    // Apps Script v1.3 verifies identical retries.

    result = await signedStorageRequest(
      env,

      "upload-test",

      {
        ...identity,

        testOnly: true,

        base64: encodeBase64(bytes),
      },
    );

    const newFile = result.fileWritten === true && result.alreadyStored === false;

    const existingFile = result.fileWritten === false && result.alreadyStored === true;

    if (
      result.version !== STORAGE_VERSION ||
      result.testOnly !== true ||
      result.productionWritten !== false ||
      (!newFile && !existingFile) ||
      !validStorageDocument(result.document, identity) ||
      result.document.bytes !== bytes.length
    ) {
      throw new Error("STORAGE_CONFIRMATION_FAILED");
    }

    // Automatically register Firestore metadata.

    const metadataCreated = await saveDocumentMetadata(request, result.document);

    const confirmedMetadata = await getDocumentMetadata(request, identity.documentId);

    if (
      !isActiveDocumentMetadata(confirmedMetadata) ||
      !sameStoredDocument(confirmedMetadata, result.document) ||
      !(await verifyAdmin(request))
    ) {
      throw new Error("FINAL_UPLOAD_VERIFICATION_FAILED");
    }

    return json(
      {
        success: true,

        version: VERSION,

        environment: "development",

        testOnly: true,

        documentId: identity.documentId,

        fileWritten: newFile,

        alreadyStored: existingFile,

        metadataWritten: metadataCreated,

        metadataConfirmed: true,

        productionWritten: false,

        message: "Private PDF uploaded and registered successfully.",
      },
      metadataCreated ? 201 : 200,
      origin,
    );
  } catch (error) {
    console.error("INTEGRATED_UPLOAD_FAILED");

    // Never automatically delete a PDF when
    // Firestore metadata saving is uncertain.

    return json(
      {
        success: false,

        documentId: identity?.documentId || null,

        retrySameDocument: true,

        message:
          "Upload could not be confirmed. Retry using the same document ID and original PDF.",
      },
      502,
      origin,
    );
  }
}

// ==========================================
// RECOVER EXISTING PRIVATE DOCUMENT
// ==========================================

async function handleDocumentRecovery(request, env, origin, audit = {}) {
  // Recovery can create Firestore metadata.
  // Apply the same safety restrictions as uploads.

  if (!uploadsAllowed(env)) {
    audit.knownBlocked = true;

    return json(
      {
        success: false,
        version: VERSION,
        environment: "development",
        message: "Development document recovery is disabled.",
      },
      503,
      origin,
    );
  }

  try {
    if (!(await verifyAdmin(request))) {
      return json(
        {
          success: false,
          message: "Administrator access required.",
        },
        403,
        origin,
      );
    }

    let identity;

    try {
      identity = await readDocumentRequest(request);
    } catch {
      return json(
        {
          success: false,
          message: "Invalid document request.",
        },
        400,
        origin,
      );
    }

    if (!validDocumentIdentity(identity)) {
      return json(
        {
          success: false,
          message: "Invalid document identity.",
        },
        400,
        origin,
      );
    }

    if (!(await verifyTestCandidate(request, identity.candidateId))) {
      return json(
        {
          success: false,
          message: "Test candidate not found.",
        },
        404,
        origin,
      );
    }
    audit.documentId = identity.documentId;
    audit.candidateId = identity.candidateId;
    // Verify the actual file in private Drive.
    // Never accept a client-supplied Drive file ID.
    const existing = await getDocumentMetadata(
      request,

      identity.documentId,
    );

    if (existing && !isActiveDocumentMetadata(existing)) {
      audit.knownBlocked = true;

      return json(
        {
          success: false,

          message: "Inactive document metadata cannot be recovered.",
        },
        409,
        origin,
      );
    }
    const result = await signedStorageRequest(
      env,

      "inspect-test",

      {
        testOnly: true,

        candidateId: identity.candidateId,

        documentId: identity.documentId,

        category: identity.category,
      },
    );

    if (
      result.testOnly !== true ||
      result.fileWritten !== false ||
      result.productionWritten !== false ||
      !validStorageDocument(result.document, identity)
    ) {
      throw new Error("STORAGE_VERIFICATION_FAILED");
    }

    const created = await saveDocumentMetadata(request, result.document);

    const confirmedMetadata = await getDocumentMetadata(request, identity.documentId);

    if (
      !isActiveDocumentMetadata(confirmedMetadata) ||
      !sameStoredDocument(confirmedMetadata, result.document) ||
      !(await verifyAdmin(request))
    ) {
      throw new Error("FINAL_RECOVERY_VERIFICATION_FAILED");
    }

    return json(
      {
        success: true,

        version: VERSION,

        environment: "development",

        testOnly: true,

        metadataWritten: created,

        alreadyRegistered: !created,

        fileWritten: false,

        productionWritten: false,

        documentId: identity.documentId,

        message: created
          ? "Document metadata recovered successfully."
          : "Document metadata already exists.",
      },
      created ? 201 : 200,
      origin,
    );
  } catch (error) {
    console.error("DOCUMENT RECOVERY FAILED");

    return json(
      {
        success: false,

        message: "Document recovery could not be confirmed. Check Firestore before retrying.",
      },
      502,
      origin,
    );
  }
}

// ==========================================
// SECURE PDF DOWNLOAD
// ==========================================

async function handleDocumentDownload(request, env, origin, audit = {}) {
  try {
    // Verify administrator.

    if (!(await verifyAdmin(request))) {
      return json(
        {
          success: false,
          message: "Administrator access required.",
        },
        403,
        origin,
      );
    }

    // Validate request.

    let identity;

    try {
      identity = await readDocumentRequest(request);
    } catch {
      return json(
        {
          success: false,
          message: "Invalid document request.",
        },
        400,
        origin,
      );
    }

    if (!validDocumentIdentity(identity)) {
      return json(
        {
          success: false,
          message: "Invalid document identity.",
        },
        400,
        origin,
      );
    }

    // Read Firestore metadata.

    const metadata = await getDocumentMetadata(request, identity.documentId);

    // Verify document identity.

    if (
      !metadata ||
      metadata.testOnly !== true ||
      metadata.environment !== "development" ||
      metadata.documentId !== identity.documentId ||
      metadata.candidateId !== identity.candidateId ||
      metadata.category !== identity.category ||
      !(await verifyTestCandidate(request, identity.candidateId))
    ) {
      return json(
        {
          success: false,
          message: "Document not found.",
        },
        404,
        origin,
      );
    }

    // Register verified audit identity.

    audit.documentId = identity.documentId;
    audit.candidateId = identity.candidateId;

    // ==========================================
    // LIFECYCLE ACCESS PROTECTION
    // ==========================================

    if (!isActiveDocumentMetadata(metadata)) {
      audit.knownBlocked = true;

      return json(
        {
          success: false,
          message: "Document is not active.",
        },
        409,
        origin,
      );
    }

    // Retrieve private PDF.

    const result = await signedStorageRequest(env, "download-test", {
      testOnly: true,
      candidateId: identity.candidateId,
      documentId: identity.documentId,
      category: identity.category,
    });

    // Verify storage response.

    if (
      result.version !== STORAGE_VERSION ||
      result.testOnly !== true ||
      result.fileWritten !== false ||
      result.productionWritten !== false ||
      !validStorageDocument(result.document, identity) ||
      !sameStoredDocument(metadata, result.document) ||
      typeof result.base64 !== "string" ||
      result.base64.length > Math.ceil(MAX_FILE_SIZE / 3) * 4
    ) {
      throw new Error("DOCUMENT_VERIFICATION_FAILED");
    }

    // Decode PDF.

    const bytes = Uint8Array.from(atob(result.base64), (character) => character.charCodeAt(0));

    // Verify PDF integrity.

    if (
      bytes.length !== metadata.bytes ||
      bytes.length > MAX_FILE_SIZE ||
      new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
    ) {
      throw new Error("INVALID_PDF");
    }

    // ==========================================
    // FINAL LIFECYCLE AND AUTHORIZATION RECHECK
    // ==========================================

    const latest = await getDocumentMetadata(request, identity.documentId);

    if (
      !isActiveDocumentMetadata(latest) ||
      typeof metadata.updateTime !== "string" ||
      latest.updateTime !== metadata.updateTime ||
      !sameStoredDocument(latest, metadata)
    ) {
      audit.knownBlocked = true;

      return json(
        {
          success: false,
          message: "Document changed during download. Refresh and retry.",
        },
        409,
        origin,
      );
    }

    if (!(await verifyAdmin(request))) {
      audit.knownBlocked = true;

      return json(
        {
          success: false,
          message: "Administrator access required.",
        },
        403,
        origin,
      );
    }

    // Return verified private PDF.

    return new Response(bytes, {
      status: 200,

      headers: {
        ...headers(origin),

        "Content-Type": "application/pdf",

        "Content-Disposition": `attachment; filename="${metadata.filename}"`,

        "Cache-Control": "private, no-store",

        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("DOCUMENT_DOWNLOAD_FAILED");

    return json(
      {
        success: false,
        message: "Unable to retrieve private document.",
      },
      502,
      origin,
    );
  }
}

// ==========================================
// CENTRALIZED ADMIN AUTHORIZATION
// VERSION 1.4.1
// ==========================================

async function authorizeDocumentRequest(request, env, origin) {
  if (!ALLOWED_ORIGINS.has(origin)) {
    return json(
      {
        success: false,

        message: "Development origin required.",
      },
      403,
      origin,
    );
  }

  if (request.method !== "POST") {
    return json(
      {
        success: false,

        message: "Method not allowed.",
      },
      405,
      origin,
    );
  }

  const authorization = request.headers.get("Authorization") || "";

  if (
    !authorization.startsWith("Bearer ") ||
    authorization.length <= 7 ||
    authorization.length > 8192
  ) {
    console.warn(
      JSON.stringify({
        event: "DOCUMENT_ACCESS_DENIED",

        reason: "MISSING_OR_INVALID_AUTHORIZATION",

        environment: "development",
      }),
    );

    return json(
      {
        success: false,

        message: "Authentication required.",
      },
      401,
      origin,
    );
  }

  try {
    const authorized = await verifyAdmin(request);

    if (!authorized) {
      console.warn(
        JSON.stringify({
          event: "DOCUMENT_ACCESS_DENIED",

          reason: "ADMIN_VERIFICATION_FAILED",

          environment: "development",
        }),
      );

      return json(
        {
          success: false,

          message: "Administrator access required.",
        },
        403,
        origin,
      );
    }
  } catch {
    console.error(
      JSON.stringify({
        event: "DOCUMENT_AUTH_SERVICE_ERROR",

        environment: "development",
      }),
    );

    return json(
      {
        success: false,

        message: "Unable to verify administrator access.",
      },
      503,
      origin,
    );
  }

  if (!isConfigured(env)) {
    return json(
      {
        success: false,

        message: "Document service unavailable.",
      },
      503,
      origin,
    );
  }

  // Null means authorization succeeded.

  return null;
}

// ==========================================
// ADMINISTRATOR AUDIT LOGGING
// VERSION 1.4.3
// ==========================================

const AUDIT_ACTIONS = Object.freeze({
  "/admin/upload-document": "DOCUMENT_UPLOAD",

  "/admin/download-document": "DOCUMENT_DOWNLOAD",

  "/admin/recover-document": "DOCUMENT_RECOVERY",

  "/admin/connection-test": "STORAGE_CONNECTION",

  "/admin/review-document": "DOCUMENT_REVIEW",

  "/admin/delete-document": "DOCUMENT_DELETE",

  "/admin/restore-document": "DOCUMENT_RESTORE",

  "/admin/deleted-documents": "DOCUMENT_DELETED_LIST",

  "/admin/reconcile-document": "DOCUMENT_RECONCILE",

  "/admin/purge-document": "DOCUMENT_PURGE",
});

const AUDIT_RESULTS = new Set(["started", "success", "denied", "failed", "unconfirmed"]);

const AUDIT_FILTER_ACTIONS = new Set([
  ...Object.values(AUDIT_ACTIONS),
  "ACCESS_DENIED",
  "AUDIT_PROTECTION_TEST",
]);

function validAuditReference(value) {
  return typeof value === "string" && UUID_PATTERN.test(value) ? value : null;
}

const REVIEW_STATUSES = new Set(["pending", "approved", "rejected"]);

function validReviewStatus(value) {
  return REVIEW_STATUSES.has(value) ? value : null;
}

async function getReviewBackendToken(env) {
  // Validate restricted development configuration.

  if (
    env.FIREBASE_PROJECT_ID !== PROJECT_ID ||
    env.ENVIRONMENT !== "development" ||
    typeof env.FIREBASE_API_KEY !== "string" ||
    !env.FIREBASE_API_KEY ||
    typeof env.REVIEW_AUTH_EMAIL !== "string" ||
    !env.REVIEW_AUTH_EMAIL ||
    typeof env.REVIEW_AUTH_PASSWORD !== "string" ||
    !env.REVIEW_AUTH_PASSWORD ||
    typeof env.REVIEW_AUTH_UID !== "string" ||
    !env.REVIEW_AUTH_UID
  ) {
    throw new Error("REVIEW_AUTH_NOT_CONFIGURED");
  }

  const url =
    "https://identitytoolkit.googleapis.com/v1/" +
    "accounts:signInWithPassword?key=" +
    encodeURIComponent(env.FIREBASE_API_KEY);

  let response;

  // Authenticate restricted backend identity.

  try {
    response = await fetch(url, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        email: env.REVIEW_AUTH_EMAIL,
        password: env.REVIEW_AUTH_PASSWORD,
        returnSecureToken: true,
      }),

      redirect: "manual",

      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    console.error("REVIEW_AUTH_REQUEST_ERROR", {
      errorType: error instanceof TypeError ? "TypeError" : "OtherError",

      timeoutSupported: typeof AbortSignal.timeout === "function",
    });

    throw new Error("REVIEW_AUTH_REQUEST_FAILED");
  }

  // Never forward credentials to redirected URLs.

  if (response.status >= 300 && response.status < 400) {
    console.error("REVIEW_AUTH_REDIRECT_BLOCKED", {
      httpStatus: response.status,
    });

    throw new Error("REVIEW_AUTH_REDIRECT_BLOCKED");
  }

  // Safely report Firebase authentication failures.

  if (!response.ok) {
    let errorCode = "UNKNOWN_AUTH_ERROR";

    try {
      const error = await response.json();

      const rawCode = error?.error?.message;

      if (typeof rawCode === "string") {
        const code = rawCode.split(" ")[0];

        if (/^[A-Z0-9_]{1,80}$/.test(code)) {
          errorCode = code;
        }
      }
    } catch {
      // Never log raw authentication responses.
    }

    console.error("REVIEW_AUTH_FAILED", {
      httpStatus: response.status,
      errorCode,
    });

    throw new Error("REVIEW_AUTH_FAILED");
  }

  // Validate the authentication response.

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error("REVIEW_AUTH_RESPONSE_INVALID");
  }

  if (
    !result ||
    result.localId !== env.REVIEW_AUTH_UID ||
    typeof result.idToken !== "string" ||
    !result.idToken
  ) {
    throw new Error("REVIEW_IDENTITY_MISMATCH");
  }

  // Validate backend token claims.

  let claims;

  try {
    claims = decodeJWT(result.idToken);
  } catch {
    throw new Error("INVALID_REVIEW_TOKEN");
  }

  if (
    !claims ||
    claims.sub !== env.REVIEW_AUTH_UID ||
    claims.aud !== PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
    claims.email !== env.REVIEW_AUTH_EMAIL ||
    claims.firebase?.sign_in_provider !== "password" ||
    typeof claims.exp !== "number" ||
    claims.exp <= Date.now() / 1000
  ) {
    throw new Error("INVALID_REVIEW_TOKEN");
  }

  return result.idToken;
}

// ==========================================
// DOCUMENT LIFECYCLE CONFIGURATION
// VERSION 1.5.0
// ==========================================

const LIFECYCLE_STATUSES = new Set([
  "active",

  "deleting",

  "trashed",

  "restoring",

  "purging",

  "purged",
]);

const LIFECYCLE_AUTH_UID = "4KuGpJ0NJic82a3pwxQJkzbM9al2";

const LIFECYCLE_AUTH_EMAIL = "document-lifecycle-dev@deafjobs.in";

function isLifecycleConfigured(env) {
  return Boolean(
    isConfigured(env) &&
    typeof env.FIREBASE_API_KEY === "string" &&
    env.FIREBASE_API_KEY.length > 0 &&
    env.LIFECYCLE_AUTH_EMAIL === LIFECYCLE_AUTH_EMAIL &&
    env.LIFECYCLE_AUTH_UID === LIFECYCLE_AUTH_UID &&
    typeof env.LIFECYCLE_AUTH_PASSWORD === "string" &&
    env.LIFECYCLE_AUTH_PASSWORD.length > 0 &&
    [
      env.DOCUMENT_DELETIONS_ENABLED,

      env.DOCUMENT_RESTORES_ENABLED,

      env.DOCUMENT_PURGES_ENABLED,

      env.DOCUMENT_REVIEWS_ENABLED,
    ].every((value) => ["true", "false"].includes(value)) &&
    env.DOCUMENT_RETENTION_DAYS === "7",
  );
}

// ==========================================
// RESTRICTED LIFECYCLE AUTHENTICATION
// ==========================================

async function getLifecycleBackendToken(env) {
  if (!isLifecycleConfigured(env)) {
    throw new Error("LIFECYCLE_AUTH_NOT_CONFIGURED");
  }

  const response = await fetch(
    "https://identitytoolkit.googleapis.com/v1/" +
      "accounts:signInWithPassword?key=" +
      encodeURIComponent(env.FIREBASE_API_KEY),

    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        email: env.LIFECYCLE_AUTH_EMAIL,

        password: env.LIFECYCLE_AUTH_PASSWORD,

        returnSecureToken: true,
      }),

      redirect: "manual",

      signal: AbortSignal.timeout(15000),
    },
  );

  if (!response.ok) {
    throw new Error("LIFECYCLE_AUTH_FAILED");
  }

  const result = await response.json();

  if (
    result.localId !== LIFECYCLE_AUTH_UID ||
    typeof result.idToken !== "string" ||
    !result.idToken
  ) {
    throw new Error("LIFECYCLE_IDENTITY_MISMATCH");
  }

  const claims = decodeJWT(result.idToken);

  if (
    claims.sub !== LIFECYCLE_AUTH_UID ||
    claims.email !== LIFECYCLE_AUTH_EMAIL ||
    claims.aud !== PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
    claims.firebase?.sign_in_provider !== "password" ||
    typeof claims.exp !== "number" ||
    claims.exp <= Date.now() / 1000
  ) {
    throw new Error("INVALID_LIFECYCLE_TOKEN");
  }

  return result.idToken;
}

function validLifecycleStatus(value) {
  return LIFECYCLE_STATUSES.has(value) ? value : null;
}

async function writeAuditLog(env, entry) {
  if (!env.AUDIT_DB) {
    throw new Error("AUDIT_DATABASE_UNAVAILABLE");
  }

  if (!AUDIT_RESULTS.has(entry.result)) {
    throw new Error("INVALID_AUDIT_RESULT");
  }

  const result = await env.AUDIT_DB.prepare(
    `

    INSERT INTO audit_logs (

      event_id,
      request_id,
      administrator_uid,
      action,
      document_id,
      candidate_id,
      result,
      http_status,
      environment,
      worker_version,
      previous_review_status,
      new_review_status,
      lifecycle_operation_id,
      previous_lifecycle_status,
      new_lifecycle_status

    )

    VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?
    )

  `,
  )

    .bind(
      crypto.randomUUID(),

      entry.requestId,

      entry.uid || null,

      entry.action,

      validAuditReference(entry.documentId),

      validAuditReference(entry.candidateId),

      entry.result,

      entry.httpStatus ?? null,

      "development",

      VERSION,

      validReviewStatus(entry.previousReviewStatus),

      validReviewStatus(entry.newReviewStatus),

      validAuditReference(entry.lifecycleOperationId),

      validLifecycleStatus(entry.previousLifecycleStatus),

      validLifecycleStatus(entry.newLifecycleStatus),
    )

    .run();

  if (!result.success) {
    throw new Error("AUDIT_WRITE_FAILED");
  }
}

function getAuditResult(status, knownBlocked = false) {
  if (status >= 200 && status < 300) {
    return "success";
  }

  if (status === 401 || status === 403) {
    return "denied";
  }

  if (knownBlocked) {
    return "failed";
  }

  if (status >= 500) {
    return "unconfirmed";
  }

  return "failed";
}

async function runAuditedOperation(request, env, origin, action, handler) {
  const requestId = crypto.randomUUID();

  // Central authorization must succeed first.

  const token = request.headers.get("Authorization").slice(7);

  const uid = decodeJWT(token).sub;

  const audit = {
    requestId,

    documentId: null,

    candidateId: null,

    previousReviewStatus: null,

    newReviewStatus: null,

    lifecycleOperationId: null,

    previousLifecycleStatus: null,

    newLifecycleStatus: null,

    knownBlocked: false,
  };

  // Fail closed if initial auditing is unavailable.

  try {
    await writeAuditLog(env, {
      requestId,
      uid,
      action,
      result: "started",
    });
  } catch {
    console.error("AUDIT_START_FAILED");

    return json(
      {
        success: false,
        message: "Security audit service unavailable.",
      },
      503,
      origin,
    );
  }

  let response;

  try {
    response = await handler(audit);
  } catch {
    response = json(
      {
        success: false,
        message: "Operation could not be confirmed.",
      },
      502,
      origin,
    );
  }

  const knownBlocked =
    audit.knownBlocked === true ||
    (action === "DOCUMENT_UPLOAD" &&
      env.DOCUMENT_UPLOADS_ENABLED !== "true" &&
      response.status === 503);

  // Record the final result.

  try {
    await writeAuditLog(env, {
      requestId,

      uid,

      action,

      documentId: audit.documentId,

      candidateId: audit.candidateId,

      previousReviewStatus: audit.previousReviewStatus,

      newReviewStatus: audit.newReviewStatus,

      lifecycleOperationId: audit.lifecycleOperationId,

      previousLifecycleStatus: audit.previousLifecycleStatus,

      newLifecycleStatus: audit.newLifecycleStatus,

      result: getAuditResult(response.status, knownBlocked),

      httpStatus: response.status,
    });
  } catch {
    console.error("AUDIT_COMPLETION_FAILED");

    return json(
      {
        success: false,
        requestId,
        documentId: audit.documentId,

        retrySameDocument: action === "DOCUMENT_UPLOAD",

        message: "Operation result could not be audited. " + "Check its status before retrying.",
      },
      503,
      origin,
    );
  }

  return response;
}

// ==========================================
// AUDITED DOCUMENT REVIEW
// VERSION 1.4.4
// ==========================================

async function handleDocumentReview(request, env, origin, audit) {
  const reply = (message, status) =>
    json(
      {
        success: false,
        version: VERSION,
        environment: "development",
        message,
      },
      status,
      origin,
    );

  // Development review safety switch.

  if (!reviewsAllowed(env)) {
    audit.knownBlocked = true;

    return reply("Development document reviews are disabled.", 503);
  }

  let data;

  try {
    data = await readDocumentRequest(request);
  } catch {
    return reply("Invalid review request.", 400);
  }

  // Validate the complete request.

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !validDocumentIdentity(data) ||
    !REVIEW_STATUSES.has(data.reviewStatus) ||
    typeof data.reviewNotes !== "string" ||
    data.reviewNotes.length > 2000 ||
    typeof data.expectedUpdatedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(data.expectedUpdatedAt) ||
    !Number.isFinite(Date.parse(data.expectedUpdatedAt))
  ) {
    return reply("Invalid review information.", 400);
  }

  const { candidateId, documentId, category, reviewStatus, reviewNotes, expectedUpdatedAt } = data;

  audit.documentId = documentId;
  audit.candidateId = candidateId;
  let reviewStage = "CANDIDATE_VALIDATION";

  try {
    // Confirm development candidate.

    if (!(await verifyTestCandidate(request, candidateId))) {
      return reply("Test candidate not found.", 404);
    }

    // Read metadata using the verified administrator.

    const path = "/candidate_documents_test/" + encodeURIComponent(documentId);

    const response = await documentDatabase(request, path);

    if (response.status === 404) {
      return reply("Document not found.", 404);
    }

    if (!response.ok) {
      throw new Error("REVIEW_READ_FAILED");
    }

    const current = await response.json();

    const fields = current.fields || {};

    // Verify document ownership and environment.

    if (
      fields.documentId?.stringValue !== documentId ||
      fields.candidateId?.stringValue !== candidateId ||
      fields.category?.stringValue !== category ||
      fields.environment?.stringValue !== "development" ||
      fields.testOnly?.booleanValue !== true ||
      !validLifecycleMetadataFields(fields) ||
      !(
        fields.schemaVersion?.integerValue === "1" ||
        (fields.schemaVersion?.integerValue === "2" &&
          fields.lifecycleStatus?.stringValue === "active")
      ) ||
      !validStorageDocument(
        {
          documentId: fields.documentId?.stringValue,
          candidateId: fields.candidateId?.stringValue,
          category: fields.category?.stringValue,
          driveFileId: fields.driveFileId?.stringValue,
          filename: fields.filename?.stringValue,
          mimeType: fields.mimeType?.stringValue,
          bytes: Number(fields.bytes?.integerValue),
          uploadedAt: fields.uploadedAt?.timestampValue,
        },
        data,
      ) ||
      !REVIEW_STATUSES.has(fields.reviewStatus?.stringValue)
    ) {
      return reply("Invalid document identity.", 409);
    }

    audit.previousReviewStatus = fields.reviewStatus.stringValue;

    audit.newReviewStatus = reviewStatus;

    // Preserve sub-millisecond timestamp precision.

    const normalizeTimestamp = (value) => {
      if (typeof value !== "string") return null;

      const match = value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/);

      if (!match) return null;

      return match[1] + "." + (match[2] || "").padEnd(9, "0") + "Z";
    };

    const expected = normalizeTimestamp(expectedUpdatedAt);

    const actual = normalizeTimestamp(fields.updatedAt?.timestampValue);

    if (!expected || !actual || expected !== actual || typeof current.updateTime !== "string") {
      return reply("Review has changed. Refresh before editing.", 409);
    }

    // Avoid unnecessary writes.

    if (
      fields.reviewStatus.stringValue === reviewStatus &&
      fields.reviewNotes?.stringValue === reviewNotes
    ) {
      return reply("No review changes detected.", 409);
    }

    // Authenticate the restricted backend account.
    reviewStage = "BACKEND_AUTHENTICATION";

    const backendToken = await getReviewBackendToken(env);

    reviewStage = "ADMIN_RECHECK";

    // Recheck administrator authorization before writing.

    if (!(await verifyAdmin(request))) {
      return reply("Administrator access required.", 403);
    }

    const uid = decodeJWT(request.headers.get("Authorization").slice(7)).sub;

    const name =
      `projects/${PROJECT_ID}/databases/(default)/` +
      `documents/candidate_documents_test/${documentId}`;
    reviewStage = "PRE_WRITE_AUDIT";
    // Record the intended transition before mutation.
    // If this audit fails, no review write is attempted.

    await writeAuditLog(env, {
      requestId: audit.requestId,
      uid,
      action: "DOCUMENT_REVIEW",
      documentId,
      candidateId,
      previousReviewStatus: audit.previousReviewStatus,
      newReviewStatus: reviewStatus,
      result: "started",
    });
    reviewStage = "FIRESTORE_COMMIT";
    // Commit only permitted review fields.
    // updateTime prevents concurrent overwrites.

    const commit = await fetch(FIRESTORE_DOCUMENTS + ":commit", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${backendToken}`,
      },

      body: JSON.stringify({
        writes: [
          {
            update: {
              name,

              fields: {
                reviewStatus: {
                  stringValue: reviewStatus,
                },

                reviewNotes: {
                  stringValue: reviewNotes,
                },

                updatedBy: {
                  stringValue: uid,
                },
              },
            },

            updateMask: {
              fieldPaths: ["reviewStatus", "reviewNotes", "updatedBy"],
            },

            currentDocument: {
              updateTime: current.updateTime,
            },

            updateTransforms: [
              {
                fieldPath: "updatedAt",
                setToServerValue: "REQUEST_TIME",
              },
            ],
          },
        ],
      }),

      redirect: "manual",

      signal: AbortSignal.timeout(15000),
    });

    if (!commit.ok) {
      let errorStatus = "";

      try {
        const error = await commit.json();
        errorStatus = error.error?.status || "";
      } catch {}

      if (
        errorStatus === "FAILED_PRECONDITION" ||
        errorStatus === "ABORTED" ||
        errorStatus === "NOT_FOUND"
      ) {
        return reply("Document changed. Refresh before retrying.", 409);
      }

      if (errorStatus === "PERMISSION_DENIED" || errorStatus === "UNAUTHENTICATED") {
        audit.knownBlocked = true;

        return reply("Restricted review authorization failed.", 503);
      }

      throw new Error("REVIEW_COMMIT_UNCONFIRMED");
    }

    const committed = await commit.json();

    if (
      !Array.isArray(committed.writeResults) ||
      committed.writeResults.length !== 1 ||
      typeof committed.commitTime !== "string"
    ) {
      throw new Error("REVIEW_RESULT_UNCONFIRMED");
    }

    return json(
      {
        success: true,
        version: VERSION,
        environment: "development",
        testOnly: true,
        requestId: audit.requestId,
        candidateId,
        documentId,
        previousReviewStatus: audit.previousReviewStatus,
        reviewStatus,
        reviewWritten: true,
        fileWritten: false,
        productionWritten: false,
        message: "Document review saved successfully.",
      },
      200,
      origin,
    );
  } catch (error) {
    const allowedErrors = new Set([
      "REVIEW_AUTH_NOT_CONFIGURED",
      "REVIEW_AUTH_FAILED",
      "REVIEW_AUTH_REQUEST_FAILED",
      "REVIEW_AUTH_REDIRECT_BLOCKED",
      "REVIEW_AUTH_RESPONSE_INVALID",
      "REVIEW_IDENTITY_MISMATCH",
      "INVALID_REVIEW_TOKEN",
      "Invalid token.",
      "REVIEW_READ_FAILED",
      "AUDIT_DATABASE_UNAVAILABLE",
      "INVALID_AUDIT_RESULT",
      "AUDIT_WRITE_FAILED",
      "REVIEW_COMMIT_UNCONFIRMED",
      "REVIEW_RESULT_UNCONFIRMED",
    ]);

    const allowedNames = new Set([
      "Error",
      "TypeError",
      "ReferenceError",
      "SyntaxError",
      "TimeoutError",
      "AbortError",
      "InvalidCharacterError",
      "RangeError",
    ]);

    const errorCode = allowedErrors.has(error?.message) ? error.message : "UNEXPECTED_REVIEW_ERROR";

    const errorType = allowedNames.has(error?.name) ? error.name : "UnknownError";

    console.error("DOCUMENT_REVIEW_UNCONFIRMED", {
      requestId: audit.requestId,
      reviewStage,
      errorType,
      errorCode,
    });

    return reply(
      "Review could not be confirmed. " + "Refresh the document and check audit history.",
      502,
    );
  }
}

// ==========================================
// PROTECTED AUDIT READING API
// ==========================================

async function handleAuditLogs(request, env, origin) {
  if (!env.AUDIT_DB) {
    return json(
      {
        success: false,
        message: "Audit database unavailable.",
      },
      503,
      origin,
    );
  }

  let data;

  try {
    data = await readDocumentRequest(request);

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("INVALID_REQUEST");
    }
  } catch {
    return json(
      {
        success: false,
        message: "Invalid audit request.",
      },
      400,
      origin,
    );
  }

  const limit = data.limit ?? 20;
  const page = data.page ?? 1;
  const action = data.action ?? "all";
  const result = data.result ?? "all";

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 200 ||
    (action !== "all" && !AUDIT_FILTER_ACTIONS.has(action)) ||
    (result !== "all" && !AUDIT_RESULTS.has(result))
  ) {
    return json(
      {
        success: false,
        message: "Invalid audit filters.",
      },
      400,
      origin,
    );
  }

  const conditions = ["environment = ?"];

  const values = ["development"];

  if (action !== "all") {
    conditions.push("action = ?");
    values.push(action);
  }

  if (result !== "all") {
    conditions.push("result = ?");
    values.push(result);
  }

  const where = conditions.join(" AND ");

  const offset = (page - 1) * limit;

  try {
    const count = await env.AUDIT_DB.prepare(
      `
      SELECT COUNT(*) AS total
      FROM audit_logs
      WHERE ${where}
    `,
    )
      .bind(...values)
      .first();

    const records = await env.AUDIT_DB.prepare(
      `
      SELECT
        event_id,
        request_id,
        administrator_uid,
        action,
        document_id,
        candidate_id,
        result,
        http_status,
        environment,
        worker_version,
        created_at,
        previous_review_status,
        new_review_status,
        lifecycle_operation_id,
        previous_lifecycle_status,
        new_lifecycle_status
      FROM audit_logs
      WHERE ${where}
      ORDER BY created_at DESC, event_id DESC
      LIMIT ? OFFSET ?
    `,
    )
      .bind(...values, limit, offset)
      .all();

    const summary = await env.AUDIT_DB.prepare(
      `
      SELECT
        result,
        COUNT(*) AS total
      FROM audit_logs
      WHERE environment = ?
      AND action != ?
      GROUP BY result
    `,
    )
      .bind("development", "AUDIT_PROTECTION_TEST")
      .all();

    if (!records.success || !summary.success) {
      throw new Error("AUDIT_READ_FAILED");
    }

    const stats = {
      total: 0,
      started: 0,
      success: 0,
      denied: 0,
      failed: 0,
      unconfirmed: 0,
    };

    for (const row of summary.results || []) {
      if (AUDIT_RESULTS.has(row.result)) {
        const total = Number(row.total) || 0;

        stats[row.result] = total;
        stats.total += total;
      }
    }

    const total = Number(count?.total || 0);

    return json(
      {
        success: true,
        version: VERSION,
        environment: "development",
        stats,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
          maxPage: 200,
        },
        filters: {
          action,
          result,
        },
        records: records.results || [],
      },
      200,
      origin,
    );
  } catch {
    console.error("AUDIT_READ_FAILED");

    return json(
      {
        success: false,
        message: "Unable to load audit records.",
      },
      502,
      origin,
    );
  }
}
function allMutationSwitchesDisabled(env) {
  return (
    env.DOCUMENT_UPLOADS_ENABLED === "false" &&
    env.DOCUMENT_REVIEWS_ENABLED === "false" &&
    env.DOCUMENT_DELETIONS_ENABLED === "false" &&
    env.DOCUMENT_RESTORES_ENABLED === "false" &&
    env.DOCUMENT_PURGES_ENABLED === "false"
  );
}
function uploadsAllowed(env) {
  return (
    isConfigured(env) &&
    env.DOCUMENT_UPLOADS_ENABLED === "true" &&
    env.DOCUMENT_DELETIONS_ENABLED === "false" &&
    env.DOCUMENT_RESTORES_ENABLED === "false" &&
    env.DOCUMENT_PURGES_ENABLED === "false"
  );
}

function reviewsAllowed(env) {
  return (
    isConfigured(env) &&
    env.DOCUMENT_REVIEWS_ENABLED === "true" &&
    env.DOCUMENT_DELETIONS_ENABLED === "false" &&
    env.DOCUMENT_RESTORES_ENABLED === "false" &&
    env.DOCUMENT_PURGES_ENABLED === "false"
  );
}

// ==========================================
// LIFECYCLE SAFETY HELPERS
// VERSION 1.5.0
// ==========================================

function lifecycleActionEnabled(env, action) {
  if (
    !isLifecycleConfigured(env) ||
    env.DOCUMENT_UPLOADS_ENABLED !== "false" ||
    env.DOCUMENT_REVIEWS_ENABLED !== "false" ||
    env.DOCUMENT_PURGES_ENABLED !== "false"
  ) {
    return false;
  }

  if (action === "quarantine") {
    return env.DOCUMENT_DELETIONS_ENABLED === "true" && env.DOCUMENT_RESTORES_ENABLED === "false";
  }

  if (action === "restore") {
    return env.DOCUMENT_RESTORES_ENABLED === "true" && env.DOCUMENT_DELETIONS_ENABLED === "false";
  }

  return false;
}

function validLifecycleHash(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function validLifecycleReason(value) {
  return (
    typeof value === "string" &&
    value.trim().length >= 5 &&
    value.length <= 500 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function lifecycleTimestamp(value) {
  if (typeof value !== "string") {
    return null;
  }

  const match = value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/);

  if (!match || !Number.isFinite(Date.parse(value))) {
    return null;
  }

  return match[1] + "." + (match[2] || "").padEnd(9, "0") + "Z";
}

function sameLifecycleTimestamp(first, second) {
  const a = lifecycleTimestamp(first);
  const b = lifecycleTimestamp(second);

  return Boolean(a && b && a === b);
}

// ==========================================
// DURABLE LIFECYCLE OPERATION RECORDS
// ==========================================

async function getLifecycleOperation(env, operationId) {
  if (!env.AUDIT_DB || typeof operationId !== "string" || !UUID_PATTERN.test(operationId)) {
    throw new Error("INVALID_LIFECYCLE_OPERATION");
  }

  return env.AUDIT_DB.prepare(
    `

    SELECT *

    FROM document_lifecycle_operations

    WHERE operation_id = ?

    AND environment = 'development'

    LIMIT 1

  `,
  )

    .bind(operationId)

    .first();
}

async function getLifecycleOperationBySource(env, documentId, updateTime) {
  const normalized = lifecycleTimestamp(updateTime);

  if (
    !env.AUDIT_DB ||
    typeof documentId !== "string" ||
    !UUID_PATTERN.test(documentId) ||
    !normalized
  ) {
    throw new Error("INVALID_OPERATION_SOURCE");
  }

  return env.AUDIT_DB.prepare(
    `
    SELECT *
    FROM document_lifecycle_operations
    WHERE document_id = ?
    AND source_update_time = ?
    AND environment = 'development'
    LIMIT 1
  `,
  )
    .bind(documentId, normalized)
    .first();
}

async function registerLifecycleOperation(env, operation) {
  if (
    !env.AUDIT_DB ||
    !validDocumentIdentity(operation) ||
    !UUID_PATTERN.test(operation.operationId || "") ||
    (operation.previousOperationId !== null &&
      !UUID_PATTERN.test(operation.previousOperationId || "")) ||
    operation.previousOperationId === operation.operationId ||
    !["quarantine", "restore"].includes(operation.action) ||
    (operation.action === "quarantine"
      ? !validLifecycleReason(operation.deletionReason)
      : operation.deletionReason !== "") ||
    !lifecycleTimestamp(operation.sourceUpdateTime) ||
    !validLifecycleHash(operation.sha256) ||
    typeof operation.driveFileId !== "string" ||
    !/^[A-Za-z0-9_-]{10,200}$/.test(operation.driveFileId) ||
    !Number.isInteger(operation.bytes) ||
    operation.bytes < 8 ||
    operation.bytes > MAX_FILE_SIZE ||
    typeof operation.uid !== "string" ||
    !operation.uid ||
    operation.uid.length > 128 ||
    operation.uid.includes("/")
  ) {
    throw new Error("INVALID_OPERATION_RECORD");
  }

  const result = await env.AUDIT_DB.prepare(
    `

    INSERT INTO document_lifecycle_operations (

      operation_id,
      previous_operation_id,
      document_id,
      candidate_id,
      category,
      administrator_uid,
      action,
      source_update_time,
      drive_file_id,
      bytes,
      sha256,
      environment,
      deletion_reason

    )

    VALUES (

      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?

    )

    ON CONFLICT(operation_id) DO NOTHING

  `,
  )

    .bind(
      operation.operationId,

      operation.previousOperationId,

      operation.documentId,

      operation.candidateId,

      operation.category,

      operation.uid,

      operation.action,

      lifecycleTimestamp(operation.sourceUpdateTime),

      operation.driveFileId,

      operation.bytes,

      operation.sha256,

      "development",

      operation.deletionReason,
    )

    .run();

  if (!result.success) {
    throw new Error("OPERATION_RECORD_FAILED");
  }

  const stored = await getLifecycleOperation(env, operation.operationId);

  if (
    !stored ||
    stored.previous_operation_id !== operation.previousOperationId ||
    stored.document_id !== operation.documentId ||
    stored.candidate_id !== operation.candidateId ||
    stored.category !== operation.category ||
    stored.administrator_uid !== operation.uid ||
    stored.action !== operation.action ||
    !sameLifecycleTimestamp(stored.source_update_time, operation.sourceUpdateTime) ||
    stored.drive_file_id !== operation.driveFileId ||
    stored.bytes !== operation.bytes ||
    stored.sha256 !== operation.sha256 ||
    stored.environment !== "development" ||
    stored.deletion_reason !== operation.deletionReason
  ) {
    throw new Error("OPERATION_RECORD_CONFLICT");
  }

  return stored;
}

async function verifyLifecycleDatabase(env) {
  if (!env.AUDIT_DB) {
    return false;
  }

  try {
    // 1. Verify lifecycle operation columns.

    const lifecycle = await env.AUDIT_DB.prepare(
      `
      SELECT
        operation_id,
        previous_operation_id,
        document_id,
        candidate_id,
        category,
        administrator_uid,
        action,
        source_update_time,
        drive_file_id,
        bytes,
        sha256,
        environment,
        deletion_reason,
        created_at
      FROM document_lifecycle_operations
      LIMIT 0
    `,
    ).all();

    if (lifecycle.success !== true) {
      return false;
    }

    // 2. Verify audit log columns.

    const audit = await env.AUDIT_DB.prepare(
      `
      SELECT
        event_id,
        request_id,
        administrator_uid,
        action,
        document_id,
        candidate_id,
        result,
        http_status,
        environment,
        worker_version,
        created_at,
        previous_review_status,
        new_review_status,
        lifecycle_operation_id,
        previous_lifecycle_status,
        new_lifecycle_status
      FROM audit_logs
      LIMIT 0
    `,
    ).all();

    if (audit.success !== true) {
      return false;
    }

    // 3. Verify lifecycle indexes.

    const indexes = await env.AUDIT_DB.prepare(
      `
      PRAGMA index_list('document_lifecycle_operations')
    `,
    ).all();

    if (indexes.success !== true || !Array.isArray(indexes.results)) {
      return false;
    }

    const sourceIndex = indexes.results.find(
      (item) => item.name === "idx_lifecycle_source_version",
    );

    if (!sourceIndex || Number(sourceIndex.unique) !== 1 || Number(sourceIndex.partial) !== 0) {
      return false;
    }

    // 4. Verify unique index column order.

    const indexColumns = await env.AUDIT_DB.prepare(
      `
      PRAGMA index_info('idx_lifecycle_source_version')
    `,
    ).all();

    if (indexColumns.success !== true || !Array.isArray(indexColumns.results)) {
      return false;
    }

    const columns = [...indexColumns.results]
      .sort((a, b) => a.seqno - b.seqno)
      .map((item) => item.name);

    if (
      columns.length !== 2 ||
      columns[0] !== "document_id" ||
      columns[1] !== "source_update_time"
    ) {
      return false;
    }

    // 5. Verify required append-only triggers.

    const triggers = await env.AUDIT_DB.prepare(
      `
      SELECT name, tbl_name, sql
      FROM sqlite_master
      WHERE type = 'trigger'
        AND name IN (
          'prevent_audit_delete',
          'prevent_audit_update',
          'prevent_lifecycle_operation_delete',
          'prevent_lifecycle_operation_update'
        )
    `,
    ).all();

    if (
      triggers.success !== true ||
      !Array.isArray(triggers.results) ||
      triggers.results.length !== 4
    ) {
      return false;
    }

    const requiredTriggers = [
      {
        name: "prevent_audit_delete",
        table: "audit_logs",
        operation: "DELETE",
      },
      {
        name: "prevent_audit_update",
        table: "audit_logs",
        operation: "UPDATE",
      },
      {
        name: "prevent_lifecycle_operation_delete",
        table: "document_lifecycle_operations",
        operation: "DELETE",
      },
      {
        name: "prevent_lifecycle_operation_update",
        table: "document_lifecycle_operations",
        operation: "UPDATE",
      },
    ];

    for (const required of requiredTriggers) {
      const trigger = triggers.results.find((item) => item.name === required.name);

      if (!trigger || trigger.tbl_name !== required.table || typeof trigger.sql !== "string") {
        return false;
      }

      const sql = trigger.sql.replace(/\s+/g, " ").toUpperCase();

      if (!sql.includes(`BEFORE ${required.operation}`) || !/RAISE\s*\(\s*ABORT\s*,/.test(sql)) {
        return false;
      }
    }

    return true;
  } catch {
    console.error("LIFECYCLE_DATABASE_VERIFICATION_FAILED");

    return false;
  }
}

function lifecycleFirestoreFields(data) {
  const fields = {};

  for (const [key, value] of Object.entries(data)) {
    if (value === null) {
      fields[key] = {
        nullValue: null,
      };
    } else if (typeof value === "boolean") {
      fields[key] = {
        booleanValue: value,
      };
    } else if (Number.isSafeInteger(value)) {
      fields[key] = {
        integerValue: String(value),
      };
    } else if (typeof value === "string") {
      fields[key] = {
        stringValue: value,
      };
    } else {
      throw new Error("INVALID_LIFECYCLE_FIELD");
    }
  }

  return fields;
}

function lifecycleStoragePayload(metadata) {
  if (
    !validDocumentIdentity(metadata) ||
    metadata.environment !== "development" ||
    metadata.testOnly !== true ||
    typeof metadata.driveFileId !== "string" ||
    !/^[A-Za-z0-9_-]{10,200}$/.test(metadata.driveFileId) ||
    metadata.mimeType !== "application/pdf" ||
    metadata.filename !== `${metadata.category}_${metadata.documentId}.pdf` ||
    !Number.isSafeInteger(metadata.bytes) ||
    metadata.bytes < 8 ||
    metadata.bytes > MAX_FILE_SIZE
  ) {
    throw new Error("INVALID_LIFECYCLE_METADATA");
  }

  return {
    candidateId: metadata.candidateId,

    documentId: metadata.documentId,

    category: metadata.category,

    driveFileId: metadata.driveFileId,

    bytes: metadata.bytes,

    testOnly: true,
  };
}

async function inspectVerifiedLifecycle(env, metadata) {
  const payload = lifecycleStoragePayload(metadata);

  const result = await signedStorageRequest(env, "inspect-lifecycle-test", payload);

  if (
    result.testOnly !== true ||
    result.receiptInspectionSupported !== true ||
    result.documentFound !== true ||
    result.candidateId !== metadata.candidateId ||
    result.documentId !== metadata.documentId ||
    !["active", "quarantine"].includes(result.location) ||
    result.fileWritten !== false ||
    result.fileMoved !== false ||
    result.fileDeleted !== false ||
    result.productionWritten !== false ||
    !validStorageDocument(result.document, metadata) ||
    !sameStoredDocument(metadata, result.document) ||
    !validLifecycleHash(result.sha256)
  ) {
    throw new Error("LIFECYCLE_INSPECTION_UNCONFIRMED");
  }

  const receipt = result.receipt;

  if (receipt !== null) {
    if (
      !receipt ||
      typeof receipt.operationId !== "string" ||
      !UUID_PATTERN.test(receipt.operationId) ||
      !["quarantine", "restore"].includes(receipt.action) ||
      !["pending", "completed"].includes(receipt.state) ||
      receipt.sha256 !== result.sha256 ||
      typeof receipt.quarantinedAt !== "string"
    ) {
      throw new Error("INVALID_STORAGE_RECEIPT");
    }

    if (receipt.state === "completed") {
      const expectedLocation = receipt.action === "quarantine" ? "quarantine" : "active";

      if (result.location !== expectedLocation) {
        throw new Error("RECEIPT_LOCATION_CONFLICT");
      }

      if (
        receipt.action === "quarantine" &&
        (!lifecycleTimestamp(receipt.quarantinedAt) ||
          Date.parse(receipt.quarantinedAt) > Date.now())
      ) {
        throw new Error("INVALID_QUARANTINE_TIMESTAMP");
      }

      if (receipt.action === "restore" && receipt.quarantinedAt !== "") {
        throw new Error("INVALID_RESTORATION_RECEIPT");
      }
    }
  }

  return result;
}

function assertStableLifecycleStorage(metadata, inspection) {
  const receipt = inspection.receipt;

  if (
    metadata.schemaVersion === 1 ||
    (metadata.schemaVersion === 2 && metadata.lifecycleStatus === "active")
  ) {
    if (inspection.location !== "active") {
      throw new Error("ACTIVE_STORAGE_LOCATION_CONFLICT");
    }

    if (metadata.lifecycleOperationId === null) {
      if (receipt !== null) {
        throw new Error("UNEXPECTED_LIFECYCLE_RECEIPT");
      }

      return true;
    }

    if (
      metadata.schemaVersion !== 2 ||
      !receipt ||
      receipt.operationId !== metadata.lifecycleOperationId ||
      receipt.action !== "restore" ||
      receipt.state !== "completed"
    ) {
      throw new Error("ACTIVE_RECEIPT_CONFLICT");
    }

    return true;
  }

  if (metadata.schemaVersion === 2 && metadata.lifecycleStatus === "trashed") {
    if (
      inspection.location !== "quarantine" ||
      !receipt ||
      receipt.operationId !== metadata.lifecycleOperationId ||
      receipt.action !== "quarantine" ||
      receipt.state !== "completed"
    ) {
      throw new Error("QUARANTINE_RECEIPT_CONFLICT");
    }

    return true;
  }

  throw new Error("DOCUMENT_LIFECYCLE_NOT_STABLE");
}

// ==========================================
// DOCUMENT LIFECYCLE SCHEMA MIGRATION
// VERSION 1.5.0
// ==========================================
async function migrateDocumentLifecycle(request, env, metadata, audit) {
  audit.diagnosticStage = "MIGRATION_SOURCE_VALIDATION";

  lifecycleStoragePayload(metadata);

  if (metadata.schemaVersion === 2) {
    return metadata;
  }

  if (
    metadata.schemaVersion !== 1 ||
    !isActiveDocumentMetadata(metadata) ||
    metadata.lifecycleOperationId !== null ||
    !lifecycleTimestamp(metadata.updateTime)
  ) {
    throw new Error("INVALID_MIGRATION_SOURCE");
  }

  if (!lifecycleActionEnabled(env, "quarantine")) {
    throw new Error("LIFECYCLE_MIGRATION_DISABLED");
  }

  audit.diagnosticStage = "STORAGE_INSPECTION";

  const inspection = await inspectVerifiedLifecycle(env, metadata);

  audit.diagnosticStage = "STORAGE_RECEIPT_VALIDATION";

  assertStableLifecycleStorage(metadata, inspection);

  audit.diagnosticStage = "LIFECYCLE_BACKEND_AUTH";

  const backendToken = await getLifecycleBackendToken(env);

  audit.diagnosticStage = "ADMIN_REVERIFICATION";
  if (!(await verifyAdmin(request))) {
    throw new Error("ADMIN_VERIFICATION_FAILED");
  }

  const uid = decodeJWT(request.headers.get("Authorization").slice(7)).sub;

  audit.documentId = metadata.documentId;

  audit.candidateId = metadata.candidateId;

  audit.diagnosticStage = "MIGRATION_AUDIT_WRITE";

  await writeAuditLog(env, {
    requestId: audit.requestId,

    uid,

    action: "DOCUMENT_DELETE",

    documentId: metadata.documentId,

    candidateId: metadata.candidateId,

    newLifecycleStatus: "active",

    result: "started",
  });

  const fields = lifecycleFirestoreFields({
    schemaVersion: 2,

    lifecycleStatus: "active",

    deletedAt: null,

    deletedBy: null,

    deletionReason: "",

    purgeEligibleAt: null,

    restoredAt: null,

    restoredBy: null,

    purgedAt: null,

    purgedBy: null,

    lifecycleOperationId: null,

    updatedBy: uid,
  });

  audit.diagnosticStage = "FIRESTORE_MIGRATION_COMMIT";

  await commitLifecycleFields(
    backendToken,

    metadata.documentId,

    metadata.updateTime,

    fields,

    ["updatedAt"],
  );

  audit.diagnosticStage = "MIGRATION_FINAL_VERIFICATION";

  const latest = await getDocumentMetadata(request, metadata.documentId);
  if (
    !latest ||
    latest.schemaVersion !== 2 ||
    latest.lifecycleStatus !== "active" ||
    latest.lifecycleOperationId !== null ||
    !isActiveDocumentMetadata(latest) ||
    !sameStoredDocument(metadata, latest) ||
    !lifecycleTimestamp(latest.updateTime)
  ) {
    throw new Error("LIFECYCLE_MIGRATION_UNCONFIRMED");
  }

  return latest;
}

// ==========================================
// VERIFY DURABLE LIFECYCLE OPERATION
// VERSION 1.5.0
// ==========================================

function assertLifecycleOperationRecord(metadata, operation, action) {
  lifecycleStoragePayload(metadata);

  if (
    !operation ||
    !["quarantine", "restore"].includes(action) ||
    operation.action !== action ||
    typeof operation.operation_id !== "string" ||
    !UUID_PATTERN.test(operation.operation_id) ||
    operation.document_id !== metadata.documentId ||
    operation.candidate_id !== metadata.candidateId ||
    operation.category !== metadata.category ||
    operation.drive_file_id !== metadata.driveFileId ||
    operation.bytes !== metadata.bytes ||
    operation.environment !== "development" ||
    !validLifecycleHash(operation.sha256) ||
    !lifecycleTimestamp(operation.source_update_time) ||
    typeof operation.administrator_uid !== "string" ||
    !operation.administrator_uid ||
    operation.administrator_uid.length > 128 ||
    operation.administrator_uid.includes("/") ||
    (operation.previous_operation_id !== null &&
      (typeof operation.previous_operation_id !== "string" ||
        !UUID_PATTERN.test(operation.previous_operation_id))) ||
    operation.previous_operation_id === operation.operation_id ||
    (action === "quarantine"
      ? !validLifecycleReason(operation.deletion_reason)
      : operation.deletion_reason !== "")
  ) {
    throw new Error("LIFECYCLE_OPERATION_RECORD_MISMATCH");
  }

  return true;
}

// ==========================================
// VERIFIED PRIVATE DOCUMENT MOVEMENT
// VERSION 1.5.0
// ==========================================

async function moveVerifiedLifecycle(request, env, metadata, operation, audit) {
  const action = operation.action;

  assertLifecycleOperationRecord(metadata, operation, action);

  if (!lifecycleActionEnabled(env, action)) {
    throw new Error("LIFECYCLE_OPERATION_DISABLED");
  }

  const deleting = action === "quarantine";

  const expectedStatus = deleting ? "deleting" : "restoring";

  const destination = deleting ? "quarantine" : "active";

  const latest = await getDocumentMetadata(request, metadata.documentId);

  if (
    !latest ||
    latest.schemaVersion !== 2 ||
    latest.lifecycleStatus !== expectedStatus ||
    latest.lifecycleOperationId !== operation.operation_id ||
    !sameStoredDocument(metadata, latest) ||
    !sameLifecycleTimestamp(metadata.updateTime, latest.updateTime)
  ) {
    throw new Error("LIFECYCLE_TRANSITION_NOT_CONFIRMED");
  }

  assertLifecycleOperationRecord(latest, operation, action);

  if (!(await verifyAdmin(request))) {
    throw new Error("ADMIN_VERIFICATION_FAILED");
  }

  const uid = decodeJWT(request.headers.get("Authorization").slice(7)).sub;

  audit.documentId = latest.documentId;

  audit.candidateId = latest.candidateId;

  audit.lifecycleOperationId = operation.operation_id;

  audit.newLifecycleStatus = expectedStatus;

  // Audit before attempting Drive movement.

  await writeAuditLog(env, {
    requestId: audit.requestId,

    uid,

    action: deleting ? "DOCUMENT_DELETE" : "DOCUMENT_RESTORE",

    documentId: latest.documentId,

    candidateId: latest.candidateId,

    lifecycleOperationId: operation.operation_id,

    previousLifecycleStatus: expectedStatus,

    newLifecycleStatus: expectedStatus,

    result: "started",
  });

  const result = await signedStorageRequest(
    env,

    deleting ? "quarantine-test" : "restore-test",

    {
      ...lifecycleStoragePayload(latest),

      operationId: operation.operation_id,

      previousOperationId: operation.previous_operation_id,

      expectedSha256: operation.sha256,
    },
  );

  if (
    result.testOnly !== true ||
    result.action !== action ||
    result.operationId !== operation.operation_id ||
    result.documentId !== latest.documentId ||
    result.candidateId !== latest.candidateId ||
    result.driveFileId !== latest.driveFileId ||
    result.filename !== latest.filename ||
    result.bytes !== latest.bytes ||
    result.sha256 !== operation.sha256 ||
    result.location !== destination ||
    result.locationVerified !== true ||
    result.integrityVerified !== true ||
    result.receiptVerified !== true ||
    result.receiptState !== "completed" ||
    typeof result.fileMoved !== "boolean" ||
    result.alreadyInDestination !== !result.fileMoved ||
    result.fileWritten !== false ||
    result.fileDeleted !== false ||
    result.productionWritten !== false
  ) {
    throw new Error("LIFECYCLE_MOVEMENT_UNCONFIRMED");
  }

  // Independently verify the durable receipt.

  const inspection = await inspectVerifiedLifecycle(env, latest);

  if (
    inspection.location !== destination ||
    inspection.sha256 !== operation.sha256 ||
    !inspection.receipt ||
    inspection.receipt.operationId !== operation.operation_id ||
    inspection.receipt.action !== action ||
    inspection.receipt.state !== "completed"
  ) {
    throw new Error("LIFECYCLE_RECEIPT_UNCONFIRMED");
  }

  return inspection;
}

// ==========================================
// START FIRESTORE LIFECYCLE TRANSITION
// VERSION 1.5.0
// ==========================================

async function startLifecycleTransition(request, env, metadata, operation, audit) {
  const action = operation.action;

  const deleting = action === "quarantine";

  const source = deleting ? "active" : "trashed";

  const target = deleting ? "deleting" : "restoring";

  assertLifecycleOperationRecord(metadata, operation, action);

  if (
    !lifecycleActionEnabled(env, action) ||
    metadata.schemaVersion !== 2 ||
    metadata.lifecycleStatus !== source ||
    metadata.lifecycleOperationId !== operation.previous_operation_id ||
    !sameLifecycleTimestamp(metadata.updateTime, operation.source_update_time)
  ) {
    throw new Error("LIFECYCLE_SOURCE_CONFLICT");
  }

  // Confirm the original storage state.

  const inspection = await inspectVerifiedLifecycle(env, metadata);

  assertStableLifecycleStorage(metadata, inspection);

  if (inspection.sha256 !== operation.sha256) {
    throw new Error("LIFECYCLE_SOURCE_HASH_MISMATCH");
  }

  const backendToken = await getLifecycleBackendToken(env);

  if (!(await verifyAdmin(request))) {
    throw new Error("ADMIN_VERIFICATION_FAILED");
  }

  const uid = decodeJWT(request.headers.get("Authorization").slice(7)).sub;

  if (uid !== operation.administrator_uid) {
    throw new Error("OPERATION_ADMINISTRATOR_MISMATCH");
  }

  audit.documentId = metadata.documentId;

  audit.candidateId = metadata.candidateId;

  audit.lifecycleOperationId = operation.operation_id;

  audit.newLifecycleStatus = target;

  // Mandatory pre-write audit.

  await writeAuditLog(env, {
    requestId: audit.requestId,

    uid,

    action: deleting ? "DOCUMENT_DELETE" : "DOCUMENT_RESTORE",

    documentId: metadata.documentId,

    candidateId: metadata.candidateId,

    lifecycleOperationId: operation.operation_id,

    previousLifecycleStatus: source,

    newLifecycleStatus: target,

    result: "started",
  });

  const data = {
    lifecycleStatus: target,

    lifecycleOperationId: operation.operation_id,

    updatedBy: uid,
  };

  const timestamps = ["updatedAt"];

  if (deleting) {
    Object.assign(data, {
      deletedBy: uid,

      deletionReason: operation.deletion_reason,

      purgeEligibleAt: null,

      restoredAt: null,

      restoredBy: null,
    });

    timestamps.push("deletedAt");
  }

  // Conditional Firestore commit.

  await commitLifecycleFields(
    backendToken,

    metadata.documentId,

    metadata.updateTime,

    lifecycleFirestoreFields(data),

    timestamps,
  );

  // Confirm the transition was committed.

  const latest = await getDocumentMetadata(request, metadata.documentId);

  if (
    !latest ||
    latest.schemaVersion !== 2 ||
    latest.lifecycleStatus !== target ||
    latest.lifecycleOperationId !== operation.operation_id ||
    !sameStoredDocument(metadata, latest) ||
    !lifecycleTimestamp(latest.updateTime) ||
    sameLifecycleTimestamp(metadata.updateTime, latest.updateTime)
  ) {
    throw new Error("LIFECYCLE_START_UNCONFIRMED");
  }

  assertLifecycleOperationRecord(latest, operation, action);

  if (
    deleting &&
    (latest.deletedBy !== uid ||
      latest.deletionReason !== operation.deletion_reason ||
      !lifecycleTimestamp(latest.deletedAt))
  ) {
    throw new Error("DELETION_METADATA_UNCONFIRMED");
  }

  return latest;
}

// ==========================================
// COMPLETE FIRESTORE LIFECYCLE TRANSITION
// VERSION 1.5.0
// ==========================================

async function completeLifecycleTransition(request, env, metadata, operation, audit) {
  const action = operation.action;

  const deleting = action === "quarantine";

  const source = deleting ? "deleting" : "restoring";

  const target = deleting ? "trashed" : "active";

  assertLifecycleOperationRecord(metadata, operation, action);

  if (
    !lifecycleActionEnabled(env, action) ||
    metadata.schemaVersion !== 2 ||
    metadata.lifecycleStatus !== source ||
    metadata.lifecycleOperationId !== operation.operation_id
  ) {
    throw new Error("LIFECYCLE_COMPLETION_CONFLICT");
  }

  // Confirm Drive movement and receipt.

  const inspection = await inspectVerifiedLifecycle(env, metadata);

  if (
    inspection.location !== (deleting ? "quarantine" : "active") ||
    inspection.sha256 !== operation.sha256 ||
    !inspection.receipt ||
    inspection.receipt.operationId !== operation.operation_id ||
    inspection.receipt.action !== action ||
    inspection.receipt.state !== "completed"
  ) {
    throw new Error("LIFECYCLE_COMPLETION_RECEIPT_MISMATCH");
  }

  const backendToken = await getLifecycleBackendToken(env);

  if (!(await verifyAdmin(request))) {
    throw new Error("ADMIN_VERIFICATION_FAILED");
  }

  const uid = decodeJWT(request.headers.get("Authorization").slice(7)).sub;

  audit.documentId = metadata.documentId;

  audit.candidateId = metadata.candidateId;

  audit.lifecycleOperationId = operation.operation_id;

  audit.newLifecycleStatus = target;

  // Mandatory completion audit.

  await writeAuditLog(env, {
    requestId: audit.requestId,

    uid,

    action: deleting ? "DOCUMENT_DELETE" : "DOCUMENT_RESTORE",

    documentId: metadata.documentId,

    candidateId: metadata.candidateId,

    lifecycleOperationId: operation.operation_id,

    previousLifecycleStatus: source,

    newLifecycleStatus: target,

    result: "started",
  });

  const data = {
    lifecycleStatus: target,

    updatedBy: uid,

    purgeEligibleAt: null,
  };

  const timestamps = ["updatedAt"];

  if (deleting) {
    // Start retention from confirmed deletion.

    timestamps.push("deletedAt");
  } else {
    Object.assign(data, {
      deletedAt: null,

      deletedBy: null,

      deletionReason: "",

      restoredBy: uid,
    });

    timestamps.push("restoredAt");
  }

  await commitLifecycleFields(
    backendToken,

    metadata.documentId,

    metadata.updateTime,

    lifecycleFirestoreFields(data),

    timestamps,
  );

  const latest = await getDocumentMetadata(request, metadata.documentId);

  if (
    !latest ||
    latest.schemaVersion !== 2 ||
    latest.lifecycleStatus !== target ||
    latest.lifecycleOperationId !== operation.operation_id ||
    !sameStoredDocument(metadata, latest) ||
    !lifecycleTimestamp(latest.updateTime) ||
    sameLifecycleTimestamp(metadata.updateTime, latest.updateTime)
  ) {
    throw new Error("LIFECYCLE_COMPLETION_UNCONFIRMED");
  }

  assertLifecycleOperationRecord(latest, operation, action);

  if (deleting) {
    if (
      !lifecycleTimestamp(latest.deletedAt) ||
      latest.deletedBy !== operation.administrator_uid ||
      latest.deletionReason !== operation.deletion_reason
    ) {
      throw new Error("FINAL_DELETION_METADATA_UNCONFIRMED");
    }
  } else {
    if (
      latest.deletedAt !== null ||
      latest.deletedBy !== null ||
      latest.deletionReason !== "" ||
      latest.restoredBy !== uid ||
      !lifecycleTimestamp(latest.restoredAt)
    ) {
      throw new Error("FINAL_RESTORATION_METADATA_UNCONFIRMED");
    }
  }

  const finalInspection = await inspectVerifiedLifecycle(env, latest);

  assertStableLifecycleStorage(latest, finalInspection);

  if (finalInspection.sha256 !== operation.sha256) {
    throw new Error("FINAL_LIFECYCLE_HASH_MISMATCH");
  }

  if (!(await verifyAdmin(request))) {
    throw new Error("ADMIN_VERIFICATION_FAILED");
  }

  return latest;
}

// ==========================================
// END LIFECYCLE TRANSITION ENGINE
// ==========================================

// ==========================================
// DOCUMENT LIFECYCLE REQUEST HANDLER
// VERSION 1.5.0
// DEVELOPMENT ONLY
// ==========================================

async function handleDocumentLifecycle(request, env, origin, audit, mode) {
  const reply = (message, status) =>
    json(
      {
        success: false,
        version: VERSION,
        environment: "development",
        requestId: audit.requestId,
        documentId: audit.documentId,
        lifecycleOperationId: audit.lifecycleOperationId,
        message,
      },
      status,
      origin,
    );

  if (!["delete", "restore", "reconcile"].includes(mode)) {
    return reply("Invalid lifecycle operation.", 400);
  }

  if (!isLifecycleConfigured(env) || !(await verifyLifecycleDatabase(env))) {
    audit.knownBlocked = true;

    return reply("Lifecycle service unavailable.", 503);
  }

  let data;

  try {
    data = await readDocumentRequest(request);
  } catch {
    return reply("Invalid lifecycle request.", 400);
  }

  if (
    !validDocumentIdentity(data) ||
    data.testOnly !== true ||
    !lifecycleTimestamp(data.expectedUpdatedAt)
  ) {
    return reply("Invalid document information.", 400);
  }

  if (mode === "delete" && !validLifecycleReason(data.deletionReason)) {
    return reply("Enter a valid deletion reason.", 400);
  }

  if (
    mode === "reconcile" &&
    (typeof data.operationId !== "string" || !UUID_PATTERN.test(data.operationId))
  ) {
    return reply("Valid operation ID required.", 400);
  }

  try {
    // ======================================
    // ADMINISTRATOR VERIFICATION
    // ======================================

    if (!(await verifyAdmin(request))) {
      return reply("Administrator access required.", 403);
    }

    const uid = decodeJWT(request.headers.get("Authorization").slice(7)).sub;

    if (!(await verifyTestCandidate(request, data.candidateId))) {
      return reply("Test candidate not found.", 404);
    }

    // ======================================
    // READ VERIFIED FIRESTORE METADATA
    // ======================================

    let metadata = await getDocumentMetadata(request, data.documentId);

    if (
      !metadata ||
      metadata.documentId !== data.documentId ||
      metadata.candidateId !== data.candidateId ||
      metadata.category !== data.category ||
      metadata.environment !== "development" ||
      metadata.testOnly !== true
    ) {
      return reply("Document not found.", 404);
    }

    lifecycleStoragePayload(metadata);

    audit.documentId = metadata.documentId;

    audit.candidateId = metadata.candidateId;

    audit.previousLifecycleStatus =
      metadata.schemaVersion === 1 ? "active" : metadata.lifecycleStatus;

    if (!sameLifecycleTimestamp(metadata.updatedAt, data.expectedUpdatedAt)) {
      return reply("Document changed. Refresh before retrying.", 409);
    }

    let action;

    let operation;

    // ======================================
    // RECONCILE INTERRUPTED OPERATION
    // ======================================

    if (mode === "reconcile") {
      if (
        metadata.schemaVersion !== 2 ||
        !["deleting", "restoring"].includes(metadata.lifecycleStatus)
      ) {
        return reply("No interrupted transition to reconcile.", 409);
      }

      if (metadata.lifecycleOperationId !== data.operationId) {
        return reply("Lifecycle operation has changed.", 409);
      }

      action = metadata.lifecycleStatus === "deleting" ? "quarantine" : "restore";

      if (!lifecycleActionEnabled(env, action)) {
        audit.knownBlocked = true;

        return reply("Required lifecycle operation is disabled.", 503);
      }

      operation = await getLifecycleOperation(env, metadata.lifecycleOperationId);

      assertLifecycleOperationRecord(metadata, operation, action);

      if (
        action === "quarantine" &&
        (metadata.deletedBy !== operation.administrator_uid ||
          metadata.deletionReason !== operation.deletion_reason)
      ) {
        throw new Error("RECONCILIATION_METADATA_CONFLICT");
      }
    } else {
      // ====================================
      // START DELETE OR RESTORE
      // ====================================

      action = mode === "delete" ? "quarantine" : "restore";

      if (!lifecycleActionEnabled(env, action)) {
        audit.knownBlocked = true;

        return reply("Requested lifecycle operation is disabled.", 503);
      }

      if (["deleting", "restoring"].includes(metadata.lifecycleStatus)) {
        audit.lifecycleOperationId = metadata.lifecycleOperationId;

        return reply("An interrupted operation exists. Use reconciliation.", 409);
      }

      // Migrate legacy documents before deletion.

      if (metadata.schemaVersion === 1) {
        if (action !== "quarantine") {
          return reply("Document is not deleted.", 409);
        }

        metadata = await migrateDocumentLifecycle(request, env, metadata, audit);

        // Require a fresh request after migration.
        // Never silently replace a stale timestamp.

        return reply("Document lifecycle initialized. Refresh and retry deletion.", 409);
      }

      const source = action === "quarantine" ? "active" : "trashed";

      if (
        metadata.schemaVersion !== 2 ||
        metadata.lifecycleStatus !== source ||
        !lifecycleTimestamp(metadata.updateTime)
      ) {
        return reply("Document lifecycle status does not permit this operation.", 409);
      }

      // Verify current Drive location and hash.

      const inspection = await inspectVerifiedLifecycle(env, metadata);

      assertStableLifecycleStorage(metadata, inspection);

      const deletionReason = action === "quarantine" ? data.deletionReason : "";

      // ====================================
      // DURABLE OPERATION REGISTRATION
      // ====================================

      operation = await getLifecycleOperationBySource(
        env,
        metadata.documentId,
        metadata.updateTime,
      );

      if (!operation) {
        if (!(await verifyAdmin(request))) {
          return reply("Administrator access required.", 403);
        }

        const intent = {
          operationId: crypto.randomUUID(),

          previousOperationId: metadata.lifecycleOperationId,

          documentId: metadata.documentId,

          candidateId: metadata.candidateId,

          category: metadata.category,

          driveFileId: metadata.driveFileId,

          bytes: metadata.bytes,

          sha256: inspection.sha256,

          uid,

          action,

          sourceUpdateTime: metadata.updateTime,

          deletionReason,
        };

        try {
          operation = await registerLifecycleOperation(env, intent);
        } catch (error) {
          // Another request may have registered
          // an operation for this source version.

          operation = await getLifecycleOperationBySource(
            env,
            metadata.documentId,
            metadata.updateTime,
          );

          if (!operation) {
            throw error;
          }
        }
      }

      assertLifecycleOperationRecord(metadata, operation, action);

      if (
        operation.administrator_uid !== uid ||
        operation.previous_operation_id !== metadata.lifecycleOperationId ||
        operation.deletion_reason !== deletionReason ||
        operation.sha256 !== inspection.sha256 ||
        !sameLifecycleTimestamp(operation.source_update_time, metadata.updateTime)
      ) {
        return reply("Existing lifecycle operation conflicts with this request.", 409);
      }

      audit.lifecycleOperationId = operation.operation_id;

      // Start the Firestore transition.

      metadata = await startLifecycleTransition(request, env, metadata, operation, audit);
    }

    // ======================================
    // VERIFY AND COMPLETE DRIVE MOVEMENT
    // ======================================

    audit.lifecycleOperationId = operation.operation_id;

    const inspection = await inspectVerifiedLifecycle(env, metadata);

    if (inspection.sha256 !== operation.sha256) {
      throw new Error("LIFECYCLE_HASH_CONFLICT");
    }

    const destination = action === "quarantine" ? "quarantine" : "active";

    const alreadyCompleted = Boolean(
      inspection.location === destination &&
      inspection.receipt &&
      inspection.receipt.operationId === operation.operation_id &&
      inspection.receipt.action === action &&
      inspection.receipt.state === "completed",
    );

    if (!alreadyCompleted) {
      await moveVerifiedLifecycle(request, env, metadata, operation, audit);
    }

    // ======================================
    // COMPLETE FIRESTORE TRANSITION
    // ======================================

    const latest = await completeLifecycleTransition(request, env, metadata, operation, audit);

    audit.newLifecycleStatus = latest.lifecycleStatus;

    // ======================================
    // CONFIRMED RESPONSE
    // ======================================

    return json(
      {
        success: true,

        version: VERSION,

        environment: "development",

        testOnly: true,

        requestId: audit.requestId,

        documentId: latest.documentId,

        candidateId: latest.candidateId,

        category: latest.category,

        lifecycleStatus: latest.lifecycleStatus,

        lifecycleOperationId: latest.lifecycleOperationId,

        updatedAt: latest.updatedAt,

        deletedAt: latest.deletedAt,

        restoredAt: latest.restoredAt,

        reconciled: mode === "reconcile",

        storageVerified: true,

        metadataConfirmed: true,

        permanentDeletion: false,

        productionWritten: false,

        message:
          action === "quarantine"
            ? "Document moved to quarantine."
            : "Document restored successfully.",
      },

      200,

      origin,
    );
  } catch (error) {
    const safeErrorCodes = new Set([
      "INVALID_MIGRATION_SOURCE",
      "INVALID_LIFECYCLE_METADATA",
      "LIFECYCLE_MIGRATION_DISABLED",
      "STORAGE_RESPONSE_UNCONFIRMED",
      "LIFECYCLE_INSPECTION_UNCONFIRMED",
      "INVALID_STORAGE_RECEIPT",
      "RECEIPT_LOCATION_CONFLICT",
      "ACTIVE_STORAGE_LOCATION_CONFLICT",
      "UNEXPECTED_LIFECYCLE_RECEIPT",
      "ACTIVE_RECEIPT_CONFLICT",
      "LIFECYCLE_AUTH_NOT_CONFIGURED",
      "LIFECYCLE_AUTH_FAILED",
      "LIFECYCLE_IDENTITY_MISMATCH",
      "INVALID_LIFECYCLE_TOKEN",
      "ADMIN_VERIFICATION_FAILED",
      "AUDIT_DATABASE_UNAVAILABLE",
      "AUDIT_WRITE_FAILED",
      "INVALID_AUDIT_RESULT",
      "INVALID_LIFECYCLE_FIELD",
      "INVALID_LIFECYCLE_TRANSACTION",
      "LIFECYCLE_WRITE_CONFLICT",
      "LIFECYCLE_PERMISSION_DENIED",
      "LIFECYCLE_COMMIT_UNCONFIRMED",
      "LIFECYCLE_MIGRATION_UNCONFIRMED",
      "METADATA_READ_FAILED",
    ]);

    const errorCode = safeErrorCodes.has(error?.message)
      ? error.message
      : "UNKNOWN_LIFECYCLE_ERROR";

    console.error(
      JSON.stringify({
        event: "DOCUMENT_LIFECYCLE_UNCONFIRMED",
        requestId: audit.requestId,
        environment: "development",
        version: VERSION,
        mode,
        stage: audit.diagnosticStage || "LIFECYCLE_PRE_MIGRATION",
        errorCode,
      }),
    );
    // Never automatically roll back an
    // uncertain Drive or Firestore mutation.

    return reply(
      "Lifecycle result could not be confirmed. Refresh the document and check its operation status before retrying.",
      502,
    );
  }
}

// ==========================================
// DELETE DOCUMENT
// ==========================================

async function handleDocumentDelete(request, env, origin, audit) {
  return handleDocumentLifecycle(request, env, origin, audit, "delete");
}

// ==========================================
// RESTORE DOCUMENT
// ==========================================

async function handleDocumentRestore(request, env, origin, audit) {
  return handleDocumentLifecycle(request, env, origin, audit, "restore");
}

// ==========================================
// RECONCILE INTERRUPTED DOCUMENT OPERATION
// ==========================================

async function handleDocumentReconcile(request, env, origin, audit) {
  return handleDocumentLifecycle(request, env, origin, audit, "reconcile");
}

// ==========================================
// DELETED DOCUMENTS LISTING API
// VERSION 1.5.0
// DEVELOPMENT ONLY
// READ ONLY
// ==========================================

async function handleDeletedDocuments(request, env, origin, audit) {
  const reply = (message, status) =>
    json(
      {
        success: false,
        version: VERSION,
        environment: "development",
        requestId: audit.requestId,
        message,
      },
      status,
      origin,
    );

  if (!isLifecycleConfigured(env)) {
    audit.knownBlocked = true;

    return reply("Lifecycle service unavailable.", 503);
  }

  let data;

  try {
    data = await readDocumentRequest(request);
  } catch {
    return reply("Invalid listing request.", 400);
  }

  const allowedStatuses = ["deleting", "trashed", "restoring"];

  if (!data || typeof data !== "object" || Array.isArray(data) || data.testOnly !== true) {
    return reply("Development listing required.", 400);
  }

  const status = data.status ?? "all";

  const limit = data.limit ?? 25;

  const cursor = data.cursor ?? null;

  if (
    !["all", ...allowedStatuses].includes(status) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    (cursor !== null && (typeof cursor !== "string" || !UUID_PATTERN.test(cursor)))
  ) {
    return reply("Invalid listing filters.", 400);
  }

  try {
    // Verify administrator.

    if (!(await verifyAdmin(request))) {
      return reply("Administrator access required.", 403);
    }

    const selectedStatuses = status === "all" ? allowedStatuses : [status];

    // ======================================
    // FIRESTORE READ-ONLY QUERY
    // ======================================

    const structuredQuery = {
      from: [
        {
          collectionId: "candidate_documents_test",
        },
      ],

      where: {
        compositeFilter: {
          op: "AND",

          filters: [
            {
              fieldFilter: {
                field: {
                  fieldPath: "schemaVersion",
                },

                op: "EQUAL",

                value: {
                  integerValue: "2",
                },
              },
            },

            {
              fieldFilter: {
                field: {
                  fieldPath: "environment",
                },

                op: "EQUAL",

                value: {
                  stringValue: "development",
                },
              },
            },

            {
              fieldFilter: {
                field: {
                  fieldPath: "testOnly",
                },

                op: "EQUAL",

                value: {
                  booleanValue: true,
                },
              },
            },

            {
              fieldFilter: {
                field: {
                  fieldPath: "lifecycleStatus",
                },

                op: "IN",

                value: {
                  arrayValue: {
                    values: selectedStatuses.map((value) => ({
                      stringValue: value,
                    })),
                  },
                },
              },
            },
          ],
        },
      },

      orderBy: [
        {
          field: {
            fieldPath: "__name__",
          },

          direction: "ASCENDING",
        },
      ],

      limit: limit + 1,
    };

    if (cursor !== null) {
      structuredQuery.startAt = {
        before: false,

        values: [
          {
            referenceValue:
              `projects/${PROJECT_ID}/` +
              "databases/(default)/documents/" +
              "candidate_documents_test/" +
              cursor,
          },
        ],
      };
    }

    const response = await documentDatabase(
      request,

      ":runQuery",

      {
        method: "POST",

        body: JSON.stringify({
          structuredQuery,
        }),
      },
    );

    if (!response.ok) {
      throw new Error("DELETED_DOCUMENT_QUERY_FAILED");
    }

    const result = await response.json();

    if (!Array.isArray(result)) {
      throw new Error("INVALID_QUERY_RESPONSE");
    }

    const rows = result.filter((row) => row.document);

    const hasMore = rows.length > limit;

    const documents = [];

    // ======================================
    // VERIFY EACH RETURNED DOCUMENT
    // ======================================

    for (const row of rows.slice(0, limit)) {
      const document = row.document;

      const fields = document.fields || {};

      const item = {
        documentId: fields.documentId?.stringValue,

        candidateId: fields.candidateId?.stringValue,

        category: fields.category?.stringValue,

        filename: fields.filename?.stringValue,

        mimeType: fields.mimeType?.stringValue,

        bytes: Number(fields.bytes?.integerValue),

        schemaVersion: Number(fields.schemaVersion?.integerValue),

        lifecycleStatus: fields.lifecycleStatus?.stringValue,

        lifecycleOperationId: fields.lifecycleOperationId?.stringValue,

        reviewStatus: fields.reviewStatus?.stringValue,

        deletionReason: fields.deletionReason?.stringValue ?? "",

        deletedAt: fields.deletedAt?.timestampValue ?? null,

        deletedBy: fields.deletedBy?.stringValue ?? null,

        uploadedAt: fields.uploadedAt?.timestampValue ?? null,

        updatedAt: fields.updatedAt?.timestampValue,

        environment: fields.environment?.stringValue,

        testOnly: fields.testOnly?.booleanValue === true,
      };

      const expectedName =
        `projects/${PROJECT_ID}/` +
        "databases/(default)/documents/" +
        "candidate_documents_test/" +
        item.documentId;

      if (
        !validDocumentIdentity(item) ||
        document.name !== expectedName ||
        item.schemaVersion !== 2 ||
        item.environment !== "development" ||
        item.testOnly !== true ||
        !selectedStatuses.includes(item.lifecycleStatus) ||
        typeof item.lifecycleOperationId !== "string" ||
        !UUID_PATTERN.test(item.lifecycleOperationId) ||
        !lifecycleTimestamp(item.updatedAt) ||
        !lifecycleTimestamp(item.deletedAt) ||
        !validLifecycleReason(item.deletionReason) ||
        item.mimeType !== "application/pdf" ||
        item.filename !== `${item.category}_${item.documentId}.pdf` ||
        !Number.isInteger(item.bytes) ||
        item.bytes < 8 ||
        item.bytes > MAX_FILE_SIZE
      ) {
        throw new Error("INVALID_DELETED_DOCUMENT_METADATA");
      }

      const trashed = item.lifecycleStatus === "trashed";

      const interrupted = ["deleting", "restoring"].includes(item.lifecycleStatus);

      const action = item.lifecycleStatus === "deleting" ? "quarantine" : "restore";

      // Informational retention calculation.
      // This never authorizes permanent deletion.

      const retentionTime =
        Date.parse(item.deletedAt) + DOCUMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

      documents.push({
        ...item,

        retentionDays: DOCUMENT_RETENTION_DAYS,

        retentionEndsAt: trashed ? new Date(retentionTime).toISOString() : null,

        canDownload: false,

        canReview: false,

        canRestore: trashed && lifecycleActionEnabled(env, "restore"),

        canReconcile: interrupted && lifecycleActionEnabled(env, action),

        canPurge: false,

        storageVerified: false,
      });
    }

    // Final authorization check.

    if (!(await verifyAdmin(request))) {
      return reply("Administrator access required.", 403);
    }

    const nextCursor =
      hasMore && documents.length > 0 ? documents[documents.length - 1].documentId : null;

    return json(
      {
        success: true,

        version: VERSION,

        environment: "development",

        testOnly: true,

        requestId: audit.requestId,

        documents,

        count: documents.length,

        limit,

        status,

        hasMore,

        nextCursor,

        retentionDays: DOCUMENT_RETENTION_DAYS,

        deletionsEnabled: lifecycleActionEnabled(env, "quarantine"),

        restoresEnabled: lifecycleActionEnabled(env, "restore"),

        permanentPurgeImplemented: false,

        automaticPurgeEnabled: false,

        productionWritten: false,
      },

      200,

      origin,
    );
  } catch {
    console.error("DELETED_DOCUMENT_LIST_FAILED");

    return reply("Unable to retrieve deleted documents.", 502);
  }
}

// ==========================================
// FIRESTORE LIFECYCLE TRANSACTION
// VERSION 1.5.0
// ==========================================

async function commitLifecycleFields(token, documentId, updateTime, fields, serverTimestamps = []) {
  if (
    typeof documentId !== "string" ||
    !UUID_PATTERN.test(documentId) ||
    typeof updateTime !== "string" ||
    !Number.isFinite(Date.parse(updateTime))
  ) {
    throw new Error("INVALID_LIFECYCLE_TRANSACTION");
  }

  const name =
    `projects/${PROJECT_ID}/databases/(default)/` +
    `documents/candidate_documents_test/${documentId}`;

  const write = {
    update: {
      name,
      fields,
    },

    updateMask: {
      fieldPaths: Object.keys(fields),
    },

    currentDocument: {
      updateTime,
    },
  };

  if (serverTimestamps.length > 0) {
    write.updateTransforms = serverTimestamps.map((fieldPath) => ({
      fieldPath,

      setToServerValue: "REQUEST_TIME",
    }));
  }

  const response = await fetch(
    FIRESTORE_DOCUMENTS + ":commit",

    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",

        Authorization: `Bearer ${token}`,
      },

      body: JSON.stringify({
        writes: [write],
      }),

      redirect: "manual",

      signal: AbortSignal.timeout(15000),
    },
  );

  if (!response.ok) {
    let status = "";

    try {
      const error = await response.json();

      status = error.error?.status || "";
    } catch {}

    if (status === "FAILED_PRECONDITION" || status === "ABORTED" || status === "NOT_FOUND") {
      throw new Error("LIFECYCLE_WRITE_CONFLICT");
    }

    if (status === "PERMISSION_DENIED" || status === "UNAUTHENTICATED") {
      throw new Error("LIFECYCLE_PERMISSION_DENIED");
    }

    throw new Error("LIFECYCLE_COMMIT_UNCONFIRMED");
  }

  const result = await response.json();

  if (
    !Array.isArray(result.writeResults) ||
    result.writeResults.length !== 1 ||
    typeof result.commitTime !== "string"
  ) {
    throw new Error("LIFECYCLE_COMMIT_UNCONFIRMED");
  }

  return result;
}

// ==========================================
// MAIN WORKER
// VERSION 1.4.3
// ==========================================

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const origin = request.headers.get("Origin") || "";

    const path = url.pathname;

    // --------------------------------------
    // ORIGIN VALIDATION
    // --------------------------------------

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json(
        {
          success: false,
          message: "Origin not allowed.",
        },
        403,
        origin,
      );
    }

    // --------------------------------------
    // CORS PREFLIGHT
    // --------------------------------------

    if (request.method === "OPTIONS") {
      if (!ALLOWED_ORIGINS.has(origin)) {
        return json(
          {
            success: false,
          },
          403,
          origin,
        );
      }

      return new Response(null, {
        status: 204,
        headers: headers(origin),
      });
    }

    // --------------------------------------
    // PUBLIC HEALTH CHECK
    // --------------------------------------

    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return json(
        {
          success: true,
          service: "DeafJobs Private Documents",
          version: VERSION,
          environment: "development",
          configured: isConfigured(env),
          auditBindingConfigured: Boolean(env.AUDIT_DB),
          auditApiEnabled: Boolean(env.AUDIT_DB),
          adminRequired: true,

          uploadsEnabled: uploadsAllowed(env),

          recoveryEnabled: uploadsAllowed(env),
          allMutationSwitchesDisabled: allMutationSwitchesDisabled(env),
          reviewsEnabled: reviewsAllowed(env),

          reviewAuthConfigured: Boolean(
            env.FIREBASE_API_KEY &&
            env.REVIEW_AUTH_EMAIL &&
            env.REVIEW_AUTH_PASSWORD &&
            env.REVIEW_AUTH_UID,
          ),

          reviewSwitchConfigured: ["true", "false"].includes(env.DOCUMENT_REVIEWS_ENABLED),

          storageVersion: STORAGE_VERSION,

          lifecycleAuthConfigured: isLifecycleConfigured(env),

          lifecycleFoundationImplemented: true,

          lifecycleOperationsImplemented: true,

          lifecycleIntegrationVerified: false,

          deletionsEnabled: lifecycleActionEnabled(env, "quarantine"),

          restoresEnabled: lifecycleActionEnabled(env, "restore"),

          purgesEnabled: false,

          retentionDays: DOCUMENT_RETENTION_DAYS,

          permanentPurgeImplemented: false,

          automaticPurgeEnabled: false,

          productionWritesEnabled: false,
        },
        200,
        origin,
      );
    }

    // --------------------------------------
    // PROTECTED ENDPOINT AUTHORIZATION
    // --------------------------------------

    if (PROTECTED_ENDPOINTS.has(path)) {
      const denied = await authorizeDocumentRequest(request, env, origin);

      if (denied) {
        try {
          await writeAuditLog(env, {
            requestId: crypto.randomUUID(),
            uid: null,
            action: "ACCESS_DENIED",
            result: getAuditResult(denied.status, true),
            httpStatus: denied.status,
          });
        } catch {
          console.error("DENIED_ACCESS_AUDIT_FAILED");
        }

        return denied;
      }
    }

    // --------------------------------------
    // LEGACY UPLOAD ENDPOINT DISABLED
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/upload-test-disabled") {
      if (!ALLOWED_ORIGINS.has(origin)) {
        return json(
          {
            success: false,
            message: "Development origin required.",
          },
          403,
          origin,
        );
      }

      return json(
        {
          success: false,
          message: "Use integrated candidate document uploads.",
        },
        410,
        origin,
      );
    }

    // --------------------------------------
    // PRIVATE STORAGE CONNECTION
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/connection-test") {
      return runAuditedOperation(
        request,
        env,
        origin,
        "STORAGE_CONNECTION",

        async () => {
          try {
            await testPrivateStorage(env);

            return json(
              {
                success: true,
                version: VERSION,
                environment: "development",
                administrator: true,
                signatureVerified: true,
                driveConnected: true,
                folderRestricted: true,
                uploadsEnabled: env.DOCUMENT_UPLOADS_ENABLED === "true",
                fileWritten: false,
                productionWritten: false,
                message: "Secure private storage connection verified.",
              },
              200,
              origin,
            );
          } catch {
            console.error("STORAGE_CONNECTION_FAILED");

            return json(
              {
                success: false,
                message: "Unable to verify private storage connection.",
              },
              502,
              origin,
            );
          }
        },
      );
    }

    // --------------------------------------
    // DOCUMENT UPLOAD
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/upload-document") {
      return runAuditedOperation(
        request,
        env,
        origin,
        "DOCUMENT_UPLOAD",

        (audit) => handleIntegratedUpload(request, env, origin, audit),
      );
    }

    // --------------------------------------
    // DOCUMENT RECOVERY
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/recover-document") {
      return runAuditedOperation(
        request,
        env,
        origin,
        "DOCUMENT_RECOVERY",

        (audit) => handleDocumentRecovery(request, env, origin, audit),
      );
    }

    // --------------------------------------
    // DOCUMENT DOWNLOAD
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/download-document") {
      return runAuditedOperation(
        request,
        env,
        origin,
        "DOCUMENT_DOWNLOAD",

        (audit) => handleDocumentDownload(request, env, origin, audit),
      );
    }

    // --------------------------------------
    // AUDITED DOCUMENT REVIEW
    // VERSION 1.4.4
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/review-document") {
      return runAuditedOperation(
        request,
        env,
        origin,
        "DOCUMENT_REVIEW",

        (audit) => handleDocumentReview(request, env, origin, audit),
      );
    }

    // --------------------------------------
    // PROTECTED AUDIT API
    // --------------------------------------

    if (request.method === "POST" && path === "/admin/audit-logs") {
      return handleAuditLogs(request, env, origin);
    }

    // ==========================================
    // DOCUMENT LIFECYCLE ENDPOINTS
    // VERSION 1.5.0
    // DEVELOPMENT ONLY
    // ==========================================

    // DELETE DOCUMENT

    if (request.method === "POST" && path === "/admin/delete-document") {
      return runAuditedOperation(
        request,
        env,
        origin,

        "DOCUMENT_DELETE",

        (audit) => handleDocumentDelete(request, env, origin, audit),
      );
    }

    // RESTORE DOCUMENT

    if (request.method === "POST" && path === "/admin/restore-document") {
      return runAuditedOperation(
        request,
        env,
        origin,

        "DOCUMENT_RESTORE",

        (audit) => handleDocumentRestore(request, env, origin, audit),
      );
    }

    // DELETED DOCUMENTS LISTING

    if (request.method === "POST" && path === "/admin/deleted-documents") {
      return runAuditedOperation(
        request,
        env,
        origin,

        "DOCUMENT_DELETED_LIST",

        (audit) => handleDeletedDocuments(request, env, origin, audit),
      );
    }

    // RECONCILE INTERRUPTED OPERATION

    if (request.method === "POST" && path === "/admin/reconcile-document") {
      return runAuditedOperation(
        request,
        env,
        origin,

        "DOCUMENT_RECONCILE",

        (audit) => handleDocumentReconcile(request, env, origin, audit),
      );
    }

    // ==========================================
    // PERMANENT PURGE — ALWAYS DISABLED
    // ==========================================

    if (request.method === "POST" && path === "/admin/purge-document") {
      return runAuditedOperation(
        request,
        env,
        origin,

        "DOCUMENT_PURGE",

        async (audit) => {
          audit.knownBlocked = true;

          return json(
            {
              success: false,

              version: VERSION,

              environment: "development",

              requestId: audit.requestId,

              permanentPurgeImplemented: false,

              automaticPurgeEnabled: false,

              fileWritten: false,

              fileMoved: false,

              fileDeleted: false,

              productionWritten: false,

              message: "Permanent document deletion is disabled.",
            },

            503,

            origin,
          );
        },
      );
    }

    return json(
      {
        success: false,
        message: "Endpoint not found.",
      },
      404,
      origin,
    );
  },
};
