"use strict";

// ======================================================
// DEAFJOBS.IN — JOB LISTING SEO + AEO + GEO GENERATOR
// VERSION: 3.0.0
//
// Generates:
//   /jobs
//   /jobs/government
//   /jobs/private
//   /jobs/work-from-home
//   /jobs/internships
//   /jobs/apprenticeships
//   /jobs/part-time
//
// No additional packages
// No additional Firestore requests
// No additional Worker requests
// ======================================================

const fs = require("node:fs/promises");
const path = require("node:path");

const { loadJobs, renderJobCard } = require("./generate-home-jobs.cjs");

// ======================================================
// CONFIGURATION
// ======================================================

const CONFIG = Object.freeze({
  VERSION: "3.0.0",

  SITE_URL: "https://deafjobs.in",

  TEMPLATE: path.resolve(__dirname, "../public/jobs") + ".html",

  OUTPUT_DIR: path.resolve(__dirname, "../public/jobs"),

  PAGE_SIZE: 12,

  TIMEZONE: "Asia/Kolkata",

  ORGANIZATION_ID: "https://deafjobs.in/#organization",

  WEBSITE_ID: "https://deafjobs.in/#website",

  WHATSAPP_URL: "https://whatsapp.com/channel/0029VbE0CBEHltY44AABue3K",
});

const MARKER = "<!-- DEAFJOBS GENERATED CATEGORY PAGE -->";

const REQUIRED_MARKERS = Object.freeze([
  "JOBS SCHEMA",
  "JOB INTRO",
  "JOB BREADCRUMB",
  "JOB SEO CONTENT",
  "JOB FAQ",
  "JOB COUNT",
  "JOB SNAPSHOT",
  "STATIC JOBS",
]);

// ======================================================
// COMMON FAQ CONTENT
// ======================================================

const COMMON_FAQS = Object.freeze([
  {
    question: "Is DeafJobs.in free to use?",
    answer:
      "Yes. Browsing job opportunities and registering on DeafJobs.in is free. Employers or recruitment authorities may have their own official application requirements. Always check the original recruitment notice before paying any application fee.",
  },
  {
    question: "Do I need to register to browse jobs?",
    answer:
      "No. You can browse job listings and read job details without registering or creating an account. Registration on DeafJobs.in is optional.",
  },
  {
    question: "Does DeafJobs.in guarantee employment?",
    answer:
      "No. DeafJobs.in helps candidates discover employment opportunities. Selection, eligibility, interviews and appointment decisions are determined by the recruiting employer or authority.",
  },
  {
    question: "How can I receive new job updates?",
    answer:
      "Visit the Jobs page regularly or follow the official DeafJobs.in WhatsApp Channel for vacancy updates. Always review the application deadline and official source before applying.",
  },
]);

// ======================================================
// MAIN JOBS PAGE CONFIGURATION
// ======================================================

const ALL_JOBS = Object.freeze({
  slug: "",
  filter: "all",
  name: "All Jobs",

  title: "Jobs for Deaf & Hard-of-Hearing in India",

  heading: "Jobs for Deaf and Hard-of-Hearing Candidates in India",

  description:
    "Browse government, private, remote and internship jobs for Deaf and Hard-of-Hearing candidates in India. Free to use. No login needed.",

  introduction:
    "DeafJobs.in is a free employment information portal for Deaf and Hard-of-Hearing candidates in India. Browse government, private, remote, internship, apprenticeship and part-time job opportunities. Review qualifications, disability eligibility and official application requirements before applying. Registration is optional and no login is required to browse jobs.",

  contentHeading: "Finding Jobs for Deaf and Hard-of-Hearing Candidates",

  overview:
    "DeafJobs.in brings together employment information to help candidates discover opportunities that match their qualifications, skills, location and disability eligibility. Candidates can explore different employment categories and review individual vacancy details before visiting the official application source.",

  guidanceHeading: "How to find suitable employment",

  guidance: [
    "Choose a job category that matches your career interests.",
    "Use search and location filters to narrow available vacancies.",
    "Review the education, experience and disability eligibility requirements.",
    "Check the official recruitment source and application deadline.",
    "Ask the employer about accessible communication and workplace support when needed.",
  ],

  additionalHeading: "Understanding job accessibility information",

  additionalContent:
    "Accessibility requirements vary between employers and vacancies. The confirmed accessibility support filter identifies listings marked as having confirmed support in our job records. It does not guarantee that every workplace adjustment is available. Candidates should confirm their individual communication and accommodation needs with the recruiting employer.",

  faqs: [
    {
      question: "How can Deaf and Hard-of-Hearing candidates find jobs in India?",
      answer:
        "Candidates can browse DeafJobs.in by employment category, search for relevant job titles and review vacancy eligibility. Before applying, check the qualifications, location, communication requirements and official recruitment instructions.",
    },
    {
      question: "What types of jobs are available on DeafJobs.in?",
      answer:
        "The portal supports government jobs, private sector jobs, work-from-home opportunities, internships, apprenticeships and part-time jobs. The number of available vacancies depends on current published listings.",
    },
    {
      question: "What does confirmed accessibility support mean?",
      answer:
        "It identifies listings marked as having confirmed accessibility support in our job records. The exact support may differ between employers. Candidates should review the vacancy information and confirm any required accommodations directly with the employer.",
    },
    {
      question: "What documents may be required when applying?",
      answer:
        "Requirements depend on the vacancy. Employers may request educational certificates, identification, experience records or disability documentation. Government recruitment notices may specify particular disability certificate requirements. Always follow the official notification.",
    },
    {
      question: "How can employers share vacancies with DeafJobs.in?",
      answer:
        "Employers can use the Contact page to share vacancy information, eligibility requirements, application instructions and available accessibility support for Deaf and Hard-of-Hearing candidates.",
    },
  ],
});

