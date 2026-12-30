import {
  loadPublishedJobs,
  loadPublishedJob,
  loadRelatedPublishedJobs,
  deadlineIso,
  hasDeadlineExpired,
  formatDeadline,
  getDeadlineStatus,
  getJobClosingInfo,
  getWalkInSchedules,
  getWalkInScheduleStatus,
} from "./jobs-api.js";

// DeafJobs individual job frontend — Phase 12F.8–12F.11

window.DeafJobsPortal = (() => {
  const CONFIG = {
    savedKey: "deafjobs_saved_jobs_v2",
  };

  let memorySaved = [];

  function element(tag, className = "", text = "") {
    const node = document.createElement(tag);

    if (className) node.className = className;

    if (text !== "") {
      node.textContent = String(text);
    }

    return node;
  }

  function icon(name, className = "h-5 w-5") {
    const node = element("i", className);

    node.dataset.lucide = name;
    node.setAttribute("aria-hidden", "true");

    return node;
  }

  function refreshIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  function show(node, visible) {
    if (node) {
      node.classList.toggle("hidden", !visible);
    }
  }

  function safeText(value, fallback = "") {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  }

  function stringList(value) {
    return Array.isArray(value)
      ? value.filter((item) => typeof item === "string" && item.trim())
      : [];
  }

  function safeUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
      return null;
    }

    try {
      const url = new URL(value);

      if (url.protocol !== "https:" || url.username || url.password) {
        return null;
      }

      return url.href;
    } catch {
      return null;
    }
  }

  function todayIndia() {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());

    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

    return `${values.year}-${values.month}-${values.day}`;
  }

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const date = new Date(`${value}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function formatDate(value) {
    if (!validDate(value)) return "Not specified";

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${value}T00:00:00Z`));
  }

  function isExpired(job) {
    if (hasDeadlineExpired(job)) {
      return true;
    }

    if (getApplicationMode(job) === "walk-in") {
      return getWalkInScheduleStatus(job) !== "active";
    }

    return false;
  }

  function isPublished(job) {
    return (
      job &&
      typeof job.id === "string" &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(job.id) &&
      typeof job.title === "string" &&
      job.title.trim() &&
      Boolean(safeText(job.company)) &&
      job.demo !== true &&
      ["Government", "Private"].includes(job.sector) &&
      job.status === "published" &&
      validDate(job.postedDate) &&
      job.postedDate <= todayIndia() &&
      (((job.deadline ?? "") === "" && (job.deadlineTime ?? "") === "") ||
        (Boolean(deadlineIso(job)) && job.deadline >= job.postedDate))
    );
  }

  async function loadJobs() {
    const jobs = await loadPublishedJobs();

    return jobs.filter(isPublished);
  }

  function getSaved() {
    try {
      const raw = localStorage.getItem(CONFIG.savedKey);

      if (raw === null) return [...memorySaved];

      const saved = JSON.parse(raw);

      return Array.isArray(saved) ? saved.filter((item) => typeof item === "string") : [];
    } catch {
      return [...memorySaved];
    }
  }

  function isSaved(slug) {
    return getSaved().includes(slug);
  }

  function toggleSaved(slug) {
    const saved = new Set(getSaved());

    if (saved.has(slug)) {
      saved.delete(slug);
    } else {
      saved.add(slug);
    }

    memorySaved = [...saved];

    try {
      localStorage.setItem(CONFIG.savedKey, JSON.stringify(memorySaved));
    } catch {
      // Keep bookmarks in memory if storage is unavailable.
    }

    return saved.has(slug);
  }

  function jobUrl(job) {
    if (job.slug) {
      return `/jobs/${encodeURIComponent(job.slug)}`;
    }

    return `/job?id=${encodeURIComponent(job.id)}`;
  }
  function location(job) {
    const city = safeText(job.city);
    const state = safeText(job.state);

    return [...new Set([city, state].filter(Boolean))].join(", ") || "Location not specified";
  }

  function makeBadge(text, style = "bg-slate-100 text-slate-700") {
    return element(
      "span",
      `inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold ${style}`,
      text,
    );
  }

  function companyIcon(job, large = false) {
    const node = element(
      "div",
      `${large ? "h-16 w-16" : "h-12 w-12"}
      flex shrink-0 items-center justify-center
      overflow-hidden rounded-xl border border-slate-100
      ${job.sector === "Government" ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700"}`,
    );

    function fallback() {
      node.replaceChildren(
        icon(
          job.sector === "Government" ? "landmark" : "building-2",
          large ? "h-8 w-8" : "h-6 w-6",
        ),
      );

      refreshIcons();
    }

    if (job.logoUrl) {
      const img = element("img", "h-full w-full object-contain p-1.5");

      img.alt = `${job.company} logo`;
      img.loading = "lazy";
      img.decoding = "async";

      img.addEventListener("error", fallback, {
        once: true,
      });

      img.src = job.logoUrl;

      node.append(img);
    } else {
      fallback();
    }

    return node;
  }

  function createThumbnail(job) {
    if (!job.thumbnailUrl) return null;

    const wrapper = element(
      "div",
      "overflow-hidden rounded-xl border border-slate-100 bg-slate-50",
    );

    const image = element("img", "aspect-video w-full object-contain");

    image.alt = `${job.title} recruitment image`;
    image.loading = "lazy";
    image.decoding = "async";

    image.addEventListener("error", () => wrapper.remove(), { once: true });

    image.src = job.thumbnailUrl;

    wrapper.append(image);

    return wrapper;
  }

  function metadata(iconName, value) {
    const row = element("div", "flex items-start gap-2 text-sm text-slate-600");

    row.append(
      icon(iconName, "mt-0.5 h-4 w-4 shrink-0"),
      element("span", "min-w-0 break-words", value),
    );

    return row;
  }

  function externalButton(url, label, primary = false) {
    const safe = safeUrl(url);

    if (!safe) return null;

    const link = element(
      "a",
      `inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold ${
        primary
          ? "bg-blue-700 text-white hover:bg-blue-800"
          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
      }`,
      label,
    );

    link.href = safe;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    link.append(icon("external-link", "h-4 w-4"));

    return link;
  }

  function makeSaveButton(job, onChange) {
    const button = element(
      "button",
      "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-blue-50",
    );

    button.type = "button";

    function update() {
      const saved = isSaved(job.id);

      button.replaceChildren(
        icon(saved ? "bookmark-check" : "bookmark", "h-5 w-5"),
        element("span", "", saved ? "Saved" : "Save"),
      );

      button.setAttribute("aria-pressed", String(saved));

      button.setAttribute(
        "aria-label",
        saved ? `Remove saved job: ${job.title}` : `Save job: ${job.title}`,
      );

      button.classList.toggle("text-blue-700", saved);

      refreshIcons();
    }

    button.addEventListener("click", () => {
      toggleSaved(job.id);

      update();

      if (typeof onChange === "function") {
        onChange();
      }
    });

    update();

    return button;
  }

  function appendFormattedText(parent, text) {
    const parts = text.split(/(\*\*[^*\n]+\*\*)/g);

    parts.forEach((part) => {
      if (!part) return;

      if (part.startsWith("**") && part.endsWith("**")) {
        parent.append(element("strong", "font-bold text-slate-900", part.slice(2, -2)));
      } else {
        parent.append(document.createTextNode(part));
      }
    });
  }

  function renderFormattedText(parent, text) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");

    let activeList = null;
    let activeParagraph = null;

    lines.forEach((rawLine) => {
      const line = rawLine.trim();

      if (!line) {
        activeList = null;
        activeParagraph = null;
        return;
      }

      const heading = line.match(/^#{1,3}\s+(.+)$/);

      if (heading) {
        activeList = null;
        activeParagraph = null;

        const node = element("h3", "mt-4 break-words text-base font-bold text-slate-900");

        appendFormattedText(node, heading[1]);
        parent.append(node);
        return;
      }

      const bullet = line.match(/^[-*•]\s+(.+)$/);
      const numbered = line.match(/^(\d+)[.)]\s+(.+)$/);

      if (bullet || numbered) {
        activeParagraph = null;

        const tag = numbered ? "ol" : "ul";

        if (!activeList || activeList.tagName.toLowerCase() !== tag) {
          activeList = element(
            tag,
            `${numbered ? "list-decimal" : "list-disc"} space-y-2 pl-6 text-sm leading-7 text-slate-600 marker:font-semibold marker:text-blue-600`,
          );

          if (numbered) {
            activeList.start = Number(numbered[1]);
          }

          parent.append(activeList);
        }

        const item = element("li", "break-words");

        appendFormattedText(item, numbered ? numbered[2] : bullet[1]);

        activeList.append(item);
        return;
      }

      activeList = null;

      if (!activeParagraph) {
        activeParagraph = element(
          "p",
          "whitespace-pre-line break-words text-sm leading-7 text-slate-600",
        );

        parent.append(activeParagraph);
      } else {
        activeParagraph.append(document.createTextNode("\n"));
      }

      appendFormattedText(activeParagraph, line);
    });
  }

  function addSection(parent, title, text) {
    if (!safeText(text)) return;

    const section = element("section", "space-y-3");

    section.append(element("h2", "text-lg font-extrabold text-slate-900", title));

    const content = element("div", "space-y-3");

    renderFormattedText(content, text);

    section.append(content);
    parent.append(section);
  }

  function addList(parent, title, values) {
    const items = stringList(values);

    if (!items.length) return;

    const section = element("section", "space-y-3");

    const list = element(
      "ul",
      "list-disc space-y-2 pl-5 text-sm leading-6 text-slate-600 marker:text-blue-600",
    );

    items.forEach((value) => {
      list.append(element("li", "break-words", value));
    });

    section.append(element("h2", "text-lg font-extrabold", title), list);

    parent.append(section);
  }

  function addFact(parent, label, value, iconName, fullWidth = false) {
    if (value === null || value === undefined || String(value).trim() === "") {
      return;
    }

    const node = element(
      "div",
      fullWidth
        ? "col-span-full min-w-0 rounded-xl border border-slate-200 bg-white p-4"
        : "min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:p-4",
    );

    const heading = element("dt", "flex items-center gap-2 text-sm font-medium text-slate-600");

    heading.append(
      icon(iconName, "h-4 w-4 shrink-0 text-blue-600"),
      document.createTextNode(label),
    );

    const content = element(
      "dd",
      fullWidth
        ? "mt-3 min-w-0 space-y-2 break-words text-sm font-normal leading-7 text-slate-700"
        : "mt-2 break-words text-sm font-semibold leading-6 text-slate-900",
    );

    if (fullWidth) {
      renderFormattedText(content, String(value));
    } else {
      content.textContent = String(value);
    }

    node.append(heading, content);

    parent.append(node);
  }

  function createJobCard(job, selected, onSelect, onSave) {
    const card = element(
      "article",
      "flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-blue-300 hover:shadow-md",
    );
    const top = element("div", "flex items-start gap-3");

    const identity = element("div", "min-w-0 flex-1");

    const heading = element("h3", "break-words text-lg font-extrabold leading-snug text-slate-900");

    const link = element("a", "hover:text-blue-700 hover:underline", job.title);

    link.href = jobUrl(job);

    if (selected) {
      link.setAttribute("aria-current", "true");
    }

    heading.append(link);

    identity.append(heading, element("p", "mt-1 break-words text-sm text-slate-500", job.company));

    const bookmark = element(
      "button",
      "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700",
    );

    bookmark.type = "button";

    const saved = isSaved(job.id);

    bookmark.append(
      icon(
        saved ? "bookmark-check" : "bookmark",
        saved ? "h-5 w-5 text-blue-700" : "h-5 w-5 text-slate-500",
      ),
    );

    bookmark.setAttribute("aria-pressed", String(saved));
    bookmark.setAttribute("aria-label", `Save or remove ${job.title}`);

    bookmark.addEventListener("click", () => {
      toggleSaved(job.id);

      if (typeof onSave === "function") {
        onSave();
      }
    });

    top.append(companyIcon(job), identity, bookmark);

    const badges = element("div", "mt-4 flex flex-wrap gap-2");

    badges.append(
      makeBadge(
        job.sector,
        job.sector === "Government" ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700",
      ),
      makeBadge(safeText(job.employmentType, "Job")),
    );

    if (job.demo === true) {
      badges.append(makeBadge("Sample only", "bg-amber-100 text-amber-900"));
    } else if (job.verified === true) {
      badges.append(makeBadge("Source checked", "bg-emerald-50 text-emerald-800"));
    }

    const deafStatus = getPublicAccessibilityStatus(job, "deafEligible");

    const hhStatus = getPublicAccessibilityStatus(job, "hhEligible");

    const pwbdStatus = getPublicAccessibilityStatus(job, "pwbdReservation");

    if (deafStatus === true) {
      badges.append(makeBadge("Deaf Eligible", "bg-emerald-50 text-emerald-800"));
    }

    if (hhStatus === true) {
      badges.append(makeBadge("HH Eligible", "bg-emerald-50 text-emerald-800"));
    }

    if (pwbdStatus === true) {
      badges.append(makeBadge("PwBD Reservation", "bg-blue-50 text-blue-700"));
    }

    const details = element("div", "mt-4 space-y-2");

    details.append(
      metadata("map-pin", location(job)),
      metadata("wallet", safeText(job.salary, "Salary not specified")),
      metadata("briefcase-business", safeText(job.experience, "Check requirements")),
    );

    if (hasConfirmedAccessibilitySupport(job)) {
      const supportLabels = [
        ["writtenInterview", "Written interview"],
        ["islSupport", "ISL support"],
        ["textCommunication", "Text communication"],
      ];

      const confirmedSupport = supportLabels
        .filter(([key]) => getPublicAccessibilityStatus(job, key) === true)
        .map(([, label]) => label);

      details.append(metadata("accessibility", confirmedSupport.join(" · ")));
    }

    const bottom = element("div", "mt-auto flex flex-col gap-3 border-t border-slate-100 pt-4");
    bottom.append(
      element(
        "span",
        "text-xs text-slate-500",
        job.deadline
          ? `Listed deadline: ${formatDeadline(job)}`
          : `Posted ${formatDate(job.postedDate)}`,
      ),
    );

    const view = element(
      "a",
      "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600",
      "View Job Details",
    );
    view.href = jobUrl(job);

    view.append(icon("arrow-right", "h-4 w-4"));

    bottom.append(view);
    details.classList.add("pb-5");
    card.append(top, badges, details, bottom);

    return card;
  }

  // ==========================================
  // JOB SHARING
  // ==========================================

  function publicShareUrl(job) {
    return new URL(jobUrl(job), "https://deafjobs.in/").href;
  }

  function jobShareMessage(job) {
    const lines = [
      `*${job.title}*`,
      "",
      `Organization: ${job.company}`,
      `Sector: ${job.sector}`,
      `Location: ${location(job)}`,
      `Job type: ${safeText(job.employmentType, "Not specified")}`,
      `Work mode: ${safeText(job.workMode, "Not specified")}`,
      `Deaf: ${eligibilityStatus(getPublicAccessibilityStatus(job, "deafEligible"))}`,

      `HH: ${eligibilityStatus(getPublicAccessibilityStatus(job, "hhEligible"))}`,

      `PwBD reservation: ${reservationStatus(
        getPublicAccessibilityStatus(job, "pwbdReservation"),
      )}`,
      `Salary: ${safeText(job.salary, "Not specified")}`,
      `Qualification: ${safeText(job.qualification, "Check requirements")}`,
      "",
    ];

    if (getPublicAccessibilityStatus(job, "pwbdReservation") === true) {
      if (Number.isInteger(job.pwbdVacancies) && job.pwbdVacancies > 0) {
        lines.push(`PwBD reserved vacancies: ${job.pwbdVacancies}`);
      }

      if (Number.isInteger(job.deafHhVacancies) && job.deafHhVacancies > 0) {
        lines.push(`Deaf / HH reserved vacancies: ${job.deafHhVacancies}`);
      }
    }

    if (job.deadline) {
      lines.push(
        `Listed deadline: ${formatDeadline(job)}`,
        "Earlier deadlines may apply to specific candidate groups.",
      );
    }

    if (isExpired(job)) {
      lines.push(getApplicationStatus(job));
    }

    lines.push(
      "",
      "View full job details:",
      publicShareUrl(job),
      "",
      "Always check the original notification before applying.",
      "",
      "Shared via DeafJobs.in",
    );

    return lines.join("\n");
  }

  function whatsappShareUrl(job) {
    return `https://wa.me/?text=${encodeURIComponent(jobShareMessage(job))}`;
  }

  async function copyJobLink(job, status) {
    const url = publicShareUrl(job);

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);

        status.textContent = "Job link copied successfully!";

        return;
      }
    } catch {
      // Manual copy fallback.
    }

    status.textContent = `Copy this link: ${url}`;
  }

  async function shareJob(job, status) {
    const url = publicShareUrl(job);

    status.textContent = "";

    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: job.title,
          text: `${job.title} — ${job.company}`,
          url,
        });

        return;
      }
    } catch (error) {
      if (error.name === "AbortError") return;
    }

    await copyJobLink(job, status);
  }

  // ==========================================
  // DEAFJOBS ADVANCED VACANCY CONTENT v1.0
  // PHASE 12F.4 / 12F.5 / 12F.6
  // ==========================================

  function jobContentText(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }

    return safeText(value)
      .replace(/^#{1,3}\s+/gm, "")
      .replace(/\*\*([^*\n]+)\*\*/g, "$1")
      .trim();
  }

  function getPublicAccessibilityStatus(job, key) {
    // Never confirm accessibility for demo jobs.
    if (job.demo === true) return null;

    const statuses = job.accessibilityStatus;

    // New three-state API format.
    if (statuses && Object.hasOwn(statuses, key)) {
      const value = statuses[key];

      return value === true ? true : value === false ? false : null;
    }

    // Backward compatibility with older API responses.
    const legacyKey = key === "pwbdReservation" ? "pwbdReservationAvailable" : key;

    return job[legacyKey] === true ? true : null;
  }

  function eligibilityStatus(value) {
    if (value === true) return "Listed as eligible";
    if (value === false) return "Listed as not eligible";

    return "Not Specified";
  }

  function reservationStatus(value) {
    if (value === true) return "Available";
    if (value === false) return "Not Available";

    return "Not Specified";
  }
  function supportStatus(value) {
    if (value === true) return "Available";
    if (value === false) return "Not Available";

    return "Not Specified";
  }

  function certificateStatus(value) {
    if (value === true) return "Required";
    if (value === false) return "Not Required";

    return "Not Specified";
  }
  function hasConfirmedAccessibilitySupport(job) {
    if (job.demo === true) return false;

    return ["writtenInterview", "islSupport", "textCommunication"].some(
      (key) => getPublicAccessibilityStatus(job, key) === true,
    );
  }
  function getAccessibilitySupport(job) {
    if (job.demo === true) return [];

    const support = [];

    if (job.writtenInterview === true) {
      support.push("Written interview available");
    }

    if (job.islSupport === true) {
      support.push("Indian Sign Language support");
    }

    if (job.textCommunication === true) {
      support.push("Text-based communication");
    }

    return support;
  }

  function createEligibilityRow(label, status, value) {
    const row = element(
      "div",
      "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-white p-3",
    );

    const name = element(
      "div",
      "flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-700",
    );

    const iconName = value === true ? "check-circle" : value === false ? "x-circle" : "info";

    const iconColor =
      value === true ? "text-emerald-700" : value === false ? "text-slate-600" : "text-amber-700";

    name.append(
      icon(iconName, `h-5 w-5 shrink-0 ${iconColor}`),
      element("span", "break-words", label),
    );

    const badgeStyle =
      value === true
        ? "bg-emerald-50 text-emerald-800"
        : value === false
          ? "bg-slate-100 text-slate-700"
          : "bg-amber-50 text-amber-800";

    const badge = element("span", `rounded-md px-3 py-1 text-xs font-bold ${badgeStyle}`, status);

    row.append(name, badge);

    return row;
  }

  // ==========================================
  // 12F.4 — ADVANCED ELIGIBILITY
  // ==========================================

  function renderAdvancedEligibility(job) {
    const section = element(
      "section",
      "space-y-4 rounded-2xl border border-blue-200 bg-blue-50 p-5 sm:p-6",
    );

    section.setAttribute("aria-labelledby", "jobEligibilityHeading");

    const heading = element(
      "h2",
      "flex items-center gap-3 text-lg font-extrabold text-blue-950",
      "Deaf, HH and PwBD Eligibility",
    );

    heading.id = "jobEligibilityHeading";

    heading.prepend(icon("accessibility", "h-7 w-7 shrink-0 text-blue-700"));

    section.append(
      heading,
      element(
        "p",
        "text-sm leading-6 text-blue-900",
        "Check disability eligibility separately from workplace accessibility arrangements.",
      ),
    );

    const rows = element("div", "grid gap-3");

    const deafStatus = getPublicAccessibilityStatus(job, "deafEligible");

    const hhStatus = getPublicAccessibilityStatus(job, "hhEligible");

    const pwbdStatus = getPublicAccessibilityStatus(job, "pwbdReservation");

    rows.append(
      createEligibilityRow("Deaf candidates", eligibilityStatus(deafStatus), deafStatus),

      createEligibilityRow("Hard-of-Hearing candidates", eligibilityStatus(hhStatus), hhStatus),

      createEligibilityRow("PwBD reservation", reservationStatus(pwbdStatus), pwbdStatus),
    );

    section.append(rows);

    section.append(
      element(
        "p",
        "rounded-xl border border-blue-100 bg-white p-3 text-xs leading-6 text-slate-700",
        "PwBD reservation is separate from disability eligibility. Candidates may still be eligible for general vacancies even when PwBD reservation is not available. Always check the official recruitment requirements.",
      ),
    );

    // Reserved vacancy information
    if (pwbdStatus === true && job.demo !== true) {
      const reservedFacts = element("dl", "grid grid-cols-1 gap-3 sm:grid-cols-2");

      if (
        Number.isInteger(job.pwbdVacancies) &&
        job.pwbdVacancies > 0 &&
        job.pwbdVacancies <= 1000000
      ) {
        addFact(reservedFacts, "PwBD reserved vacancies", job.pwbdVacancies, "users");
      }

      if (
        Number.isInteger(job.deafHhVacancies) &&
        job.deafHhVacancies > 0 &&
        job.deafHhVacancies <= 1000000
      ) {
        addFact(
          reservedFacts,
          "Deaf / HH reserved vacancies",
          job.deafHhVacancies,
          "accessibility",
        );
      }

      if (reservedFacts.children.length > 0) {
        const reservationBox = element(
          "div",
          "space-y-3 rounded-xl border border-blue-100 bg-white p-4",
        );

        reservationBox.append(
          element("h3", "font-extrabold text-slate-900", "Reserved Vacancies"),
          reservedFacts,
        );

        section.append(reservationBox);
      }
    }

    // Accessibility support is distinct from eligibility.
    const supportBox = element("div", "space-y-3 rounded-xl border border-blue-100 bg-white p-4");

    const supportHeading = element(
      "h3",
      "flex items-center gap-2 font-extrabold text-slate-900",
      "Accessibility Arrangements",
    );

    supportHeading.prepend(icon("hand-helping", "h-5 w-5 text-blue-700"));

    supportBox.append(supportHeading);

    const supportFields = [
      ["writtenInterview", "Written interview"],
      ["islSupport", "Indian Sign Language support"],
      ["textCommunication", "Text-based communication"],
    ];

    const supportRows = element("div", "grid gap-3");

    supportFields.forEach(([key, label]) => {
      const value = getPublicAccessibilityStatus(job, key);

      supportRows.append(createEligibilityRow(label, supportStatus(value), value));
    });

    supportBox.append(supportRows);

    supportBox.append(
      element(
        "p",
        "text-xs leading-6 text-slate-600",
        "Not Specified means the arrangement has not been confirmed. Contact the recruiting employer for clarification.",
      ),
    );

    if (safeText(job.accessibilityNotes)) {
      const notes = element("div", "space-y-2 rounded-lg bg-slate-50 p-3");

      notes.append(
        element("h4", "text-sm font-bold text-slate-900", "Additional Accessibility Information"),
      );

      const notesContent = element("div", "space-y-2");

      renderFormattedText(notesContent, job.accessibilityNotes);

      notes.append(notesContent);
      supportBox.append(notes);
    }

    section.append(supportBox);

    // Disability certificate requirements
    const certificateRequired = getPublicAccessibilityStatus(job, "disabilityCertificateRequired");

    const certificateBox = element(
      "div",
      "space-y-3 rounded-xl border border-blue-100 bg-white p-4",
    );

    const certificateHeading = element(
      "h3",
      "flex items-center gap-2 font-extrabold text-slate-900",
      "Disability Certificate Requirements",
    );

    certificateHeading.prepend(icon("file-check", "h-5 w-5 text-blue-700"));

    certificateBox.append(
      certificateHeading,

      createEligibilityRow(
        "Disability certificate",
        certificateStatus(certificateRequired),
        certificateRequired,
      ),
    );

    if (
      certificateRequired === true &&
      Number.isInteger(job.minimumDisabilityPercentage) &&
      job.minimumDisabilityPercentage >= 1 &&
      job.minimumDisabilityPercentage <= 100
    ) {
      const certificateFacts = element("dl", "grid grid-cols-1 gap-3");

      addFact(
        certificateFacts,
        "Minimum disability percentage",
        `${job.minimumDisabilityPercentage}%`,
        "file-check",
      );

      certificateBox.append(certificateFacts);
    }

    certificateBox.append(
      element(
        "p",
        "text-xs leading-6 text-slate-600",
        "Refer to the official notification for applicable disability certificate requirements and eligibility conditions.",
      ),
    );

    section.append(certificateBox);

    section.append(
      element(
        "p",
        "text-xs leading-6 text-blue-900",
        "Eligibility is subject to the official recruitment requirements. A disability reservation or recorded accessibility arrangement does not guarantee selection or every workplace accommodation.",
      ),
    );

    return section;
  }

  // ==========================================
  // 12F.5 — QUICK VACANCY SUMMARY
  // ==========================================

  function createSummaryItem(label, value, iconName) {
    const item = element("div", "min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-4");

    const title = element(
      "dt",
      "flex items-center gap-2 text-xs font-semibold text-slate-600 sm:text-sm",
    );

    title.append(icon(iconName, "h-4 w-4 shrink-0 text-blue-700"), document.createTextNode(label));

    const content = element(
      "dd",
      "mt-2 whitespace-pre-line break-words text-sm font-bold leading-6 text-slate-900",
      jobContentText(value) || "Not specified",
    );

    item.append(title, content);

    return item;
  }

  function getApplicationMode(job) {
    const mode = safeText(job.applicationMode).trim().toLowerCase();

    const allowedModes = ["online", "offline", "walk-in", "online-offline"];

    return allowedModes.includes(mode) ? mode : "";
  }

  function getApplicationModeLabel(job) {
    const labels = {
      online: "Online",
      offline: "Offline",
      "walk-in": "Walk-in Interview",
      "online-offline": "Online & Offline",
    };

    return labels[getApplicationMode(job)] || "Not Specified";
  }

  function getApplicationOptions(job) {
    const mode = getApplicationMode(job);

    return {
      mode,

      isOnline: mode === "online" || mode === "online-offline",

      isOffline: mode === "offline" || mode === "online-offline",

      isWalkIn: mode === "walk-in",

      isUnspecified: mode === "",

      applyUrl: safeUrl(job.applyUrl),

      applicationFormUrl: safeUrl(job.applicationFormUrl),

      notificationUrl: safeUrl(job.notificationUrl),

      officialWebsiteUrl: safeUrl(job.officialWebsiteUrl),

      sourceUrl: safeUrl(job.sourceUrl),

      applicationAddress: safeText(job.applicationAddress),

      applicationInstructions: safeText(job.applicationInstructions),
    };
  }

  function createApplicationButtons(job, onExpired) {
    const buttons = element("div", "flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap");
    const options = getApplicationOptions(job);

    const applicationAllowed = canApply(job);

    function appendApplicationButton(url, label, primary = false) {
      if (!applicationAllowed || !url) return;

      const button = externalButton(url, label, primary);

      if (!button) return;
      button.classList.add(
        "w-full",
        "sm:w-auto",
        "min-h-11",
        "justify-center",
        "break-words",
        "focus-visible:ring-2",
        "focus-visible:ring-blue-600",
        "focus-visible:ring-offset-2",
      );

      button.setAttribute("aria-label", `${label} — opens in a new tab`);
      button.dataset.jobApplyAction = "true";

      button.addEventListener("click", (event) => {
        if (!canApply(job)) {
          event.preventDefault();

          if (typeof onExpired === "function") {
            onExpired();
          }
        }
      });

      buttons.append(button);
    }

    // Online application
    if (options.isOnline) {
      appendApplicationButton(options.applyUrl, "Apply Online", true);
    }

    // Preserve existing application links
    if (options.isUnspecified) {
      appendApplicationButton(options.applyUrl, "View Official Application", true);
    }

    // Offline application form
    if (options.isOffline) {
      appendApplicationButton(options.applicationFormUrl, "Download Application Form");
    }

    return buttons;
  }

  // ==========================================
  // PUBLIC APPLICATION INFORMATION
  // ==========================================

  function createApplicationInfoItem(label, value, iconName) {
    const content = safeText(value);

    if (!content) return null;

    const item = element(
      "div",
      "min-w-0 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4",
    );

    const heading = element("h4", "flex items-center gap-2 text-sm font-bold text-slate-700");

    heading.append(
      icon(iconName, "h-4 w-4 shrink-0 text-blue-700"),
      document.createTextNode(label),
    );

    const text = element(
      "p",
      "whitespace-pre-wrap break-words text-sm leading-6 text-slate-800",
      content,
    );

    item.append(heading, text);

    return item;
  }

  // ==========================================
  // COPY APPLICATION ADDRESS
  // ==========================================

  function createCopyAddressButton(job, address) {
    const wrapper = element("div", "space-y-2");

    const button = element(
      "button",
      "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600 sm:w-auto",
    );

    button.type = "button";

    button.append(
      icon("copy", "h-4 w-4 shrink-0"),
      document.createTextNode("Copy Application Address"),
    );

    const status = element("p", "text-sm leading-5 text-slate-600");

    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    button.addEventListener("click", async () => {
      if (!canApply(job)) {
        status.textContent = "Application is no longer available.";

        button.disabled = true;
        return;
      }

      try {
        await navigator.clipboard.writeText(address);

        status.textContent = "Application address copied successfully.";

        button.replaceChildren(
          icon("check", "h-4 w-4 shrink-0"),
          document.createTextNode("Address Copied"),
        );

        refreshIcons();

        setTimeout(() => {
          button.replaceChildren(
            icon("copy", "h-4 w-4 shrink-0"),
            document.createTextNode("Copy Application Address"),
          );

          refreshIcons();
        }, 2000);
      } catch {
        status.textContent =
          "Unable to copy automatically. Please select and copy the address manually.";
      }
    });

    wrapper.append(button, status);

    return wrapper;
  }

  // ==========================================
  // OFFLINE APPLICATION INFORMATION
  // ==========================================

  function renderOfflineApplication(job) {
    const options = getApplicationOptions(job);

    if (!options.isOffline) return null;

    const address = options.applicationAddress;

    const instructions = options.applicationInstructions;

    if (!address && !instructions) return null;

    const section = element(
      "div",
      "space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5",
    );

    const heading = element(
      "h4",
      "flex items-center gap-2 text-base font-extrabold text-slate-900",
    );

    heading.append(
      icon("mail", "h-5 w-5 shrink-0 text-blue-700"),
      document.createTextNode("Offline Application"),
    );

    section.append(heading);

    // Application address
    if (address) {
      const addressBox = createApplicationInfoItem("Application Address", address, "map-pin");

      if (canApply(job)) {
        addressBox.append(createCopyAddressButton(job, address));
      }

      section.append(addressBox);
    }

    // Submission instructions
    if (instructions) {
      const instructionBox = element("div", "space-y-3 rounded-xl bg-slate-50 p-4");

      instructionBox.append(
        element("h4", "text-sm font-bold text-slate-900", "Submission Instructions"),
      );

      const content = element("div", "space-y-2 text-sm leading-6 text-slate-700");

      renderFormattedText(content, instructions);

      instructionBox.append(content);
      section.append(instructionBox);
    }

    section.append(
      element(
        "p",
        "text-xs leading-5 text-slate-500",
        "Confirm the submission address, required documents and deadline in the official recruitment notification.",
      ),
    );

    return section;
  }

  // ==========================================
  // WALK-IN DATE AND TIME FORMATTING
  // ==========================================

  function formatWalkInDate(value) {
    const date = safeText(value);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return "";
    }

    const parsed = new Date(`${date}T00:00:00Z`);

    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      return "";
    }

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
      weekday: "long",
      timeZone: "UTC",
    }).format(parsed);
  }

  function formatWalkInTime(value) {
    const time = safeText(value);

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return "";
    }

    const [hours, minutes] = time.split(":").map(Number);

    const period = hours >= 12 ? "PM" : "AM";

    const displayHours = hours % 12 || 12;

    return `${displayHours}:${String(minutes).padStart(2, "0")} ${period} IST`;
  }

  // ==========================================
  // WALK-IN INTERVIEW INFORMATION
  // ==========================================

  function renderWalkInApplication(job) {
    const options = getApplicationOptions(job);

    if (!options.isWalkIn) return null;

    const schedules = getWalkInSchedules(job);
    const venue = safeText(job.walkInVenue);
    const documents = safeText(job.walkInDocuments);

    const instructions = options.applicationInstructions;

    const section = element(
      "div",
      "space-y-4 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-5",
    );

    const heading = element("h4", "flex items-center gap-2 text-base font-extrabold text-blue-950");

    heading.append(
      icon("calendar-clock", "h-5 w-5 shrink-0 text-blue-700"),
      document.createTextNode("Walk-in Interview"),
    );

    section.append(heading);

    // Interview schedule
    // Interview schedules
    const scheduleList = element("div", "space-y-3");

    if (!schedules?.length) {
      scheduleList.append(
        element(
          "p",
          "rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800",
          "Interview schedule could not be confirmed. Check the official notification.",
        ),
      );
    } else {
      schedules.forEach((schedule, index) => {
        const card = element("div", "space-y-3 rounded-xl border border-blue-100 bg-white p-4");

        card.append(
          element(
            "h4",
            "break-words text-sm font-extrabold text-slate-900",
            schedule.postName ||
              (schedules.length === 1 ? "Interview schedule" : `Interview schedule ${index + 1}`),
          ),
        );

        const fields = element("div", "grid grid-cols-1 gap-3 sm:grid-cols-2");

        const dateItem = createApplicationInfoItem(
          "Interview Date",
          formatWalkInDate(schedule.date),
          "calendar-days",
        );

        const timeItem = createApplicationInfoItem(
          "Reporting Time",
          formatWalkInTime(schedule.time) || "Not specified",
          "clock",
        );

        if (dateItem) fields.append(dateItem);
        if (timeItem) fields.append(timeItem);

        card.append(fields);
        scheduleList.append(card);
      });
    }

    section.append(scheduleList);
    // Interview venue
    const venueItem = createApplicationInfoItem("Interview Venue", venue, "map-pin");

    if (venueItem) {
      section.append(venueItem);
    }

    // Required documents
    if (documents) {
      const documentsBox = element(
        "div",
        "space-y-3 rounded-xl border border-slate-200 bg-white p-4",
      );

      const documentsHeading = element(
        "h4",
        "flex items-center gap-2 text-sm font-bold text-slate-900",
      );

      documentsHeading.append(
        icon("file-text", "h-4 w-4 shrink-0 text-blue-700"),
        document.createTextNode("Required Documents"),
      );

      const content = element("div", "space-y-2 text-sm leading-6 text-slate-700");

      renderFormattedText(content, documents);

      documentsBox.append(documentsHeading, content);

      section.append(documentsBox);
    }

    // Additional interview instructions
    if (instructions) {
      const instructionsBox = element("div", "space-y-2 rounded-xl bg-white p-4");

      instructionsBox.append(
        element("h4", "text-sm font-bold text-slate-900", "Interview Instructions"),
      );

      const content = element("div", "space-y-2 text-sm leading-6 text-slate-700");

      renderFormattedText(content, instructions);

      instructionsBox.append(content);
      section.append(instructionsBox);
    }

    section.append(
      element(
        "p",
        "text-xs leading-5 text-blue-900",
        "Confirm the interview schedule, venue, required documents and accessibility arrangements with the recruiting organization before travelling.",
      ),
    );

    return section;
  }

  // ==========================================
  // MAIN APPLICATION INFORMATION SECTION
  // ==========================================

  function renderApplicationInformation(job) {
    if (job.demo === true) return null;

    const options = getApplicationOptions(job);

    const section = element(
      "section",
      "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6",
    );

    const heading = element("h3", "flex items-center gap-2 text-lg font-extrabold text-slate-900");

    heading.append(
      icon("clipboard-list", "h-5 w-5 shrink-0 text-blue-700"),
      document.createTextNode("How to Apply"),
    );

    const content = element("div", "space-y-4");

    // Display confirmed application mode
    if (options.mode) {
      content.append(makeBadge(getApplicationModeLabel(job), "bg-blue-50 text-blue-800"));
    }

    // Offline information
    const offline = renderOfflineApplication(job);

    if (offline) {
      content.append(offline);
    }

    // Walk-in information
    const walkIn = renderWalkInApplication(job);

    if (walkIn) {
      content.append(walkIn);
    }

    // Online or legacy instructions
    if (!options.isOffline && !options.isWalkIn && options.applicationInstructions) {
      const instructions = element("div", "space-y-3 rounded-xl bg-slate-50 p-4");

      instructions.append(
        element("h4", "text-sm font-bold text-slate-900", "Application Instructions"),
      );

      const text = element("div", "space-y-2 text-sm leading-6 text-slate-700");

      renderFormattedText(text, options.applicationInstructions);

      instructions.append(text);
      content.append(instructions);
    }

    // Avoid empty application sections
    if (!content.children.length) {
      return null;
    }

    section.setAttribute("role", "region");

    section.setAttribute("aria-label", "How to apply for this job");

    section.append(heading, content);

    return section;
  }

  function getApplicationAvailability(job) {
    const result = (code, allowed, message) => ({
      code,
      allowed,
      message,
    });

    if (!job || job.demo === true || job.status !== "published") {
      return result("unavailable", false, "Applications unavailable");
    }

    const deadlineStatus = getDeadlineStatus(job);

    // Existing deadline protection
    if (deadlineStatus === "invalid") {
      return result("invalid", false, "Application deadline could not be verified");
    }

    if (deadlineStatus === "expired") {
      return result("expired", false, "Applications closed");
    }

    if (deadlineStatus === "unavailable") {
      return result("unavailable", false, "Applications unavailable");
    }

    const today = todayIndia();

    const startDate = safeText(job.applicationStartDate);

    // Validate application start date
    if (startDate && !validDate(startDate)) {
      return result("invalid", false, "Application start date could not be verified");
    }

    if (startDate && job.deadline && startDate > job.deadline) {
      return result("invalid", false, "Application schedule could not be verified");
    }

    // Walk-in interview protection
    if (getApplicationMode(job) === "walk-in") {
      const schedules = getWalkInSchedules(job);
      const scheduleStatus = getWalkInScheduleStatus(job);

      if (scheduleStatus === "invalid") {
        return result("invalid", false, "Interview schedule could not be verified");
      }

      if (startDate && schedules.some((schedule) => startDate > schedule.date)) {
        return result("invalid", false, "Interview schedule could not be verified");
      }

      if (scheduleStatus === "expired") {
        return result("walk-in-expired", false, "All recorded walk-in schedules have passed");
      }
    }
    // Applications have not opened yet
    if (startDate && today < startDate) {
      return result("upcoming", false, `Applications open on ${formatDate(startDate)}`);
    }

    const options = getApplicationOptions(job);

    const hasOnlineApplication =
      (options.isOnline || options.isUnspecified) && Boolean(options.applyUrl);

    const hasOfflineApplication = options.isOffline && Boolean(options.applicationAddress);

    const hasWalkInApplication = options.isWalkIn && Boolean(safeText(job.walkInVenue));

    if (!hasOnlineApplication && !hasOfflineApplication && !hasWalkInApplication) {
      return result("missing-information", false, "Application information unavailable");
    }

    // Unknown deadline must not be presented as confirmed
    if (deadlineStatus === "unspecified" && !options.isWalkIn) {
      return result("unspecified", true, "Check current application availability");
    }

    if (options.isWalkIn) {
      return result("walk-in", true, "Walk-in interview scheduled");
    }

    return result("active", true, "Within recorded application period");
  }

  function canApply(job) {
    return getApplicationAvailability(job).allowed;
  }

  function getApplicationStatus(job) {
    return getApplicationAvailability(job).message;
  }

  // ==========================================
  // 12F.7 — APPLICATION DEADLINE NOTICE
  // ==========================================

  function renderDeadlineNotice(job) {
    const availability = getApplicationAvailability(job);

    const upcoming = availability.code === "upcoming";

    const blocked = !availability.allowed;

    const section = element(
      "section",
      `min-w-0 space-y-4 rounded-xl border p-4 sm:p-5 ${
        upcoming
          ? "border-blue-200 bg-blue-50"
          : blocked
            ? "border-red-200 bg-red-50"
            : "border-amber-200 bg-amber-50"
      }`,
    );

    section.dataset.jobDeadlineNotice = "true";

    const heading = element("h3", "flex items-center gap-2 font-extrabold text-slate-900");

    heading.append(
      icon(
        upcoming ? "calendar-clock" : blocked ? "calendar-x" : "calendar-check",
        "h-5 w-5 shrink-0",
      ),
      document.createTextNode("Important Application Dates"),
    );

    section.append(heading);

    const status = element(
      "p",
      "break-words text-sm font-bold leading-6 text-slate-900",
      availability.message,
    );

    status.setAttribute("role", "status");

    section.append(status);

    const dates = element("div", "grid grid-cols-1 gap-3 sm:grid-cols-2");

    // Application opening date
    if (validDate(job.applicationStartDate)) {
      const start = createApplicationInfoItem(
        "Application Start Date",
        formatDate(job.applicationStartDate),
        "calendar-days",
      );

      if (start) dates.append(start);
    }

    // Application closing date
    if (deadlineIso(job)) {
      const deadline = createApplicationInfoItem(
        "Application Deadline",
        formatDeadline(job),
        "calendar-clock",
      );

      if (deadline) dates.append(deadline);
    }

    if (dates.children.length > 0) {
      section.append(dates);
    }

    const messages = {
      upcoming: "Applications have not opened yet. Check the official recruitment schedule.",

      expired: "The recorded application deadline has passed. Application actions are unavailable.",

      "walk-in-expired": "All recorded walk-in interview schedules have passed.",

      invalid:
        "The application schedule contains missing or invalid information. Verify the official notification.",

      unavailable: "Applications are unavailable for this vacancy.",

      "missing-information":
        "Complete application information is not available. Refer to the official recruitment source.",

      unspecified:
        "No closing deadline has been specified. Confirm current availability before applying.",

      active:
        "Confirm the applicable deadline and recruitment requirements before submitting your application.",

      "walk-in":
        "Confirm the interview date, reporting time and venue with the recruiting organization.",
    };

    section.append(
      element(
        "p",
        "break-words text-sm leading-6 text-slate-700",
        messages[availability.code] || "Check the official recruitment notification.",
      ),
    );

    if (job.demo !== true) {
      const notification = externalButton(job.notificationUrl, "Read Official Notification");

      if (notification) {
        section.append(notification);
      }
    }

    return section;
  }

  function renderPostVacancyDetails(job) {
    if (job.demo === true) return null;

    if (!Array.isArray(job.postVacancies)) {
      return null;
    }

    const posts = job.postVacancies.filter((post) => post && safeText(post.postName));

    if (!posts.length) return null;

    const reservationConfirmed = getPublicAccessibilityStatus(job, "pwbdReservation") === true;

    const validCount = (value) => Number.isInteger(value) && value >= 1 && value <= 1000000;

    const section = element(
      "section",
      "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6",
    );

    const heading = element(
      "h2",
      "flex items-center gap-2 text-lg font-extrabold text-slate-900",
      "Post-wise Vacancies",
    );

    heading.prepend(icon("users", "h-5 w-5 shrink-0 text-blue-700"));

    section.append(
      heading,
      element(
        "p",
        "text-sm leading-6 text-slate-600",
        "Vacancy distribution by individual post, where information is available.",
      ),
    );

    const list = element("div", "space-y-3");

    posts.forEach((post) => {
      const card = element(
        "article",
        "min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4",
      );

      card.append(element("h3", "break-words text-base font-bold text-slate-900", post.postName));

      const facts = element("dl", "grid grid-cols-1 gap-3 sm:grid-cols-2");

      if (validCount(post.vacancies)) {
        addFact(facts, "Total vacancies", post.vacancies, "users");
      }

      if (reservationConfirmed) {
        if (validCount(post.pwbdVacancies)) {
          addFact(facts, "PwBD vacancies", post.pwbdVacancies, "accessibility");
        }

        if (validCount(post.deafHhVacancies)) {
          addFact(facts, "Deaf / HH vacancies", post.deafHhVacancies, "users");
        }
      }

      if (facts.children.length) {
        card.append(facts);
      } else {
        card.append(element("p", "text-sm text-slate-600", "Vacancy count not specified."));
      }

      list.append(card);
    });

    section.append(
      list,
      element(
        "p",
        "text-xs leading-6 text-slate-600",
        "Refer to the official recruitment notification for the complete vacancy distribution and reservation requirements.",
      ),
    );

    return section;
  }

  function renderQuickVacancySummary(job) {
    const section = element(
      "section",
      "space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6",
    );

    section.setAttribute("aria-labelledby", "quickJobSummaryHeading");

    const heading = element(
      "h2",
      "flex items-center gap-3 text-xl font-extrabold tracking-tight text-slate-900",
      "Quick Vacancy Summary",
    );

    heading.id = "quickJobSummaryHeading";

    heading.prepend(icon("clipboard-list", "h-6 w-6 shrink-0 text-blue-700"));

    section.append(
      heading,
      element(
        "p",
        "text-sm leading-6 text-slate-600",
        "Review the important vacancy information before checking the complete eligibility and application requirements.",
      ),
    );

    const facts = element("dl", "grid grid-cols-1 gap-3 sm:grid-cols-2");

    const summaryItems = [
      {
        label: "Hiring Organization",
        value: job.company,
        icon: "building-2",
      },
      {
        label: "Job Sector",
        value: job.sector,
        icon: "landmark",
      },
      {
        label: "Employment Type",
        value: job.employmentType,
        icon: "briefcase-business",
      },
      {
        label: "Work Mode",
        value: job.workMode,
        icon: "laptop",
      },
      {
        label: "Job Location",
        value: location(job),
        icon: "map-pin",
      },
      {
        label: "Total Vacancies",
        value:
          Number.isInteger(job.vacancies) && job.vacancies > 0 && job.vacancies <= 1000000
            ? job.vacancies
            : "",
        icon: "users",
      },
      {
        label: job.salaryType === "stipend" ? "Stipend" : "Salary / Pay",
        value: jobContentText(job.salary),
        icon: "wallet",
      },
      {
        label: "Experience",
        value: jobContentText(job.experience),
        icon: "briefcase",
      },
      {
        label: "Age Limit",
        value: job.ageLimit,
        icon: "user-round",
      },
      {
        label: "Application Fee",
        value: job.applicationFee,
        icon: "indian-rupee",
      },
      {
        label: "Published On DeafJobs.in",
        value: formatDate(job.postedDate),
        icon: "calendar-days",
      },
      {
        label: "Listed Application Deadline",
        value: job.deadline ? formatDeadline(job) : "Not specified",
        icon: "calendar-clock",
      },
    ];

    summaryItems.forEach((item) => {
      const value = jobContentText(item.value);

      if (!value) return;

      facts.append(createSummaryItem(item.label, value, item.icon));
    });

    if (facts.children.length > 0) {
      section.append(facts);
    }

    // Educational qualification
    if (jobContentText(job.qualification)) {
      const qualification = element(
        "div",
        "space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4",
      );

      const qualificationHeading = element(
        "h3",
        "flex items-center gap-2 text-sm font-extrabold text-slate-900",
        "Educational Qualification",
      );

      qualificationHeading.prepend(icon("graduation-cap", "h-5 w-5 shrink-0 text-blue-700"));

      const qualificationContent = element("div", "space-y-2");

      renderFormattedText(qualificationContent, job.qualification);

      qualification.append(qualificationHeading, qualificationContent);

      section.append(qualification);
    }

    if (!jobContentText(job.qualification)) {
      section.append(
        element(
          "p",
          "text-sm text-slate-600",
          "Educational qualification: Check official requirements.",
        ),
      );
    }

    // Application availability
    const expired = isExpired(job);

    const statusBox = element(
      "div",
      `space-y-2 rounded-xl border p-4 ${
        expired ? "border-red-200 bg-red-50" : "border-blue-200 bg-blue-50"
      }`,
    );

    const statusHeading = element(
      "h3",
      `flex items-center gap-2 text-sm font-extrabold ${
        expired ? "text-red-900" : "text-blue-950"
      }`,
      "Application Status",
    );

    statusHeading.prepend(icon(expired ? "calendar-x" : "calendar-check", "h-5 w-5 shrink-0"));

    statusBox.append(
      statusHeading,
      element(
        "p",
        `text-sm font-bold ${expired ? "text-red-800" : "text-blue-900"}`,
        getApplicationStatus(job),
      ),
      element(
        "p",
        `text-xs leading-6 ${expired ? "text-red-800" : "text-blue-800"}`,
        expired
          ? "The recorded application deadline has passed. Browse other available vacancies."
          : "Application deadlines may differ by candidate category, location or recruitment conditions. Always check the applicable deadline in the official notification.",
      ),
    );

    section.append(statusBox);

    // Source verification
    const verified = job.verified === true && job.demo !== true;

    const sourceStatus = element(
      "div",
      "flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4",
    );

    const sourceContent = element("div", "min-w-0 space-y-1");

    sourceContent.append(
      element(
        "p",
        "text-sm font-bold text-slate-900",
        verified ? "Source checked" : "Source verification not confirmed",
      ),
      element(
        "p",
        "text-xs leading-6 text-slate-600",
        verified
          ? "The job record is marked as source checked. Confirm current availability and requirements before applying."
          : "Review the original recruitment source before sharing personal information or submitting an application.",
      ),
    );

    sourceStatus.append(
      icon(
        verified ? "shield-check" : "shield-alert",
        `mt-0.5 h-6 w-6 shrink-0 ${verified ? "text-emerald-700" : "text-amber-700"}`,
      ),
      sourceContent,
    );

    section.append(sourceStatus);

    return section;
  }

  // ==========================================
  // 12F.6 — DYNAMIC JOB-SPECIFIC FAQS
  // ==========================================

  function getJobFaqs(job) {
    const faqs = [];

    function add(question, answer) {
      const cleanQuestion = safeText(question);
      const cleanAnswer = jobContentText(answer);

      if (!cleanQuestion || !cleanAnswer) return;

      if (faqs.some((faq) => faq.question === cleanQuestion)) {
        return;
      }

      faqs.push({
        question: cleanQuestion,
        answer: cleanAnswer,
      });
    }

    const title = safeText(job.title, "this vacancy");

    const company = safeText(job.company, "the recruiting employer");

    const deafEligible = getPublicAccessibilityStatus(job, "deafEligible");

    const hhEligible = getPublicAccessibilityStatus(job, "hhEligible");

    const reservationAvailable = getPublicAccessibilityStatus(job, "pwbdReservation");

    // FAQ 1 — Vacancy overview
    add(
      `What is the ${title} job?`,
      `${title} is a vacancy listed on DeafJobs.in for ${company}. Review the job description, qualifications, disability eligibility and official application requirements before applying.`,
    );

    // FAQ 2 — Deaf eligibility
    add(
      "Can Deaf candidates apply for this job?",
      deafEligible === true
        ? `Yes. Deaf candidates are listed as eligible for the ${title} vacancy, subject to the official recruitment requirements.`
        : deafEligible === false
          ? "The available job record lists Deaf candidates as not eligible. Refer to the official recruitment notification for the applicable eligibility conditions."
          : "Eligibility for Deaf candidates has not been confirmed. Check the official recruitment notification or contact the recruiting authority.",
    );

    // FAQ 3 — Hard-of-Hearing eligibility
    add(
      "Can Hard-of-Hearing candidates apply?",
      hhEligible === true
        ? `Yes. Hard-of-Hearing candidates are listed as eligible for the ${title} vacancy, subject to the official recruitment requirements.`
        : hhEligible === false
          ? "The available job record lists Hard-of-Hearing candidates as not eligible. Check the official recruitment requirements."
          : "Eligibility for Hard-of-Hearing candidates has not been confirmed. Review the official notification before applying.",
    );

    // FAQ 4 — PwBD reservation
    add(
      "Is PwBD reservation available?",
      reservationAvailable === true
        ? "The vacancy record indicates that PwBD reservation is available. Check the official notification for eligible disability categories and reservation requirements."
        : reservationAvailable === false
          ? "PwBD reservation is listed as not available. However, Deaf and Hard-of-Hearing candidates may still be eligible for general vacancies, subject to the official recruitment requirements."
          : "PwBD reservation has not been confirmed in the available job record. Refer to the official recruitment notification.",
    );

    // FAQ 5 — Salary
    if (jobContentText(job.salary)) {
      add("What is the salary for this job?", job.salary);
    } else {
      add(
        "What is the salary for this job?",
        "Salary information has not been disclosed in the available vacancy record. Check the official notification or contact the recruiting employer.",
      );
    }

    // FAQ 6 — Vacancies
    if (Number.isInteger(job.vacancies) && job.vacancies > 0 && job.vacancies <= 1000000) {
      add(
        "How many vacancies are available?",
        `The published vacancy information lists ${job.vacancies} vacancies. Check the official vacancy distribution for category-specific posts.`,
      );
    }

    // FAQ 7 — Location
    if (safeText(job.city) || safeText(job.state)) {
      add(
        "Where is this job located?",
        `The listed job location is ${location(job)}.${
          safeText(job.workMode) ? ` Work mode: ${job.workMode}.` : ""
        } Confirm the actual posting location with the recruiting employer.`,
      );
    }

    // FAQ 8 — Qualification
    if (jobContentText(job.qualification)) {
      add("What educational qualifications are required?", job.qualification);
    }

    // FAQ 9 — Experience
    if (jobContentText(job.experience)) {
      add("Is previous work experience required?", job.experience);
    }

    // FAQ 10 — Age requirements
    if (jobContentText(job.ageLimit)) {
      add(
        "What is the age limit?",
        `${jobContentText(job.ageLimit)}\nCheck the official notification for applicable age relaxations and eligibility conditions.`,
      );
    }

    // FAQ 11 — Application fee
    if (jobContentText(job.applicationFee)) {
      add(
        "Is there an application fee?",
        `${jobContentText(job.applicationFee)}\nVerify all fees using the official recruitment source. DeafJobs.in does not charge candidates to browse jobs.`,
      );
    }

    // FAQ 12 — Deadline
    if (isExpired(job)) {
      add(
        "Can I still apply for this vacancy?",
        "The recorded application deadline has passed. Applications are marked as closed on DeafJobs.in. Check the official source for any authorized extension or new recruitment notice.",
      );
    } else if (job.deadline) {
      add(
        "What is the listed application deadline?",
        `The vacancy record lists ${formatDeadline(job)} as an application deadline. Different deadlines may apply to particular candidate groups or recruitment conditions. Confirm your applicable deadline in the official notification.`,
      );
    } else {
      add(
        "What is the application deadline?",
        "A specific application deadline has not been provided in the available vacancy record. Check the official recruitment source for current availability.",
      );
    }

    // FAQ 13 — Accessibility arrangements
    const support = getAccessibilitySupport(job);

    if (support.length > 0) {
      add(
        "What accessibility arrangements are available?",
        `The vacancy record lists the following accessibility arrangements:\n\n${support
          .map((item) => `- ${item}`)
          .join(
            "\n",
          )}\n\nConfirm your individual communication and accommodation requirements with the recruiting employer.`,
      );
    } else {
      add(
        "What accessibility arrangements are available?",
        "Specific workplace or recruitment accessibility arrangements have not been confirmed. Contact the recruiting employer to ask about written interviews, Indian Sign Language support, text communication or other required accommodations.",
      );
    }

    // FAQ 14 — Application instructions
    if (job.demo === true) {
      add(
        "How can I apply for this job?",
        "This is a demonstration vacancy and does not accept real applications.",
      );
    } else if (isExpired(job)) {
      add(
        "How can I apply for this job?",
        "Applications are marked as closed because the recorded deadline has passed. Please browse other current job opportunities on DeafJobs.in.",
      );
    } else if (jobContentText(job.applicationInstructions)) {
      add("How can I apply for this job?", job.applicationInstructions);
    } else {
      add(
        "How can I apply for this job?",
        "Review the official recruitment notification and follow the application instructions provided by the recruiting authority. Confirm eligibility and current application availability before submitting your application.",
      );
    }

    // FAQ 15 — Registration
    add(
      "Do I need to register on DeafJobs.in to apply?",
      "No registration is required to browse vacancy information on DeafJobs.in. Follow the recruiting employer's official application process. Any registration required by the recruiting authority is separate.",
    );

    // FAQ 16 — Employment guarantee
    add(
      "Does DeafJobs.in guarantee job selection?",
      "No. DeafJobs.in provides employment information. Eligibility verification, interviews, selection and appointments are managed by the recruiting employer or authority.",
    );

    return faqs;
  }

  function renderJobFaqs(job) {
    const faqs = getJobFaqs(job);

    const section = element("section", "space-y-5 border-t border-slate-200 pt-6");

    section.setAttribute("aria-labelledby", "singleJobFaqHeading");

    const heading = element(
      "h2",
      "flex items-center gap-3 text-xl font-extrabold tracking-tight text-slate-900",
      "Frequently Asked Questions",
    );

    heading.id = "singleJobFaqHeading";

    heading.prepend(icon("message-square-text", "h-6 w-6 shrink-0 text-blue-700"));

    section.append(
      heading,
      element(
        "p",
        "text-sm leading-6 text-slate-600",
        `Common questions about the ${safeText(
          job.title,
          "listed",
        )} vacancy, including disability eligibility, qualifications and application requirements.`,
      ),
    );

    const faqList = element("div", "space-y-3");

    faqs.forEach((faq) => {
      const details = element(
        "details",
        "group overflow-hidden rounded-xl border border-slate-200 bg-white",
      );

      const summary = element(
        "summary",
        "flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-4 py-4 font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700 [&::-webkit-details-marker]:hidden sm:px-5",
      );

      summary.append(
        element("span", "min-w-0 break-words text-sm leading-6 sm:text-base", faq.question),
        icon(
          "chevron-down",
          "h-5 w-5 shrink-0 text-blue-700 motion-safe:transition-transform group-open:rotate-180",
        ),
      );

      const answer = element("div", "space-y-3 border-t border-slate-100 px-4 py-4 sm:px-5");

      renderFormattedText(answer, faq.answer);

      details.append(summary, answer);
      faqList.append(details);
    });

    section.append(faqList);

    // FAQ assistance CTA
    const help = element(
      "div",
      "flex flex-col items-start justify-between gap-4 rounded-xl border border-blue-100 bg-blue-50 p-4 sm:flex-row sm:items-center",
    );

    const helpContent = element("div", "min-w-0 space-y-1");

    helpContent.append(
      element("h3", "font-extrabold text-blue-950", "Still have questions?"),
      element(
        "p",
        "text-sm leading-6 text-blue-900",
        "Contact DeafJobs.in for text-based assistance or refer to the official recruitment notification.",
      ),
    );

    const contact = element(
      "a",
      "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white hover:bg-blue-800",
      "Contact Us",
    );

    contact.href = "/contact";

    contact.prepend(icon("mail", "h-4 w-4 shrink-0"));

    help.append(helpContent, contact);
    section.append(help);

    return section;
  }

  function renderJobDetails(container, job, options = {}) {
    container.replaceChildren();

    const wrapper = element("div", "min-w-0 space-y-6 p-4 sm:p-7");

    const header = element("div", "flex items-start gap-4");

    const identity = element("div", "min-w-0 flex-1");

    identity.append(
      element(
        options.standalone ? "h1" : "h2",
        "break-words text-2xl font-extrabold tracking-tight sm:text-3xl",
        job.title,
      ),
      element("p", "mt-2 break-words font-medium text-slate-600", job.company),
      element("p", "mt-1 text-sm text-slate-500", location(job)),
    );

    header.append(companyIcon(job, true), identity);

    wrapper.append(header);

    const thumbnail = createThumbnail(job);

    if (thumbnail) {
      wrapper.append(thumbnail);
    }
    const badges = element("div", "flex flex-wrap gap-2");

    badges.append(
      makeBadge(job.sector, "bg-blue-50 text-blue-700"),
      makeBadge(safeText(job.employmentType, "Job")),
      makeBadge(safeText(job.workMode, "Work mode not specified")),
    );

    if (job.demo === true) {
      badges.append(makeBadge("Demonstration only", "bg-amber-100 text-amber-900"));
    } else if (job.verified === true) {
      badges.append(makeBadge("Source checked", "bg-emerald-50 text-emerald-800"));
    }

    if (isExpired(job)) {
      badges.append(makeBadge(getApplicationStatus(job), "bg-red-50 text-red-700"));
    }

    wrapper.append(badges);

    const salaryValue = jobContentText(job.salary);

    if (salaryValue) {
      const salary = element("p", "text-xl font-extrabold text-slate-900", salaryValue);

      wrapper.append(salary);
    }

    // 12F.5 — Quick vacancy summary
    wrapper.append(renderQuickVacancySummary(job));

    const postVacancyDetails = renderPostVacancyDetails(job);

    if (postVacancyDetails) {
      wrapper.append(postVacancyDetails);
    }

    wrapper.append(renderAdvancedEligibility(job));
    // 12F.7 — Important application deadline
    wrapper.append(renderDeadlineNotice(job));
    const applicationInformation = renderApplicationInformation(job);

    if (applicationInformation) {
      wrapper.append(applicationInformation);
    }
    const actions = element("div", "flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap");

    actions.setAttribute("role", "group");

    actions.setAttribute("aria-label", "Job application and saved job actions");
    const applicationButtons = createApplicationButtons(job, () => {
      renderJobDetails(container, job, options);
      refreshIcons();
    });

    if (applicationButtons.children.length > 0) {
      actions.append(...applicationButtons.children);
    }

    if (!canApply(job)) {
      const notice = element(
        "p",
        "rounded-xl bg-slate-100 px-5 py-3 text-sm font-bold text-slate-600",
        job.demo === true ? "Sample — Cannot Apply" : getApplicationStatus(job),
      );

      notice.setAttribute("role", "status");

      actions.append(notice);
    }

    actions.append(makeSaveButton(job, options.onSave));

    const share = element(
      "button",
      "inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold hover:bg-slate-50",
      "Share",
    );

    share.type = "button";

    share.prepend(icon("share-2", "h-4 w-4"));

    const shareStatus = element("p", "break-all text-sm text-blue-700 empty:hidden");

    shareStatus.setAttribute("role", "status");

    share.addEventListener("click", () => {
      shareJob(job, shareStatus);
    });

    wrapper.append(actions);

    if (job.demo !== true && job.status === "published") {
      const sharing = element(
        "div",
        "space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4",
      );

      sharing.append(
        element("h3", "text-sm font-bold text-slate-800", "Share this job opportunity"),
      );

      const sharingButtons = element("div", "grid grid-cols-2 gap-2 sm:grid-cols-3");

      // WHATSAPP

      const whatsapp = element(
        "a",
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-800",
        "WhatsApp",
      );

      whatsapp.href = whatsappShareUrl(job);
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener noreferrer";

      whatsapp.prepend(icon("message-circle", "h-4 w-4 shrink-0"));

      // COPY LINK

      const copy = element(
        "button",
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-blue-50",
        "Copy Link",
      );

      copy.type = "button";

      copy.prepend(icon("link", "h-4 w-4 shrink-0"));

      copy.addEventListener("click", () => {
        copyJobLink(job, shareStatus);
      });

      // MORE SHARING

      share.className =
        "col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-blue-50 sm:col-span-1";

      sharingButtons.append(whatsapp, copy, share);

      sharing.append(sharingButtons, shareStatus);

      wrapper.append(sharing);
    }

    if (job.demo !== true) {
      const sourceLinks = element("div", "flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap");

      sourceLinks.setAttribute("role", "group");

      sourceLinks.setAttribute("aria-label", "Official recruitment resources");

      const applicationOptions = getApplicationOptions(job);

      const notification = externalButton(
        applicationOptions.notificationUrl,
        "Official Notification",
      );

      const website = externalButton(applicationOptions.officialWebsiteUrl, "Official Website");

      const source = externalButton(applicationOptions.sourceUrl, "Original Source");

      if (notification) {
        sourceLinks.append(notification);
      }

      if (website) {
        sourceLinks.append(website);
      }

      if (
        source &&
        applicationOptions.sourceUrl !== applicationOptions.officialWebsiteUrl &&
        applicationOptions.sourceUrl !== applicationOptions.notificationUrl
      ) {
        sourceLinks.append(source);
      }

      if (sourceLinks.children.length > 0) {
        wrapper.append(sourceLinks);
      }
    }

    if (!options.standalone) {
      const fullPage = element(
        "a",
        "inline-flex items-center gap-2 text-sm font-bold text-blue-700 hover:underline",
        "Open Full Job Page",
      );

      fullPage.href = jobUrl(job);

      fullPage.append(icon("arrow-right", "h-4 w-4"));

      wrapper.append(fullPage);
    }

    // DESCRIPTION AND REQUIREMENTS

    addSection(wrapper, "Job Description", job.description);

    addList(wrapper, "Responsibilities", job.responsibilities);

    addList(wrapper, "Requirements", job.requirements);

    const skills = stringList(job.skills);

    if (skills.length) {
      const section = element("section", "space-y-3");

      section.append(element("h2", "text-lg font-extrabold", "Required Skills"));

      const chips = element("div", "flex flex-wrap gap-2");

      skills.forEach((skill) => {
        chips.append(makeBadge(skill));
      });

      section.append(chips);

      wrapper.append(section);
    }

    if (job.sourceName && job.demo !== true) {
      addSection(wrapper, "Source", job.sourceName);
    }
    // ==========================================
    // 12F.6 — DYNAMIC JOB FAQS
    // ==========================================

    if (job.demo !== true) {
      wrapper.append(renderJobFaqs(job));
    }
    if (options.standalone) {
      const categorySection = element("section", "space-y-4 border-t border-slate-200 pt-6");
      categorySection.append(
        element("h2", "text-lg font-extrabold", "Explore More Job Opportunities"),
      );
      const links = element("div", "flex flex-wrap gap-3");
      const government = job.sector === "Government";
      for (const [href, label] of [
        [
          government ? "/jobs/government" : "/jobs/private",
          government ? "Government Jobs" : "Private Jobs",
        ],
        ["/jobs", "Browse All Jobs"],
      ]) {
        const link = element(
          "a",
          "inline-flex min-h-11 items-center rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-blue-700 hover:bg-blue-50",
          label,
        );
        link.href = href;
        links.append(link);
      }
      categorySection.append(links);
      wrapper.append(categorySection);
    }
    // SAFETY AND REPORT

    const safety = element(
      "div",
      "rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900",
    );

    safety.textContent =
      "Always verify the original vacancy and application requirements. DeafJobs.in does not guarantee selection or employment.";

    wrapper.append(safety);

    const report = element(
      "a",
      "inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-red-700",
      "Report incorrect or suspicious job",
    );

    report.href = `/contact?job=${encodeURIComponent(job.id)}`;

    report.prepend(icon("flag", "h-4 w-4"));

    wrapper.append(report);

    container.append(wrapper);

    refreshIcons();
  }

  return {
    element,
    icon,
    refreshIcons,
    show,
    safeText,
    getApplicationAvailability,
    canApply,
    safeUrl,
    stringList,
    todayIndia,
    formatDate,
    isExpired,
    isPublished,
    loadJobs,
    getSaved,
    isSaved,
    toggleSaved,
    jobUrl,
    location,
    createJobCard,
    renderJobDetails,
  };
})();

