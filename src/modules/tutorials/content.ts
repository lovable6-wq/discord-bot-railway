import { db } from "../../database/client.js";

export const TUTORIALS = {
  bienvenida: {
    title: "👋 Bienvenida a TikTok Growth",
    body: "Aquí compartes tus vídeos de TikTok, descubres los de otros miembros y apoyas **solo si quieres**.\n\n1. Lee las <#reglas>\n2. Verifícate en <#verificacion>\n3. Elige tus roles en <#panel-de-roles>\n4. Publica en <#subir-tiktok> y míralo en <#videos-publicados>\n5. Participa y gana en <#panel-de-recompensas>\n6. Si impulsas el servidor, revisa <#beneficios-booster>",
  },
  reglas: {
    title: "📜 Reglas",
    body: "1. Respeta a todas las personas.\n2. Publica solo vídeos propios o con permiso de su creador.\n3. **No** exijas ni ofrezcas intercambios de likes, seguidores, guardados o comentarios.\n4. Nada de bots, granjas ni interacción artificial.\n5. Sin spam, estafas ni invitaciones no autorizadas.\n6. El apoyo es siempre voluntario.\n7. El staff puede retirar contenido que incumpla las reglas o los términos de Discord y TikTok.",
  },
  "como-funciona": {
    title: "1. Cómo comenzar",
    body: "**TikTok Growth** es una comunidad para dar visibilidad a tus vídeos y descubrir a otros creadores.\n\n**Promociones:** envías tu enlace, el bot lo valida y lo publica en <#videos-publicados>. Los destacados pasan por aprobación.\n\n**Roles:** verifícate en <#verificacion> y elige en <#panel-de-roles>.\n\n**Reglas:** están en <#reglas>.\n\nEl bot no conoce tus likes, visualizaciones ni seguidores de TikTok.",
  },
  "tutorial-publicar": {
    title: "2. Cómo publicar un TikTok",
    body: "1. Abre TikTok.\n2. Elige un vídeo tuyo.\n3. Toca **Compartir → Copiar enlace**.\n4. Abre <#subir-tiktok>.\n5. Envía el enlace (o usa el botón **Enviar enlace**).\n6. Espera la validación.\n7. Consulta <#videos-publicados>.\n\nHay un tiempo de espera y un límite por ventana; los ves en <#panel-de-promociones>.",
  },
  "tutorial-apoyar": {
    title: "3. Cómo apoyar a otros miembros",
    body: "Explora <#videos-publicados> y <#videos-destacados>, abre los que te interesen y, **si quieres**, deja un comentario constructivo en <#comentarios-constructivos>: qué te gustó, qué mejorarías.\n\nNadie está obligado a dar likes, seguir ni comentar, y no se permiten intercambios.",
  },
  "tutorial-boosters": {
    title: "4. Cómo funcionan los Booster",
    body: "El bot detecta automáticamente cuándo impulsas el servidor y te asigna el rol **Booster**. Verás tus beneficios en <#beneficios-booster>. Si dejas de impulsar, los beneficios futuros se desactivan y tu historial se conserva.",
  },
  "tutorial-recompensas": {
    title: "5. Cómo ganar recompensas",
    body: "Registra tus contribuciones en <#panel-de-recompensas>: feedback constructivo, ayuda a nuevos miembros, revisión comunitaria y actividades. El staff las valida antes de sumar puntos; los reportes de spam válidos suman solos.\n\nCada **lunes a las 00:00** se cierra la semana. El primer puesto (con sorteo en caso de empate) gana una promoción especial sujeta a aprobación y tiene un plazo para reclamarla.\n\nLas capturas de likes o seguidores externos no dan puntos.",
  },
  "tutorial-tickets": {
    title: "6. Cómo crear un ticket",
    body: "Ve a <#crear-ticket> y pulsa el motivo. Se abre un canal privado que solo ven tú y el staff. Explica el problema con detalle. Al cerrarse recibirás una copia de la conversación.",
  },
  faq: {
    title: "❓ Preguntas frecuentes",
    body: "**¿Por qué no se publicó mi enlace?** Puede ser inválido, repetido, o estar en espera o en el límite.\n\n**¿El bot ve mis likes o seguidores?** No.\n\n**¿Tengo que apoyar a otros para publicar?** No.\n\n**¿Cómo destaco un vídeo?** Solicítalo en <#panel-de-promociones>; el staff lo aprueba.\n\n**¿Algo va mal?** Abre un ticket en <#crear-ticket>.",
  },
} as const;
export type TutorialKey = keyof typeof TUTORIALS;

export async function getTutorial(guildId: string, key: TutorialKey): Promise<{ title: string; body: string }> {
  const custom = await db.tutorialSetting.findUnique({ where: { guildId_key: { guildId, key } } });
  return custom ?? TUTORIALS[key];
}

export async function saveTutorial(guildId: string, key: TutorialKey, title: string, body: string): Promise<void> {
  await db.tutorialSetting.upsert({
    where: { guildId_key: { guildId, key } },
    create: { guildId, key, title, body },
    update: { title, body },
  });
}

/** Sustituye <#nombre-de-canal> por la mención real del canal configurado. */
export async function withChannelLinks(guildId: string, text: string): Promise<string> {
  const rows = await db.channelConfig.findMany({ where: { guildId } });
  return text.replace(/<#([a-z-]+)>/g, (_, key: string) => {
    const found = rows.find((r) => r.key === key);
    return found ? `<#${found.channelId}>` : `#${key}`;
  });
}
