// DeafJobs Admin v5.0 - Shared layout (R1.2 header)
import { logout } from "./guard.js";

// ==========================================
// NAVIGATION CONFIGURATION
// ==========================================

const navigation = [
  { label: "Overview", icon: "layout-dashboard", href: "dashboard.html" },
  {
    label: "Jobs",
    icon: "briefcase-business",
    id: "jobs",
    children: [
      { label: "All Jobs", href: "jobs.html" },
      { label: "Government Jobs", href: "jobs.html?sector=government" },
      { label: "Private Jobs", href: "jobs.html?sector=private" },
      { label: "Internships", href: "jobs.html?type=internship" },
    ],
  },
  { label: "Candidates", icon: "users", href: "candidates.html" },
  { label: "Contact Inbox", icon: "mail", href: "contact-messages.html" },
  {
    label: "English Academy",
    icon: "graduation-cap",
    id: "english-academy",
    children: [
      {
        label: "Academy Overview",
        href: "academy.html",
      },
      {
        label: "Demo Requests",
        href: "academy-demos.html",
      },
      {
        label: "Admission Applications",
        href: "academy-admissions.html",
      },
      {
        label: "Approved Students",
        href: "academy-students.html",
      },
    ],
  },
  {
    label: "Content",
    icon: "newspaper",
    id: "content",
    children: [
      { label: "Articles", href: "articles.html" },
      { label: "Events", href: "events.html" },
      { label: "Media Library", href: "media.html" },
      { label: "SEO & Indexing", href: "seo.html" },
    ],
  },
  { label: "Analytics", icon: "chart-column", href: "analytics.html" },
  { label: "Security & Privacy", icon: "shield-check", href: "security.html" },
  {
    label: "Audit Logs",
    icon: "clipboard-list",
    href: ["localhost", "127.0.0.1"].includes(location.hostname) ? "audit-logs.html" : undefined,
  },
  { label: "Settings", icon: "settings", href: "settings.html" },
];

function getActivePage(pathname, search) {
  const page = (pathname.split("/").filter(Boolean).pop() || "").replace(/\.html$/, "");
  const params = new URLSearchParams(search);
  const parents = {
    candidate: "candidates.html",
    "article-editor": "articles.html",
    "event-editor": "events.html",

    // ENGLISH ACADEMY
    "academy-admission": "academy-admissions.html",
    "academy-student": "academy-students.html",
  };
  if (Object.hasOwn(parents, page)) return parents[page];
  if (page === "jobs" || page === "job-editor") {
    if (params.get("type") === "internship") return "jobs.html?type=internship";
    const sector = params.get("sector");
    if (sector === "government" || sector === "private") return `jobs.html?sector=${sector}`;
    return "jobs.html";
  }
  return `${page}.html`;
}

function renderNavigation(currentPage) {
  const base =
    "flex min-h-9 w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition";
  const activeClass = "bg-blue-600 text-white";
  const idleClass = "text-slate-300 hover:bg-slate-800 hover:text-white";
  return navigation
    .map((item) => {
      const content = `<i data-lucide="${item.icon}" class="h-4 w-4 shrink-0" aria-hidden="true"></i>
      <span class="min-w-0 flex-1 text-left">${item.label}</span>`;
      if (item.children) {
        const active = item.children.some((child) => child.href === currentPage);
        return `<div>
        <button type="button" data-nav-toggle="${item.id}" aria-controls="nav-${item.id}"
          aria-expanded="${active}" class="${base} ${active ? "text-white" : idleClass}">
          ${content}<span data-nav-chevron class="shrink-0 ${active ? "rotate-180" : ""} transition-transform"><i data-lucide="chevron-down" class="h-4 w-4" aria-hidden="true"></i></span>
        </button>
        <div id="nav-${item.id}" class="ml-5 space-y-0.5 border-l border-slate-700 pl-2 ${active ? "" : "hidden"}">
          ${item.children
            .map((child) => {
              const selected = child.href === currentPage;
              return `<a href="${child.href}" ${selected ? 'aria-current="page"' : ""}
              class="flex min-h-8 items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${selected ? activeClass : idleClass}">
              <i data-lucide="circle" class="h-2.5 w-2.5 shrink-0" aria-hidden="true"></i>${child.label}</a>`;
            })
            .join("")}
        </div>
      </div>`;
      }
      if (!item.href)
        return `<div aria-disabled="true" class="${base} text-slate-400">${content}<span class="text-[9px] text-slate-400">SOON</span></div>`;
      const active = item.href === currentPage;
      return `<a href="${item.href}" ${active ? 'aria-current="page"' : ""} class="${base} ${active ? activeClass : idleClass}">${content}</a>`;
    })
    .join("");
}

// ==========================================
// ICONS
// ==========================================

export function renderIcons() {
  window.lucide?.createIcons();
}

