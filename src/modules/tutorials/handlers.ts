import { route } from "../../bot/router.js";
import { embed } from "../../utils/ui.js";
import { NAV_BUTTONS } from "../panels/publisher.js";
import { getTutorial, TUTORIALS, withChannelLinks, type TutorialKey } from "./content.js";

export function registerTutorialRoutes(): void {
  route("tut:show", "member", "update", async ({ i, guild, args }) => {
    const key = args[0] as TutorialKey;
    if (!(key in TUTORIALS)) return;
    const t = await getTutorial(guild.id, key);
    await i.editReply({ embeds: [embed(t.title, await withChannelLinks(guild.id, t.body))], components: NAV_BUTTONS() });
  });
  route("tut:roles", "member", "update", async ({ i, guild }) => {
    const body = "Pulsa los botones de <#panel-de-roles> para activar o quitar **Promotor**, **Avisos TikTok** y **Avisos generales**.\n**Verificado** y **Miembro** se obtienen en <#verificacion>.\n**Booster** se asigna solo al impulsar el servidor.\nLos roles de equipo los asigna un administrador.";
    await i.editReply({ embeds: [embed("Cómo funcionan los roles", await withChannelLinks(guild.id, body))], components: NAV_BUTTONS() });
  });
}
