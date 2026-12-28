import { pino } from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  base: undefined,
  messageKey: "message",
  formatters: { level: (label) => ({ level: label }) },
  redact: ["token", "*.token", "password", "*.password", "DATABASE_URL", "DISCORD_TOKEN"],
});
