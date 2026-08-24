import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  ActionRowBuilder,
  StringSelectMenuBuilder,
} from "discord.js";
import {
  db,
  storeItems,
  storePurchases,
  currencyLedger,
  members,
  eq,
  and,
  count,
  asc,
  sql,
} from "db";
import type { Command } from "./types";
import { getGuildConfig } from "../settings";
import { ensureMember, formatCurrency } from "../modules/economy";
import { env } from "../env";

const BLURPLE = 0x5865f2;

/** Custom id prefix the interaction router matches on. */
export const STORE_SELECT_ID = "store:buy";

export const store: Command = {
  module: "store",
  data: new SlashCommandBuilder()
    .setName("store")
    .setDescription("Browse and buy items with your currency"),
  async execute(interaction) {
    const guildId = interaction.guildId!;
    const { settings } = await getGuildConfig(guildId);

    const items = await db
      .select()
      .from(storeItems)
      .where(and(eq(storeItems.guildId, guildId), eq(storeItems.active, true)))
      .orderBy(asc(storeItems.position), asc(storeItems.price))
      // Discord select menus cap at 25 options.
      .limit(25);

    if (items.length === 0) {
      await interaction.reply({
        content: `The store is empty. An admin can add items from the dashboard: ${env.appUrl}/servers/${guildId}/economy`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await ensureMember(guildId, interaction.user.id, settings.economy.startingBalance);
    const [member] = await db
      .select({ balance: members.balance })
      .from(members)
      .where(and(eq(members.guildId, guildId), eq(members.userId, interaction.user.id)))
      .limit(1);

    const { currencyName, currencyEmoji } = settings.economy;

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setTitle("Server store")
      .setDescription(
        items
          .map((item) => {
            const stock =
              item.stock === null ? "" : item.stock > 0 ? ` · ${item.stock} left` : " · sold out";
            return `**${item.name}** — ${currencyEmoji} ${item.price.toLocaleString()}${stock}\n${item.description ?? ""}`;
          })
          .join("\n\n"),
      )
      .setFooter({
        text: `Your balance: ${(member?.balance ?? 0).toLocaleString()} ${currencyName}`,
      });

    const affordable = items.filter(
      (item) => (item.stock === null || item.stock > 0) && item.price <= (member?.balance ?? 0),
    );

    const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
    if (affordable.length > 0) {
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(STORE_SELECT_ID)
            .setPlaceholder("Buy an item")
            .addOptions(
              affordable.map((item) => ({
                label: item.name.slice(0, 100),
                description: `${item.price.toLocaleString()} ${currencyName}`.slice(0, 100),
                value: item.id,
              })),
            ),
        ),
      );
    }

    await interaction.reply({
      embeds: [embed],
      components,
      flags: MessageFlags.Ephemeral,
    });
  },
};

/**
 * Completes a store purchase.
 *
 * Called by the interaction router when a member picks from the select menu.
 * Stock and balance are both re-checked here — the menu was rendered from a
 * snapshot that may be seconds old.
 */
export async function handleStorePurchase(
  guildId: string,
  userId: string,
  itemId: string,
): Promise<{ ok: boolean; message: string; grantRoleId?: string }> {
  const { settings } = await getGuildConfig(guildId);
  const { currencyName, currencyEmoji } = settings.economy;

  const [item] = await db
    .select()
    .from(storeItems)
    .where(and(eq(storeItems.id, itemId), eq(storeItems.guildId, guildId)))
    .limit(1);

  if (!item || !item.active) {
    return { ok: false, message: "That item is no longer available." };
  }

  if (item.stock !== null && item.stock <= 0) {
    return { ok: false, message: "That item is sold out." };
  }

  if (item.perMemberLimit > 0) {
    const [owned] = await db
      .select({ value: count() })
      .from(storePurchases)
      .where(
        and(
          eq(storePurchases.guildId, guildId),
          eq(storePurchases.userId, userId),
          eq(storePurchases.itemId, itemId),
        ),
      );
    if ((owned?.value ?? 0) >= item.perMemberLimit) {
      return { ok: false, message: "You have already bought this as many times as allowed." };
    }
  }

  // Debit, decrement stock, and record the purchase together so a failure
  // cannot leave a member charged for nothing. The balance check lives inside
  // the UPDATE so two simultaneous purchases cannot both pass it.
  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(members)
      .set({ balance: sql`${members.balance} - ${item.price}`, updatedAt: new Date() })
      .where(
        and(
          eq(members.guildId, guildId),
          eq(members.userId, userId),
          sql`${members.balance} >= ${item.price}`,
        ),
      )
      .returning({ balance: members.balance });

    if (!updated) return null;

    if (item.stock !== null) {
      await tx
        .update(storeItems)
        .set({ stock: item.stock - 1, updatedAt: new Date() })
        .where(eq(storeItems.id, itemId));
    }

    await tx.insert(storePurchases).values({
      guildId,
      userId,
      itemId,
      pricePaid: item.price,
    });

    // Every balance movement is mirrored into the ledger, including this one —
    // otherwise a member's history would have unexplained gaps.
    await tx.insert(currencyLedger).values({
      guildId,
      userId,
      amount: -item.price,
      balanceAfter: updated.balance,
      reason: "store_purchase",
      meta: { itemId, itemName: item.name },
    });

    return updated.balance;
  });

  if (result === null) {
    return {
      ok: false,
      message: `You need ${formatCurrency(item.price, currencyName, currencyEmoji)} for that.`,
    };
  }

  const payload = item.payload as { roleId?: string; instructions?: string };

  return {
    ok: true,
    grantRoleId: item.type === "role" ? payload.roleId : undefined,
    message:
      `You bought **${item.name}** for ${formatCurrency(item.price, currencyName, currencyEmoji)}. ` +
      `Balance: **${result.toLocaleString()}**.` +
      (payload.instructions ? `\n\n${payload.instructions}` : ""),
  };
}
