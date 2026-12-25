// ======================================================
// DEAFJOBS ENGLISH ACADEMY
// CENTRALIZED ADMIN API SERVICE
// ======================================================

import {
  ACADEMY_CONFIG,
  ADMISSION_STATUS,
  DEMO_STATUS,
  ACCOUNT_STATUS,
  getCourse,
  FIELD_LIMITS,
} from "./academy-config.js";

// ======================================================
// API CONFIGURATION
// ======================================================

// Set the existing Cloudflare Worker API origin
// after confirming the current backend configuration.
//
// Example format:
// https://your-existing-api-domain
//
// Do not include a trailing slash.

const API_BASE_URL = "";

// Keep disabled until backend routes are implemented.

const API_ENABLED = false;

const REQUEST_TIMEOUT_MS = 20000;

const API_PREFIX = "/api/admin/academy";

// ======================================================
// API ENDPOINTS
// ======================================================

export const ACADEMY_ENDPOINTS = Object.freeze({
  OVERVIEW: `${API_PREFIX}/overview`,
  ADMISSIONS: `${API_PREFIX}/admissions`,
  DEMOS: `${API_PREFIX}/demos`,
  STUDENTS: `${API_PREFIX}/students`,
  BATCHES: `${API_PREFIX}/batches`,
});

// ======================================================
// CUSTOM API ERROR
// ======================================================

export class AcademyApiError extends Error {
  constructor(message, { status = 0, code = "ACADEMY_API_ERROR" } = {}) {
    super(message);

    this.name = "AcademyApiError";
    this.status = status;
    this.code = code;
  }
}

// ======================================================
// AUTHENTICATION PROVIDER
// ======================================================

let authTokenProvider = null;

export function configureAcademyService({ getIdToken } = {}) {
  if (typeof getIdToken !== "function") {
    throw new AcademyApiError("A valid authentication token provider is required.", {
      code: "AUTH_PROVIDER_INVALID",
    });
  }

  authTokenProvider = getIdToken;
}

// ======================================================
// SERVICE AVAILABILITY
// ======================================================

export function isAcademyApiEnabled() {
  return API_ENABLED && Boolean(API_BASE_URL);
}

function ensureApiEnabled() {
  if (!isAcademyApiEnabled()) {
    throw new AcademyApiError("Academy backend integration is not available yet.", {
      code: "API_NOT_CONFIGURED",
    });
  }
}

// ======================================================
// AUTHENTICATION TOKEN
// ======================================================

async function getAuthToken(forceRefresh = false) {
  if (!authTokenProvider) {
    throw new AcademyApiError("Administrator authentication is not configured.", {
      status: 401,
      code: "AUTH_NOT_CONFIGURED",
    });
  }

  const token = await authTokenProvider(forceRefresh);

  if (typeof token !== "string" || !token.trim()) {
    throw new AcademyApiError("Your session has expired. Please sign in again.", {
      status: 401,
      code: "AUTH_REQUIRED",
    });
  }

  return token;
}

// ======================================================
// RECORD ID VALIDATION
// ======================================================

function validateRecordId(id) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    throw new AcademyApiError("Invalid record ID.", {
      code: "INVALID_RECORD_ID",
    });
  }

  return encodeURIComponent(id);
}

// ======================================================
// QUERY PARAMETER BUILDER
// ======================================================

function buildQueryString(params = {}) {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "" || value === "all") {
      return;
    }

    query.set(key, String(value));
  });

  const queryString = query.toString();

  return queryString ? `?${queryString}` : "";
}

// ======================================================
// VALIDATE ENUM VALUE
// ======================================================

function validateEnum(value, allowedValues, label) {
  if (!allowedValues.includes(value)) {
    throw new AcademyApiError(`Invalid ${label}.`, {
      code: "INVALID_FIELD_VALUE",
    });
  }

  return value;
}

// ======================================================
// PAGINATION
// ======================================================

function normalizePageSize(value) {
  const size = Number(value);

  if (!Number.isInteger(size) || size < 1) {
    return ACADEMY_CONFIG.PAGE_SIZE;
  }

  return Math.min(size, 100);
}