/**
 * DEAFJOBS INDIVIDUAL JOB SEO
 * Metadata helpers v1.0.0
 */

const JOB_SEO_CONFIG = Object.freeze({
  siteUrl: "https://deafjobs.in",
  fallbackImage: "https://deafjobs.in/img/og-image-jobs.png",
});

function setJobMeta(attribute, name, content) {
  const matches = document.head.querySelectorAll(`meta[${attribute}="${name}"]`);
  let meta = matches[0];
  Array.from(matches)
    .slice(1)
    .forEach((node) => node.remove());

  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute(attribute, name);
    document.head.append(meta);
  }

  meta.setAttribute("content", String(content));
}

function setJobRobots(indexable = false) {
  setJobMeta("name", "robots", indexable ? "index, follow" : "noindex, follow");
}

function updateJobMetadata(job, portal) {
  const title = portal.safeText(job.seoTitle, `${job.title} | ${job.company} | DeafJobs.in`);

  const description = portal
    .safeText(
      job.seoDescription,
      portal.safeText(job.description, `${job.title} at ${job.company}`),
    )
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);

  const canonical = new URL(portal.jobUrl(job), JOB_SEO_CONFIG.siteUrl).href;

  const thumbnailImage = portal.safeUrl(job.thumbnailUrl);
  const companyImage = portal.safeUrl(job.logoUrl);
  const image = thumbnailImage || companyImage || JOB_SEO_CONFIG.fallbackImage;

  const imageAlt = thumbnailImage
    ? `${job.title} recruitment image`
    : companyImage
      ? `${job.company} logo`
      : "DeafJobs.in — Find Your Next Opportunity";

  document.title = title;

  const canonicalLinks = document.head.querySelectorAll('link[rel="canonical"]');
  let canonicalLink = canonicalLinks[0];
  Array.from(canonicalLinks)
    .slice(1)
    .forEach((node) => node.remove());

  if (!canonicalLink) {
    canonicalLink = document.createElement("link");
    canonicalLink.rel = "canonical";
    canonicalLink.id = "jobCanonical";
    document.head.append(canonicalLink);
  }

  canonicalLink.href = canonical;

  // Standard metadata
  setJobMeta("name", "description", description);

  // Open Graph
  setJobMeta("property", "og:type", "website");
  setJobMeta("property", "og:site_name", "DeafJobs.in");
  setJobMeta("property", "og:locale", "en_IN");
  setJobMeta("property", "og:title", title);
  setJobMeta("property", "og:description", description);
  setJobMeta("property", "og:url", canonical);
  setJobMeta("property", "og:image", image);
  setJobMeta("property", "og:image:alt", imageAlt);

  // Twitter / X
  setJobMeta("name", "twitter:card", "summary_large_image");
  setJobMeta("name", "twitter:title", title);
  setJobMeta("name", "twitter:description", description);
  setJobMeta("name", "twitter:image", image);
  setJobMeta("name", "twitter:image:alt", imageAlt);

  return canonical;
}

