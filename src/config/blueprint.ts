/** Estructura que el instalador garantiza en el servidor. */
export type Access =
  | "public" // visible para todos, solo lectura
  | "verification" // visible para quien aún no está verificado
  | "readonly" // miembros verificados, solo lectura
  | "chat" // miembros verificados, pueden escribir
  | "booster"
  | "staff"
  | "logs";

export interface ChannelSpec {
  key: string;
  access: Access;
  topic: string;
  label: string;
}

export interface CategorySpec {
  key: string;
  name: string;
  channels: ChannelSpec[];
}

/** El nombre visible termina en «・clave», así el instalador lo reconoce aunque se decore. */
const ch = (key: string, deco: string, access: Access, topic: string): ChannelSpec => {
  const [icon, han] = deco.split(" ");
  return { key, access, topic, label: `「${icon}」${han}・${key}` };
};

export const CATEGORIES: CategorySpec[] = [
  {
    key: "cat-info",
    name: "⛩️・資訊・INFORMACIÓN",
    channels: [
      ch("bienvenida", "👋 歡迎", "public", "Bienvenida a TikTok Growth"),
      ch("reglas", "📜 規則", "public", "Reglas de la comunidad"),
      ch("anuncios", "📢 公告", "public", "Anuncios oficiales"),
      ch("como-funciona", "🧭 指南", "public", "Guía de uso"),
      ch("tutorial-promocionar", "🎓 教學", "public", "Cómo publicar un TikTok"),
      ch("preguntas-frecuentes", "❓ 問答", "public", "Preguntas frecuentes"),
      ch("estado-del-servidor", "📡 狀態", "public", "Estado del bot y del servidor"),
    ],
  },
  {
    key: "cat-panels",
    name: "🎛️・面板・PANELES",
    channels: [
      ch("panel-de-roles", "🎭 角色", "readonly", "Gestiona tus roles"),
      ch("panel-de-notificaciones", "🔔 通知", "readonly", "Elige tus avisos"),
      ch("panel-de-promociones", "🚀 推廣", "readonly", "Tus promociones"),
      ch("panel-de-recompensas", "🏆 獎勵", "readonly", "Puntos y clasificación"),
      ch("panel-de-configuracion", "⚙️ 設定", "staff", "Growth Control"),
    ],
  },
  {
    key: "cat-tiktok",
    name: "🎵・抖音・TIKTOK",
    channels: [
      ch("subir-tiktok", "📤 上傳", "chat", "Envía aquí el enlace de tu TikTok"),
      ch("videos-publicados", "🎬 影片", "readonly", "Vídeos de la comunidad"),
      ch("videos-destacados", "⭐ 精選", "readonly", "Vídeos destacados"),
      ch("promociones-especiales", "💎 特別", "readonly", "Promociones especiales aprobadas"),
    ],
  },
  {
    key: "cat-boosters",
    name: "💖・贊助・BOOSTERS",
    channels: [
      ch("beneficios-booster", "🎁 福利", "booster", "Tus beneficios Booster"),
      ch("promociones-booster", "💖 助推", "booster", "Promociones Booster"),
      ch("anuncios-booster", "📣 快訊", "booster", "Anuncios para Boosters"),
    ],
  },
  {
    key: "cat-community",
    name: "🏮・社群・COMUNIDAD",
    channels: [
      ch("conversacion", "💬 聊天", "chat", "Charla general"),
      ch("comentarios-constructivos", "📝 建議", "chat", "Feedback voluntario y respetuoso"),
    ],
  },
  {
    key: "cat-support",
    name: "🎫・支援・SOPORTE",
    channels: [
      ch("crear-ticket", "🎫 工單", "readonly", "Abre un ticket privado"),
      ch("tickets-staff", "🧰 客服", "staff", "Gestión de tickets"),
    ],
  },
  {
    key: "cat-security",
    name: "🛡️・安全・SEGURIDAD",
    channels: [
      ch("verificacion", "✅ 驗證", "verification", "Verifícate para acceder"),
      ch("alertas-seguridad", "🚨 警報", "staff", "Alertas de seguridad"),
      ch("logs", "📁 紀錄", "logs", "Registro del bot"),
      ch("logs-staff", "🗂️ 管理", "staff", "Acciones del staff"),
    ],
  },
];

