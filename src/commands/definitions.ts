import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

const admin = (name: string, description: string) =>
  new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);

export const COMMANDS = [
  new SlashCommandBuilder().setName("panel").setDescription("Abre tu panel"),
  new SlashCommandBuilder().setName("help").setDescription("Cómo usar el bot"),
  new SlashCommandBuilder().setName("status").setDescription("Estado del bot"),
  admin("setup", "Configura el servidor (Owner)"),
  admin("reparar", "Crea lo que falte sin borrar nada (Admin)"),
].map((c) => c.toJSON());
