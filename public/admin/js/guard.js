import { auth, db } from "../../js/firebase-config.js";
import { auditLogoutRequest } from "./security-audit.js";
import {
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  getDocFromServer,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==========================================
// ADMINISTRATOR PAGE PROTECTION
// ==========================================

export function protectPage(onReady) {
  let unsubscribe = null;

  let version = 0;

  let accessBlocked = false;
  let initializedUid = null;
  const loading = document.getElementById("authLoading");

  const app = document.getElementById("adminApp");

  function hideApp() {
    app?.classList.add("hidden");

    // Close all native dialogs, including dialogs
    // located outside the main application.

    document.querySelectorAll("dialog[open]").forEach((dialog) => {
      dialog.close();
    });
  }

  function stopMonitoring() {
    if (unsubscribe) {
      unsubscribe();

      unsubscribe = null;
    }
  }

  function showBlockedMessage(message) {
    hideApp();

    if (loading) {
      loading.classList.remove("hidden");

      loading.textContent = message;
    }
  }

  async function denyAccess(expectedVersion) {
    if (expectedVersion !== version || accessBlocked) {
      return;
    }

    accessBlocked = true;

    version++;

    stopMonitoring();

    showBlockedMessage("Administrator access blocked.");

    try {
      await signOut(auth);

      location.replace("index.html");
    } catch {
      showBlockedMessage("Access blocked. Please return to the login page.");
    }
  }

  onAuthStateChanged(auth, async (user) => {
    const current = ++version;

    stopMonitoring();

    hideApp();

    if (!user) {
      location.replace("index.html");

      return;
    }
    if (accessBlocked) {
      showBlockedMessage("Administrator access blocked.");

      return;
    }

    const restrictedBackendUids = [
      "ePGaYzl1hTNrcxtbNthjY4JXyl2",
      "A89KwDYV3fU8JqI4CsCtpx3I1qW2",
      "nZT9eW1CyGXQq0GvrjP3UjKonPK2",
      "4KuGpJ0NJic82a3pwxQJkzbM9al2",

      // English Academy — Development
      "jx97pEgvk1NFhMKJaQjwR4Wl32E2",

      // English Academy — Production
      "i7deet6B1xaoS1nhrCCaBmuiKbJ3",
    ];

    if (restrictedBackendUids.includes(user.uid)) {
      await denyAccess(current);
      return;
    }
    if (initializedUid !== null) {
      location.reload();
      return;
    }
    if (loading) {
      loading.classList.remove("hidden");
    }

    try {
      const reference = doc(db, "admins", user.uid);

      const snapshot = await getDocFromServer(reference);

      if (current !== version || auth.currentUser?.uid !== user.uid) {
        return;
      }

      const data = snapshot.data();

      if (!snapshot.exists() || data?.active !== true || data?.role !== "superadmin") {
        await denyAccess(current);

        return;
      }

      unsubscribe = onSnapshot(
        reference,

        (updated) => {
          if (current !== version) return;

          const admin = updated.data();

          if (!updated.exists() || admin?.active !== true || admin?.role !== "superadmin") {
            void denyAccess(current);
          }
        },

        () => {
          void denyAccess(current);
        },
      );

      loading?.classList.add("hidden");

      app?.classList.remove("hidden");
      initializedUid = user.uid;
      await onReady(user, data);

      if (current !== version) return;

      if (auth.currentUser?.uid !== user.uid) {
        await denyAccess(current);
      }
    } catch (error) {
      if (current !== version) return;

      console.error("Administrator workspace unavailable.");

      showBlockedMessage("Unable to verify or load your workspace. Please refresh.");
    }
  });
}

// ==========================================
// LOGOUT
// ==========================================
export async function logout() {
  const user = auth.currentUser;

  try {
    if (user) {
      await auditLogoutRequest(user);
    }
  } finally {
    await signOut(auth);

    location.replace("index.html");
  }
}