// ==========================================
// 12F.8 — JOB BREADCRUMBS
// ==========================================

function getJobBreadcrumbs(job) {
  const sector = String(job.sector || "")
    .trim()
    .toLowerCase();

  const items = [
    {
      name: "Home",
      path: "/",
    },
    {
      name: "Jobs",
      path: "/jobs",
    },
  ];

  if (sector === "government") {
    items.push({
      name: "Government Jobs",
      path: "/jobs/government",
    });
  } else if (sector === "private") {
    items.push({
      name: "Private Jobs",
      path: "/jobs/private",
    });
  }

  items.push({
    name: job.title,
    path: window.DeafJobsPortal.jobUrl(job),
  });

  return items;
}

function renderJobBreadcrumbs(job) {
  const nav = document.getElementById("jobBreadcrumb");

  if (!nav) return;

  const items = getJobBreadcrumbs(job);

  const list = document.createElement("ol");

  list.className = "flex flex-wrap items-center gap-2 text-sm";

  items.forEach((item, index) => {
    if (index > 0) {
      const separator = document.createElement("li");

      separator.textContent = "/";
      separator.setAttribute("aria-hidden", "true");

      list.append(separator);
    }

    const li = document.createElement("li");

    const last = index === items.length - 1;

    if (last) {
      const current = document.createElement("span");

      current.className = "break-words font-semibold text-slate-900";

      current.textContent = item.name;

      current.setAttribute("aria-current", "page");

      li.append(current);
    } else {
      const link = document.createElement("a");

      link.href = item.path;
      link.textContent = item.name;

      link.className = "hover:text-blue-700 hover:underline";

      li.append(link);
    }

    list.append(li);
  });

  nav.replaceChildren(list);
}

