export const INTEGRATIONS = {
  dyno: {
    name: "Dyno",
    description: "Moderación, auto-moderación y registros.",
    url: "https://dyno.gg/",
    botId: "155149108183695360",
    permissions: "Ver canales, enviar mensajes, gestionar mensajes y aislar miembros. No necesita Administrador.",
    install: "Abre el enlace, pulsa invitar, elige el servidor y revisa los permisos antes de aceptar.",
    configure: "Configúralo en su panel web. Evita duplicar el anti-spam: si Dyno borra spam, desactiva «borrar spam» en Anti-Raid o en Dyno.",
  },
  mee6: {
    name: "MEE6",
    description: "Moderación, niveles y bienvenidas.",
    url: "https://mee6.xyz/",
    botId: "159985870458322944",
    permissions: "Ver canales, enviar mensajes y gestionar mensajes. No necesita Administrador.",
    install: "Abre el enlace, inicia sesión con Discord, elige el servidor y ajusta los permisos.",
    configure: "Configúralo en su panel web. Desactiva sus bienvenidas si usas las de TikTok Growth.",
  },
  automod: {
    name: "Discord AutoMod",
    description: "Filtro nativo de Discord: bloquea spam y menciones masivas antes de que se publiquen.",
    url: "https://support.discord.com/hc/es/articles/4421269296535",
    botId: null,
    permissions: "Para crear reglas desde el bot hace falta «Gestionar servidor».",
    install: "No se instala: viene con Discord.",
    configure: "Botón «Crear reglas AutoMod», o Ajustes del servidor → AutoMod.",
  },
} as const;
export type IntegrationKey = keyof typeof INTEGRATIONS;
