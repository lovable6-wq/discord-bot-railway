import { createServer } from "node:http";
import { VERSION } from "./config/constants.js";

export interface Probes {
  discord: () => boolean;
  database: () => Promise<boolean>;
  ping: () => number;
  guilds: () => number;
}

export function startHealthServer(port: number, probes: Probes) {
  const server = createServer(async (req, res) => {
    const send = (code: number, body: object) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const path = req.url?.split("?")[0];
    if (path === "/health") {
      const discord = probes.discord();
      const database = await probes.database();
      return send(discord && database ? 200 : 503, { discord, database });
    }
    if (path === "/status" || path === "/") {
      return send(200, {
        uptime: Math.round(process.uptime()),
        ping: probes.ping(),
        version: VERSION,
        guilds: probes.guilds(),
      });
    }
    send(404, { error: "no encontrado" });
  });
  server.listen(port, "0.0.0.0");
  return server;
}
