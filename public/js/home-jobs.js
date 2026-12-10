import "./job.js";

// ==========================================
// DEAFJOBS HOMEPAGE JOBS v1.1
// STATIC HTML + LIVE JOB REFRESH PREPARATION
// ==========================================

const portal = window.DeafJobsPortal;

const JOBS_PER_SECTOR = 4;

function createHomeJobCard(job) {
  const card = portal.element(
    "article",
    "flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-blue-300 hover:shadow-md",
  );

  const top = portal.element("div", "flex items-start gap-3");

  const iconBox = portal.element(
    "div",
    job.sector === "Government"
      ? "shrink-0 rounded-xl bg-blue-50 p-3 text-blue-700"
      : "shrink-0 rounded-xl bg-emerald-50 p-3 text-emerald-700",
  );

  iconBox.append(portal.icon(job.sector === "Government" ? "landmark" : "building-2", "h-6 w-6"));

  const identity = portal.element("div", "min-w-0 flex-1");

  const title = portal.element("h3", "break-words text-base font-extrabold leading-snug");

  const titleLink = portal.element("a", "hover:text-blue-700 hover:underline", job.title);

  titleLink.href = portal.jobUrl(job);

  title.append(titleLink);

  identity.append(
    title,
    portal.element("p", "mt-1 break-words text-sm text-slate-500", job.company),
  );

  top.append(iconBox, identity);

  const badges = portal.element("div", "mt-4 flex flex-wrap gap-2");

  badges.append(
    portal.element(
      "span",
      "rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700",
      portal.safeText(job.employmentType, "Job"),
    ),
  );

  if (job.verified === true) {
    badges.append(
      portal.element(
        "span",
        "rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700",
        "Source checked",
      ),
    );
  }

  function detail(iconName, value) {
    const row = portal.element("div", "flex items-start gap-2 text-sm text-slate-600");

    row.append(
      portal.icon(iconName, "mt-0.5 h-4 w-4 shrink-0"),
      portal.element("span", "min-w-0 break-words", value),
    );

    return row;
  }

  const details = portal.element("div", "mt-4 flex-1 space-y-3 pb-5");
  details.append(
    detail("map-pin", portal.location(job)),

    detail("wallet", portal.safeText(job.salary, "Salary not disclosed")),

    detail(
      "graduation-cap",
      (() => {
        const value = portal.safeText(job.qualification, "Check requirements");

        return value.length > 90 ? `${value.slice(0, 89)}…` : value;
      })(),
    ),
    detail("accessibility", portal.safeText(job.deafEligibility, "Eligibility not confirmed")),
  );

  const bottom = portal.element("div", "mt-auto space-y-3 border-t border-slate-100 pt-4");
  bottom.append(
    portal.element(
      "p",
      "text-xs font-medium text-slate-500",
      job.deadline
        ? `Last date: ${portal.formatDate(job.deadline)}`
        : `Posted: ${portal.formatDate(job.postedDate)}`,
    ),
  );

  const view = portal.element(
    "a",
    "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-center text-sm font-bold text-white transition hover:bg-blue-700",
    "View Job Details",
  );

  view.href = portal.jobUrl(job);

  view.setAttribute("aria-label", `View job details: ${job.title}`);

  view.append(portal.icon("arrow-right", "h-4 w-4 shrink-0"));

  bottom.append(view);

  card.append(top, badges, details, bottom);

  return card;
}

// ==========================================
// RENDER JOB SECTOR
// ==========================================

function renderSector(jobs, sector, container, status) {
  const selected = jobs.filter((job) => job.sector === sector).slice(0, JOBS_PER_SECTOR);

  container.replaceChildren();

  if (!selected.length) {
    status.textContent = `No active ${sector.toLowerCase()} vacancies right now. Please check again for new opportunities.`;

    status.classList.remove("hidden");

    container.classList.add("hidden");

    return;
  }

  const fragment = document.createDocumentFragment();

  selected.forEach((job) => {
    fragment.append(createHomeJobCard(job));
  });

  container.append(fragment);

  container.classList.remove("hidden");

  status.classList.add("hidden");
}

// ==========================================
// LOAD HOMEPAGE JOBS
// ==========================================

async function loadHomeJobs() {
  const government = document.getElementById("homeGovernmentJobs");

  const privateJobs = document.getElementById("homePrivateJobs");

  const governmentStatus = document.getElementById("homeGovernmentStatus");

  const privateStatus = document.getElementById("homePrivateStatus");
  if (!portal || typeof portal.loadJobs !== "function") {
    const message = "Live job updates are unavailable. Please visit the Jobs page.";

    governmentStatus.textContent = message;
    privateStatus.textContent = message;

    governmentStatus.classList.remove("hidden");
    privateStatus.classList.remove("hidden");

    return;
  }
  if (!government || !privateJobs || !governmentStatus || !privateStatus) {
    return;
  }
  for (const container of [government, privateJobs]) {
    container.querySelectorAll("[data-home-static-job]").forEach((card) => {
      const expiresAt = card.dataset.expiresAt;

      if (
        expiresAt &&
        (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())
      ) {
        card.remove();
      }
    });
  }
  try {
    const jobs = await portal.loadJobs();

    const activeJobs = jobs
      .filter((job) => job.status === "published" && job.demo !== true && !portal.isExpired(job))
      .sort((a, b) => b.postedDate.localeCompare(a.postedDate));

    renderSector(activeJobs, "Government", government, governmentStatus);

    renderSector(activeJobs, "Private", privateJobs, privateStatus);
  } catch (error) {
    console.error("Homepage jobs unavailable:", error);

    preserveStaticJobs(government, governmentStatus);

    preserveStaticJobs(privateJobs, privateStatus);
  } finally {
    portal?.refreshIcons();
  }
}

function preserveStaticJobs(container, status) {
  const cards = container.querySelectorAll("[data-home-static-job]");

  cards.forEach((card) => {
    const expiresAt = card.dataset.expiresAt;

    if (
      expiresAt &&
      (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())
    ) {
      card.remove();
    }
  });

  const remaining = container.querySelectorAll("[data-home-static-job]").length;

  // Remove unconfirmed dynamic cards.
  if (!remaining) {
    container.replaceChildren();
  }

  container.classList.toggle("hidden", remaining === 0);

  status.textContent = remaining
    ? "Live updates are unavailable. Showing previously published listings. Confirm current availability before applying."
    : "Live jobs are unavailable. Please visit the Jobs page or try again later.";

  status.classList.remove("hidden");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", loadHomeJobs, { once: true });
} else {
  loadHomeJobs();
}