window.addEventListener("load", renderIcons);

// ==========================================
// SHARED LAYOUT
// ==========================================

export function initializeLayout(user, admin) {
  const sidebar = document.getElementById("sidebar");

  const topbar = document.getElementById("topbar");

  const overlay = document.getElementById("sidebarOverlay");

  if (!sidebar || !topbar || !overlay) {
    return;
  }

  const currentPage = getActivePage(location.pathname, location.search);
  sidebar.classList.add("bg-slate-950");

  // ========================================
  // SIDEBAR
  // ========================================

  sidebar.innerHTML = `

    <div class="flex h-full min-h-0 flex-col">

      <!-- BRAND -->

      <div class="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 px-4">

        <img src="../img/logo.png"
             alt=""
             class="h-9 w-9 rounded-lg bg-white p-1 object-contain">

        <div class="min-w-0">

          <p class="text-lg font-extrabold leading-tight text-white">

            DeafJobs<span class="text-blue-400">.in</span>

          </p>

          <p class="mt-0.5 text-[11px] text-slate-400">

            Admin workspace

          </p>

        </div>

        <button id="closeSidebar"
                type="button"
                aria-label="Close navigation"
                class="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-800 lg:hidden">

          <i data-lucide="x"
             class="h-5 w-5"></i>

        </button>

      </div>

      <!-- NAVIGATION -->

      <nav style="scrollbar-width:thin;scrollbar-color:#475569 transparent" aria-label="Admin navigation" class="min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
        ${renderNavigation(currentPage)}
      </nav>

      <div class="shrink-0 px-3 pb-3">
        <div class="rounded-xl border border-slate-700 bg-slate-900 p-3">
          <p class="text-xs font-bold text-white">System Status</p>
          <div class="mt-2 flex items-center gap-2 text-xs text-slate-300">
            <i data-lucide="circle-help" class="h-4 w-4 shrink-0" aria-hidden="true"></i>
            <span>Not checked</span>
          </div>
          <p class="mt-2 text-[10px] leading-relaxed text-slate-400">Firebase &middot; Workers &middot; Zoho &middot; Turnstile</p>
        </div>
      </div>

      <!-- LOGOUT -->

      <div class="shrink-0 border-t border-slate-800 p-2.5">

        <button id="logoutButton"
                type="button"
                class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-50">

          <i data-lucide="log-out"
             class="h-4 w-4"></i>

          Sign out

        </button>

        <p class="px-3 pb-1 pt-2 text-[10px] text-slate-500">

          DeafJobs Admin v5.0

        </p>

      </div>

    </div>

  `;

  // Expandable navigation with optional local GSAP.
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  sidebar.querySelectorAll("[data-nav-toggle]").forEach((button) => {
    const panel = document.getElementById(button.getAttribute("aria-controls"));
    const chevron = button.querySelector("[data-nav-chevron]");
    if (!panel) return;
    panel.inert = button.getAttribute("aria-expanded") !== "true";
    button.addEventListener("click", () => {
      const expanded = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(expanded));
      chevron?.classList.toggle("rotate-180", expanded);
      panel.inert = !expanded;
      const gsap = window.gsap;
      gsap?.killTweensOf(panel);
      if (!gsap || motion.matches) {
        panel.style.removeProperty("height");
        panel.style.removeProperty("overflow");
        panel.style.removeProperty("opacity");
        panel.classList.toggle("hidden", !expanded);
        return;
      }
      const wasHidden = panel.classList.contains("hidden");
      panel.classList.remove("hidden");
      if (wasHidden) gsap.set(panel, { height: 0, opacity: 0 });
      gsap.to(panel, {
        height: expanded ? "auto" : 0,
        opacity: expanded ? 1 : 0,
        overflow: "hidden",
        duration: 0.28,
        ease: "power2.inOut",
        onComplete() {
          panel.classList.toggle("hidden", !expanded);
          gsap.set(panel, { clearProps: "height,overflow,opacity" });
        },
      });
    });
  });

  // ========================================
  // TOPBAR
  // ========================================

  const pageKey = (location.pathname.split("/").filter(Boolean).pop() || "").replace(/\.html$/, "");
  const pageTitles = {
    dashboard: ["Workspace", "Overview"],
    analytics: ["Workspace", "Analytics"],
    security: ["Workspace", "Security & Privacy"],
    settings: ["Workspace", "Settings"],
    "audit-logs": ["Workspace", "Audit Logs"],
    jobs: ["Jobs", "All Jobs"],
    "job-editor": ["Jobs", "Job Editor"],
    candidates: ["Management", "Candidates"],
    candidate: ["Candidates", "Candidate Profile"],
    "contact-messages": ["Management", "Contact Inbox"],
    articles: ["Content", "Articles"],
    "article-editor": ["Articles", "Article Editor"],
    events: ["Content", "Events"],
    "event-editor": ["Events", "Event Editor"],
    media: ["Content", "Media Library"],
    seo: ["Content", "SEO & Indexing"],
    // ENGLISH ACADEMY

    academy: ["English Academy", "Overview"],

    "academy-demos": ["English Academy", "Demo Requests"],

    "academy-admissions": ["English Academy", "Admission Applications"],

    "academy-admission": ["English Academy", "Application Details"],

    "academy-students": ["English Academy", "Approved Students"],

    "academy-student": ["English Academy", "Student Details"],
  };
  const [section, defaultTitle] = Object.hasOwn(pageTitles, pageKey)
    ? pageTitles[pageKey]
    : ["Workspace", "Admin Workspace"];
  const title =
    pageKey === "jobs"
      ? {
          "jobs.html?sector=government": "Government Jobs",
          "jobs.html?sector=private": "Private Jobs",
          "jobs.html?type=internship": "Internships",
        }[currentPage] || defaultTitle
      : defaultTitle;

  topbar.innerHTML = `
    <div class="flex h-16 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5">
      <div class="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <button id="openSidebar" type="button" aria-label="Open navigation"
                aria-expanded="false" aria-controls="sidebar"
                class="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden">
          <i data-lucide="menu" class="h-5 w-5" aria-hidden="true"></i>
        </button>
        <div class="min-w-0">
          <p class="hidden truncate text-[11px] font-medium text-slate-500 sm:block">
            <span id="layoutSection"></span> / <span id="layoutBreadcrumb"></span>
          </p>
          <p id="layoutPageTitle" class="truncate text-sm font-bold text-slate-900 sm:text-base"></p>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2 sm:gap-3">
        <a href="/" target="_blank" rel="noopener noreferrer" aria-label="View public website (opens in a new tab)"
           class="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50">
          <i data-lucide="external-link" class="h-4 w-4" aria-hidden="true"></i>
          <span class="hidden sm:inline">View website</span>
        </a>
        <div class="hidden h-8 w-px bg-slate-200 sm:block" aria-hidden="true"></div>
        <div class="flex items-center gap-2.5">
          <div id="adminInitials" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700" aria-hidden="true">A</div>
          <div class="hidden max-w-40 md:block">
            <p id="layoutAdminName" class="truncate text-xs font-bold text-slate-900">Administrator</p>
            <p class="mt-0.5 text-[11px] text-slate-500">Super administrator</p>
          </div>
        </div>
      </div>
    </div>
  `;
  document.getElementById("layoutSection").textContent = section;
  document.getElementById("layoutBreadcrumb").textContent = title;
  document.getElementById("layoutPageTitle").textContent = title;

  // ========================================
  // ADMIN INFORMATION
  // ========================================

  const name =
    typeof admin.name === "string" && admin.name.trim() ? admin.name.trim() : "Administrator";

  document.getElementById("layoutAdminName").textContent = name;
  document.getElementById("adminInitials").title = name;

  document.getElementById("adminInitials").textContent = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();

  // ========================================
  // RESPONSIVE SIDEBAR
  // ========================================

  const openButton = document.getElementById("openSidebar");

  const closeButton = document.getElementById("closeSidebar");

  const desktopMedia = window.matchMedia("(min-width: 1024px)");

  let sidebarOpen = false;

  function setSidebar(open, restoreFocus = false) {
    sidebarOpen = open && !desktopMedia.matches;

    sidebar.classList.toggle("-translate-x-full", !sidebarOpen);

    overlay.classList.toggle("hidden", !sidebarOpen);

    openButton.setAttribute("aria-expanded", String(sidebarOpen));

    sidebar.inert = !desktopMedia.matches && !sidebarOpen;

    if (sidebarOpen) {
      closeButton.focus();
    } else if (restoreFocus && !desktopMedia.matches) {
      openButton.focus();
    }
  }

  openButton.addEventListener("click", () => {
    setSidebar(true);
  });

  closeButton.addEventListener("click", () => {
    setSidebar(false, true);
  });

  overlay.addEventListener("click", () => {
    setSidebar(false, true);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebarOpen) {
      setSidebar(false, true);
    }
  });

  desktopMedia.addEventListener("change", () => {
    setSidebar(false);
  });

  setSidebar(false);

  // ========================================
  // LOGOUT
  // ========================================

  const logoutButton = document.getElementById("logoutButton");

  logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;

    logoutButton.textContent = "Signing out...";

    try {
      await logout();
    } catch (error) {
      console.error(error);

      logoutButton.disabled = false;

      logoutButton.innerHTML = `
        <i data-lucide="log-out"
           class="h-4 w-4"></i>
        Sign out
      `;

      renderIcons();

      alert("Unable to sign out. Please try again.");
    }
  });

  renderIcons();
}
