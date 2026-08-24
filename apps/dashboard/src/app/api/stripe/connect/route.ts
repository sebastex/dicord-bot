import { NextResponse, type NextRequest } from "next/server";
import { requireGuildAccess } from "@/lib/guild";
import { connectAuthorizeUrl } from "@/lib/stripe";

/**
 * Starts the Stripe Connect OAuth flow for a guild.
 *
 * The guild id travels in `state`; the callback re-checks that the returning
 * user still administers that guild, so a tampered state cannot attach someone
 * else's Stripe account to a server they do not control.
 */
export async function GET(request: NextRequest) {
  const guildId = request.nextUrl.searchParams.get("guildId");
  if (!guildId) {
    return NextResponse.json({ error: "guildId is required." }, { status: 400 });
  }

  // Throws/redirects if the caller cannot manage this guild.
  await requireGuildAccess(guildId);

  return NextResponse.redirect(connectAuthorizeUrl(guildId));
}