function normalizeSearch(value) {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

// ======================================================
// ERROR MESSAGE HANDLER
// ======================================================

function getHttpErrorMessage(status) {
  switch (status) {
    case 400:
      return "Invalid request. Please check the information.";

    case 401:
      return "Your session has expired. Please sign in again.";

    case 403:
      return "You do not have permission to perform this action.";

    case 404:
      return "The requested record could not be found.";

    case 409:
      return "The record has changed or conflicts with existing data.";

    case 422:
      return "The submitted information is invalid.";

    case 429:
      return "Too many requests. Please try again later.";

    default:
      return "Unable to complete the request. Please try again.";
  }
}

// ======================================================
// CENTRALIZED HTTP REQUEST
// ======================================================

async function request(endpoint, { method = "GET", body, params } = {}, retried = false) {
  ensureApiEnabled();

  const token = await getAuthToken(retried);

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const url = `${API_BASE_URL.replace(/\/+$/, "")}` + `${endpoint}${buildQueryString(params)}`;

  try {
    const headers = {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    };

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      method,
      headers,

      body: body !== undefined ? JSON.stringify(body) : undefined,

      signal: controller.signal,

      cache: "no-store",

      credentials: "omit",

      redirect: "error",
    });

    // Retry an expired session once.
    // Only retry GET requests automatically.
    // Mutations must not be repeated blindly.

    if (response.status === 401 && !retried && method === "GET") {
      return request(endpoint, { method, body, params }, true);
    }

    if (!response.ok) {
      throw new AcademyApiError(getHttpErrorMessage(response.status), {
        status: response.status,
        code: `HTTP_${response.status}`,
      });
    }

    if (response.status === 204) {
      return null;
    }

    const contentType = response.headers.get("content-type") || "";

    if (!contentType.includes("application/json")) {
      throw new AcademyApiError("The server returned an unexpected response.", {
        code: "INVALID_RESPONSE",
      });
    }

    const result = await response.json();

    if (!result || typeof result !== "object" || result.success !== true) {
      throw new AcademyApiError("The server could not complete the request.", {
        code: "REQUEST_FAILED",
      });
    }

    return result.data ?? null;
  } catch (error) {
    if (error instanceof AcademyApiError) {
      throw error;
    }

    if (error.name === "AbortError") {
      throw new AcademyApiError("The request timed out. Please check the record before retrying.", {
        code: "REQUEST_TIMEOUT",
      });
    }

    if (error instanceof SyntaxError) {
      throw new AcademyApiError("The server returned invalid JSON.", {
        code: "INVALID_JSON",
      });
    }

    throw new AcademyApiError("Unable to connect to the Academy backend.", {
      code: "NETWORK_ERROR",
    });
  } finally {
    clearTimeout(timeout);
  }
}

// ======================================================
// ACADEMY OVERVIEW
// ======================================================

export async function getAcademyOverview() {
  return request(ACADEMY_ENDPOINTS.OVERVIEW);
}

// ======================================================
// ADMISSION APPLICATIONS
// ======================================================

export async function getAdmissionApplications({
  search = "",
  course = "all",
  status = "all",
  limit = ACADEMY_CONFIG.PAGE_SIZE,
  cursor = null,
} = {}) {
  return request(ACADEMY_ENDPOINTS.ADMISSIONS, {
    params: {
      search: normalizeSearch(search),
      course,
      status,
      limit: normalizePageSize(limit),
      cursor,
    },
  });
}

// ======================================================
// SINGLE ADMISSION APPLICATION
// ======================================================

export async function getAdmissionApplication(id) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.ADMISSIONS}/${recordId}`);
}

// ======================================================
// UPDATE ADMISSION STATUS
// ======================================================

export async function updateAdmissionStatus(id, { status, notes = "" } = {}) {
  const recordId = validateRecordId(id);

  validateEnum(
    status,
    [ADMISSION_STATUS.UNDER_REVIEW, ADMISSION_STATUS.APPROVED, ADMISSION_STATUS.REJECTED],
    "admission status",
  );

  return request(`${ACADEMY_ENDPOINTS.ADMISSIONS}/${recordId}/status`, {
    method: "PATCH",

    body: {
      status,

      notes: String(notes).trim().slice(0, FIELD_LIMITS.ADMIN_NOTES),
    },
  });
}

// ======================================================
// SAVE ADMISSION NOTES
// ======================================================

export async function saveAdmissionNotes(id, notes) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.ADMISSIONS}/${recordId}/notes`, {
    method: "PATCH",

    body: {
      notes: String(notes ?? "")
        .trim()
        .slice(0, FIELD_LIMITS.ADMIN_NOTES),
    },
  });
}

// ======================================================
// ENROL APPROVED APPLICANT
// ======================================================

export async function enrolStudent(applicationId, { courseId, batchId } = {}) {
  const recordId = validateRecordId(applicationId);

  const course = getCourse(courseId);

  if (!course) {
    throw new AcademyApiError("Please select a valid course.", {
      code: "INVALID_COURSE",
    });
  }

  validateRecordId(batchId);

  return request(`${ACADEMY_ENDPOINTS.ADMISSIONS}/${recordId}/enrol`, {
    method: "POST",

    body: {
      courseId: course.id,
      batchId,
    },
  });
}

// ======================================================
// DEMO REQUESTS
// ======================================================

export async function getDemoRequests({
  search = "",
  status = "all",
  timing = "all",
  limit = ACADEMY_CONFIG.PAGE_SIZE,
  cursor = null,
} = {}) {
  return request(ACADEMY_ENDPOINTS.DEMOS, {
    params: {
      search: normalizeSearch(search),
      status,
      timing,
      limit: normalizePageSize(limit),
      cursor,
    },
  });
}

// ======================================================
// SINGLE DEMO REQUEST
// ======================================================