// ======================================================
// SIX CATEGORY CONFIGURATIONS
// ======================================================

const CATEGORIES = Object.freeze([
  // ====================================================
  // GOVERNMENT JOBS
  // ====================================================

  {
    slug: "government",
    filter: "government",
    name: "Government Jobs",

    title: "Government Jobs for Deaf & HH Candidates in India",

    heading: "Government Jobs for Deaf and Hard-of-Hearing Candidates",

    description:
      "Explore government recruitment and PwBD vacancies for Deaf and Hard-of-Hearing candidates in India. Check eligibility, qualifications and deadlines.",

    introduction:
      "Explore government employment opportunities for Deaf and Hard-of-Hearing candidates in India. Browse published recruitment notices from government departments, public institutions and public sector employers. Check disability eligibility, qualifications, age requirements and application deadlines before applying through the official recruitment source.",

    contentHeading: "Government Employment Opportunities for Deaf Candidates",

    overview:
      "Government recruitment can offer opportunities across administration, banking, education, technical services and other public sector roles. Eligibility differs between recruitment notifications, posts and disability categories. Some notices use terms such as Deaf, Hard of Hearing, Hearing Impairment, PwD or PwBD.",

    guidanceHeading: "What to check before applying for government jobs",

    guidance: [
      "Read the official recruitment notification carefully.",
      "Check whether the post identifies Deaf or Hard-of-Hearing candidates as eligible.",
      "Review the educational qualification and age requirements.",
      "Check disability certificate and document requirements.",
      "Confirm the application deadline, official fee and recruitment process.",
    ],

    additionalHeading: "Understanding PwBD eligibility",

    additionalContent:
      "Disability eligibility and reservation requirements depend on the applicable recruitment rules and official vacancy notification. A vacancy mentioning PwBD does not automatically mean that every disability category is eligible. Always check the specific post and permitted disability category before applying.",

    faqs: [
      {
        question: "Can Deaf candidates apply for government jobs in India?",
        answer:
          "Yes, Deaf candidates can apply for government vacancies where they satisfy the eligibility requirements. The official notification determines educational qualifications, age limits, applicable disability categories and other recruitment conditions.",
      },
      {
        question: "Are Deaf and Hard-of-Hearing eligibility requirements the same?",
        answer:
          "Not necessarily. Recruitment notices may identify Deaf and Hard-of-Hearing candidates separately or together. Candidates should check the disability classification specified for the individual post.",
      },
      {
        question: "What documents are required for PwBD government vacancies?",
        answer:
          "The required documents depend on the recruitment notification. They may include educational certificates, identification and a valid disability certificate in the prescribed format. Refer to the official notice for exact requirements.",
      },
      {
        question: "Does every government vacancy have disability reservation?",
        answer:
          "No. Reservation and identified suitability vary between posts and recruitment notices. Review the vacancy table and official eligibility conditions to understand whether a particular opportunity is applicable.",
      },
    ],
  },

  // ====================================================
  // PRIVATE JOBS
  // ====================================================

  {
    slug: "private",
    filter: "private",
    name: "Private Jobs",

    title: "Private Jobs for Deaf & HH Candidates in India",

    heading: "Private Jobs for Deaf and Hard-of-Hearing Candidates",

    description:
      "Discover private sector jobs for Deaf and Hard-of-Hearing candidates in India. Explore skills-based employment and workplace accessibility information.",

    introduction:
      "Discover private sector employment opportunities for Deaf and Hard-of-Hearing candidates across India. Explore published vacancies based on your education, skills, experience and career interests. Review job responsibilities, workplace communication requirements and available accessibility support before applying.",

    contentHeading: "Private Sector Employment for Deaf Candidates",

    overview:
      "Private sector employment may include technology, administration, design, manufacturing, retail and other industries. The suitability of an opportunity depends on the actual role, employer requirements, candidate qualifications and available workplace accommodations.",

    guidanceHeading: "How to prepare for private sector employment",

    guidance: [
      "Prepare a clear resume with your qualifications and skills.",
      "Review the responsibilities and experience requirements.",
      "Check the workplace location and working hours.",
      "Ask about written communication and accessible interviews if needed.",
      "Confirm salary, employment terms and the official application process.",
    ],

    additionalHeading: "Accessible workplace communication",

    additionalContent:
      "Workplace accessibility can include written instructions, text-based communication, captioned meetings or other accommodations. Support varies by employer and role. Candidates should discuss their requirements before accepting an employment offer.",

    faqs: [
      {
        question: "Which private jobs can Deaf candidates apply for?",
        answer:
          "Deaf candidates can explore roles that match their qualifications, skills and workplace requirements. Suitable opportunities may exist in many industries. Individual eligibility and accessibility should be confirmed for each vacancy.",
      },
      {
        question: "Can freshers apply for private jobs?",
        answer:
          "Yes, where the employer accepts candidates without previous work experience. Check the qualification and experience requirements in the vacancy details before applying.",
      },
      {
        question: "Can I request a written interview?",
        answer:
          "Candidates can ask employers whether written interviews, text-based assessments or other accessible interview arrangements are available. The employer should confirm the arrangements for the specific recruitment process.",
      },
      {
        question: "How can I avoid fake private job offers?",
        answer:
          "Check the employer identity, official contact details and vacancy source. Be cautious of recruiters requesting advance payments, sensitive banking information or fees in exchange for guaranteed employment.",
      },
    ],
  },

  // ====================================================
  // WORK FROM HOME
  // ====================================================

  {
    slug: "work-from-home",
    filter: "remote",
    name: "Work From Home Jobs",

    title: "Work From Home Jobs for Deaf Candidates in India",

    heading: "Work From Home Jobs for Deaf and Hard-of-Hearing Candidates",

    description:
      "Explore remote and work-from-home jobs for Deaf and Hard-of-Hearing candidates in India. Check skills, equipment and communication requirements.",

    introduction:
      "Explore remote and work-from-home employment opportunities for Deaf and Hard-of-Hearing candidates in India. Discover published vacancies that are identified as remote work. Review required skills, internet and equipment needs, working hours, communication methods and employer location restrictions before applying.",

    contentHeading: "Remote Employment Opportunities for Deaf Candidates",

    overview:
      "Remote employment allows employees to work away from a conventional workplace when the employer permits it. Depending on qualifications and employer requirements, remote roles may include software development, graphic design, data processing, content work and administrative support.",

    guidanceHeading: "What to check before accepting remote work",

    guidance: [
      "Confirm that the vacancy is fully remote.",
      "Review equipment and internet requirements.",
      "Check working hours and location restrictions.",
      "Ask about text-based communication and meeting accessibility.",
      "Verify the employer and written employment terms.",
    ],

    additionalHeading: "Remote work and accessible communication",

    additionalContent:
      "Remote work is not automatically accessible. Some roles require voice calls, audio-based meetings or specific communication methods. Review the actual responsibilities and ask whether suitable text-based or captioned alternatives are available.",

    faqs: [
      {
        question: "Can Deaf candidates work from home?",
        answer:
          "Yes. Deaf and Hard-of-Hearing candidates can apply for remote roles that match their skills and employment requirements. Confirm communication methods, accessibility arrangements and equipment requirements with the employer.",
      },
      {
        question: "What is the difference between remote and hybrid work?",
        answer:
          "Remote jobs generally allow work away from the employer's workplace. Hybrid jobs combine remote work with attendance at a physical workplace. The exact arrangements depend on the employer.",
      },
      {
        question: "Do remote jobs require voice calls?",
        answer:
          "Requirements vary by role. Some remote jobs rely on written communication, while others require voice or video meetings. Confirm whether accessible alternatives are available before accepting an offer.",
      },
      {
        question: "Are work-from-home job offers always genuine?",
        answer:
          "No. Verify the employer, original vacancy and employment conditions. Be cautious of advance payments, equipment purchase demands and promises of guaranteed earnings or employment.",
      },
    ],
  },

  // ====================================================
  // INTERNSHIPS
  // ====================================================

  {
    slug: "internships",
    filter: "internship",
    name: "Internships",

    title: "Internships for Deaf & HH Candidates in India",

    heading: "Internships for Deaf and Hard-of-Hearing Candidates",

    description:
      "Find internship opportunities for Deaf and Hard-of-Hearing students, graduates and freshers. Explore practical experience and career development.",

    introduction:
      "Explore internships for Deaf and Hard-of-Hearing students, graduates and early-career candidates in India. Find published opportunities to develop professional skills and practical workplace experience. Check educational eligibility, internship duration, stipend, work location and accessibility arrangements before applying.",

    contentHeading: "Internships and Early Career Opportunities",

    overview:
      "Internships can help candidates gain practical experience, develop professional skills and understand workplace expectations. Available opportunities may differ according to the employer, field of study, educational qualifications and required skills.",

    guidanceHeading: "How to prepare for an internship",

    guidance: [
      "Prepare a resume highlighting education and projects.",
      "Review the required technical or professional skills.",
      "Check whether current students or graduates are eligible.",
      "Confirm internship duration, stipend and work location.",
      "Ask about mentoring and accessible communication support.",
    ],

    additionalHeading: "Building experience through internships",

    additionalContent:
      "Internships may help candidates develop a portfolio, workplace confidence and practical knowledge. An internship does not automatically lead to permanent employment. Review the learning objectives and written terms before joining.",

    faqs: [
      {
        question: "Can Deaf students apply for internships?",
        answer:
          "Yes, where students meet the internship eligibility requirements. Review the employer's educational criteria, required skills, working arrangements and application instructions.",
      },
      {
        question: "Can fresh graduates apply for internships?",
        answer:
          "Many internships accept recent graduates, while others are intended for current students. Check the specific internship eligibility conditions before applying.",
      },
      {
        question: "Are all internships paid?",
        answer:
          "No. Internship compensation depends on the employer and programme. Check whether a stipend is offered and review any associated expenses or requirements.",
      },
      {
        question: "Does an internship guarantee a permanent job?",
        answer:
          "No. Future employment depends on the employer's recruitment process, available positions and candidate eligibility. An internship primarily provides practical experience and professional learning.",
      },
    ],
  },

  // ====================================================
  // APPRENTICESHIPS
  // ====================================================

  {
    slug: "apprenticeships",
    filter: "apprenticeship",
    name: "Apprenticeships",

    title: "Apprenticeships for Deaf Candidates in India",

    heading: "Apprenticeships for Deaf and Hard-of-Hearing Candidates",

    description:
      "Explore apprenticeships and workplace training opportunities for Deaf and Hard-of-Hearing candidates. Check qualifications, duration and eligibility.",

    introduction:
      "Discover apprenticeship opportunities for Deaf and Hard-of-Hearing candidates in India. Explore published workplace training programmes that combine practical experience with professional skill development. Review educational qualifications, training duration, stipend arrangements and official eligibility requirements before applying.",

    contentHeading: "Apprenticeship and Workplace Training Opportunities",

    overview:
      "Apprenticeships provide structured opportunities to develop practical skills through workplace training. Programme requirements may vary according to the employer, training discipline, educational background and official apprenticeship notification.",

    guidanceHeading: "What to check before applying for an apprenticeship",

    guidance: [
      "Review the required educational qualification.",
      "Check the training discipline and programme duration.",
      "Confirm age and other eligibility requirements.",
      "Review stipend and training arrangements.",
      "Check whether accessible training and communication support are available.",
    ],

    additionalHeading: "Apprenticeship versus permanent employment",

    additionalContent:
      "An apprenticeship is primarily a training arrangement. Completing a programme does not automatically guarantee a permanent appointment. Candidates should review the official apprenticeship terms and any separately stated recruitment opportunities.",

    faqs: [
      {
        question: "Can Deaf candidates apply for apprenticeships?",
        answer:
          "Yes, where the apprenticeship notification permits their eligibility and they satisfy the programme requirements. Check the official educational, age and disability eligibility conditions.",
      },
      {
        question: "Do apprentices receive a stipend?",
        answer:
          "Stipend arrangements depend on the programme and applicable requirements. Review the official apprenticeship notification to confirm the amount and payment conditions.",
      },
      {
        question: "Can ITI, diploma or degree holders apply?",
        answer:
          "Some apprenticeship programmes accept ITI, diploma or degree qualifications. The required educational discipline and qualification level depend on the individual programme.",
      },
      {
        question: "Is an apprenticeship a permanent government job?",
        answer:
          "No. Apprenticeships are training programmes and should not be treated as guaranteed permanent government employment. Check the official notification for appointment and training conditions.",
      },
    ],
  },

  // ====================================================
  // PART-TIME JOBS
  // ====================================================

  {
    slug: "part-time",
    filter: "part-time",
    name: "Part-Time Jobs",

    title: "Part-Time Jobs for Deaf & HH Candidates in India",

    heading: "Part-Time Jobs for Deaf and Hard-of-Hearing Candidates",

    description:
      "Explore part-time jobs and flexible employment opportunities for Deaf and Hard-of-Hearing candidates in India. Check hours, salary and eligibility.",

    introduction:
      "Explore part-time employment opportunities for Deaf and Hard-of-Hearing candidates in India. Find published vacancies that may suit different schedules, qualifications and career interests. Review working hours, compensation, responsibilities, communication requirements and employment terms before applying.",

    contentHeading: "Part-Time and Flexible Employment Opportunities",

    overview:
      "Part-time work may allow candidates to combine employment with education, training or other responsibilities. Opportunities vary across industries, locations and employers. A part-time position may be remote, hybrid or on-site depending on the vacancy.",

    guidanceHeading: "How to evaluate a part-time job",

    guidance: [
      "Confirm the required daily or weekly working hours.",
      "Review compensation and payment arrangements.",
      "Check the workplace location and work mode.",
      "Understand the responsibilities and communication requirements.",
      "Verify the employer and written employment conditions.",
    ],

    additionalHeading: "Choosing suitable flexible work",

    additionalContent:
      "Flexible employment arrangements differ between employers. A part-time job does not necessarily allow candidates to choose their own working hours. Confirm schedules, attendance requirements and accessibility arrangements before accepting an offer.",

    faqs: [
      {
        question: "Can Deaf candidates apply for part-time jobs?",
        answer:
          "Yes, where candidates satisfy the employer's eligibility and job requirements. Review the working hours, responsibilities and available communication support.",
      },
      {
        question: "Are part-time jobs the same as work-from-home jobs?",
        answer:
          "No. Part-time describes the working hours, while work from home describes the work location. A part-time vacancy may be remote, on-site or hybrid.",
      },
      {
        question: "Can students apply for part-time employment?",
        answer:
          "Students may apply where employer eligibility and working hours permit. Candidates should confirm that the employment schedule is compatible with their educational commitments.",
      },
      {
        question: "How much can I earn from part-time work?",
        answer:
          "Compensation depends on the employer, responsibilities, working hours and employment terms. Review the salary information or ask the employer for confirmation before accepting an offer.",
      },
    ],
  },
]);

