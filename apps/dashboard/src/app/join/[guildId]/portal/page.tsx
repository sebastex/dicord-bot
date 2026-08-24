import { openBillingPortal } from "../actions";

/**
 * Bounce route for the `/manage` command's button.
 *
 * Creating a portal session is a side effect, so it cannot happen during
 * render — the page renders a form that immediately submits instead.
 */
export default async function PortalPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;

  async function open() {
    "use server";
    await openBillingPortal(guildId);
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <form action={open} className="text-center">
        <p className="mb-4 text-sm text-content-faint">
          Opening your billing portal&hellip;
        </p>
        <button
          type="submit"
          className="inline-flex h-9 items-center rounded-[6px] bg-blurple px-4 text-sm font-medium text-white transition-colors duration-[150ms] hover:bg-blurple-hover"
        >
          Continue to Stripe
        </button>
      </form>
    </main>
  );
}
