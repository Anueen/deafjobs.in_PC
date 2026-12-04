// ==========================================
// DEAFJOBS.IN
// ADMIN CONTACT INBOX
// VERSION 1.0.0
// ==========================================

import { db, auth } from "../../js/firebase-config.js";

import { protectPage } from "./guard.js";

import { initializeLayout, renderIcons } from "./layout.js";

import {
  collection,
  doc,
  query,
  orderBy,
  limit,
  startAfter,
  getDocsFromServer,
  getDocFromServer,
  getCountFromServer,
  where,
  runTransaction,
  serverTimestamp,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const inbox = collection(db, "contact_messages");

const SIZE = 25;

const statuses = ["new", "read", "replied", "resolved"];

const excluded = new Set([
  "ePGaYzl1hTNrcxtbNthxjY4JXyl2",
  "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
  "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
  "4KuGpJ0NJic82a3pwxQJkzbM9al2",
]);

const detailIds = [
  "Name",
  "Email",
  "Whatsapp",
  "Role",
  "Subject",
  "Status",
  "Consent",
  "CreatedAt",
  "ReadAt",
  "RepliedAt",
  "ResolvedAt",
  "UpdatedAt",
  "UpdatedBy",
  "Id",
  "Message",
];

// ==========================================
// APPLICATION STATE
// ==========================================

let uid = null;
let generation = 0;
let busy = false;
let rows = [];
let cursors = [null];
let page = 0;
let more = false;
let selected = null;
let unsubscribe = null;

// ==========================================
// HELPERS
// ==========================================

const text = (id, value) => {
  $(id).textContent = String(value ?? "—");
};

const date = (value) =>
  value?.toDate
    ? value.toDate().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      }) + " IST"
    : "—";

const label = (value) =>
  statuses.includes(value) ? value[0].toUpperCase() + value.slice(1) : "Unknown";

const active = (g) =>
  uid &&
  auth.currentUser?.uid === uid &&
  generation === g &&
  !$("adminApp").classList.contains("hidden");

// ==========================================
// CLEAR PRIVATE MESSAGE DETAILS
// ==========================================

function clearDetails() {
  selected = null;

  for (const id of detailIds) {
    text("detail" + id, "—");
  }

  text("actionStatus", "");

  if ($("messageDialog").open) {
    $("messageDialog").close();
  }
}

// ==========================================
// REVOKE ADMIN ACCESS
// ==========================================

function revoke() {
  generation++;

  uid = null;
  busy = false;

  unsubscribe?.();
  unsubscribe = null;

  rows = [];
  cursors = [null];
  page = 0;
  more = false;

  clearDetails();

  $("messageRows").replaceChildren();

  for (const id of ["totalCount", "newCount", "readCount", "repliedCount", "resolvedCount"]) {
    text(id, "—");
  }

  $("messageSearch").value = "";
  $("statusFilter").value = "";
  $("subjectFilter").value = "";

  $("adminApp").classList.add("hidden");

  controls();
}

// ==========================================
// INPUT VALIDATION
// ==========================================

function emailOK(value) {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9.!#$%&'*+\/=_`{|}~^-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value)
  );
}

function phoneOK(value) {
  return typeof value === "string" && /^[6-9]\d{9}$/.test(value);
}

// ==========================================
// CONTROL BUTTON STATES
// ==========================================

function controls() {
  const ok = Boolean(uid) && !busy;

  $("inboxFilters").disabled = !ok;

  $("refreshMessages").disabled = !ok;

  $("previousPage").disabled = !ok || page === 0;

  $("nextPage").disabled = !ok || !more;

  $("markRead").disabled = !ok || selected?.data.status !== "new";

  $("markReplied").disabled = !ok || selected?.data.status !== "read";

  $("markResolved").disabled = !ok || selected?.data.status !== "replied";

  $("replyEmail").disabled = !ok || !emailOK(selected?.data.email);

  $("replyWhatsapp").disabled = !ok || !phoneOK(selected?.data.whatsapp);
}

// ==========================================
// ERROR HANDLING
// ==========================================

function error(e) {
  if (e?.code === "permission-denied" || e?.code === "unauthenticated") {
    revoke();

    location.replace("index.html");

    return;
  }

  text("inboxError", "Unable to complete the request. Refresh before trying again.");

  $("inboxError").classList.remove("hidden");
}

// ==========================================
// RENDER MESSAGE TABLE
// ==========================================