// ======================================================
// HTML UTILITIES
// ======================================================

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJson(value) {
  return JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function normalize(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function pageUrl(category) {
  return category.slug ? `${CONFIG.SITE_URL}/jobs/${category.slug}` : `${CONFIG.SITE_URL}/jobs`;
}

function fullTitle(category) {
  return `${category.title} | DeafJobs.in`;
}

// ======================================================
// SAFE TEMPLATE REPLACEMENT
// ======================================================

function replaceRequired(html, pattern, replacement, label) {
  const flags = pattern.flags.replace(/g/g, "") + "g";

  const matches = html.match(new RegExp(pattern.source, flags));

  if (!matches || matches.length !== 1) {
    throw new Error(`Template must contain exactly one ${label}`);
  }

  return html.replace(pattern, replacement);
}

function replaceMarker(html, name, content) {
  const start = `<!-- ${name} START -->`;
  const end = `<!-- ${name} END -->`;

  if (html.split(start).length !== 2 || html.split(end).length !== 2) {
    throw new Error(`Missing or duplicate marker: ${name}`);
  }

  const from = html.indexOf(start);
  const to = html.indexOf(end);

  if (to <= from) {
    throw new Error(`Invalid marker order: ${name}`);
  }

  return html.slice(0, from) + `${start}\n${content}\n${end}` + html.slice(to + end.length);
}

function validateMarkers(html) {
  const ranges = [];

  for (const name of REQUIRED_MARKERS) {
    const start = `<!-- ${name} START -->`;
    const end = `<!-- ${name} END -->`;

    if (html.split(start).length !== 2 || html.split(end).length !== 2) {
      throw new Error(`Missing or duplicate marker: ${name}`);
    }

    const from = html.indexOf(start);
    const to = html.indexOf(end);

    if (to <= from) {
      throw new Error(`Invalid marker order: ${name}`);
    }

    ranges.push({
      name,
      from,
      to: to + end.length,
    });
  }

  ranges.sort((a, b) => a.from - b.from);

  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].from < ranges[i - 1].to) {
      throw new Error(`Overlapping markers: ${ranges[i].name}`);
    }
  }
}

