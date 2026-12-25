// ======================================================
// DEAFJOBS ENGLISH ACADEMY
// SHARED ADMIN CONFIGURATION
// ======================================================

// ======================================================
// COLLECTIONS
// ======================================================

export const ACADEMY_COLLECTIONS = Object.freeze({
  ADMISSIONS: "englishAdmissions",
  DEMO_REQUESTS: "englishDemoRequests",
  STUDENTS: "englishStudents",
  BATCHES: "englishBatches",
  ADMISSION_INDEX: "englishAdmissionIndex",
});
export const ACADEMY_SCHEMA_VERSION = 1;

export const BATCH_STATUS = Object.freeze({
  UPCOMING: "upcoming",
  ACTIVE: "active",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});
// ======================================================
// GENERAL CONFIGURATION
// ======================================================

export const ACADEMY_CONFIG = Object.freeze({
  NAME: "Deaf English Learning Academy",

  PORTAL_URL: "https://academy.deafjobs.in",

  PUBLIC_URL: "/learn-english",

  REGISTRATION_URL: "/english-register",

  DEMO_URL: "/english-demo",

  PAGE_SIZE: 20,

  SEARCH_DEBOUNCE_MS: 350,

  REFRESH_COOLDOWN_MS: 15000,

  LOCALE: "en-IN",

  TIME_ZONE: "Asia/Kolkata",

  // Enable only after secure backend integration.
  ADMISSIONS_ENABLED: false,

  DEMO_BOOKING_ENABLED: false,

  ACCOUNT_PROVISIONING_ENABLED: false,
});

// ======================================================
// COURSE DEFINITIONS
// ======================================================

export const ACADEMY_COURSES = Object.freeze(
  [
    {
      id: "level_1",
      level: 1,
      name: "Basic Grammar",
      label: "Level 1 - Basic Grammar",
      durationMonths: 3,
      totalTopics: 15,
      category: "Beginner",
      icon: "book-open",
      color: "indigo",
    },

    {
      id: "level_2",
      level: 2,
      name: "Intermediate Grammar",
      label: "Level 2 - Intermediate Grammar",
      durationMonths: 3,
      totalTopics: 14,
      category: "Intermediate",
      icon: "notebook-pen",
      color: "emerald",
    },

    {
      id: "level_3",
      level: 3,
      name: "Advanced Grammar",
      label: "Level 3 - Advanced Grammar",
      durationMonths: 3,
      totalTopics: null,
      category: "Advanced",
      icon: "book-open-check",
      color: "purple",
    },

    {
      id: "level_4",
      level: 4,
      name: "Professional English & Job Communication",
      label: "Level 4 - Professional English",
      durationMonths: null,
      totalTopics: null,
      category: "Professional",
      icon: "briefcase-business",
      color: "amber",
    },
  ].map(Object.freeze),
);

// ======================================================
// COURSE PREFERENCES
// ======================================================

export const COURSE_PREFERENCES = Object.freeze([
  ...ACADEMY_COURSES.map((course) => course.label),
  "Need teacher guidance",
]);

// ======================================================
// ENGLISH PROFICIENCY
// ======================================================

export const ENGLISH_LEVELS = Object.freeze([
  "Complete Beginner",
  "Basic",
  "Intermediate",
  "Advanced",
  "Not Sure",
]);

// ======================================================
// CLASS TIMINGS
// ======================================================

export const CLASS_TIMINGS = Object.freeze([
  "Morning",
  "Afternoon",
  "Evening",
  "Weekend",
  "Flexible",
]);

// ======================================================
// EDUCATIONAL QUALIFICATIONS
// ======================================================

export const EDUCATION_LEVELS = Object.freeze([
  "Below Class 10",
  "Class 10",
  "Class 12",
  "ITI/Diploma",
  "Graduate",
  "Postgraduate",
  "Other",
]);

// ======================================================
// OCCUPATIONS
// ======================================================

export const OCCUPATIONS = Object.freeze([
  "Student",
  "Job Seeker",
  "Working Professional",
  "Self-employed",
  "Other",
]);

// ======================================================
// ADMISSION STATUS
// ======================================================

export const ADMISSION_STATUS = Object.freeze({
  PENDING: "pending",
  UNDER_REVIEW: "under_review",
  APPROVED: "approved",
  REJECTED: "rejected",
  ENROLLED: "enrolled",
});

// ======================================================
// DEMO REQUEST STATUS
// ======================================================

export const DEMO_STATUS = Object.freeze({
  PENDING: "pending",
  CONTACTED: "contacted",
  SCHEDULED: "scheduled",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  NO_SHOW: "no_show",
});

// ======================================================
// STUDENT STATUS
// ======================================================

export const STUDENT_STATUS = Object.freeze({
  ACTIVE: "active",
  INACTIVE: "inactive",
  COMPLETED: "completed",
  WITHDRAWN: "withdrawn",
});

// ======================================================
// ACADEMY ACCOUNT STATUS
// ======================================================

export const ACCOUNT_STATUS = Object.freeze({
  NOT_CREATED: "not_created",
  PROVISIONING: "provisioning",
  INVITED: "invited",
  ACTIVE: "active",
  SUSPENDED: "suspended",
  FAILED: "failed",
});

// ======================================================
// STATUS DISPLAY CONFIGURATION
// ======================================================