function render() {
  const term = $("messageSearch").value.trim().toLowerCase();

  const status = $("statusFilter").value;

  const subject = $("subjectFilter").value;

  const filtered = rows.filter(({ data: d }) => {
    return (
      (!status || d.status === status) &&
      (!subject || d.subject === subject) &&
      (!term ||
        [d.name, d.email, d.subject].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(term),
        ))
    );
  });

  $("messageRows").replaceChildren();

  for (const item of filtered) {
    const d = item.data;

    const tr = document.createElement("tr");

    for (const value of [d.name, d.subject, d.role, label(d.status), date(d.createdAt)]) {
      const td = document.createElement("td");

      td.className = "p-3 break-words";

      td.textContent = String(value ?? "—");

      tr.append(td);
    }

    const td = document.createElement("td");

    td.className = "p-3";

    const button = document.createElement("button");

    button.type = "button";

    button.className = "rounded-lg border px-3 py-2 text-blue-700 font-semibold";

    button.textContent = "View";

    button.addEventListener("click", () => {
      openMessage(item.id);
    });

    td.append(button);

    tr.append(td);

    $("messageRows").append(tr);
  }

  text(
    "inboxStatus",
    `${filtered.length} of ${rows.length} messages on this page. Search and filters apply to this page only.`,
  );

  text("pageInfo", `Page ${page + 1}`);

  controls();
}

// ==========================================
// SERVER-SIDE ADMIN AUTHORIZATION
// ==========================================

async function authorize(g) {
  const snapshot = await getDocFromServer(doc(db, "admins", uid));

  if (!active(g)) {
    throw new Error("Session ended");
  }

  if (
    !snapshot.exists() ||
    snapshot.data().active !== true ||
    snapshot.data().role !== "superadmin" ||
    excluded.has(uid)
  ) {
    revoke();

    location.replace("index.html");

    throw new Error("Access ended");
  }
}

// ==========================================
// LOAD CONTACT MESSAGES
// ==========================================

async function load(target = 0, counts = true) {
  if (!uid || busy) {
    return;
  }

  const g = generation;

  busy = true;

  controls();

  $("inboxError").classList.add("hidden");

  $("messageRows").replaceChildren();

  rows = [];

  text("inboxStatus", "Loading messages…");

  try {
    await authorize(g);

    const constraints = [orderBy("createdAt", "desc")];

    if (cursors[target]) {
      constraints.push(startAfter(cursors[target]));
    }

    constraints.push(limit(SIZE + 1));

    const snapshot = await getDocsFromServer(query(inbox, ...constraints));

    const totals = counts
      ? await Promise.all([
          getCountFromServer(inbox),

          ...statuses.map((value) =>
            getCountFromServer(query(inbox, where("status", "==", value))),
          ),
        ])
      : null;

    if (!active(g)) {
      return;
    }

    page = target;

    more = snapshot.docs.length > SIZE;

    const docs = snapshot.docs.slice(0, SIZE);

    rows = docs.map((item) => ({
      id: item.id,
      data: item.data(),
    }));

    cursors.length = page + 1;

    if (more) {
      cursors.push(docs.at(-1));
    }

    if (totals) {
      ["totalCount", "newCount", "readCount", "repliedCount", "resolvedCount"].forEach(
        (id, index) => {
          text(id, totals[index].data().count.toLocaleString("en-IN"));
        },
      );
    }

    render();
  } catch (e) {
    if (active(g)) {
      error(e);

      text("inboxStatus", "Messages unavailable.");
    }
  } finally {
    if (active(g)) {
      busy = false;

      controls();
    }
  }
}

// ==========================================
// MESSAGE DETAILS
// ==========================================

function showDetails(id, data) {
  selected = {
    id,
    data,
  };

  const values = [
    data.name,
    data.email,
    data.whatsapp,
    data.role,
    data.subject,
    label(data.status),
    data.consent === true ? "Yes" : "No",
    date(data.createdAt),
    date(data.readAt),
    date(data.repliedAt),
    date(data.resolvedAt),
    date(data.updatedAt),
    data.updatedBy,
    id,
    data.message,
  ];

  detailIds.forEach((key, index) => {
    text("detail" + key, values[index]);
  });

  text("actionStatus", "");

  if (!$("messageDialog").open) {
    $("messageDialog").showModal();
  }

  controls();
}

// ==========================================
// OPEN MESSAGE FROM SERVER
// ==========================================

async function openMessage(id) {
  if (!uid || busy) {
    return;
  }

  const g = generation;

  busy = true;

  controls();

  try {
    await authorize(g);

    const snapshot = await getDocFromServer(doc(inbox, id));

    if (active(g) && snapshot.exists()) {
      showDetails(id, snapshot.data());
    }
  } catch (e) {
    if (active(g)) {
      error(e);
    }
  } finally {
    if (active(g)) {
      busy = false;

      controls();
    }
  }
}

