# All-in-One Discord Community Platform — Feature Compilation

**Positioning:** The all-in-one toolkit for paid communities and creator servers — payment/subscriber sync, engagement, and retention, without the music-bot chaos or gambling grey zones.

---

## Core Infrastructure ("The Bones")

- **Discord OAuth login** — primary account identity, pulls server list/permissions
- **Web dashboard** — Next.js control panel, no slash-command config needed
- **Platform connections hub** — Stripe, Patreon, Twitch, YouTube (each own OAuth flow, connection status indicator)
- **Two-tier verification** — owner connects the integration; individual members verify their own account to prove subscriber/tier status
- **Role mapping UI** — map external tiers (Patreon/Stripe/Twitch) → Discord roles, dropdown-based
- **Scheduled sync jobs** — poll for tier changes/cancellations, auto-update roles, log to audit trail
- **Billing** — Stripe subscription (your revenue), managed via Stripe Customer Portal

---

## Feature Modules (Toggleable Per Server)

### 1. Levels / XP
- XP from messages (rate-limited), reactions, voice time, daily check-ins
- Level curve with auto-role milestones
- Streaks (daily check-in, resets on miss, bonus XP for length)
- Leaderboard (weekly + all-time)

### 2. Economy / Currency
- Custom currency name + emoji, fully branded per server
- Earned via activity, daily claims, quests, referrals, milestones
- Deterministic rewards only — **no randomized/odds-based mechanics** (avoids gambling grey zones)
- Member-to-member trading/gifting

### 3. Store
- Spend currency on: custom roles, cosmetic perks, channel access, real rewards (owner-defined — e.g. "500 coins = 1:1 call")
- Requires Economy module enabled

### 4. Jobs / Passive Income
- "Work" command on cooldown, low-variance/non-random rewards
- Optional light investment mechanic (grows over time, not chance-based)

### 5. Giveaways
- Owner-funded or currency-entry giveaways
- Random or owner-picked winner from entries (structurally distinct from gambling — no loss mechanic)

### 6. Server Memberships (Native, Not Just External Sync)
- Owner sells role-gated access **directly through the bot**, independent of Patreon/Stripe as external platforms
- **Subscription roles** — recurring monthly/annual payment → role assigned, auto-removed on lapse
- **One-time payment roles** — pay once, keep role forever (lifetime access, single-purchase perks)
- Payment processed via Stripe under the hood, but presented as a native "buy role" flow inside Discord/dashboard — no separate Patreon page needed
- This is your wedge against Patreon-Discord linking: owner doesn't need a third-party platform at all if they don't want one

---

## Payments & Monetization Infrastructure

**Simplified to: Stripe Connect Standard, via the same OAuth pattern already used for Patreon/Twitch/YouTube.** Owner clicks "Connect with Stripe" in the Platform Connections hub, same as any other integration — no separate onboarding flow to design, no custom KYC UI to build (Stripe hosts that on the owner's own account if it's ever needed). We call the Payment Intents API on the owner's behalf with a `Stripe-Account` header and take a flat `application_fee_amount` — a few lines of code, not a new subsystem.

Everything else here leans on Stripe's own hosted objects instead of custom logic, on purpose:
- **Subscriptions, trials, coupons, proration** — native Stripe Subscription/Coupon objects; no custom billing engine to build.
- **Member self-serve management** — Stripe's hosted Customer Portal (`billingPortal.sessions.create`), linked from `/manage` below. One API call, not a UI we design.
- **Refunds** — handled through the owner's own Stripe dashboard for v1; no in-app refund-policy config yet.
- **Chargebacks** — the one piece of custom logic worth building now: a `charge.dispute.created` webhook auto-revokes the associated Discord role. A disputed lifetime role silently staying assigned is a real problem, not a nice-to-have.
- **Failed payments** — Stripe's own Smart Retries handles the retry cadence; we just listen for the final `invoice.payment_failed` to remove the role and fire the win-back DM already planned.

---

## Premium / "Meat" Features

### Branding & Customization
- Custom bot avatar/name or embed branding per server
- Auto-generated custom welcome banners (name + avatar on branded template)
- Custom level-up cards and `/profile` cards
- Server-branded currency icon/name throughout UI

### Onboarding
- Multi-step interactive onboarding (buttons/dropdowns, not walls of text)
- Application/screening forms with mod-review queue (for gated/paid communities)
- Automated DM sequence (day 1 welcome → day 3 tips → day 7 check-in)

### Moderation & Trust
- **Free:** Anti-nuke (mass-ban/mass-channel-delete detection, permission-change alerts), anti-raid (mass-join detection), basic auto-mod (spam/link/invite filter, banned word list) — reactive, event-driven, minimal storage
- **Premium:** Full case history per user in dashboard, anti-alt (min. account age, verification gate), audit-log search/export

### Ticketing / Support
- "Open a ticket" button → private thread with member + mods
- Ticket transcripts saved, viewable in dashboard

### Events & Scheduling
- Synced to Discord native Scheduled Events
- RSVP tracking, automated reminder pings
- Recurring event templates (weekly calls/streams)

### Retention & Lifecycle Automation
- Churn alerts (inactive 14+ days flagged in dashboard)
- Automated re-engagement DM flow
- Payment-failure win-back flow before member is removed
- Cohort retention tracking (by join-week)

### Notifications
- Cross-post one message to multiple channels
- Scheduled/recurring announcements

### Member Personalization
- `/profile` card: level, currency, streak, badges, join date — server-branded
- Deterministic badges/achievements ("First 100 Members," "30-Day Streak," "Top Contributor")

