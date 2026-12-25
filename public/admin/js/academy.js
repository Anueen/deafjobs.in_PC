import { protectPage } from "./guard.js";
import { initializeLayout, renderIcons } from "./layout.js";

// ==========================================
// INITIALIZE ACADEMY WORKSPACE
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  renderIcons();
});