// ======================================================
// CATEGORY MATCHING
// ======================================================

function matchesCategory(job, filter) {
  const sector = normalize(job.sector);
  const mode = normalize(job.workMode);
  const employment = normalize(job.employmentType);

  switch (filter) {
    case "all":
      return true;

    case "government":
      return sector === "government";

    case "private":
      return sector === "private";

    case "remote":
      return mode === "remote";

    case "internship":
      return employment === "internship";

    case "apprenticeship":
      return employment === "apprenticeship";

    case "part-time":
      return employment === "part-time";

    default:
      throw new Error(`Unknown category filter: ${filter}`);
  }
}

function isActiveJob(job, now) {
  return (
    job.status === "published" &&
    job.demo === false &&
    job.expired === false &&
    (!job.expiresAt || Date.parse(job.expiresAt) > now)
  );
}

function selectJobs(jobs, category, buildDate) {
  return jobs
    .filter((job) => isActiveJob(job, buildDate.getTime()))
    .filter((job) => matchesCategory(job, category.filter));
}

// ======================================================
// CATEGORY NAVIGATION
// ======================================================

function createCategoryLinks(category) {
  const links = [
    {
      slug: "",
      name: "All Jobs",
    },
    ...CATEGORIES,
  ];

  return links
    .map((item) => {
      const href = item.slug ? `/jobs/${item.slug}` : "/jobs";

      const active = item.slug === category.slug;

      return `
        <a
          href="${href}"
          ${active ? 'aria-current="page"' : ""}
          class="inline-flex min-h-11 items-center rounded-xl border px-4 py-2 text-sm font-semibold ${
            active
              ? "border-blue-700 bg-blue-700 text-white"
              : "border-slate-200 bg-white text-slate-600 hover:text-blue-700"
          }"
        >
          ${escapeHtml(item.name)}
        </a>
      `;
    })
    .join("\n");
}