export async function getDemoRequest(id) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.DEMOS}/${recordId}`);
}

// ======================================================
// UPDATE DEMO STATUS
// ======================================================

export async function updateDemoStatus(id, { status, notes = "" } = {}) {
  const recordId = validateRecordId(id);

  validateEnum(
    status,
    Object.values(DEMO_STATUS).filter((value) => value !== DEMO_STATUS.SCHEDULED),
    "demo status",
  );

  return request(`${ACADEMY_ENDPOINTS.DEMOS}/${recordId}/status`, {
    method: "PATCH",

    body: {
      status,

      notes: String(notes).trim().slice(0, FIELD_LIMITS.ADMIN_NOTES),
    },
  });
}

// ======================================================
// SCHEDULE DEMO CLASS
// ======================================================

export async function scheduleDemoClass(
  id,
  { scheduledAt, durationMinutes, meetingUrl, notes = "" } = {},
) {
  const recordId = validateRecordId(id);

  const date = new Date(scheduledAt);

  if (!scheduledAt || Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
    throw new AcademyApiError("Please select a valid future date and time.", {
      code: "INVALID_SCHEDULE",
    });
  }

  const duration = Number(durationMinutes);

  if (!Number.isInteger(duration) || duration < 1 || duration > 240) {
    throw new AcademyApiError("Please enter a valid session duration.", {
      code: "INVALID_DURATION",
    });
  }

  let meeting;

  try {
    meeting = new URL(meetingUrl);
  } catch {
    throw new AcademyApiError("Please enter a valid meeting link.", {
      code: "INVALID_MEETING_URL",
    });
  }

  const host = meeting.hostname.toLowerCase();

  const allowedHost = host === "meet.google.com" || host === "zoom.us" || host.endsWith(".zoom.us");

  if (
    meeting.protocol !== "https:" ||
    !allowedHost ||
    meeting.username ||
    meeting.password ||
    meeting.port
  ) {
    throw new AcademyApiError("Please use a valid Google Meet or Zoom link.", {
      code: "INVALID_MEETING_PROVIDER",
    });
  }

  return request(`${ACADEMY_ENDPOINTS.DEMOS}/${recordId}/schedule`, {
    method: "POST",

    body: {
      scheduledAt: date.toISOString(),
      durationMinutes: duration,
      meetingUrl: meeting.href,

      notes: String(notes).trim().slice(0, FIELD_LIMITS.ADMIN_NOTES),
    },
  });
}

// ======================================================
// STUDENT DIRECTORY
// ======================================================

export async function getAcademyStudents({
  search = "",
  course = "all",
  enrolment = "all",
  accountStatus = "all",
  limit = ACADEMY_CONFIG.PAGE_SIZE,
  cursor = null,
} = {}) {
  return request(ACADEMY_ENDPOINTS.STUDENTS, {
    params: {
      search: normalizeSearch(search),
      course,
      enrolment,
      accountStatus,
      limit: normalizePageSize(limit),
      cursor,
    },
  });
}

// ======================================================
// SINGLE STUDENT
// ======================================================

export async function getAcademyStudent(id) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.STUDENTS}/${recordId}`);
}

// ======================================================
// COURSE AND BATCH ALLOCATION
// ======================================================

export async function updateStudentAllocation(id, { courseId, batchId } = {}) {
  const recordId = validateRecordId(id);

  const course = getCourse(courseId);

  if (!course) {
    throw new AcademyApiError("Please select a valid course.", {
      code: "INVALID_COURSE",
    });
  }

  validateRecordId(batchId);

  return request(`${ACADEMY_ENDPOINTS.STUDENTS}/${recordId}/allocation`, {
    method: "PATCH",

    body: {
      courseId: course.id,
      batchId,
    },
  });
}

// ======================================================
// AVAILABLE BATCHES
// ======================================================

export async function getAcademyBatches({ courseId } = {}) {
  if (courseId && !getCourse(courseId)) {
    throw new AcademyApiError("Invalid course.", {
      code: "INVALID_COURSE",
    });
  }

  return request(ACADEMY_ENDPOINTS.BATCHES, {
    params: {
      courseId: courseId ? getCourse(courseId).id : undefined,
    },
  });
}

// ======================================================
// CREATE ACADEMY ACCOUNT
// ======================================================

export async function createStudentAccount(id) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.STUDENTS}/${recordId}/account`, {
    method: "POST",
  });
}

// ======================================================
// RESEND ACCOUNT INVITATION
// ======================================================

export async function resendStudentInvitation(id) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.STUDENTS}/${recordId}/account/invite`, {
    method: "POST",
  });
}

// ======================================================
// SEND PASSWORD RESET
// ======================================================

export async function sendStudentPasswordReset(id) {
  const recordId = validateRecordId(id);

  return request(`${ACADEMY_ENDPOINTS.STUDENTS}/${recordId}/account/reset-password`, {
    method: "POST",
  });
}

// ======================================================
// UPDATE ACCOUNT ACCESS
// ======================================================

export async function updateStudentAccountStatus(id, status) {
  const recordId = validateRecordId(id);

  validateEnum(status, [ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.SUSPENDED], "account status");

  return request(`${ACADEMY_ENDPOINTS.STUDENTS}/${recordId}/account/status`, {
    method: "PATCH",

    body: {
      status,
    },
  });
}
