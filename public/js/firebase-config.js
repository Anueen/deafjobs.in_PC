import {
  initializeApp,
  getApps,
  getApp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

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

export { app, auth, db };