// ======================================================
// BREADCRUMB DATA
// ======================================================

function getBreadcrumbs(category) {
  const items = [
    {
      name: "Home",
      url: `${CONFIG.SITE_URL}/`,
      href: "/",
    },
    {
      name: "Jobs",
      url: `${CONFIG.SITE_URL}/jobs`,
      href: "/jobs",
    },
  ];

  if (category.slug) {
    items.push({
      name: category.name,
      url: pageUrl(category),
      href: `/jobs/${category.slug}`,
    });
  }

  return items;
}

// ======================================================
// VISIBLE BREADCRUMBS
// ======================================================

function renderBreadcrumbs(category) {
  const items = getBreadcrumbs(category);

  const html = items
    .map((item, index) => {
      const last = index === items.length - 1;

      return `
        ${index > 0 ? '<li aria-hidden="true">/</li>' : ""}

        <li>
          ${
            last
              ? `
                <span
                  aria-current="page"
                  class="font-semibold text-slate-900"
                >
                  ${escapeHtml(item.name)}
                </span>
              `
              : `
                <a
                  href="${escapeHtml(item.href)}"
                  class="hover:text-blue-700 hover:underline"
                >
                  ${escapeHtml(item.name)}
                </a>
              `
          }
        </li>
      `;
    })
    .join("\n");

  return `
    <nav
      aria-label="Breadcrumb"
      class="mx-auto max-w-7xl px-4 py-3 text-sm text-slate-600 sm:px-6 lg:px-8"
    >
      <ol class="flex flex-wrap items-center gap-2">
        ${html}
      </ol>
    </nav>
  `;
}

// ======================================================
// STATIC JOB CARD
// ======================================================

function renderStaticJobCard(job) {
  return renderJobCard(job).replace(/\bdata-home-static-job\b/, "data-static-job");
}

// ======================================================
// STATIC EMPTY STATE
// ======================================================

function renderStaticEmpty(category) {
  const label = category.slug ? category.name.toLowerCase() : "jobs";

  return `
    <div
      data-static-job-empty
      class="col-span-full rounded-3xl border border-slate-200 bg-white px-5 py-10 text-center"
    >
      <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <i
          data-lucide="briefcase-business"
          class="h-8 w-8"
          aria-hidden="true"
        ></i>
      </div>

      <h3 class="mt-5 text-xl font-extrabold text-slate-900">
        No active ${escapeHtml(label)} in this snapshot
      </h3>

      <p class="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">
        New opportunities may become available.
        Explore other job categories or follow our
        WhatsApp Channel for updates.
      </p>

      <div class="mt-5 flex flex-wrap justify-center gap-3">
        ${
          category.slug
            ? `
              <a
                href="/jobs"
                class="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-6 py-3 text-sm font-bold text-white hover:bg-blue-800"
              >
                Browse All Jobs
              </a>
            `
            : ""
        }

        <a
          href="${CONFIG.WHATSAPP_URL}"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-800"
        >
          Get Job Updates
          <span class="sr-only">
            (opens in new tab)
          </span>
        </a>
      </div>
    </div>
  `;
}

