import { redirect } from "next/navigation";
import { auth, signIn } from "@/lib/auth";
import { buttonClass } from "@/components/ui";

export default async function LandingPage() {
  const session = await auth();
  if (session && !session.error) redirect("/servers");

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-[8px] bg-blurple text-2xl">
          🏛️
        </div>

        <h1 className="text-2xl font-bold text-content">Community Platform</h1>
        <p className="mt-3 text-sm text-content-faint">
          Memberships, engagement, and retention for paid Discord communities — configured
          from one dashboard instead of a dozen slash commands.
        </p>

        <form
          className="mt-8"
          action={async () => {
            "use server";
            await signIn("discord", { redirectTo: "/servers" });
          }}
        >
          <button type="submit" className={buttonClass("primary", "lg", "w-full")}>
            Continue with Discord
          </button>
        </form>

        <p className="mt-4 text-xs text-content-faint">
          We only request your profile and server list. You choose which servers to set up.
        </p>
      </div>
    </main>
  );
}