export const STATUS_META = Object.freeze({
  pending: {
    label: "Pending",
    icon: "clock",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },

  under_review: {
    label: "Under Review",
    icon: "search",
    className: "bg-blue-50 text-blue-700 border-blue-200",
  },

  approved: {
    label: "Approved",
    icon: "check-circle",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },

  rejected: {
    label: "Rejected",
    icon: "x-circle",
    className: "bg-red-50 text-red-700 border-red-200",
  },

  enrolled: {
    label: "Enrolled",
    icon: "graduation-cap",
    className: "bg-purple-50 text-purple-700 border-purple-200",
  },

  contacted: {
    label: "Contacted",
    icon: "message-circle",
    className: "bg-blue-50 text-blue-700 border-blue-200",
  },

  scheduled: {
    label: "Scheduled",
    icon: "calendar-check",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },

  completed: {
    label: "Completed",
    icon: "check-circle",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },

  cancelled: {
    label: "Cancelled",
    icon: "x-circle",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },

  no_show: {
    label: "No Show",
    icon: "user-x",
    className: "bg-orange-50 text-orange-700 border-orange-200",
  },

  active: {
    label: "Active",
    icon: "check-circle",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },

  inactive: {
    label: "Inactive",
    icon: "pause-circle",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },

  withdrawn: {
    label: "Withdrawn",
    icon: "user-minus",
    className: "bg-red-50 text-red-700 border-red-200",
  },

  not_created: {
    label: "Not Created",
    icon: "user-plus",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },

  provisioning: {
    label: "Creating Account",
    icon: "loader-circle",
    className: "bg-blue-50 text-blue-700 border-blue-200",
  },

  disabled: {
    label: "Disabled",
    icon: "lock",
    className: "bg-red-50 text-red-700 border-red-200",
  },
  invited: {
    label: "Invitation Pending",
    icon: "mail",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },

  suspended: {
    label: "Suspended",
    icon: "shield-off",
    className: "bg-red-50 text-red-700 border-red-200",
  },
  failed: {
    label: "Failed",
    icon: "alert-circle",
    className: "bg-red-50 text-red-700 border-red-200",
  },
});

// ======================================================
// ADMISSION WORKFLOW
// ======================================================

export const ADMISSION_TRANSITIONS = Object.freeze({
  pending: Object.freeze(["under_review"]),

  under_review: Object.freeze(["approved", "rejected"]),

  approved: Object.freeze(["enrolled", "under_review"]),

  rejected: Object.freeze(["under_review"]),

  enrolled: Object.freeze([]),
});

// ======================================================
// DEMO WORKFLOW
// ======================================================

export const DEMO_TRANSITIONS = Object.freeze({
  pending: Object.freeze(["contacted", "cancelled"]),

  contacted: Object.freeze(["scheduled", "cancelled"]),

  scheduled: Object.freeze(["completed", "cancelled", "no_show"]),

  completed: Object.freeze([]),

  cancelled: Object.freeze(["pending"]),

  no_show: Object.freeze(["contacted"]),
});

// ======================================================
// FIELD VALIDATION LIMITS
// ======================================================

export const FIELD_LIMITS = Object.freeze({
  FULL_NAME: 100,
  EMAIL: 150,
  WHATSAPP: 16,
  CITY: 80,
  STATE: 80,
  LEARNING_GOAL: 500,
  LEARNING_SUPPORT: 500,
  ADMIN_NOTES: 2000,
});

// ======================================================
// HELPER: GET COURSE
// ======================================================

export function getCourse(courseValue) {
  return (
    ACADEMY_COURSES.find((course) => course.id === courseValue || course.label === courseValue) ||
    null
  );
}

// ======================================================
// HELPER: GET COURSE LABEL
// ======================================================

export function getCourseLabel(courseValue) {
  if (courseValue === "Need teacher guidance") {
    return courseValue;
  }

  return getCourse(courseValue)?.label || "Not specified";
}

// ======================================================
// HELPER: GET STATUS DISPLAY
// ======================================================

export function getStatusMeta(status) {
  if (Object.hasOwn(STATUS_META, status)) {
    return STATUS_META[status];
  }

  return {
    label: "Unknown",
    icon: "help-circle",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  };
}

// ======================================================
// HELPER: VALIDATE ADMISSION TRANSITION
// ======================================================

export function canChangeAdmissionStatus(currentStatus, nextStatus) {
  if (!Object.hasOwn(ADMISSION_TRANSITIONS, currentStatus)) {
    return false;
  }

  return ADMISSION_TRANSITIONS[currentStatus].includes(nextStatus);
}

// ======================================================
// HELPER: VALIDATE DEMO TRANSITION
// ======================================================

export function canChangeDemoStatus(currentStatus, nextStatus) {
  if (!Object.hasOwn(DEMO_TRANSITIONS, currentStatus)) {
    return false;
  }

  return DEMO_TRANSITIONS[currentStatus].includes(nextStatus);
}

// ======================================================
// HELPER: FORMAT DATE
// ======================================================

export function formatAcademyDate(value, includeTime = false) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  try {
    let date;

    if (typeof value?.toDate === "function") {
      date = value.toDate();
    } else if (typeof value?.seconds === "number") {
      date = new Date(value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1000000));
    } else if (value instanceof Date) {
      date = value;
    } else if (typeof value === "string" || typeof value === "number") {
      date = new Date(value);
    } else {
      return "—";
    }

    if (Number.isNaN(date.getTime())) {
      return "—";
    }

    const options = {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: ACADEMY_CONFIG.TIME_ZONE,
    };

    if (includeTime) {
      options.hour = "2-digit";
      options.minute = "2-digit";
      options.hour12 = true;
    }

    return new Intl.DateTimeFormat(ACADEMY_CONFIG.LOCALE, options).format(date);
  } catch {
    return "—";
  }
}

// ======================================================
// HELPER: NORMALIZE INDIAN WHATSAPP NUMBER
// ======================================================

export function normalizeWhatsapp(value) {
  if (typeof value !== "string") {
    return null;
  }

  const cleaned = value.trim().replace(/[\s-]/g, "");

  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }

  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }

  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }

  return null;
}
