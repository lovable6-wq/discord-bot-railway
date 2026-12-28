import { button, embed, rows } from "../../utils/ui.js";
import { TICKET_CATEGORIES } from "./service.js";

export function ticketPanel() {
  return {
    embeds: [embed("🎫 Soporte", "Pulsa el motivo para abrir un ticket privado con el equipo.")],
    components: rows(...Object.entries(TICKET_CATEGORIES).map(([key, label]) => button(`tkt:open:${key}`, label, key === "report" ? "Danger" : "Primary"))),
  };
}

export const ticketControls = (id: number) =>
  rows(
    button(`tkt:claim:${id}`, "Reclamar ticket", "Success"),
    button(`tkt:add:${id}`, "Añadir miembro"),
    button(`tkt:remove:${id}`, "Quitar miembro"),
    button(`tkt:close:${id}`, "Cerrar ticket", "Danger"),
    button(`tkt:reopen:${id}`, "Reabrir ticket"),
    button(`tkt:transcript:${id}`, "Crear transcripción"),
  );
