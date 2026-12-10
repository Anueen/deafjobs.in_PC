import "./job.js";
import { deadlineIso } from "./jobs-api.js";
("use strict");

document.addEventListener("DOMContentLoaded", () => {
  const list = document.getElementById("jobList");

  if (!list) return;

  const portal = window.DeafJobsPortal;

  const PAGE_SIZE = 12;
  // ==========================================
  // SEO CATEGORY URL ROUTING
  // ==========================================

  const CATEGORY_ROUTES = Object.freeze({
    "/jobs/government": "government",
    "/jobs/private": "private",
    "/jobs/work-from-home": "remote",
    "/jobs/internships": "internship",
    "/jobs/apprenticeships": "apprenticeship",
    "/jobs/part-time": "part-time",
  });

  function getRequestedTab() {
    const pathname = window.location.pathname.replace(/\.html$/i, "").replace(/\/+$/, "");

    if (Object.hasOwn(CATEGORY_ROUTES, pathname)) {
      return CATEGORY_ROUTES[pathname];
    }

    const params = new URLSearchParams(window.location.search);

    const requestedTab = params.get("type");

    return tabs.some((tab) => tab.id === requestedTab) ? requestedTab : "all";
  }

  const elements = {
    form: document.getElementById("jobSearchForm"),
    search: document.getElementById("jobSearch"),
    location: document.getElementById("jobLocation"),
    tabs: document.getElementById("jobTabs"),
    experience: document.getElementById("experienceFilter"),
    workMode: document.getElementById("workModeFilter"),
    sort: document.getElementById("jobSort"),
    accessibility: document.getElementById("accessibilityFilter"),
    reset: document.getElementById("resetJobFilters"),
    count: document.getElementById("jobCount"),
    snapshot: document.getElementById("jobSnapshotStatus"),
    loading: document.getElementById("jobLoading"),
    error: document.getElementById("jobError"),
    retry: document.getElementById("retryJobs"),
    empty: document.getElementById("jobEmpty"),
    emptyTitle: document.getElementById("emptyTitle"),
    emptyMessage: document.getElementById("emptyMessage"),
    emptyReset: document.getElementById("emptyReset"),
    workspace: document.getElementById("jobWorkspace"),
    list,
    more: document.getElementById("loadMoreJobs"),
  };

  if (!portal || Object.values(elements).some((node) => !node)) {
    return;
  }

  const tabs = [
    {
      id: "all",
      label: "All Jobs",
      icon: "layout-grid",
    },
    {
      id: "government",
      label: "Government",
      icon: "landmark",
    },
    {
      id: "private",
      label: "Private",
      icon: "building-2",
    },
    {
      id: "remote",
      label: "Remote",
      icon: "laptop",
    },
    {
      id: "internship",
      label: "Internships",
      icon: "graduation-cap",
    },
    {
      id: "apprenticeship",
      label: "Apprenticeships",
      icon: "wrench",
    },
    {
      id: "part-time",
      label: "Part-Time",
      icon: "clock",
    },
    {
      id: "saved",
      label: "Saved",
      icon: "bookmark",
    },
  ];

  const state = {
    jobs: [],
    tab: getRequestedTab(),
    search: "",
    location: "",
    experience: "",
    workMode: "",
    sort: "newest",
    accessibility: false,
    visible: PAGE_SIZE,
    loading: false,
    ready: false,
  };

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .trim();
  }

  function matchesTab(job, tab) {
    if (portal.isExpired(job)) return false;

    const sector = normalize(job.sector);
    const workMode = normalize(job.workMode);
    const employmentType = normalize(job.employmentType);

    switch (tab) {
      case "government":
        return sector === "government";

      case "private":
        return sector === "private";

      case "remote":
        return workMode === "remote";

      case "internship":
        return employmentType === "internship";

      case "apprenticeship":
        return employmentType === "apprenticeship";

      case "part-time":
        return employmentType === "part-time";

      case "saved":
        return portal.isSaved(job.id);

      default:
        return true;
    }
  }

  // ==========================================
  // SEO CATEGORY NAVIGATION v2.0
  // ==========================================

  function renderTabs() {
    elements.tabs.replaceChildren();

    const categoryUrls = {
      all: "/jobs",
      government: "/jobs/government",
      private: "/jobs/private",
      remote: "/jobs/work-from-home",
      internship: "/jobs/internships",
      apprenticeship: "/jobs/apprenticeships",
      "part-time": "/jobs/part-time",
    };

    tabs.forEach((tab) => {
      const active = state.tab === tab.id;

      const count = state.jobs.filter((job) => matchesTab(job, tab.id)).length;

      const isSaved = tab.id === "saved";

      const control = portal.element(
        isSaved ? "button" : "a",
        `inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition sm:px-4 ${
          active
            ? "border-blue-700 bg-blue-700 text-white"
            : "border-slate-200 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700"
        }`,
      );

      control.dataset.tab = tab.id;

      if (isSaved) {
        control.type = "button";

        control.setAttribute("aria-pressed", String(active));

        control.addEventListener("click", () => {
          state.tab = "saved";
          state.visible = PAGE_SIZE;

          renderTabs();
          renderJobs();

          elements.tabs.querySelector('[data-tab="saved"]')?.focus();
        });
      } else {
        control.href = categoryUrls[tab.id];

        if (active) {
          control.setAttribute("aria-current", "page");
        }
      }

      control.append(
        portal.icon(tab.icon, "h-4 w-4"),
        portal.element("span", "", state.ready ? `${tab.label} (${count})` : tab.label),
      );

      elements.tabs.append(control);
    });

    portal.refreshIcons();
  }

  function getFilteredJobs() {
    const search = normalize(state.search);

    const location = normalize(state.location);

    return state.jobs
      .filter((job) => {
        if (!matchesTab(job, state.tab)) {
          return false;
        }

        const searchable = normalize(
          [
            job.title,
            job.company,
            job.sector,
            job.qualification,
            job.description,
            ...portal.stringList(job.skills),
          ].join(" "),
        );

        const jobLocation = normalize([job.city, job.state, job.workMode].join(" "));

        const searchMatches = search.split(/\s+/).every((word) => searchable.includes(word));

        const locationMatches = location.split(/\s+/).every((word) => jobLocation.includes(word));

        const experienceMatches = !state.experience || job.experienceCategory === state.experience;
        const workModeMatches = !state.workMode || job.workMode === state.workMode;

        const accessibilityMatches =
          !state.accessibility || (job.accessibilityConfirmed === true && job.demo !== true);

        return (
          searchMatches &&
          locationMatches &&
          experienceMatches &&
          workModeMatches &&
          accessibilityMatches
        );
      })
      .sort((a, b) => {
        if (state.sort === "title") {
          return a.title.localeCompare(b.title);
        }

        if (state.sort === "deadline") {
          const aDate = deadlineIso(a) || "9999-12-31";
          const bDate = deadlineIso(b) || "9999-12-31";

          return aDate.localeCompare(bDate);
        }

        return b.postedDate.localeCompare(a.postedDate);
      });
  }

  function handleSave() {
    renderTabs();
    renderJobs();
  }

  function renderEmpty() {
    const hasFilters = Boolean(
      state.search.trim() ||
      state.location.trim() ||
      state.experience ||
      state.workMode ||
      state.accessibility,
    );

    const category = tabs.find((tab) => tab.id === state.tab);

    if (state.tab === "saved" && !hasFilters) {
      elements.emptyTitle.textContent = "No saved jobs yet";

      elements.emptyMessage.textContent =
        "Use the bookmark button to save job opportunities on this device.";
    } else if (hasFilters) {
      elements.emptyTitle.textContent = "No matching jobs";

      elements.emptyMessage.textContent = "Try another keyword or location, or clear your filters.";
    } else if (state.tab !== "all") {
      elements.emptyTitle.textContent = `No ${category?.label || "matching"} vacancies right now`;

      elements.emptyMessage.textContent =
        "New opportunities may become available soon. Browse all jobs or follow our WhatsApp Channel for updates.";
    } else {
      elements.emptyTitle.textContent = "New opportunities are coming";

      elements.emptyMessage.textContent =
        "There are no active vacancies right now. Please check back for new job opportunities.";
    }

    portal.show(elements.emptyReset, hasFilters);
    portal.show(elements.empty, true);
  }

  // ==========================================
  // RESPONSIVE JOB GRID v3.0
  // DIRECT JOB PAGE NAVIGATION
  // ==========================================

  function renderJobs() {
    if (!state.ready) return;

    const filtered = getFilteredJobs();

    elements.count.textContent = `${filtered.length} job${filtered.length === 1 ? "" : "s"} found`;

    elements.list.replaceChildren();

    portal.show(elements.empty, false);
    portal.show(elements.workspace, filtered.length > 0);
    portal.show(elements.more, false);

    if (!filtered.length) {
      renderEmpty();
      portal.refreshIcons();
      return;
    }

    const visibleJobs = filtered.slice(0, state.visible);

    const fragment = document.createDocumentFragment();

    visibleJobs.forEach((job) => {
      const card = portal.createJobCard(job, false, null, handleSave);

      fragment.append(card);
    });

    elements.list.append(fragment);

    portal.show(elements.more, filtered.length > state.visible);

    portal.refreshIcons();
  }

  function applyFilters() {
    state.search = elements.search.value;
    state.location = elements.location.value;
    state.experience = elements.experience.value;
    state.workMode = elements.workMode.value;
    state.sort = elements.sort.value;
    state.accessibility = elements.accessibility.checked;

    state.visible = PAGE_SIZE;

    renderJobs();
  }

  function resetFilters() {
    elements.search.value = "";
    elements.location.value = "";
    elements.experience.value = "";
    elements.workMode.value = "";
    elements.sort.value = "newest";
    elements.accessibility.checked = false;

    renderTabs();

    applyFilters();
  }

  // ==========================================
  // STATIC JOB FALLBACK v1.0.0
  // ==========================================

  const originalSnapshotText = elements.snapshot.textContent.trim();

  function getStaticCards() {
    return Array.from(elements.list.querySelectorAll("[data-static-job]"));
  }

  function hasStaticSnapshot() {
    return (
      getStaticCards().length > 0 || Boolean(elements.list.querySelector("[data-static-job-empty]"))
    );
  }

  function removeExpiredStaticJobs() {
    const now = Date.now();

    for (const card of getStaticCards()) {
      const expiresAt = card.dataset.expiresAt;

      if (!expiresAt) continue;

      const deadline = Date.parse(expiresAt);

      if (!Number.isFinite(deadline) || deadline <= now) {
        card.remove();
      }
    }

    return getStaticCards().length;
  }

  function setFiltersEnabled(enabled) {
    const controls = [
      ...elements.form.querySelectorAll("input, button, select"),

      elements.experience,
      elements.workMode,
      elements.sort,
      elements.accessibility,
      elements.reset,
      elements.emptyReset,
      elements.more,
    ];

    controls.forEach((control) => {
      control.disabled = !enabled;
    });

    const savedButton = elements.tabs.querySelector('[data-tab="saved"]');

    if (savedButton) {
      savedButton.disabled = !enabled;
    }
  }

  function preserveStaticJobs() {
    const count = removeExpiredStaticJobs();

    elements.count.textContent =
      `${count} job${count === 1 ? "" : "s"} ` + "available in the saved snapshot";

    elements.snapshot.textContent =
      `${originalSnapshotText} ` +
      "Live updates are unavailable. " +
      "Confirm current availability before applying.";

    portal.show(elements.snapshot, true);
    portal.show(elements.more, false);

    portal.show(elements.workspace, count > 0 || hasStaticSnapshot());

    portal.show(elements.error, true);

    setFiltersEnabled(false);

    return count;
  }

  // ==========================================
  // LIVE JOB LOADING WITH STATIC FALLBACK
  // ==========================================

  async function loadJobs() {
    if (state.loading) return;

    state.loading = true;
    state.ready = false;

    const staticAvailable = hasStaticSnapshot();

    removeExpiredStaticJobs();

    portal.show(elements.error, false);
    portal.show(elements.empty, false);
    portal.show(elements.more, false);

    setFiltersEnabled(false);

    if (staticAvailable && hasStaticSnapshot()) {
      // Keep the generated HTML visible.
      portal.show(elements.workspace, true);
      portal.show(elements.loading, false);

      elements.snapshot.textContent = `${originalSnapshotText} Checking live updates...`;

      portal.show(elements.snapshot, true);
    } else {
      portal.show(elements.loading, true);
      portal.show(elements.workspace, false);

      elements.count.textContent = "Loading opportunities...";
    }

    try {
      const jobs = await portal.loadJobs();

      if (!Array.isArray(jobs)) {
        throw new Error("Invalid live jobs response");
      }

      state.jobs = jobs.filter((job) => job.demo !== true && !portal.isExpired(job));

      state.ready = true;

      // Live data replaces the static snapshot.
      renderTabs();

      setFiltersEnabled(true);

      const updated = new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      }).format(new Date());

      elements.snapshot.textContent = `Live listings checked on ${updated} IST.`;

      portal.show(elements.snapshot, true);

      applyFilters();
    } catch (error) {
      console.error("Job portal error:", error);

      state.ready = false;

      if (hasStaticSnapshot()) {
        preserveStaticJobs();
      } else {
        elements.count.textContent = "Jobs unavailable";

        elements.snapshot.textContent = "Unable to retrieve current vacancies.";

        portal.show(elements.workspace, false);
        portal.show(elements.error, true);
      }

      setFiltersEnabled(false);
    } finally {
      state.loading = false;

      portal.show(elements.loading, false);

      portal.refreshIcons();
    }
  }

  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();

    applyFilters();
  });

  [elements.experience, elements.workMode, elements.sort, elements.accessibility].forEach(
    (node) => {
      node.addEventListener("change", applyFilters);
    },
  );

  elements.reset.addEventListener("click", resetFilters);

  elements.emptyReset.addEventListener("click", resetFilters);

  elements.retry.addEventListener("click", loadJobs);

  elements.more.addEventListener("click", () => {
    const previousCount = elements.list.children.length;

    state.visible += PAGE_SIZE;

    renderJobs();

    elements.list.children[previousCount]?.querySelector("a")?.focus();
  });

  window.addEventListener("storage", () => {
    if (!state.ready) return;

    renderTabs();
    renderJobs();
  });

  function refreshExpiredJobs() {
    if (!state.ready) {
      const previousCount = getStaticCards().length;

      const remainingCount = removeExpiredStaticJobs();

      if (remainingCount !== previousCount) {
        elements.count.textContent =
          `${remainingCount} job` +
          `${remainingCount === 1 ? "" : "s"} ` +
          "available in the saved snapshot";

        if (remainingCount === 0 && !hasStaticSnapshot()) {
          portal.show(elements.workspace, false);
        }
      }

      return;
    }

    if (state.loading) return;

    const activeJobs = state.jobs.filter((job) => !portal.isExpired(job));

    if (activeJobs.length !== state.jobs.length) {
      state.jobs = activeJobs;

      renderTabs();
      renderJobs();
    }
  }

  window.setInterval(refreshExpiredJobs, 1000);

  window.addEventListener("focus", refreshExpiredJobs);

  document.addEventListener("visibilitychange", refreshExpiredJobs);

  renderTabs();

  loadJobs();
});
