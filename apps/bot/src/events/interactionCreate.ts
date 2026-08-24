import {
  Events,
  MessageFlags,
  type Interaction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
  type ButtonInteraction,
} from "discord.js";
import { db, tickets, eq, MODULE_PLAN, planAllows } from "db";
import { commandsByName } from "../commands";
import { STORE_SELECT_ID, handleStorePurchase } from "../commands/store-commands";
import { CLOSE_TICKET_ID } from "../commands/support-commands";
import { getGuildConfig } from "../settings";

export const name = Events.InteractionCreate;

export async function execute(interaction: Interaction): Promise<void> {
  if (interaction.isChatInputCommand()) return handleCommand(interaction);

  if (interaction.isStringSelectMenu() && interaction.customId === STORE_SELECT_ID) {
    return handleStoreSelect(interaction);
  }

  if (interaction.isButton() && interaction.customId.startsWith(CLOSE_TICKET_ID)) {
    return handleTicketClose(interaction);
  }
}

async function handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const command = commandsByName.get(interaction.commandName);
  if (!command) return;

  if (!interaction.guildId) {
    await interaction.reply({
      content: "This command only works inside a server.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // One central gate for module + plan checks, so no command repeats it.
  if (command.module) {
    const { settings, plan } = await getGuildConfig(interaction.guildId);

    if (!settings.modules[command.module]) {
      await interaction.reply({
        content: `The ${command.module} module is turned off in this server.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!planAllows(plan, MODULE_PLAN[command.module])) {
      await interaction.reply({
        content: `This server's plan does not include ${command.module}.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    console.error(`Command /${interaction.commandName} failed:`, error);

    // Never leave an interaction hanging — Discord shows "the application did
    // not respond", which reads as a broken bot.
    const message = {
      content: "Something went wrong running that command.",
      flags: MessageFlags.Ephemeral as const,
    };
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(message).catch(() => {});
    } else {
      await interaction.reply(message).catch(() => {});
    }
  }
}

async function handleStoreSelect(interaction: StringSelectMenuInteraction): Promise<void> {
  if (!interaction.guildId) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const itemId = interaction.values[0];
  const result = await handleStorePurchase(interaction.guildId, interaction.user.id, itemId);

  if (result.ok && result.grantRoleId) {
    const guild = interaction.guild;
    const member = await guild?.members.fetch(interaction.user.id).catch(() => null);
    await member?.roles
      .add(result.grantRoleId, "Store purchase")
      .catch(() => {
        // The role sits above the bot, or was deleted. The purchase still
        // stands; staff can grant it manually.
      });
  }

  await interaction.editReply(result.message);
}

async function handleTicketClose(interaction: ButtonInteraction): Promise<void> {
  const ticketId = interaction.customId.split(":")[2];
  if (!ticketId || !interaction.guildId) return;

  const [record] = await db.select().from(tickets).where(eq(tickets.id, ticketId)).limit(1);
  if (!record || record.status === "closed") {
    await interaction.reply({
      content: "This ticket is already closed.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Only the opener or a staff member may close.
  const member = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
  const { settings } = await getGuildConfig(interaction.guildId);
  const isStaff =
    member?.permissions.has("ManageMessages") ||
    settings.tickets.supportRoleIds.some((roleId) => member?.roles.cache.has(roleId));

  if (record.userId !== interaction.user.id && !isStaff) {
    await interaction.reply({
      content: "Only the person who opened this ticket, or a staff member, can close it.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await db
    .update(tickets)
    .set({ status: "closed", closedBy: interaction.user.id, closedAt: new Date() })
    .where(eq(tickets.id, ticketId));

  await interaction.reply({ content: `Ticket closed by <@${interaction.user.id}>.` });

  // Archiving keeps the thread readable but out of the active list.
  const thread = interaction.channel;
  if (thread?.isThread()) {
    await thread.setArchived(true, "Ticket closed").catch(() => {});
  }
}
