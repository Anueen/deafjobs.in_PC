import { protectPage } from "./guard.js";
import { initializeLayout, renderIcons } from "./layout.js";

// ==========================================
// ADMISSION WORKSPACE INITIALIZATION
// ==========================================

protectPage(async (user, admin) => {
  initializeLayout(user, admin);

  renderIcons();
});
