import { Client, GatewayIntentBits, Partials, Events, ActivityType } from "discord.js";
import { env } from "./env";
import * as messageCreate from "./events/messageCreate";
import * as interactionCreate from "./events/interactionCreate";
import { guildEventBindings } from "./events/guild-events";
import { startScheduler } from "./scheduler";

/**
 * Gateway intents are requested narrowly — only what the modules actually need.
 *
 * MessageContent and GuildMembers are both privileged and must be enabled in
 * the Discord developer portal; without them XP, auto-mod, and welcomes cannot
 * work, so the bot fails loudly rather than running half-broken.
 */
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.GuildMember, Partials.Channel],
});

client.once(Events.ClientReady, (ready) => {
  console.log(`Signed in as ${ready.user.tag}`);
  console.log(`Serving ${ready.guilds.cache.size} guild(s)`);

  ready.user.setActivity({ name: "/config to set up", type: ActivityType.Listening });

  startScheduler(ready);
});

client.on(messageCreate.name, messageCreate.execute);
client.on(interactionCreate.name, interactionCreate.execute);

for (const binding of guildEventBindings) {
  // discord.js types each event's payload individually; the bindings table is
  // uniform, so this is the one place a cast is warranted.
  client.on(binding.event, binding.handler as (...args: unknown[]) => void);
}

client.on(Events.Error, (error) => console.error("Client error:", error));
client.on(Events.Warn, (warning) => console.warn("Client warning:", warning));

// An unhandled rejection should be visible, not silently swallowed by the
// gateway loop.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`\n${signal} received, shutting down.`);
  await client.destroy();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await client.login(env.discordToken);
} catch (error) {
  // An unwrapped rejection here would print a raw discord.js/undici stack
  // trace and take the whole `pnpm start` process group down with it
  // (including the dashboard, when the two run together). Fail with one
  // readable line and point at the tool that actually diagnoses the cause.
  console.error(`Could not sign in to Discord: ${(error as Error).message ?? error}`);
  console.error("Run `pnpm preflight` to check credentials and connectivity.");
  process.exit(1);
}
