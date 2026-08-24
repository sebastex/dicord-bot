# UI/UX Principles — Dashboard Design

**Goal:** the dashboard should feel like it's *part of Discord*, not a third-party tool bolted on. An owner should never feel a "context switch" between Discord and your control panel — same visual language, same interaction patterns, same mental model. Then, on top of that familiarity, it should be *more* intuitive than Discord's own settings, which are notoriously scattered across nested menus.

---

## 1. Borrow Discord's Visual Language Directly

Owners already have thousands of hours of muscle memory in Discord's UI. Fighting that with your own design system creates friction — matching it removes a whole category of "how do I—" confusion.

- **Color system:** Use Discord's actual palette as your base — dark theme by default (`#313338` content background, `#1e1f22` sidebar, `#5865F2` Discord blurple for primary actions), with the same semantic colors for state (green success, red danger/destructive, yellow warning). Don't invent a new brand palette for primary UI — save brand color for logo/accents only.
- **Typography:** Same font family Discord uses (gg sans / a similar geometric sans), same weight hierarchy — bold for names/headers, regular for body, muted grey for secondary text.
- **Component shapes:** Rounded corners (8px-ish), same button shapes/sizes as Discord's own buttons, same pill-shaped tags/badges, same avatar circle treatment.
- **Iconography:** Match Discord's icon style (rounded, filled, simple) — don't mix in a different icon set with a different visual weight.
- **Layout skeleton:** Left sidebar for navigation (mirrors Discord's server/channel list pattern), main content pane on the right — an owner should recognize the shape instantly.

---

## 2. Mirror Discord's Interaction Patterns

- **Toggle switches**, not checkboxes — Discord uses toggles for every on/off setting; match that exactly for module enable/disable.
- **Inline expandable sections**, not separate pages, for closely related settings — Discord's own settings use collapsible categories in a left rail with content on the right.
- **Save behavior:** Discord's settings auto-save silently in most places (rather than a big "Submit" button) — mirror this were possible. Where a real save action is needed (e.g. connecting a payment integration), use a small, unobtrusive confirmation toast, same placement/style Discord uses.
- **Modals for destructive actions only** — Discord reserves popup confirmation for things like leaving a server or deleting a channel. Use the same restraint: don't modal-interrupt for routine config changes. Canceling a membership role or revoking a member's access is a concrete example of where that restraint applies — those get a real confirmation modal, not the default undo-toast pattern in §3.
- **Hover states & tooltips** — Discord is generous with tooltips on icon-only buttons. Do the same anywhere you use an icon without a label.

---

## 3. Where You Should Be *More* Intuitive Than Discord

Discord's own settings are a known pain point (deeply nested, some settings hidden behind unrelated menus). This is your opening to feel like an upgrade, not just a copy.

- **Single-page module overview** — one screen listing every module (Levels, Economy, Store, Memberships, Moderation, etc.) as a toggleable card, each showing an at-a-glance status (on/off, # configured, last activity). Discord makes you dig for equivalent info; you shouldn't.
- **Setup checklist / progress bar** — on first login, a persistent checklist ("Connect Stripe → Set up your first membership role → Customize your welcome message") with a completion percentage. Removes the blank-canvas problem entirely.
- **Inline previews** — when editing a welcome message, level-up card, or store item, show a live preview *rendered like it would look in Discord* right next to the editor. Never make the owner guess and check.
- **Plain-language labels over jargon** — say "When someone joins your server" not "on_guild_member_add"; say "Members who haven't posted in 14 days" not "inactivity threshold (days)."
- **One clear primary action per screen** — Discord's settings sometimes bury the important toggle among a dozen equally-weighted options. Every dashboard page should have a visually obvious "main thing" (bigger, colored, top of page) and secondary settings visually quieter below it.
- **Undo, not confirm** — for low-risk changes, let people act and offer a brief "Undo" toast rather than a "are you sure?" modal before every action. Confirmation dialogs should be reserved for genuinely destructive/irreversible things (matches Discord's own restraint, taken further).

---

## 4. Information Architecture (Sidebar Structure)

Keep it shallow — max 2 levels deep, mirroring how flat Discord's own channel list is:

```
🏠 Overview          (setup checklist, quick stats, activity feed)
🎭 Roles & Access     (role mapping, membership tiers, one-time purchases)
🛡️ Moderation         (anti-nuke, anti-raid, auto-mod — free tier home)
📈 Levels & Economy   (XP, currency, store, jobs)
🎟️ Tickets            (premium)
📅 Events             (premium)
🔗 Integrations       (Stripe, Patreon, Twitch, YouTube — connection cards)
🎨 Branding           (welcome banners, profile cards, currency name/emoji)
📊 Analytics          (premium — churn, retention, engagement)
⚙️ Billing            (your subscription to the platform)
```

Every icon + label pairing mimics Discord's own left-side channel category style — instantly familiar. Multi-server switcher, dashboard staff roles, and a dedicated migration flow are deferred along with the features they support (see the feature-list's Deferred section) — so the sidebar stays this short for v1, one owner, one server, ten items.

---

## 5. Motion & Feedback

- Fast, subtle transitions (150-200ms) — Discord's UI never feels sluggish; match that snappiness or the dashboard will feel like a "lesser" product even with identical features.
- Real-time-feeling feedback: when a role mapping is saved, show it *instantly* in the UI optimistically, sync in the background. Never make the owner wait and stare at a spinner for a config change.
- Loading states styled as skeleton screens (grey placeholder shapes), not spinners — this is Discord's own pattern and reads as more "native."

---

## 6. Member-Facing Surfaces

Everything above describes the **owner/staff dashboard**. Members get one small, separate surface — not a scaled-down owner dashboard, just the couple of things that shouldn't require a mod:

- **Self-serve subscription management** — view membership, update payment method, cancel. This is just Stripe's own hosted Customer Portal (see feature-list Payments section) linked from `/manage` — no custom UI to design.
- **Mobile-first** — members overwhelmingly land here from a link inside the Discord mobile app, not a desktop tab, so design this one surface mobile-first even though the owner dashboard itself is desktop-first.
- **Data requests** — handled manually via support email for v1 (see feature-list Trust & Safety section); no self-serve tooling to build yet.

---

## 7. Accessibility

- **Don't regress below Discord's own accessibility bar** while matching its visuals (§1) — blurple-on-dark still needs to pass contrast checks at small text sizes, and icon-only buttons need a keyboard focus state, not just hover. Costs little; it's really just "don't ship a worse version of what Discord already got right." Full localization/i18n is deferred (see feature-list's Deferred section) — English-only for v1.

---

## 8. The One Rule That Matters Most

**If an owner has to think "wait, how do I get back to Discord to check something" or "wait, is this a Discord setting or your setting," you've failed the brief.**

Every design decision should be filtered through: *would this feel out of place if Discord shipped it themselves tomorrow?* If yes, redesign it to match. Once that trust is established, the "more intuitive than Discord" layer (checklist, previews, plain language) is what makes owners actually prefer your panel over digging through Discord's own settings.