export const ALL_CHANNELS = CATEGORIES.flatMap((c) => c.channels.map((channel) => ({ ...channel, category: c.key })));

export type Perm =
  | "ViewChannel" | "SendMessages" | "ReadMessageHistory" | "ManageChannels" | "ManageRoles" | "ManageMessages"
  | "EmbedLinks" | "AttachFiles" | "UseApplicationCommands" | "ModerateMembers" | "ViewAuditLog"
  | "MentionEveryone" | "AddReactions" | "CreatePublicThreads" | "CreatePrivateThreads" | "SendMessagesInThreads"
  | "KickMembers" | "BanMembers" | "Administrator" | "ManageGuild" | "ManageWebhooks";

export const BOT_PERMISSIONS: { perm: Perm; reason: string; optional?: boolean }[] = [
  { perm: "ViewChannel", reason: "ver los canales" },
  { perm: "SendMessages", reason: "publicar paneles y tarjetas" },
  { perm: "ReadMessageHistory", reason: "actualizar paneles y crear transcripciones" },
  { perm: "ManageChannels", reason: "crear canales, categorías y tickets" },
  { perm: "ManageRoles", reason: "crear y asignar roles y permisos de canal" },
  { perm: "ManageMessages", reason: "retirar enlaces enviados y spam" },
  { perm: "EmbedLinks", reason: "mostrar tarjetas" },
  { perm: "AttachFiles", reason: "adjuntar transcripciones" },
  { perm: "UseApplicationCommands", reason: "usar comandos" },
  { perm: "ModerateMembers", reason: "aislar temporalmente tras confirmación del staff", optional: true },
  { perm: "ViewAuditLog", reason: "detectar cambios administrativos sospechosos", optional: true },
  { perm: "MentionEveryone", reason: "publicar la mención @everyone aprobada y mencionar roles", optional: true },
];

export interface RoleSpec {
  key: string;
  name: string;
  color: number;
  hoist: boolean;
  permissions: Perm[];
}

const role = (key: string, name: string, color: number, hoist: boolean, permissions: Perm[] = []): RoleSpec => ({ key, name, color, hoist, permissions });

/** Orden de mayor a menor jerarquía. */
export const ROLES: RoleSpec[] = [
  role("admin", "Administrador", 0xe74c3c, true, ["ManageChannels", "ManageRoles", "ManageMessages", "ModerateMembers", "ViewAuditLog"]),
  role("moderator", "Moderador", 0x3498db, true, ["ManageMessages", "ModerateMembers"]),
  role("staff", "Staff", 0x1abc9c, true, ["ManageMessages"]),
  role("booster", "Booster", 0xf47fff, true),
  role("promoter", "Promotor", 0xfe2c55, false),
  role("notify-tiktok", "Avisos TikTok", 0x25f4ee, false),
  role("notify-general", "Avisos generales", 0x95a5a6, false),
  role("verified", "Verificado", 0x2ecc71, false),
  role("member", "Miembro", 0xbdc3c7, false),
];

/** Roles que un miembro puede ponerse y quitarse solo. */
export const SELF_ROLES = ["promoter", "notify-tiktok", "notify-general"] as const;

/** Permisos peligrosos que se retiran a @everyone. */
export const EVERYONE_FORBIDDEN: Perm[] = [
  "Administrator", "ManageChannels", "ManageRoles", "ManageGuild", "ManageWebhooks",
  "KickMembers", "BanMembers", "MentionEveryone", "ManageMessages",
];
