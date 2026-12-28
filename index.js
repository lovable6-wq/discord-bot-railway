const { Client, GatewayIntentBits, Events } = require("discord.js");

const token = process.env.DISCORD_TOKEN;

if (!token) {
  console.error("Falta la variable DISCORD_TOKEN en Railway > Variables.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Bot iniciado correctamente como ${readyClient.user.tag}`);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.content.startsWith(".")) return;

  const command = message.content.slice(1).trim().toLowerCase();

  if (command === "help") {
    await message.reply(
      "**Comandos disponibles**\\n" +
      "`.help` - muestra esta ayuda\\n" +
      "`.hora` - muestra la hora actual\\n" +
      "`.ping` - comprueba la conexión"
    );
  }

  if (command === "hora") {
    const now = new Date();
    const time = new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Mexico_City",
      dateStyle: "long",
      timeStyle: "medium"
    }).format(now);

    await message.reply(`La fecha y hora de Ciudad de México es: **${time}**`);
  }

  if (command === "ping") {
    await message.reply(`Pong. Latencia: **${client.ws.ping} ms**`);
  }
});

client.on(Events.Error, (error) => {
  console.error("Error del cliente de Discord:", error);
});

process.on("unhandledRejection", (error) => {
  console.error("Promesa rechazada sin manejar:", error);
});

client.login(token).catch((error) => {
  console.error("No se pudo iniciar sesión en Discord:", error);
  process.exit(1);
});
