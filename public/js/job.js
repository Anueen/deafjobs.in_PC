import { loadPublishedJobs, deadlineIso, hasDeadlineExpired, formatDeadline } from "./jobs-api.js";
("use strict");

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
    return hasDeadlineExpired(job);
  }

  function isPublished(job) {
    return (
      job &&
      typeof job.id === "string" &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(job.id) &&
      typeof job.title === "string" &&
      job.title.trim() &&
      typeof job.company === "string" &&
      ["Government", "Private"].includes(job.sector) &&
      job.status === "published" &&
      validDate(job.postedDate) &&
      job.postedDate <= todayIndia() &&
      (!job.deadline || (validDate(job.deadline) && job.deadline >= job.postedDate))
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
      `rounded-2xl border bg-white p-4 transition ${
        selected ? "border-blue-600 ring-1 ring-blue-600" : "border-slate-200 hover:border-blue-300"
      }`,
    );

    const top = element("div", "flex items-start gap-3");

    const identity = element("div", "min-w-0 flex-1");

    const heading = element("h3", "break-words text-base font-extrabold leading-snug");

    const link = element("a", "hover:text-blue-700 hover:underline", job.title);

    link.href = jobUrl(job);

    link.addEventListener("click", (event) => {
      const desktop = window.matchMedia("(min-width: 1024px)").matches;

      if (
        desktop &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        typeof onSelect === "function"
      ) {
        event.preventDefault();

        onSelect(job.id);
      }
    });

    if (selected) {
      link.setAttribute("aria-current", "true");
    }

    heading.append(link);

    identity.append(heading, element("p", "mt-1 break-words text-sm text-slate-500", job.company));

    const bookmark = element(
      "button",
      "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-blue-50",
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

    const details = element("div", "mt-4 space-y-2");

    details.append(
      metadata("map-pin", location(job)),
      metadata("wallet", safeText(job.salary, "Salary not disclosed")),
      metadata("briefcase-business", safeText(job.experience, "Check requirements")),
    );

    if (job.accessibilityConfirmed === true && job.demo !== true) {
      details.append(metadata("accessibility", "Accessibility support confirmed"));
    }

    const bottom = element(
      "div",
      "mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3",
    );

    bottom.append(
      element(
        "span",
        "text-xs text-slate-500",
        job.deadline ? `Closes ${formatDeadline(job)}` : `Posted ${formatDate(job.postedDate)}`,
      ),
    );

    const view = element(
      "a",
      "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-blue-700",
      "View Job Details",
    );

    view.href = jobUrl(job);

    view.addEventListener("click", (event) => {
      if (
        window.matchMedia("(min-width: 1024px)").matches &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        typeof onSelect === "function"
      ) {
        event.preventDefault();

        onSelect(job.id);
      }
    });

    view.append(icon("arrow-right", "h-4 w-4"));

    bottom.append(view);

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
      `Salary: ${safeText(job.salary, "Not disclosed")}`,
      `Qualification: ${safeText(job.qualification, "Check requirements")}`,
      "",
      safeText(job.deafEligibility, "Eligibility not confirmed"),
    ];

    if (job.deadline) {
      lines.push(`Last date: ${formatDeadline(job)}`);
    }

    if (isExpired(job)) {
      lines.push("Applications closed");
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

  function renderJobDetails(container, job, options = {}) {
    container.replaceChildren();

    const wrapper = element("div", "min-w-0 space-y-6 p-5 sm:p-7");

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
      badges.append(makeBadge("Applications closed", "bg-red-50 text-red-700"));
    }

    wrapper.append(badges);

    const salary = element(
      "p",
      "text-xl font-extrabold text-slate-900",
      safeText(job.salary, "Salary not disclosed"),
    );

    wrapper.append(salary);

    const actions = element("div", "flex flex-wrap gap-2");

    const applicationAllowed = job.demo !== true && !isExpired(job);

    const apply = applicationAllowed
      ? externalButton(
          job.applyUrl,
          job.sector === "Government" ? "Apply on Official Website" : "Apply Now",
          true,
        )
      : null;
    if (apply) {
      apply.addEventListener("click", (event) => {
        if (isExpired(job)) {
          event.preventDefault();
          renderJobDetails(container, job, options);
          refreshIcons();
        }
      });

      actions.append(apply);
    } else {
      const disabled = element(
        "button",
        "min-h-12 rounded-xl bg-slate-100 px-5 py-3 text-sm font-bold text-slate-500",
        job.demo === true
          ? "Sample — Cannot Apply"
          : isExpired(job)
            ? "Applications Closed"
            : "Application Link Unavailable",
      );

      disabled.type = "button";
      disabled.disabled = true;

      actions.append(disabled);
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
      const sourceLinks = element("div", "flex flex-wrap gap-2");

      const notification = externalButton(job.notificationUrl, "Official Notification");

      const source = externalButton(job.sourceUrl, "Original Source");

      if (notification) sourceLinks.append(notification);
      if (source) sourceLinks.append(source);

      if (sourceLinks.children.length) {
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

    // JOB OVERVIEW

    // JOB OVERVIEW

    const overview = element("section", "space-y-5 border-t border-slate-200 pt-6");

    overview.append(
      element("h2", "text-xl font-extrabold tracking-tight text-slate-900", "Job Overview"),
    );

    // QUICK INFORMATION

    const facts = element("dl", "grid grid-cols-1 gap-3 sm:grid-cols-2");

    addFact(facts, "Location", location(job), "map-pin");

    addFact(facts, "Employment", job.employmentType, "briefcase-business");

    addFact(facts, "Work mode", job.workMode, "building-2");

    addFact(facts, "Vacancies", job.vacancies, "users");

    addFact(facts, "Posted on", formatDate(job.postedDate), "calendar-days");

    addFact(
      facts,
      "Last date",
      job.deadline ? formatDeadline(job) : "Not specified",
      "calendar-clock",
    );

    overview.append(facts);

    // DETAILED INFORMATION

    const detailedFacts = element("dl", "grid grid-cols-1 gap-3");

    addFact(
      detailedFacts,
      "Educational qualification",
      safeText(job.qualification, "Check requirements"),
      "graduation-cap",
      true,
    );

    addFact(
      detailedFacts,
      "Experience",
      safeText(job.experience, "Not specified"),
      "briefcase-business",
      true,
    );

    addFact(detailedFacts, "Age limit", job.ageLimit, "user-round", true);

    addFact(detailedFacts, "Application fee", job.applicationFee, "wallet", true);

    overview.append(detailedFacts);

    wrapper.append(overview);

    // ACCESSIBILITY

    const access = element("section", "rounded-2xl border border-blue-200 bg-blue-50 p-5");

    const accessTitle = element(
      "h2",
      "flex items-center gap-2 font-extrabold text-blue-950",
      "Deaf & HH Eligibility",
    );

    accessTitle.prepend(icon("accessibility", "h-6 w-6"));

    access.append(
      accessTitle,
      element(
        "p",
        "mt-3 break-words text-sm font-semibold text-blue-900",
        safeText(job.deafEligibility, "Eligibility not yet confirmed"),
      ),
    );

    if (safeText(job.pwbdReservation)) {
      access.append(
        element("p", "mt-2 text-sm text-blue-900", `PwBD reservation: ${job.pwbdReservation}`),
      );
    }

    if (job.accessibilityConfirmed === true && job.demo !== true) {
      const list = element("ul", "mt-3 list-disc space-y-2 pl-5 text-sm text-blue-900");

      stringList(job.accessibility).forEach((item) => {
        list.append(element("li", "", item));
      });

      access.append(list);
    } else {
      access.append(
        element(
          "p",
          "mt-3 text-sm leading-relaxed text-blue-800",
          "Accessibility arrangements have not been confirmed. Check with the employer or read the official notification before applying.",
        ),
      );
    }

    if (job.accessibilityNotes) {
      access.append(
        element(
          "p",
          "mt-3 whitespace-pre-line break-words text-sm leading-6 text-blue-900",
          job.accessibilityNotes,
        ),
      );
    }

    wrapper.append(access);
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

    addSection(wrapper, "How to Apply", job.applicationInstructions);

    if (job.sourceName && job.demo !== true) {
      addSection(wrapper, "Source", job.sourceName);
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
    safeUrl,
    stringList,
    todayIndia,
    formatDate,
    isExpired,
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

// INDIVIDUAL JOB PAGE INITIALIZATION

document.addEventListener("DOMContentLoaded", async () => {
  const details = document.getElementById("singleJobDetails");

  if (!details) return;

  const serverRendered = details.dataset.ssr === "true";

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

    errorTitle.textContent = title;
    errorMessage.textContent = message;

    document.title = `${title} | DeafJobs.in`;

    document.getElementById("jobPostingSchema")?.remove();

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

  try {
    const jobs = await portal.loadJobs();

    const job = pathMatch
      ? jobs.find((item) => item.slug === slug)
      : legacyId
        ? jobs.find((item) => item.id === legacyId)
        : jobs.find((item) => item.slug === slug) || jobs.find((item) => item.id === slug);

    if (!job) {
      showError("Job unavailable", "This vacancy may have been removed or is no longer published.");

      return;
    }

    document.title = portal.safeText(job.seoTitle, `${job.title} | ${job.company} | DeafJobs.in`);

    const canonical = new URL(portal.jobUrl(job), "https://deafjobs.in/").href;

    document.getElementById("jobCanonical").href = canonical;

    const description = portal
      .safeText(
        job.seoDescription,
        portal.safeText(job.description, `${job.title} at ${job.company}`),
      )
      .replace(/\s+/g, " ")
      .trim();

    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", description.slice(0, 160));

    document.querySelector('meta[property="og:title"]')?.setAttribute("content", document.title);

    document
      .querySelector('meta[property="og:description"]')
      ?.setAttribute("content", description.slice(0, 160));

    document.querySelector('meta[property="og:url"]')?.setAttribute("content", canonical);

    if (job.thumbnailUrl || job.logoUrl) {
      document
        .querySelector('meta[property="og:image"]')
        ?.setAttribute("content", job.thumbnailUrl || job.logoUrl);
    }

    if (job.demo === true || portal.isExpired(job)) {
      document.querySelector('meta[name="robots"]')?.setAttribute("content", "noindex, follow");
    }

    const renderedDetails = document.createElement("div");

    portal.renderJobDetails(renderedDetails, job, {
      standalone: true,
    });

    details.replaceChildren(...renderedDetails.childNodes);

    portal.refreshIcons();

    portal.show(loading, false);
    portal.show(details, true);

    // AUTOMATIC JOB SEO
    document.getElementById("jobPostingSchema")?.remove();

    const isRemote = job.workMode === "Remote";

    const isNationwide =
      job.workMode === "On-site" &&
      portal.location(job).trim().toLowerCase() === "across india" &&
      job.locationCountry === "IN" &&
      !portal.safeText(job.locationCity) &&
      !portal.safeText(job.locationState);

    const isStatewide =
      job.workMode === "On-site" &&
      job.locationCountry === "IN" &&
      !portal.safeText(job.locationCity) &&
      Boolean(portal.safeText(job.locationState)) &&
      portal.location(job).trim().toLowerCase() ===
        `across ${portal.safeText(job.locationState).toLowerCase()}`;

    const validLocation = isRemote
      ? job.remoteApplicantCountry === "IN"
      : isNationwide ||
        isStatewide ||
        (["On-site", "Hybrid"].includes(job.workMode) &&
          Boolean(portal.safeText(job.locationCity)) &&
          Boolean(portal.safeText(job.locationState)) &&
          job.locationCountry === "IN");
    if (
      job.verified === true &&
      job.demo !== true &&
      !portal.isExpired(job) &&
      job.description &&
      job.postedDate &&
      validLocation &&
      portal.safeUrl(job.sourceUrl) &&
      portal.safeUrl(job.applyUrl)
    ) {
      const schema = {
        "@context": "https://schema.org",
        "@type": "JobPosting",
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

      if (deadlineIso(job)) {
        schema.validThrough = deadlineIso(job);
      }

      const employmentTypes = {
        "Full-time": "FULL_TIME",
        "Part-time": "PART_TIME",
        Internship: "INTERN",
        Apprenticeship: "OTHER",
        Contract: "CONTRACTOR",
      };

      if (employmentTypes[job.employmentType]) {
        schema.employmentType = employmentTypes[job.employmentType];
      }

      const script = document.createElement("script");
      script.id = "jobPostingSchema";
      script.type = "application/ld+json";
      script.textContent = JSON.stringify(schema);

      document.head.append(script);
    }
    const related = jobs
      .filter((item) => item.id !== job.id && !portal.isExpired(item) && item.demo === job.demo)
      .sort((a, b) => {
        return Number(b.sector === job.sector) - Number(a.sector === job.sector);
      })
      .slice(0, 3);

    function renderRelated() {
      relatedList.replaceChildren();

      related.forEach((item) => {
        relatedList.append(portal.createJobCard(item, false, null, renderRelated));
      });

      portal.refreshIcons();
    }

    if (related.length) {
      renderRelated();

      portal.show(relatedSection, true);
    }

    let expiryTimer;

    function refreshDeadline() {
      if (!portal.isExpired(job)) return;

      clearInterval(expiryTimer);

      window.removeEventListener("focus", refreshDeadline);
      document.removeEventListener("visibilitychange", refreshDeadline);

      portal.renderJobDetails(details, job, {
        standalone: true,
      });

      document.getElementById("jobPostingSchema")?.remove();

      document.querySelector('meta[name="robots"]')?.setAttribute("content", "noindex, follow");

      portal.refreshIcons();
    }

    if (job.deadline || job.deadlineTime) {
      expiryTimer = window.setInterval(refreshDeadline, 1000);

      window.addEventListener("focus", refreshDeadline);

      document.addEventListener("visibilitychange", refreshDeadline);

      refreshDeadline();
    }
  } catch (error) {
    console.error("Job loading failed:", error);

    if (serverRendered) {
      document.getElementById("jobPostingSchema")?.remove();

      document.querySelector('meta[name="robots"]')?.setAttribute("content", "noindex, follow");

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
