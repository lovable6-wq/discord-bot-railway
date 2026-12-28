# Bot de Discord para Railway

Incluye estos comandos:
- `.help`
- `.hora`
- `.ping`

## 1. Configura Discord
1. Entra a https://discord.com/developers/applications y abre tu aplicación.
2. En **Bot**, crea el bot si todavía no existe y copia su token.
3. En **Bot > Privileged Gateway Intents**, activa **Message Content Intent**.
4. Invita el bot a tu servidor con los permisos necesarios para ver canales y enviar mensajes.

## 2. Sube el proyecto a GitHub
Descomprime este ZIP y sube todos sus archivos a un repositorio de GitHub.

## 3. Despliega en Railway
1. En Railway, crea un proyecto y selecciona **Deploy from GitHub repo**.
2. Elige el repositorio.
3. Abre **Variables** y añade:
   - Nombre: `DISCORD_TOKEN`
   - Valor: el token de tu bot
4. Railway detectará Node.js y ejecutará `npm start`.

## 4. Comprueba que funciona
Cuando los registros indiquen `Bot iniciado correctamente`, prueba `.help`, `.hora` o `.ping` en tu servidor.

## Importante
- Nunca publiques el token ni lo subas a GitHub. Si se filtra, regénéralo desde el Developer Portal.
- El bot solo estará activo mientras el servicio de Railway esté desplegado y tu plan/uso permita mantenerlo ejecutándose. Ningún ZIP puede garantizar alojamiento gratuito o disponibilidad eterna.
- Para que `.help`, `.hora` y `.ping` funcionen, activa **Message Content Intent** en el Developer Portal.
