import { button, embed, row } from "../../utils/ui.js";
import { getBenefits } from "./service.js";

export async function boosterPanel(guildId: string) {
  const benefits = (await getBenefits(guildId)).filter((b) => b.enabled);
  const lines = benefits.map((b) => `• ${b.label}${b.key === "extraSlots" ? `: +${b.value}` : b.key === "featured" ? `: una cada ${b.value} días` : ""}`);
  return {
    embeds: [embed("💎 Beneficios Booster", lines.join("\n") || "No hay beneficios activos ahora mismo.")],
    components: [row(button("boost:panel", "Mi panel privado", "Primary"), button("boost:request", "Solicitar promoción", "Success"))],
  };
}

export async function boosterPromoPanel(_guildId: string) {
  return {
    embeds: [embed("💎 Promociones Booster", "Solicita tu destacado, envía tu enlace y consulta cuántas te quedan. El equipo lo revisa antes de publicarlo.")],
    components: [row(button("boost:request", "Solicitar promoción", "Success"), button("boost:panel", "Disponibles y usadas"))],
  };
}
