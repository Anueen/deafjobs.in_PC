import { protectPage } from "./guard.js";
import { initializeLayout, renderIcons } from "./layout.js";

// ==========================================
// INITIALIZE STUDENT MANAGEMENT
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  renderIcons();
});