// ======================================================
// STATIC JOB SNAPSHOT
// ======================================================

function renderStaticListings(html, category, matching, buildDate) {
  const selected = matching.slice(0, CONFIG.PAGE_SIZE);

  const count = matching.length;

  const countText =
    count > CONFIG.PAGE_SIZE
      ? `Showing ${selected.length} of ${count} jobs in this snapshot`
      : `${count} job${count === 1 ? "" : "s"} found in this snapshot`;

  const snapshot = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: CONFIG.TIMEZONE,
  }).format(buildDate);

  const statusText =
    `Listings generated on ${snapshot} IST. ` + "Confirm current availability before applying.";

  const cards = selected.length
    ? selected.map(renderStaticJobCard).join("\n")
    : renderStaticEmpty(category);

  html = replaceMarker(html, "JOB COUNT", escapeHtml(countText));

  html = replaceMarker(html, "JOB SNAPSHOT", escapeHtml(statusText));

  html = replaceMarker(html, "STATIC JOBS", cards);

  return html;
}

// ======================================================
// RELATED CATEGORY LINKS
// ======================================================

function renderRelatedCategories(category) {
  return CATEGORIES.filter((item) => item.slug !== category.slug)
    .map(
      (item) => `
      <a
        href="/jobs/${item.slug}"
        class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
      >
        ${escapeHtml(item.name)}

        <i
          data-lucide="arrow-right"
          class="h-4 w-4"
          aria-hidden="true"
        ></i>
      </a>
    `,
    )
    .join("\n");
}

// ======================================================
// CATEGORY SEO + GEO CONTENT
// ======================================================

function renderSeoContent(category) {
  const guidance = category.guidance
    .map(
      (item, index) => `
      <li class="flex items-start gap-3">
        <span
          aria-hidden="true"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-extrabold text-blue-700"
        >
          ${index + 1}
        </span>

        <span class="pt-1 text-sm leading-6 text-slate-600">
          ${escapeHtml(item)}
        </span>
      </li>
    `,
    )
    .join("\n");

  return `
    <section
      aria-labelledby="jobsGuideHeading"
      class="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8"
    >
      <div class="rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">

        <p class="text-xs font-extrabold uppercase tracking-widest text-blue-700">
          Career guidance
        </p>

        <h2
          id="jobsGuideHeading"
          class="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
        >
          ${escapeHtml(category.contentHeading)}
        </h2>

        <p class="mt-4 max-w-4xl text-sm leading-7 text-slate-600 sm:text-base">
          ${escapeHtml(category.overview)}
        </p>

        <div class="mt-7 grid gap-5 lg:grid-cols-2">

          <div class="rounded-2xl border border-slate-200 p-5">

            <h3 class="text-lg font-extrabold text-slate-900">
              ${escapeHtml(category.guidanceHeading)}
            </h3>

            <ol class="mt-5 space-y-4">
              ${guidance}
            </ol>

          </div>

          <div class="rounded-2xl border border-blue-100 bg-blue-50 p-5">

            <div class="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-blue-700">
              <i
                data-lucide="info"
                class="h-6 w-6"
                aria-hidden="true"
              ></i>
            </div>

            <h3 class="mt-4 text-lg font-extrabold text-blue-950">
              ${escapeHtml(category.additionalHeading)}
            </h3>

            <p class="mt-3 text-sm leading-7 text-blue-900">
              ${escapeHtml(category.additionalContent)}
            </p>

            <a
              href="/about"
              class="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-blue-700 hover:underline"
            >
              About DeafJobs.in

              <i
                data-lucide="arrow-right"
                class="h-4 w-4"
                aria-hidden="true"
              ></i>
            </a>

          </div>

        </div>

        <div class="mt-7 border-t border-slate-200 pt-6">

          <h3 class="text-lg font-extrabold text-slate-900">
            Explore other job categories
          </h3>

          <div class="mt-4 flex flex-wrap gap-2">
            ${renderRelatedCategories(category)}
          </div>

        </div>

      </div>
    </section>
  `;
}

// ======================================================
// AEO FAQ CONTENT
// ======================================================

function getFaqs(category) {
  const unique = new Map();

  for (const item of [...category.faqs, ...COMMON_FAQS]) {
    const key = normalize(item.question);

    if (!unique.has(key)) {
      unique.set(key, item);
    }
  }

  return [...unique.values()];
}

