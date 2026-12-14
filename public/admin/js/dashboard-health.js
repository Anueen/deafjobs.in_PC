const services = {
  contact: "deafjobs-contact-prod",
  registration: "deafjobs-registration",
  media: "deafjobs-media",
  seo: "deafjobs-seo-automation",
  sitemap: "deafjobs-sitemap",
};
const allowedOrigins = ["https://deafjobs.in", "https://www.deafjobs.in"];
const keys = [...Object.keys(services), "zoho", "turnstile"];
function status(key, message, good = false) {
  const el = document.getElementById(`health-${key}`);
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("text-emerald-600", good);
  el.classList.toggle("text-slate-500", !good);
  if (window.gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    window.gsap.fromTo(
      el,
      { opacity: 0.4 },
      { opacity: 1, duration: 0.3, overwrite: true, clearProps: "opacity" },
    );
  }
}
async function check(key, service) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`https://${service}.deafinjobs.workers.dev/health`, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) {
      status(key, `HTTP ${response.status}`);
      return null;
    }
    const data = await response.json();
    if (
      data.success !== true ||
      data.configured === false ||
      (["contact", "registration"].includes(key) && data.environment !== "production")
    ) {
      status(key, "Check failed");
      return null;
    }
    status(key, "Reachable", true);
    return data;
  } catch {
    status(key, "Unable to verify");
    return null;
  } finally {
    clearTimeout(timer);
  }
}
export async function refreshSystemHealth() {
  const checked = document.getElementById("healthChecked");
  if (!allowedOrigins.includes(location.origin)) {
    keys.forEach((key) => status(key, "Not checked"));
    if (checked)
      checked.textContent = "Local preview: production checks skipped (origin restriction).";
    return;
  }
  keys.forEach((key) => status(key, "Checking…"));
  const results = await Promise.all(
    Object.entries(services).map(async ([key, service]) => [key, await check(key, service)]),
  );
  const { contact, registration } = Object.fromEntries(results);
  const zoho =
    contact?.zohoEmailConfigured === true &&
    contact?.zohoEmailEnabled === true &&
    registration?.zohoConfigured === true &&
    registration?.zohoProductionEmailEnabled === true;
  const turnstile =
    contact?.turnstileConfigured === true && registration?.turnstileConfigured === true;
  status(
    "zoho",
    !contact || !registration
      ? "Not verified"
      : zoho
        ? "Configured / enabled"
        : "Check configuration",
    zoho,
  );
  status(
    "turnstile",
    !contact || !registration ? "Not verified" : turnstile ? "Configured" : "Check configuration",
    turnstile,
  );
  if (checked)
    checked.textContent =
      "Last check attempt: " +
      new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
      " IST";
}
