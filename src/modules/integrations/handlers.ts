import { route } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { UserError } from "../../utils/errors.js";
import { button, embed, linkButton, row, rows, select } from "../../utils/ui.js";
import { INTEGRATIONS, type IntegrationKey } from "./service.js";

export async function integrationsView() {
  return {
    embeds: [embed("EXTERNAL BOT CENTER", "Integraciones opcionales. El bot **no** configura bots de terceros ni pide sus contraseñas o tokens.")],
    components: [
      row(select("int:show", "Elige una integración", Object.entries(INTEGRATIONS).map(([value, x]) => ({ value, label: x.name, description: x.description.slice(0, 100) })))),
      row(button("ctl:open", "Volver", "Primary")),
    ],
  };
}

async function detail(guildId: string, key: IntegrationKey, present: boolean | null) {
  const x = INTEGRATIONS[key];
  const selected = (await db.integration.findUnique({ where: { guildId_key: { guildId, key } } }))?.selected ?? false;
  const state = present === null ? "Nativo de Discord" : present ? "Presente en el servidor (su configuración no se puede comprobar)" : "No detectado";
  return {
    embeds: [embed(x.name, `${x.description}\n\n**Estado:** ${state}\n**Seleccionada:** ${selected ? "sí" : "no"}\n**Permisos recomendados:** ${x.permissions}\n**Instalación:** ${x.install}\n**Configuración:** ${x.configure}`)],
    components: rows(
      linkButton(x.url, "Sitio oficial"),
      button(`int:select:${key}`, selected ? "Quitar selección" : "Seleccionar", selected ? "Danger" : "Success"),
      ...(key === "automod" ? [button("sec:automod", "Crear reglas AutoMod", "Primary")] : []),
      button("ctl:page:int", "Volver"),
    ),
  };
}

export function registerIntegrationRoutes(): void {
  const show = async (guild: import("discord.js").Guild, key: IntegrationKey) => {
    const x = INTEGRATIONS[key];
    if (!x) throw new UserError("Integración desconocida.");
    const present = x.botId ? Boolean(await guild.members.fetch(x.botId).catch(() => null)) : null;
    return detail(guild.id, key, present);
  };
  route("int:show", "admin", "update", async ({ i, guild, values }) => {
    await i.editReply(await show(guild, values[0] as IntegrationKey));
  });
  route("int:select", "admin", "update", async ({ i, guild, member, args }) => {
    const key = args[0] as IntegrationKey;
    const current = await db.integration.findUnique({ where: { guildId_key: { guildId: guild.id, key } } });
    const selected = !current?.selected;
    await db.integration.upsert({ where: { guildId_key: { guildId: guild.id, key } }, create: { guildId: guild.id, key, selected }, update: { selected } });
    await audit({ guildId: guild.id, actorId: member.id, action: "Cambio de configuración", resource: `integration:${key}`, context: { selected }, channel: "logs-staff" });
    await i.editReply(await show(guild, key));
  });
}
