import Link from "next/link";
import Image from "next/image";
import { db, guilds, inArray } from "db";
import { requireSession } from "@/lib/guild";
import { fetchManageableGuilds, guildIconUrl, botInviteUrl } from "@/lib/discord";
import { signOut } from "@/lib/auth";
import { Badge, EmptyState, PageHeader, buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Server picker. Only lists guilds where the user has Manage Server, so the
 * list never offers something they cannot actually configure.
 */
export default async function ServersPage() {
  const session = await requireSession();
  const manageable = await fetchManageableGuilds(session.accessToken!);

  // Which of these we already know about — drives "Configured" vs "Set up".
  const known = manageable.length
    ? await db
        .select({ id: guilds.id, plan: guilds.plan, botJoinedAt: guilds.botJoinedAt })
        .from(guilds)
        .where(inArray(guilds.id, manageable.map((g) => g.id)))
    : [];
  const knownById = new Map(known.map((g) => [g.id, g]));

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <PageHeader
        title="Your servers"
        description="Pick a server to configure. Only servers where you have Manage Server are shown."
        action={
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <button type="submit" className={buttonClass("ghost", "sm")}>
              Sign out
            </button>
          </form>
        }
      />

      {manageable.length === 0 ? (
        <EmptyState
          title="No servers to manage"
          description="You need the Manage Server permission in a Discord server before it shows up here. Ask the owner, or create your own server first."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {manageable.map((guild) => {
            const record = knownById.get(guild.id);
            const isSetUp = Boolean(record?.botJoinedAt);
            const icon = guildIconUrl(guild.id, guild.icon);

            return (
              <li key={guild.id}>
                <Link
                  href={isSetUp ? `/servers/${guild.id}` : botInviteUrl(guild.id)}
                  className="flex items-center gap-3 rounded-[8px] border border-border bg-surface-nav p-4 transition-colors duration-[150ms] hover:border-border-strong hover:bg-surface-raised"
                >
                  {icon ? (
                    <Image
                      src={icon}
                      alt=""
                      width={40}
                      height={40}
                      className="h-10 w-10 rounded-full"
                    />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-rail text-sm font-semibold text-content-muted">
                      {guild.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-content">
                      {guild.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-content-faint">
                      {isSetUp ? "Configured" : "Add the bot to get started"}
                    </span>
                  </span>

                  {record && isSetUp && (
                    <Badge tone={record.plan === "free" ? "neutral" : "blurple"}>
                      {record.plan}
                    </Badge>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