// ==========================================
// SECURE LIFECYCLE TRANSITIONS
// ==========================================

async function transition(from, to, field) {
  if (!uid || busy || selected?.data.status !== from) {
    return;
  }

  const confirmed = window.confirm(`Mark this message as ${to}?`);

  if (!confirmed) {
    return;
  }

  const g = generation;

  const id = selected.id;

  const actor = uid;

  busy = true;

  controls();

  try {
    await authorize(g);

    await runTransaction(db, async (transaction) => {
      if (!active(g)) {
        throw new Error("Session ended");
      }

      const reference = doc(inbox, id);

      const snapshot = await transaction.get(reference);

      if (!snapshot.exists() || snapshot.data().status !== from) {
        throw new Error("Status changed");
      }

      transaction.update(reference, {
        status: to,

        [field]: serverTimestamp(),

        updatedAt: serverTimestamp(),

        updatedBy: actor,
      });
    });

    if (!active(g)) {
      return;
    }

    clearDetails();

    busy = false;

    await load(0, true);
  } catch (e) {
    if (active(g)) {
      error(e);

      text("actionStatus", "Update not confirmed. Close and refresh before retrying.");
    }
  } finally {
    if (active(g)) {
      busy = false;

      controls();
    }
  }
}

// ==========================================
// REFRESH AND PAGINATION
// ==========================================

$("refreshMessages").addEventListener("click", () => load(0));

$("previousPage").addEventListener("click", () => load(page - 1, false));

$("nextPage").addEventListener("click", () => load(page + 1, false));

// ==========================================
// SEARCH AND FILTERS
// ==========================================

for (const id of ["messageSearch", "statusFilter", "subjectFilter"]) {
  $(id).addEventListener("input", () => {
    if (uid && !busy) {
      render();
    }
  });
}

// ==========================================
// MESSAGE DIALOG
// ==========================================

$("closeMessageDialog").addEventListener("click", clearDetails);

$("messageDialog").addEventListener("close", () => {
  if (!$("messageDialog").open) {
    clearDetails();
  }
});

// ==========================================
// LIFECYCLE ACTION BUTTONS
// ==========================================

$("markRead").addEventListener("click", () => transition("new", "read", "readAt"));

$("markReplied").addEventListener("click", () => transition("read", "replied", "repliedAt"));

$("markResolved").addEventListener("click", () => transition("replied", "resolved", "resolvedAt"));

// ==========================================
// EMAIL REPLY
// ==========================================

$("replyEmail").addEventListener("click", () => {
  if (uid && !busy && emailOK(selected?.data.email)) {
    location.href = "mailto:" + encodeURIComponent(selected.data.email);
  }
});

// ==========================================
// WHATSAPP REPLY
// ==========================================

$("replyWhatsapp").addEventListener("click", () => {
  if (uid && !busy && phoneOK(selected?.data.whatsapp)) {
    window.open("https://wa.me/91" + selected.data.whatsapp, "_blank", "noopener,noreferrer");
  }
});

// ==========================================
// PAGE PRIVACY CLEANUP
// ==========================================

window.addEventListener("pagehide", revoke);

window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    location.reload();
  }
});

// ==========================================
// ADMIN GUARD MONITORING
// ==========================================

new MutationObserver(() => {
  if (uid && $("adminApp").classList.contains("hidden")) {
    revoke();
  }
}).observe($("adminApp"), {
  attributes: true,

  attributeFilter: ["class"],
});

// ==========================================
// INITIALIZE CONTACT INBOX
// ==========================================

protectPage(async (user, admin) => {
  if (excluded.has(user.uid)) {
    revoke();

    location.replace("index.html");

    return;
  }

  uid = user.uid;

  generation++;

  initializeLayout(user, admin);

  renderIcons();

  unsubscribe = onSnapshot(
    doc(db, "admins", uid),

    {
      includeMetadataChanges: true,
    },

    (snapshot) => {
      if (
        !snapshot.metadata.fromCache &&
        (!snapshot.exists() ||
          snapshot.data().active !== true ||
          snapshot.data().role !== "superadmin")
      ) {
        revoke();

        location.replace("index.html");
      }
    },

    () => {
      revoke();

      location.replace("index.html");
    },
  );

  await load(0);
});

// ==========================================
// END OF CONTACT INBOX V1.0.0
// ==========================================
