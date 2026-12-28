import type {
  ButtonInteraction, ChannelSelectMenuInteraction, GuildMember, Guild, MentionableSelectMenuInteraction,
  ModalSubmitInteraction, RoleSelectMenuInteraction, StringSelectMenuInteraction, UserSelectMenuInteraction,
} from "discord.js";
import { audit } from "../services/audit.js";
import { UserError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { EPHEMERAL, fail } from "../utils/ui.js";
import { requireLevel, type Level } from "./context.js";

export type AnyComponent =
  | ButtonInteraction | StringSelectMenuInteraction | ChannelSelectMenuInteraction
  | RoleSelectMenuInteraction | UserSelectMenuInteraction | MentionableSelectMenuInteraction | ModalSubmitInteraction;

export interface Ctx {
  i: AnyComponent;
  guild: Guild;
  member: GuildMember;
  args: string[];
  /** Valores del menú seleccionado */
  values: string[];
  field: (id: string) => string;
}

export interface Route {
  level: Level;
  /**
   * reply: respuesta privada nueva. update: modifica el panel privado actual.
   * modal: el manejador abre un formulario (no puede diferirse).
   */
  mode: "reply" | "update" | "modal";
  run: (ctx: Ctx) => Promise<unknown>;
}

export const routes = new Map<string, Route>();

export function route(id: string, level: Level, mode: Route["mode"], run: Route["run"]): void {
  if (routes.has(id)) throw new Error(`Ruta duplicada: ${id}`);
  routes.set(id, { level, mode, run });
}

export async function dispatch(i: AnyComponent, guild: Guild, member: GuildMember): Promise<void> {
  const [area, action, ...args] = i.customId.split(":");
  const found = routes.get(`${area}:${action}`);
  try {
    if (!found) throw new UserError("Este botón pertenece a un panel antiguo. Abre uno nuevo con /panel o usa /sync.");
    if (found.mode === "reply") await i.deferReply({ flags: EPHEMERAL });
    else if (found.mode === "update") {
      // Si el botón está en un mensaje público, se responde en privado en lugar de editarlo
      const ephemeralSource = i.message?.flags.has(EPHEMERAL);
      if (ephemeralSource && !i.isModalSubmit()) await i.deferUpdate();
      else if (ephemeralSource && i.isModalSubmit() && i.isFromMessage()) await i.deferUpdate();
      else await i.deferReply({ flags: EPHEMERAL });
    }
    await requireLevel(member, found.level);
    await found.run({
      i,
      guild,
      member,
      args,
      values: "values" in i ? [...i.values] : [],
      field: (id) => (i.isModalSubmit() ? i.fields.getTextInputValue(id).trim() : ""),
    });
  } catch (error) {
    await handleError(i, error, guild.id, member.id);
  }
}

export async function handleError(
  i: { customId?: string; commandName?: string; deferred: boolean; replied: boolean; reply: Function; followUp: Function; editReply: Function },
  error: unknown,
  guildId: string,
  actorId: string,
): Promise<void> {
  let text = "Ocurrió un error inesperado. Quedó registrado para el equipo.";
  const code = (error as { code?: number })?.code;
  if (error instanceof UserError) text = error.message;
  else {
    if (code === 50013 || code === 50001) text = "Discord rechazó la acción por falta de permisos o porque el rol está por encima del rol del bot. Revisa Growth Control → Diagnóstico.";
    logger.error({ err: error, source: i.customId ?? i.commandName }, "Error en interacción");
    await audit({ guildId, actorId, action: "Error del sistema", result: "ERROR", resource: i.customId ?? i.commandName, context: { error: String(error).slice(0, 500) } });
  }
  const payload = { ...fail(text), flags: EPHEMERAL };
  await Promise.resolve(i.deferred || i.replied ? i.followUp(payload) : i.reply(payload)).catch(() => {});
}
