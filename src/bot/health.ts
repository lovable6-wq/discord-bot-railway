import { createServer } from "node:http";
import { databaseOk } from "../database/client.js";

export interface HealthState {
  discord: () => boolean;
  detail: () => { bot?: string; guilds: number; problems: string[] };
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** /health para Railway y una página de estado sin datos sensibles. */
export function startHealthServer(port: number, state: HealthState) {
  const server = createServer(async (req, res) => {
    const database = await databaseOk();
    const discord = state.discord();
    const healthy = database && discord;
    if (req.url?.startsWith("/health")) {
      res.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: healthy ? "ok" : "degraded", database, discord, uptime: Math.round(process.uptime()) }));
      return;
    }
    const d = state.detail();
    const item = (ok: boolean, label: string) => `<li>${ok ? "🟢" : "🔴"} ${label}</li>`;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>TikTok Growth Bot</title>
<style>body{font:16px system-ui;background:#111214;color:#eee;display:grid;place-items:center;min-height:90vh;margin:0}main{max-width:460px;padding:24px}h1{color:#fe2c55}ul{list-style:none;padding:0;line-height:2}p{color:#aaa}</style>
<main><h1>TikTok Growth Bot 3.0</h1><ul>${item(discord, discord ? `Discord: ${escape(d.bot ?? "")} en ${d.guilds} servidor(es)` : "Discord: desconectado")}${item(database, "PostgreSQL")}</ul>
${d.problems.map((p) => `<p>⚠️ ${escape(p)}</p>`).join("")}<p>El bot se administra dentro de Discord con /setup y /panel.</p></main>`);
  });
  server.listen(port, "0.0.0.0");
  return server;
}
