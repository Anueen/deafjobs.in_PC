import { logout } from "./guard.js";

// ==========================================
// NAVIGATION CONFIGURATION
// ==========================================

const navigation = [
  {
    label: "WORKSPACE",

    items: [
      ["Overview", "layout-dashboard", "dashboard.html"],
      ["All Jobs", "briefcase-business", "jobs.html"],
      ["Government Jobs", "landmark", "jobs.html?sector=government"],
      ["Private Jobs", "building-2", "jobs.html?sector=private"],
      ["Internships", "graduation-cap", "jobs.html?type=internship"],
    ],
  },

  {
    label: "CONTENT",

    items: [
      ["Articles", "newspaper", "articles.html"],
      ["Events", "calendar-days", "events.html"],
      ["Media Library", "image", "media.html"],
      ["SEO & Indexing", "search", "seo.html"],
    ],
  },

  {
    label: "MANAGEMENT",

    items: [
      ["Candidates", "users", "candidates.html"],

      ["Deleted Documents", "trash-2", null],

      ["Security & Privacy", "shield-check", null],

      ["Contact Inbox", "mail", "contact-messages.html"],

      ["Settings", "settings", null],
    ],
  },
];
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

  const pageName = location.pathname.split("/").filter(Boolean).pop() || "";

  const currentPage =
    (pageName.endsWith(".html") ? pageName : `${pageName}.html`) + location.search;

    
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

      <nav aria-label="Admin navigation"
           class="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">

        ${navigation
          .map(
            (group) => `

          <section class="mb-3 last:mb-0">

            <p class="mb-1.5 px-3 text-[10px] font-bold tracking-wider text-slate-400">

              ${group.label}

            </p>

            <div class="space-y-0.5">

              ${group.items
                .map(([name, icon, href]) => {
                  const active =
                    href === currentPage ||
                    (href === "candidates.html" && location.pathname.endsWith("/candidate.html"));
                  const content = `

                  <i data-lucide="${icon}"
                     class="h-4 w-4 shrink-0"></i>

                  <span class="min-w-0 flex-1 truncate">
                    ${name}
                  </span>

                `;

                  const baseClass =
                    "flex min-h-9 items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition";

                  if (!href) {
                    return `

                    <div aria-disabled="true"
                         class="${baseClass} cursor-default text-slate-400">

                      ${content}

                      <span class="text-[9px] text-slate-500">
                        SOON
                      </span>

                    </div>

                  `;
                  }

                  const stateClass = active
                    ? "bg-blue-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white";

                  return `

                  <a href="${href}"
                     class="${baseClass} ${stateClass}"
                     ${active ? 'aria-current="page"' : ""}>

                    ${content}

                  </a>

                `;
                })
                .join("")}

            </div>

          </section>

        `,
          )
          .join("")}

      </nav>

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

          DeafJobs Admin v2.1

        </p>

      </div>

    </div>

  `;

  // ========================================
  // TOPBAR
  // ========================================

  topbar.innerHTML = `

    <div class="flex h-16 items-center justify-between gap-3 px-4 lg:px-5">

      <div class="flex min-w-0 items-center gap-3">

        <button id="openSidebar"
                type="button"
                aria-label="Open navigation"
                aria-expanded="false"
                aria-controls="sidebar"
                class="rounded-lg border border-slate-200 p-2 lg:hidden">

          <i data-lucide="menu"
             class="h-5 w-5"></i>

        </button>

        <div class="min-w-0">

          <p class="truncate text-sm font-bold text-slate-900">

            Admin Workspace

          </p>

          <p class="hidden text-[11px] text-slate-500 sm:block">

            DeafJobs Management System

          </p>

        </div>

      </div>

      <div class="flex shrink-0 items-center gap-3">

        <a href="../index.html"
           target="_blank"
           rel="noopener noreferrer"
           aria-label="View public website"
           class="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-xs font-semibold transition hover:bg-slate-50">

          <i data-lucide="external-link"
             class="h-4 w-4"></i>

          <span class="hidden sm:inline">

            View website

          </span>

        </a>

        <div class="h-8 w-px bg-slate-200"></div>

        <div class="flex items-center gap-2.5">

          <div id="adminInitials"
               class="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">

            A

          </div>

          <div class="hidden max-w-40 md:block">

            <p id="layoutAdminName"
               class="truncate text-xs font-bold">

              Administrator

            </p>

            <p class="mt-0.5 text-[11px] text-slate-500">

              Super administrator

            </p>

          </div>

        </div>

      </div>

    </div>

  `;

  // ========================================
  // ADMIN INFORMATION
  // ========================================

  const name =
    typeof admin.name === "string" && admin.name.trim() ? admin.name.trim() : "Administrator";

  document.getElementById("layoutAdminName").textContent = name;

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
