import { REST, Routes } from "discord.js";
import { env } from "./env";
import { commands } from "./commands";

/**
 * Registers slash commands with Discord.
 *
 * Run with a guild id for instant registration while developing:
 *   pnpm deploy-commands <guildId>
 *
 * With no argument the commands register globally, which Discord may take up
 * to an hour to roll out.
 */
const guildId = process.argv[2];
const rest = new REST().setToken(env.discordToken);
const body = commands.map((command) => command.data.toJSON());

const route = guildId
  ? Routes.applicationGuildCommands(env.discordClientId, guildId)
  : Routes.applicationCommands(env.discordClientId);

try {
  console.log(`Registering ${body.length} commands ${guildId ? `to guild ${guildId}` : "globally"} ...`);
  await rest.put(route, { body });
  console.log("Commands registered:");
  for (const command of commands) {
    console.log(`  /${command.data.name} — ${command.data.description}`);
  }
  process.exit(0);
} catch (error) {
  console.error("Failed to register commands:", error);
  process.exit(1);
}