function renderFaqs(category) {
  const faqs = getFaqs(category);

  const items = faqs
    .map(
      (item) => `
      <details
        class="group rounded-2xl border border-slate-200 bg-white"
      >
        <summary class="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-700 [&::-webkit-details-marker]:hidden">

          <span class="text-sm leading-6 sm:text-base">
            ${escapeHtml(item.question)}
          </span>

          <i
            data-lucide="chevron-down"
            class="h-5 w-5 shrink-0 text-blue-700 motion-safe:transition-transform group-open:rotate-180"
            aria-hidden="true"
          ></i>

        </summary>

        <div class="border-t border-slate-100 px-5 py-4">

          <p class="text-sm leading-7 text-slate-600">
            ${escapeHtml(item.answer)}
          </p>

        </div>

      </details>
    `,
    )
    .join("\n");

  return `
    <section
      aria-labelledby="jobsFaqHeading"
      class="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8"
    >
      <div class="rounded-3xl border border-slate-200 bg-slate-100 p-5 sm:p-7">

        <p class="text-xs font-extrabold uppercase tracking-widest text-blue-700">
          Help and information
        </p>

        <h2
          id="jobsFaqHeading"
          class="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
        >
          Frequently Asked Questions
        </h2>

        <p class="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
          Answers to common questions about
          ${escapeHtml(category.slug ? category.name.toLowerCase() : "employment opportunities")}
          for Deaf and Hard-of-Hearing candidates.
        </p>

        <div class="mt-6 space-y-3">
          ${items}
        </div>

        <div class="mt-6 flex flex-col items-start justify-between gap-4 rounded-2xl border border-blue-100 bg-blue-50 p-5 sm:flex-row sm:items-center">

          <div>
            <h3 class="font-extrabold text-blue-950">
              Need more help?
            </h3>

            <p class="mt-1 text-sm text-blue-900">
              Contact DeafJobs.in for text-based assistance.
            </p>
          </div>

          <a
            href="/contact"
            class="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white hover:bg-blue-800"
          >
            <i
              data-lucide="mail"
              class="h-4 w-4"
              aria-hidden="true"
            ></i>

            Contact Us
          </a>

        </div>

      </div>
    </section>
  `;
}

// ======================================================
// STRUCTURED DATA
// Organization + WebSite + CollectionPage
// BreadcrumbList + ItemList
// ======================================================

