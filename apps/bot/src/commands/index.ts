import type { Command } from "./types";
import { profile, config } from "./profile-commands";
import { balance, daily, work, gift, leaderboard } from "./economy-commands";
import { store } from "./store-commands";
import { subscribe, manage } from "./membership-commands";
import { ticket, verify } from "./support-commands";

/**
 * The full command surface.
 *
 * Deliberately short. Anything with more than two or three inputs, or that an
 * owner would want to revisit later, belongs in the dashboard instead — see
 * the design rule in the feature spec. Slash commands only; no legacy prefixes.
 */
export const commands: Command[] = [
  profile,
  leaderboard,
  balance,
  daily,
  work,
  gift,
  store,
  subscribe,
  manage,
  ticket,
  verify,
  config,
];

export const commandsByName = new Map(commands.map((command) => [command.data.name, command]));

export type { Command };
