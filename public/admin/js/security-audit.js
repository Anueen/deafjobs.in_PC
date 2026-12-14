// DeafJobs Security Audit Client v1.0.1
// Development only

const API = "https://deafjobs-security-dev.deafinjobs.workers.dev";

const DEVELOPMENT_ORIGINS = new Set(
  [5000, 5500, 5501].flatMap((port) => [`http://localhost:${port}`, `http://127.0.0.1:${port}`]),
);

async function sendSecurityRequest(user, endpoint) {
  if (!DEVELOPMENT_ORIGINS.has(location.origin)) {
    return { success: false, skipped: true };
  }

  if (!user) {
    return { success: false };
  }

  try {
    const token = await user.getIdToken();

    const response = await fetch(`${API}${endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      console.warn("Security audit request:", response.status);

      return {
        success: false,
        status: response.status,
      };
    }

    const data = await response.json();

    return {
      success: data.success === true && data.environment === "development",
      status: response.status,
    };
  } catch {
    console.warn("Security audit request unavailable.");

    return { success: false };
  }
}

export function auditAdminSession(user) {
  return sendSecurityRequest(user, "/admin/session/verify");
}

export function auditLogoutRequest(user) {
  return sendSecurityRequest(user, "/admin/session/logout");
}
