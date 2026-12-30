import {
  initializeApp,
  getApps,
  getApp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth,
  connectAuthEmulator,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getFirestore,
  connectFirestoreEmulator,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
const firebaseConfig = {
  apiKey: "AIzaSyBu9vSNtzD2JpxBHdEZ9wn_HYbXDfDFBas",
  authDomain: "deafjob.firebaseapp.com",
  projectId: "deafjob",
  storageBucket: "deafjob.firebasestorage.app",
  messagingSenderId: "1095431778862",
  appId: "1:1095431778862:web:69556d345e13d41f5965bf",
  measurementId: "G-C6MFC6S09M",
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// ==========================================
// LOCAL FIREBASE EMULATORS
// ==========================================

const useEmulators =
  window.location.protocol === "http:" &&
  ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
  window.location.port === "5000";

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");

  connectFirestoreEmulator(db, "127.0.0.1", 8080);

  console.info("[Firebase] Local emulators connected");
}
export { app, auth, db };
