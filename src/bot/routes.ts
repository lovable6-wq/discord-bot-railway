import { registerAnnouncementRoutes } from "../modules/announcements/handlers.js";
import { registerBoosterRoutes } from "../modules/boosters/handlers.js";
import { registerIntegrationRoutes } from "../modules/integrations/handlers.js";
import { registerControlRoutes } from "../modules/panels/control.js";
import { registerPromotionRoutes } from "../modules/promotions/handlers.js";
import { registerRewardRoutes } from "../modules/rewards/handlers.js";
import { registerRoleRoutes } from "../modules/roles/handlers.js";
import { registerSecurityRoutes } from "../modules/security/handlers.js";
import { registerSetupRoutes } from "../modules/setup/handlers.js";
import { registerTicketRoutes } from "../modules/tickets/handlers.js";
import { registerTutorialRoutes } from "../modules/tutorials/handlers.js";
import { routes } from "./router.js";

export function registerAllRoutes(): void {
  if (routes.size) return;
  registerSetupRoutes();
  registerControlRoutes();
  registerRoleRoutes();
  registerTutorialRoutes();
  registerPromotionRoutes();
  registerBoosterRoutes();
  registerAnnouncementRoutes();
  registerTicketRoutes();
  registerRewardRoutes();
  registerSecurityRoutes();
  registerIntegrationRoutes();
}