function createSchema(category, matching) {
  const canonical = pageUrl(category);

  const pageId = `${canonical}#webpage`;

  const breadcrumbId = `${canonical}#breadcrumb`;

  const itemListId = `${canonical}#joblist`;

  const selected = matching.slice(0, CONFIG.PAGE_SIZE);

  const organization = {
    "@type": "Organization",

    "@id": CONFIG.ORGANIZATION_ID,

    name: "DeafJobs.in",

    url: `${CONFIG.SITE_URL}/`,

    logo: `${CONFIG.SITE_URL}/img/logo.png`,

    slogan: "Equal Opportunity. Better Tomorrow.",

    areaServed: {
      "@type": "Country",
      name: "India",
    },

    sameAs: [CONFIG.WHATSAPP_URL],

    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "candidate support",
        email: "contact@deafjobs.in",
        url: `${CONFIG.SITE_URL}/contact`,
        areaServed: "IN",
      },
      {
        "@type": "ContactPoint",
        contactType: "employer enquiries",
        email: "hire@deafjobs.in",
        url: `${CONFIG.SITE_URL}/contact`,
        areaServed: "IN",
      },
    ],
  };

  const website = {
    "@type": "WebSite",

    "@id": CONFIG.WEBSITE_ID,

    name: "DeafJobs.in",

    url: `${CONFIG.SITE_URL}/`,

    inLanguage: "en-IN",

    publisher: {
      "@id": CONFIG.ORGANIZATION_ID,
    },
  };

  const collection = {
    "@type": "CollectionPage",

    "@id": pageId,

    url: canonical,

    name: fullTitle(category),

    description: category.description,

    inLanguage: "en-IN",

    isPartOf: {
      "@id": CONFIG.WEBSITE_ID,
    },

    publisher: {
      "@id": CONFIG.ORGANIZATION_ID,
    },

    breadcrumb: {
      "@id": breadcrumbId,
    },

    about: {
      "@type": "Thing",
      name: category.heading,
    },
  };

  const breadcrumbs = {
    "@type": "BreadcrumbList",

    "@id": breadcrumbId,

    itemListElement: getBreadcrumbs(category).map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };

  const graph = [organization, website, collection, breadcrumbs];

  // Only describe jobs actually visible in the
  // generated HTML snapshot.
  if (selected.length > 0) {
    collection.mainEntity = {
      "@id": itemListId,
    };

    graph.push({
      "@type": "ItemList",

      "@id": itemListId,

      name: `${category.name} on DeafJobs.in`,

      numberOfItems: selected.length,

      itemListElement: selected.map((job, index) => ({
        "@type": "ListItem",

        position: index + 1,

        item: {
          "@type": "WebPage",

          name: job.title,

          url: `${CONFIG.SITE_URL}/jobs/${job.slug}`,
        },
      })),
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

function renderSchema(category, matching) {
  const schema = createSchema(category, matching);

  return `
    <script
      id="jobsStructuredData"
      type="application/ld+json"
    >
${safeJson(schema)}
    </script>
  `.trim();
}

// ======================================================
// PAGE METADATA
// ======================================================

function updateMetadata(html, category) {
  const canonical = pageUrl(category);
  const title = fullTitle(category);
  const description = category.description;

  // Title
  html = replaceRequired(
    html,
    /<title>[\s\S]*?<\/title>/i,
    () => `<title>${escapeHtml(title)}</title>`,
    "page title",
  );

  // Meta description
  html = replaceRequired(
    html,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    () =>
      `
      <meta name="description" content="${escapeHtml(description)}" />
    `.trim(),
    "meta description",
  );

  // Canonical URL
  html = replaceRequired(
    html,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    () =>
      `
      <link rel="canonical" href="${canonical}" />
    `.trim(),
    "canonical",
  );

  // Open Graph
  for (const [property, value] of [
    ["title", title],
    ["description", description],
    ["url", canonical],
  ]) {
    const pattern = new RegExp(
      `<meta\\s+property="og:${property}"\\s+content="[^"]*"\\s*\\/?>`,
      "i",
    );

    html = replaceRequired(
      html,
      pattern,
      () =>
        `
        <meta property="og:${property}" content="${escapeHtml(value)}" />
      `.trim(),
      `og:${property}`,
    );
  }

  // Twitter metadata is optional until the OG task.
  for (const [name, value] of [
    ["title", title],
    ["description", description],
  ]) {
    const pattern = new RegExp(`<meta\\s+name="twitter:${name}"\\s+content="[^"]*"\\s*\\/?>`, "i");

    if (pattern.test(html)) {
      html = replaceRequired(
        html,
        pattern,
        () =>
          `
          <meta name="twitter:${name}" content="${escapeHtml(value)}" />
        `.trim(),
        `twitter:${name}`,
      );
    }
  }

  return html;
}

// ======================================================
// GENERATE COMPLETE PAGE
// ======================================================

function generatePage(template, category, jobs, buildDate) {
  const matching = selectJobs(jobs, category, buildDate);

  let html = template;

  // Unique page metadata
  html = updateMetadata(html, category);

  // Unique H1
  html = replaceRequired(
    html,
    /(<h1\b[^>]*>)[\s\S]*?(<\/h1>)/i,
    (_, opening, closing) => `${opening}${escapeHtml(category.heading)}${closing}`,
    "H1 heading",
  );

  // Category-specific direct answer
  html = replaceMarker(html, "JOB INTRO", escapeHtml(category.introduction));

  // Crawlable category navigation
  html = replaceRequired(
    html,
    /(<div\b[^>]*id="jobTabs"[^>]*>)[\s\S]*?(<\/div>)/i,
    (_, opening, closing) => `${opening}\n${createCategoryLinks(category)}\n${closing}`,
    "category navigation",
  );

  // Visible breadcrumb
  html = replaceMarker(html, "JOB BREADCRUMB", renderBreadcrumbs(category));

  // Real static job content
  html = renderStaticListings(html, category, matching, buildDate);

  // Helpful category content
  html = replaceMarker(html, "JOB SEO CONTENT", renderSeoContent(category));

  // AEO FAQs
  html = replaceMarker(html, "JOB FAQ", renderFaqs(category));

  // Structured data
  html = replaceMarker(html, "JOBS SCHEMA", renderSchema(category, matching));

  // Ownership marker applies only to category pages.
  if (category.slug) {
    html = replaceRequired(html, /<!doctype html>/i, `<!doctype html>\n${MARKER}`, "doctype");
  }

  return {
    html,
    count: matching.length,
  };
}

// ======================================================
// DESTINATION OWNERSHIP PROTECTION
// ======================================================

async function validateDestination(file) {
  try {
    const stat = await fs.lstat(file);

    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error(`Invalid destination: ${file}`);
    }

    const content = await fs.readFile(file, "utf8");

    if (!/^<!doctype html>\s*<!-- DEAFJOBS GENERATED CATEGORY PAGE -->/i.test(content)) {
      throw new Error(`Refusing to overwrite non-category file: ${file}`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

// ======================================================
// VALIDATE MAIN TEMPLATE
// ======================================================

async function validateTemplate() {
  const stat = await fs.lstat(CONFIG.TEMPLATE);

  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("Invalid main Jobs template");
  }

  const template = await fs.readFile(CONFIG.TEMPLATE, "utf8");

  if (template.includes(MARKER) || template.includes("<!-- DEAFJOBS GENERATED JOB PAGE -->")) {
    throw new Error("Main Jobs template has an invalid ownership marker");
  }

  validateMarkers(template);

  return template;
}

// ======================================================
// MAIN BUILD
// ======================================================

async function main() {
  console.log(`DeafJobs category SEO build v${CONFIG.VERSION}`);

  const template = await validateTemplate();

  const jobs = await loadJobs();

  for (const job of jobs) {
    if (
      !Object.hasOwn(job, "workMode") ||
      typeof job.workMode !== "string" ||
      !["on-site", "remote", "hybrid"].includes(normalize(job.workMode))
    ) {
      throw new Error(
        `Missing or invalid workMode: ${job.slug}. ` + "Check the job metadata and run build:seo.",
      );
    }

    if (typeof job.employmentType !== "string" || !normalize(job.employmentType)) {
      throw new Error(`Missing employmentType: ${job.slug}`);
    }
  }

  const buildDate = new Date();

  const pages = new Map();

  console.log(`Loaded ${jobs.length} active jobs`);

  // Prepare main Jobs page.
  const mainPage = generatePage(template, ALL_JOBS, jobs, buildDate);

  console.log(`All Jobs: ${mainPage.count} jobs prepared`);

  // Prepare all category pages.
  for (const category of CATEGORIES) {
    const page = generatePage(template, category, jobs, buildDate);

    pages.set(`${category.slug}.html`, page.html);

    console.log(`${category.name}: ${page.count} jobs prepared`);
  }

  await fs.mkdir(CONFIG.OUTPUT_DIR, { recursive: true });

  // Verify all destinations before writing.
  for (const filename of pages.keys()) {
    await validateDestination(path.join(CONFIG.OUTPUT_DIR, filename));
  }

  // Write the main listing page.
  await fs.writeFile(CONFIG.TEMPLATE, mainPage.html, "utf8");

  console.log("Generated: /jobs");

  // Write six category pages.
  for (const [filename, html] of pages) {
    await fs.writeFile(path.join(CONFIG.OUTPUT_DIR, filename), html, "utf8");

    console.log(`Generated: /jobs/${filename.replace(/\.html$/, "")}`);
  }

  console.log(`SUCCESS: ${pages.size + 1} SEO + AEO job listing pages generated`);
}

main().catch((error) => {
  console.error("Category SEO build failed:", error.message);

  process.exitCode = 1;
});
