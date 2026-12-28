# 𝐍𝐎𝐗 𝐂𝐑𝐄𝐖 · bot de Discord

La especificación completa está en `docs/ESPECIFICACION.md`. Se construye por fases; **esta versión es la Fase 1**: auto-setup, roles, canales y verificación.

## Preparar Discord
1. [Developer Portal](https://discord.com/developers/applications) → Bot: activa **Server Members Intent** y **Message Content Intent**.
2. Invita el bot con los scopes `bot` y `applications.commands` y el permiso Administrador.
3. Sube el rol del bot justo debajo del rol Owner.

## Railway
Añade PostgreSQL y define en el servicio del bot `DISCORD_TOKEN` y `DATABASE_URL=${{Postgres.DATABASE_URL}}` (con el nombre real del servicio de base de datos). El resto de variables de `.env.example` son opcionales. Cada push a `main` despliega; en los logs debe aparecer **Setup completado**.

Las tablas viven en el esquema `nox`. Las del bot anterior (esquema `public`) no se borran.

`railway.json` usa `npm run build` como comando de build: Railpack ya ejecuta `npm ci` al instalar.

## Qué hace el setup
- Crea lo que falta (19 roles, 6 categorías, 13 canales, paneles y AutoMod nativo); no borra ni duplica.
- **Quita «Mention Everyone»** a todos los roles y overwrites salvo Owner, Admin y el bot.
- No cambia permisos de ver canales que no creó; los avisa en `📋・ʟᴏɢs` para que los revises.
- Si adopta un rol o canal con el mismo nombre, le aplica los permisos de la especificación.
- Se repite cada 30 minutos para reparar.

## Sin Administrador
Permisos mínimos de la Fase 1: ver canales, enviar mensajes, insertar enlaces, leer historial, gestionar canales, roles, mensajes y servidor (AutoMod), expulsar miembros y mencionar @everyone (necesario para poder quitarlo o concederlo).

## Comandos
`/panel`, `/help`, `/status`, `/setup` (Owner), `/reparar` (Admin).

## Desarrollo
```sh
npm ci
docker compose up -d
export DATABASE_URL=postgresql://postgres:localdev@localhost:5433/nox_test
npx prisma migrate deploy
npm run lint && npm run build && npm test
```

## Guía del staff (Fase 1)
- Revisiones de cuentas nuevas o sospechosas: llegan a `🎛️・ᴄᴏɴᴛʀᴏʟ` (Aprobar, Rechazar, Expulsar).
- NOX CONTROL (mismo canal): reparar, expulsión a las 24 h sin verificar (apagada por defecto), actualizar resumen.
- La revisión forzada durante anti-raid llega con la Fase 4.