### Analytics Dashboard
- Member count, churn rate, engagement trends over time
- Cohort retention view

---

## Trust, Safety & Compliance

Kept lean for v1 — real legal/trust musts, but none of them need dedicated tooling yet:

- **Data privacy requests (GDPR/CCPA)** — handle manually via a support email for v1 (owner or member emails, we fulfill by hand); build self-service export/delete tooling only once volume justifies it.
- **Discord Developer Policy check** — a one-time review task before native memberships ships, not a product feature to build.
- **Minors** — rely on Discord's own age-verification signal where available; no custom age-gating to build.
- **Owner-facing ToS/Privacy template** — a static boilerplate doc linked from Store/Membership setup, not a generator.

---

## Deferred (Not in V1)

Real gaps, worth having on record — but each adds meaningful build or maintenance complexity for value that only shows up once there are paying customers asking for it. Cut from v1 on purpose; revisit only when a specific customer need justifies the cost:

- **MEE6/Carl-bot leveling migration** — MEE6 has no export API; importing means scraping its public leaderboard page, which is fragile by nature (breaks silently whenever MEE6 changes markup) and is ongoing maintenance, not a one-time build. Role mapping (already in v1) covers most of what a switching owner actually needs — only build the scraper if XP-history loss becomes a repeated complaint.
- **Dashboard staff roles, audit log, multi-server view, bulk actions, public API/webhooks** — a single-owner dashboard is enough until a server has a real mod team or an owner runs multiple servers. If demand shows up, add staff roles first — it's the one most owners will actually ask for.
- **Revenue analytics (MRR/ARPU/LTV) & CSV export** — Stripe's own dashboard already reports this; link out to it for v1 instead of duplicating the computation.
- **Referral/affiliate program, embeddable join widget, template marketplace, white-label domain** — genuine growth levers, none needed to prove the core product works. Revisit post-launch.

---

## Suggested Pricing Tiers

**Logic:** Free tier = stateless/reactive features (protection, basic config) that cost you little in DB/infra and drive adoption + word of mouth. Premium = anything requiring persistent per-member records, external integrations, or ongoing background jobs — this is where your hosting cost actually lives, so it should map to revenue.

| Tier | Includes |
|---|---|
| **Free** | Anti-nuke / anti-raid protection, basic auto-mod (spam/link filter, banned words), basic onboarding (welcome message, rules gate), **Store** (configure purchasable roles/perks), basic slash commands |
| **Pro** | + Levels/XP, Economy/currency, Jobs, Giveaways, **native server memberships** (subscription roles + one-time payment roles via Stripe Connect, chargeback auto-revoke built in), member self-serve subscription portal, Stripe connection, role mapping, basic dashboard |
| **Premium** | + Patreon/Twitch/YouTube sync, custom welcome banners & profile/level cards, tickets with saved transcripts, events/RSVP, churn alerts & win-back automation, full analytics + cohort retention |

This also gives you a clean upgrade story: **Free** gets a server "safe and looking legit" → **Pro** is where they start *making money* through you (memberships) → **Premium** is where they *optimize and retain* that revenue. Each tier upsell maps to a moment the owner already cares about.

---

## Explicitly Excluded (By Design)

- ❌ Music bots (unstable, constant ToS/API breakage)
- ❌ Gambling/casino mechanics (legal grey zones, payment processor risk, poor fit for coach/creator buyers)
- ❌ Randomized/odds-based reward mechanics anywhere in the economy

---

## Core Commands (Kept Deliberately Minimal)

Slash commands only — no legacy prefix commands, matches how Discord itself trains user expectations now.

| Command | Tier | What it does |
|---|---|---|
| `/profile` | Free | View your level, currency, streak, badges |
| `/leaderboard` | Free | View XP or wealth leaderboard |
| `/balance` | Pro | Check currency balance |
| `/daily` | Pro | Claim daily currency/XP bonus |
| `/work` | Pro | Passive income command (cooldown-based) |
| `/store` | Free | Browse/purchase items from the server store |
| `/subscribe` | Pro | View and purchase available membership roles |
| `/manage` | Pro | Self-serve: view, update payment method, or cancel your active membership (deep-links to Stripe Customer Portal) |
| `/ticket` | Premium | Open a support ticket |
| `/verify` | Pro/Premium | Link your Patreon/Twitch/YouTube account |
| `/config` | Free | Deep-link to the web dashboard (bot deliberately avoids in-Discord config forms) |

**Design rule:** anything with more than 2–3 inputs or that an owner would want to revisit/edit later belongs in the **dashboard**, not a slash command. Commands are for quick member-facing actions; the dashboard is for anything configuration-shaped. This keeps the command list short and keeps Discord's own command picker from feeling cluttered — a big source of "this bot feels janky" complaints.



1. Discord login + bot join flow
2. **Free tier first:** anti-nuke/anti-raid + basic auto-mod (drives adoption, zero external API risk, builds trust/legitimacy fast)
3. Store config (free) — lets owners set up purchasable roles even before payments are wired in
4. **Native server memberships** (Pro) — Stripe Connect Standard via OAuth (same pattern as the other integrations), subscription + one-time roles, chargeback auto-revoke webhook, self-serve portal link. This is the core monetization wedge — kept deliberately lean.
5. Levels/XP + Economy (Pro)
6. `/profile` card + welcome banner generation (Premium — highest visual "premium" impact)
7. Patreon/Twitch/YouTube sync (Premium)
8. Tickets + Events (Premium)
9. Retention/churn automation + analytics dashboard (Premium)

Everything in the **Deferred** section above comes after this list is live and real customers are asking for it — not before.
