# TikTok Growth Bot 3.0

Bot de Discord (Node.js 22, TypeScript, discord.js 14, PostgreSQL, Prisma) para compartir vídeos de TikTok con apoyo **voluntario**. No exige likes, seguidores ni comentarios y no conoce métricas de TikTok.

## 1. Preparar Discord

1. [Developer Portal](https://discord.com/developers/applications) → tu aplicación → **Bot**.
2. Activa **Server Members Intent** (bienvenidas, Boosters, anti-raid) y **Message Content Intent** (enlaces en `#subir-tiktok`, anti-spam, transcripciones). Sin ellas el bot arranca, pero esas funciones quedan apagadas y Diagnóstico lo indica.
3. Invita el bot (scopes `bot` y `applications.commands`), cambiando `CLIENT_ID` por el Application ID:

```
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot+applications.commands&permissions=1479884926096
```

4. En Ajustes del servidor → Roles, coloca el rol del bot **por encima** de los roles que deba gestionar.

### Permisos

| Permiso | Para qué |
| --- | --- |
| Ver canales, Enviar mensajes, Leer historial | paneles, tarjetas, transcripciones |
| Gestionar canales y roles | instalación y tickets |
| Gestionar mensajes | retirar enlaces enviados y spam |
| Insertar enlaces, Adjuntar archivos, Comandos de aplicación | tarjetas, transcripciones, comandos |
| Aislar miembros (opcional) | aislamiento confirmado por el staff |
| Ver registro de auditoría (opcional) | detectar cambios administrativos masivos |
| Mencionar @everyone (opcional) | @everyone aprobada y menciones de roles |
| Hilos | poder negarlos en canales de solo lectura |

No pide **Administrador**. Crear reglas de AutoMod requiere además **Gestionar servidor**; concédelo solo si usarás ese botón. El bot no puede superar la jerarquía de roles ni ser propietario.

## 2. Desplegar en Railway

1. Añade una base **PostgreSQL** al proyecto.
2. En el servicio del bot define las variables:

| Variable | Obligatoria | Valor |
| --- | --- | --- |
| `DISCORD_TOKEN` | sí | token del bot |
| `DATABASE_URL` | sí | `${{Postgres.DATABASE_URL}}` |
| `DISCORD_GUILD_ID` | no | limita el bot a un servidor; vacío = todos en los que esté |
| `DISCORD_CLIENT_ID` | no | se detecta solo |
| `CONFIG_ROLE_ID` | no | si se define, solo ese rol y el propietario configuran el bot |
| `OWNER_IDS` | no | IDs con acceso total, separados por comas |
| `TIMEZONE` | no | `America/Mexico_City` por defecto |
| `LOG_LEVEL`, `NODE_ENV` | no | `info`, `production` |

3. Despliega. El `Dockerfile` compila, `npm start` aplica las migraciones y arranca; Railway comprueba `/health` y reinicia tras fallos (hasta 10 veces seguidas). Mantén **una sola réplica**.

## 3. Configurar el servidor

1. Ejecuta `/setup` → **CONFIGURAR SERVIDOR**. Verás el plan antes de cambiar nada.
2. Confirma. Repetirlo no duplica nada: reutiliza canales y roles con el mismo nombre y no borra. Los canales que ya existían conservan sus permisos salvo que elijas aplicarlos.
3. Administra todo desde `/panel` (Growth Control) o `#panel-de-configuracion`.

Comandos: `/setup`, `/panel`, `/help`, `/status`, `/sync`, `/emergency`. Los botones siguen funcionando tras reiniciar.

Administradores: propietario, permiso Administrador, `OWNER_IDS` o rol **Administrador**. **Moderador** y **Staff** atienden tickets, reportes y validaciones.

## 4. Cómo se comporta

- **Bienvenida:** tarjeta con la foto de perfil, un meme al azar de `assets/memes` (CC0, ver `assets/CREDITS.md`) y un sticker del servidor.

- **Promociones:** 2 min de espera y 4 cada 8 h por defecto; un vídeo no se publica dos veces. Las destacadas requieren consentimiento del creador y aprobación de un administrador.
- **Boosters:** rol y beneficios automáticos; el historial se conserva.
- **@everyone:** máximo una por semana, con vista previa y aprobación.
- **Recompensas:** cierre el lunes a las 00:00, empate por sorteo registrado, 48 h para reclamar y hasta 3 reasignaciones. Los puntos se corrigen con movimientos compensatorios.
- **Anti-raid:** sube solo hasta *Alerta*; *Emergencia* la activa una persona. Nunca expulsa ni banea.
- **Dyno y MEE6:** solo enlaces, guía y detección de presencia; se configuran en sus propios paneles.

## 5. Mantenimiento

- Cada 10 min se revisan canales, roles y paneles y se recrea lo que falte, sin borrar.
- Growth Control → **Diagnóstico** muestra permisos, intents y tareas fallidas.
- Los registros salen en los logs de Railway (JSON) y en `#logs`, `#logs-staff`, `#alertas-seguridad`.
- Las tareas programadas se guardan en PostgreSQL y se reanudan tras un reinicio.

### Respaldo y restauración

La base no contiene tokens. Desde tu equipo, con la URL pública de la base en `DATABASE_URL`:

```sh
npm ci && npm run build
npm run backup                                   # crea backups/growth-FECHA.json.gz
npm run restore -- backups/growth-FECHA.json.gz  # sobre una base migrada; inserta lo que falte
```

Para una copia completa de PostgreSQL usa `pg_dump -Fc "$DATABASE_URL" -f growth.dump` y `pg_restore -d "$DATABASE_URL" --clean growth.dump` (esto último sobrescribe). Los respaldos contienen mensajes de tickets: guárdalos en privado.

## 6. Desarrollo y pruebas

```sh
npm ci
docker compose up -d
docker compose exec db createdb -U postgres growth_test
npm run build && npm test
```

Las pruebas usan PostgreSQL real y un Discord simulado: instalación y repetición, permisos insuficientes, enlaces, duplicados, cooldown y límite, Boosters, tickets, recompensas y empates, menciones, emergencia, tareas tras reinicio, reconexión de base, respaldo y todos los botones y formularios. No sustituyen una prueba en un servidor real: la reconexión con Discord la gestiona discord.js y el reinicio en Railway depende de la plataforma.

## Estructura

```
src/bot        router de interacciones, permisos, salud, tareas
src/commands   comandos esenciales
src/events     eventos del Gateway
src/modules    setup, panels, roles, promotions, boosters, announcements,
               tutorials, tickets, rewards, security, integrations, logs, maintenance
src/database · services · config · utils · scripts
prisma/        esquema y migraciones
tests/
```
