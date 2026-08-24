# Discord Community Platform

All-in-one toolkit for paid communities and creator servers — memberships, engagement, and
retention. Built from [`docs/feature-spec.md`](docs/feature-spec.md) and
[`docs/ui-principles.md`](docs/ui-principles.md).

## Layout

```
platform/
├── packages/db/        Drizzle schema, migrations, and the shared client
├── apps/dashboard/     Next.js 16 owner dashboard + member-facing join page
└── apps/bot/           discord.js 14 gateway bot
```

Both apps depend only on `db`, which re-exports the drizzle query helpers so there is never a
second copy of the ORM in the tree.

## Requirements

- Node 20.12+ (built against 24.19)
- pnpm 11 (`corepack enable && corepack prepare pnpm@latest --activate`)
- PostgreSQL 16+

## Setup

```bash
pnpm install
cp .env.example .env
```

Start Postgres — either the bundled Docker service:

```bash
pnpm db:up
```

…or a local install, in which case point `DATABASE_URL` at it (the default in `.env.example`
assumes `localhost:5432`, the Docker service uses `5433`).

Then create the schema:

```bash
pnpm db:migrate
```

### Credentials

Fill these into `.env`. All three apps read this single root file — the dashboard loads it from
`next.config.ts` and the bot from `src/env.ts`, so there is only ever one copy of the secrets.

| Variable | Where it comes from |
|---|---|
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | [Discord developer portal](https://discord.com/developers/applications) → OAuth2 |
| `DISCORD_BOT_TOKEN` | Same app → Bot → Reset Token |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `STRIPE_SECRET_KEY` | [Stripe dashboard](https://dashboard.stripe.com/apikeys) |
| `STRIPE_CONNECT_CLIENT_ID` | Stripe → Settings → Connect → Platform settings |
| `STRIPE_WEBHOOK_SECRET` | `stripe listen --forward-to localhost:3000/api/stripe/webhook` |

Two **privileged gateway intents** must be enabled on the bot (Developer Portal → Bot):
**Server Members** and **Message Content**. Without them XP, auto-mod, and welcome messages
cannot work, and the bot will connect but sit silent.

Add these OAuth2 redirect URLs:

- `http://localhost:3000/api/auth/callback/discord`
- `http://localhost:3000/api/stripe/connect/callback` (in Stripe, not Discord)

## Running

```bash
pnpm dev                  # dashboard + bot together
pnpm dev:dashboard        # http://localhost:3000
pnpm dev:bot
```

On Windows, double-click `start.bat` instead: it installs dependencies on first run, starts the
bundled Postgres if Docker is available, migrates, builds the dashboard for production, and runs
both apps — no terminal required. For a production run from the command line, `pnpm build` then
`pnpm start` does the same without the interactive prompts.

Register slash commands — pass a guild id while developing, since global registration can take
up to an hour to propagate:

```bash
pnpm --filter bot deploy-commands <guildId>
```

## Verifying

```bash
pnpm typecheck            # all three packages
pnpm --filter db smoke    # data layer against real Postgres
```

The smoke test covers the parts that are easy to get subtly wrong: the conditional-update guard
that prevents overdrawing a balance, the ledger staying in step with the denormalised balance,
per-guild sequential case numbers, and cascade deletes. It creates and removes its own fixtures.

## Design notes

**Settings live in one JSONB column.** Module configuration is always read as a whole — one
dashboard page renders it, the bot caches it per guild — so a table per module would add
migrations without buying anything. Anything with per-member rows or money attached gets a real
table.

**Stripe Connect Standard, not owner API keys.** Owners connect their own Stripe account through
the same OAuth pattern as every other integration. Charges are created on *their* account with an
application fee for the platform, which means no funds held, no payout engine, and no KYC flow to
build. Subscriptions, trials, coupons, proration, and the customer portal are all native Stripe
objects rather than billing logic maintained here.

The one piece of genuinely custom billing logic is the **chargeback handler**: a
`charge.dispute.created` webhook revokes the Discord role immediately, because a disputed
lifetime role must never silently stay assigned.

**Failed payments do not pull the role straight away.** Stripe's Smart Retries get to run first;
access is only removed once Stripe gives up and the subscription moves to `unpaid`/`canceled`.
Yanking access on a first failure punishes an expired card.

**The economy is deterministic.** `/daily` and `/work` pay fixed amounts scaled by streak and
level. There is no randomised or odds-based reward anywhere, which keeps the product clear of
gambling grey zones and payment-processor risk. The single use of randomness is picking giveaway
winners — structurally different, since a giveaway has no loss mechanic.

**Protection state is in memory.** Anti-nuke and anti-raid count events in sliding windows per
guild. These are reactive protections; persisting the counters would cost more than re-deriving
them after a restart.

**The scheduler is a plain interval.** Ending giveaways, sending event reminders, and revoking
lapsed memberships are idempotent and low-volume, so a job queue would be infrastructure without
a payoff. A missed tick is picked up by the next one.

## Known gaps

Deliberately out of scope for v1, matching the spec's Deferred section: MEE6/Carl-bot migration,
dashboard staff roles and audit UI, multi-server switching, revenue analytics (Stripe's own
dashboard covers it), and localisation. Patreon/Twitch/YouTube sync has schema support
(`integrations`, `verifications`, `role_mappings`) but no provider clients yet.