function updateJobBreadcrumbSchema(job) {
  document.querySelectorAll('[id="jobBreadcrumbSchema"]').forEach((node) => node.remove());

  if (!job.slug || job.demo === true) return;

  const items = getJobBreadcrumbs(job);

  const schema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",

    "@id": `https://deafjobs.in/jobs/${job.slug}#breadcrumb`,

    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,

      item: new URL(item.path, "https://deafjobs.in").href,
    })),
  };

  const script = document.createElement("script");

  script.id = "jobBreadcrumbSchema";
  script.type = "application/ld+json";
  script.textContent = JSON.stringify(schema);

  document.head.append(script);
}

// INDIVIDUAL JOB PAGE INITIALIZATION

document.addEventListener("DOMContentLoaded", async () => {
  const details = document.getElementById("singleJobDetails");

  if (!details) return;

  const serverRendered = details.dataset.ssr === "true";

  const originalRobots =
    document.querySelector('meta[name="robots"]')?.getAttribute("content") || "";

  const initiallyIndexable =
    serverRendered && originalRobots.toLowerCase().trim() === "index, follow";
  const portal = window.DeafJobsPortal;

  const loading = document.getElementById("singleJobLoading");
  const error = document.getElementById("singleJobError");
  const errorTitle = document.getElementById("singleJobErrorTitle");
  const errorMessage = document.getElementById("singleJobErrorMessage");
  const relatedSection = document.getElementById("relatedJobsSection");
  const relatedList = document.getElementById("relatedJobs");

  function showError(title, message) {
    portal.show(loading, false);
    portal.show(details, false);
    portal.show(error, true);

    if (errorTitle) errorTitle.textContent = title;
    if (errorMessage) errorMessage.textContent = message;
    details.replaceChildren();
    portal.show(relatedSection, false);
    if (relatedList) relatedList.replaceChildren();

    document.title = `${title} | DeafJobs.in`;
    document
      .querySelectorAll('[id="jobBreadcrumbSchema"], [id="jobPostingSchema"]')
      .forEach((node) => node.remove());

    document.querySelector('meta[name="robots"]')?.setAttribute("content", "noindex, follow");

    portal.refreshIcons();
  }

  const params = new URLSearchParams(window.location.search);

  const pathMatch = window.location.pathname.match(/^\/jobs\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);

  const legacyId = params.get("id");
  const legacySlug = params.get("slug");

  const slug = pathMatch?.[1] || legacyId || legacySlug;

  if (!slug || !/^[a-zA-Z0-9_-]{1,128}$/.test(slug)) {
    showError("Job not found", "Please select a job from our job portal.");

    return;
  }

  let liveRendered = false;
  try {
    const job = await loadPublishedJob(
      pathMatch ? { slug } : legacyId ? { id: legacyId } : { slug: legacySlug || slug },
    );

    if (!job || !portal.isPublished(job)) {
      showError("Job unavailable", "This vacancy may have been removed or is no longer published.");

      return;
    }

    renderJobBreadcrumbs(job);
    updateJobBreadcrumbSchema(job);
    const canonical = updateJobMetadata(job, portal);

    const isCanonicalJobPage =
      window.location.origin === JOB_SEO_CONFIG.siteUrl &&
      window.location.pathname === new URL(canonical).pathname &&
      !window.location.search;

    const allowIndexing =
      initiallyIndexable &&
      isCanonicalJobPage &&
      job.verified === true &&
      job.demo !== true &&
      job.status === "published" &&
      !portal.isExpired(job);

    // Default to noindex until schema validation completes.
    setJobRobots(false);

    portal.renderJobDetails(details, job, { standalone: true });
    liveRendered = true;
    details.dataset.liveValidated = "true";
    portal.show(error, false);

    portal.refreshIcons();

    portal.show(loading, false);
    portal.show(details, true);

    // AUTOMATIC JOB SEO

    document.querySelectorAll('[id="jobPostingSchema"]').forEach((node) => node.remove());

    const mode = portal.safeText(job.workMode).toLowerCase();
    const isRemote = mode === "remote";

    const isNationwide =
      mode === "on-site" &&
      portal.location(job).trim().toLowerCase() === "across india" &&
      job.locationCountry === "IN" &&
      !portal.safeText(job.locationCity) &&
      !portal.safeText(job.locationState);

    const isStatewide =
      mode === "on-site" &&
      job.locationCountry === "IN" &&
      !portal.safeText(job.locationCity) &&
      Boolean(portal.safeText(job.locationState)) &&
      portal.location(job).trim().toLowerCase() ===
        `across ${portal.safeText(job.locationState).toLowerCase()}`;

    const validLocation = isRemote
      ? job.remoteApplicantCountry === "IN"
      : isNationwide ||
        isStatewide ||
        (["on-site", "hybrid"].includes(mode) &&
          Boolean(portal.safeText(job.locationCity)) &&
          Boolean(portal.safeText(job.locationState)) &&
          job.locationCountry === "IN");

    if (
      job.status === "published" &&
      job.verified === true &&
      job.demo !== true &&
      !portal.isExpired(job) &&
      Boolean(portal.safeText(job.description)) &&
      Boolean(job.postedDate) &&
      Boolean(job.slug) &&
      validLocation &&
      portal.safeUrl(job.sourceUrl) &&
      (job.applicationMode === "walk-in"
        ? Boolean(portal.safeText(job.walkInVenue)) &&
          portal.getApplicationAvailability(job).code === "walk-in"
        : Boolean(portal.safeUrl(job.applyUrl)))
    ) {
      const schema = {
        "@context": "https://schema.org",
        "@type": "JobPosting",
        "@id": `${canonical}#jobposting`,
        title: job.title,
        description: [
          job.description,

          job.qualification ? `Qualifications:\n${job.qualification}` : "",

          job.experience ? `Experience:\n${job.experience}` : "",

          job.responsibilities?.length
            ? `Responsibilities:\n${job.responsibilities.join("\n")}`
            : "",

          job.skills?.length ? `Required skills:\n${job.skills.join("\n")}` : "",

          job.requirements?.length ? `Requirements:\n${job.requirements.join("\n")}` : "",
          job.applicationMode === "walk-in"
            ? [
                "Walk-in interview schedules:",

                ...(getWalkInSchedules(job) || []).map((item) =>
                  [
                    item.postName,
                    item.date,
                    item.time ? `${item.time} IST` : "Reporting time not specified",
                  ]
                    .filter(Boolean)
                    .join(" | "),
                ),

                `Interview venue: ${job.walkInVenue}`,

                job.walkInDocuments ? `Documents required: ${job.walkInDocuments}` : "",
              ]
                .filter(Boolean)
                .join("\n")
            : "",
        ]
          .filter(Boolean)
          .join("\n\n")
          .replace(/^#{1,3}\s+/gm, "")
          .replace(/\*\*([^*\n]+)\*\*/g, "$1")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/\n/g, "<br>"),
        datePosted: job.postedDate,
        url: canonical,

        hiringOrganization: {
          "@type": "Organization",
          name: job.company,
        },
      };

      if (isRemote) {
        schema.jobLocationType = "TELECOMMUTE";

        schema.applicantLocationRequirements = {
          "@type": "Country",
          name: "India",
        };
      } else {
        schema.jobLocation = {
          "@type": "Place",
          address: {
            "@type": "PostalAddress",
            addressCountry: job.locationCountry,

            ...(portal.safeText(job.locationCity) ? { addressLocality: job.locationCity } : {}),

            ...(portal.safeText(job.locationState) ? { addressRegion: job.locationState } : {}),
          },
        };
      }

      if (job.logoUrl) {
        schema.hiringOrganization.logo = job.logoUrl;
      }

      const closing = getJobClosingInfo(job);

      const closingIso = closing.date
        ? deadlineIso({
            deadline: closing.date,
            deadlineTime: closing.time ?? "",
          })
        : "";

      if (closingIso) {
        schema.validThrough = closingIso;
      }
      const employmentTypes = Object.freeze({
        "full-time": "FULL_TIME",
        "part-time": "PART_TIME",
        internship: "INTERN",
        apprenticeship: "OTHER",
        contract: "CONTRACTOR",
      });

      const employmentType = employmentTypes[portal.safeText(job.employmentType).toLowerCase()];

      if (employmentType) {
        schema.employmentType = employmentType;
      }

      // Match SEO Worker vacancy count validation.
      const rawVacancies = job.vacancies;

      const totalOpenings =
        typeof rawVacancies === "number"
          ? rawVacancies
          : typeof rawVacancies === "string" && /^\d+$/.test(rawVacancies.trim())
            ? Number(rawVacancies.trim())
            : null;

      if (Number.isSafeInteger(totalOpenings) && totalOpenings > 0) {
        schema.totalJobOpenings = totalOpenings;
      }

      const script = document.createElement("script");
      script.id = "jobPostingSchema";
      script.type = "application/ld+json";
      script.textContent = JSON.stringify(schema);

      document.head.append(script);
      setJobRobots(allowIndexing);
    }
    let related = [];
    function renderRelated() {
      if (!relatedList || !relatedSection) return;
      relatedList.replaceChildren();
      const available = related.filter(
        (item) => portal.isPublished(item) && !portal.isExpired(item),
      );
      available.forEach((item) =>
        relatedList.append(portal.createJobCard(item, false, null, renderRelated)),
      );
      portal.show(relatedSection, available.length > 0);
      portal.refreshIcons();
    }

    let expiryTimer;

    let previousApplicationState = portal.getApplicationAvailability(job).code;

    function refreshDeadline() {
      const availability = portal.getApplicationAvailability(job);

      const expired = portal.isExpired(job);
      renderRelated();
      // Refresh only when application status changes.
      if (previousApplicationState !== availability.code) {
        previousApplicationState = availability.code;

        portal.renderJobDetails(details, job, {
          standalone: true,
        });

        portal.refreshIcons();
      }

      // Preserve existing SEO expiry protection.
      if (expired) {
        document.querySelectorAll('[id="jobPostingSchema"]').forEach((node) => node.remove());

        document.querySelector('meta[name="robots"]')?.setAttribute("content", "noindex, follow");

        clearInterval(expiryTimer);

        window.removeEventListener("focus", refreshDeadline);

        document.removeEventListener("visibilitychange", refreshDeadline);
      }
    }

    if (
      job.deadline ||
      job.deadlineTime ||
      job.applicationStartDate ||
      job.walkInDate ||
      job.applicationMode === "walk-in"
    ) {
      expiryTimer = window.setInterval(refreshDeadline, 1000);

      window.addEventListener("focus", refreshDeadline);

      document.addEventListener("visibilitychange", refreshDeadline);

      refreshDeadline();
    }

    // Related jobs must never block main vacancy rendering or expiry protection.
    if (relatedList && relatedSection) {
      loadRelatedPublishedJobs(job, 3)
        .then((items) => {
          related = items;
          renderRelated();
        })
        .catch((error) => console.warn("Related jobs unavailable:", error.message));
    }
  } catch (error) {
    console.error("Job loading failed:", error);

    if (serverRendered || liveRendered) {
      details.dataset.liveValidated = "false";
      details.querySelectorAll("a").forEach((link) => {
        const label = link.textContent.trim();
        if (
          link.hasAttribute("data-job-apply-action") ||
          /^(Apply on Official Website|Apply Now|View Official Application)$/i.test(label)
        ) {
          link.replaceWith(
            portal.element(
              "p",
              "text-sm text-amber-900",
              "Live application availability could not be verified. Check the official notification.",
            ),
          );
        }
      });
      let preserveIndexing = false;

      const schemaNode = document.getElementById("jobPostingSchema");

      try {
        const schema = JSON.parse(schemaNode?.textContent || "{}");

        const deadline = schema.validThrough;

        const deadlineValid =
          !deadline || (Number.isFinite(Date.parse(deadline)) && Date.parse(deadline) > Date.now());

        preserveIndexing =
          initiallyIndexable &&
          window.location.origin === JOB_SEO_CONFIG.siteUrl &&
          window.location.href === schema.url &&
          schema["@type"] === "JobPosting" &&
          deadlineValid;
      } catch {
        preserveIndexing = false;
      }

      if (!preserveIndexing) {
        schemaNode?.remove();
      }

      setJobRobots(preserveIndexing);
      // Recheck saved schema even while live data is unavailable.
      if (preserveIndexing) {
        const checkStaticExpiry = () => {
          try {
            const schema = JSON.parse(schemaNode.textContent);
            if (!schema.validThrough || Date.parse(schema.validThrough) > Date.now()) return;
          } catch {
            /* Invalid schema is removed below. */
          }
          schemaNode.remove();
          setJobRobots(false);
          clearInterval(staticTimer);
          window.removeEventListener("focus", checkStaticExpiry);
          details.prepend(
            portal.element(
              "p",
              "rounded-xl bg-red-50 p-4 text-sm text-red-900",
              "Recorded application deadline has passed or could not be verified. Check the official source.",
            ),
          );
        };
        const staticTimer = window.setInterval(checkStaticExpiry, 1000);
        window.addEventListener("focus", checkStaticExpiry);
        checkStaticExpiry();
      }

      portal.show(loading, false);
      portal.show(details, true);

      const notice = portal.element(
        "p",
        "rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900",
        "Unable to refresh job information. Please reload the page or check the official source before applying.",
      );

      notice.setAttribute("role", "status");

      details.prepend(notice);

      portal.refreshIcons();

      return;
    }

    showError("Unable to load job", "Please check your connection and try again.");
  }
});
