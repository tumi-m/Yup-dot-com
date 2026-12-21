import type { ResolvingMetadata } from "next";
import { pageMetadata } from "@/lib/page-metadata";
import { getAccount } from "@/lib/profile";
import { AppNav } from "@/components/AppNav";
import { MarketingNav } from "@/components/MarketingNav";
import { RedeemFlow } from "@/components/TesterAccess";
import { Morning } from "@/components/scene/Landscape";
import { loginHref } from "@/components/auth-redirect";

export const dynamic = "force-dynamic";
// A tester link is sent to people: its preview names the page, not the home
// page. Kept out of search results.
export async function generateMetadata(_: unknown, parent: ResolvingMetadata) {
  return {
    ...(await pageMetadata({ title: "Tester access", description: "Use your PDF Wizard tester code to get free Pro or Team.", path: "/redeem" }, parent)),
    alternates: {},
    robots: { index: false, follow: false },
  };
}

/**
 * Where a tester link lands: /redeem#K7QM-8XRP-2D4N-W9HC. The code is only
 * ever in the fragment, which never reaches the server; a script at the top
 * of every page (app/layout.tsx) takes it out of the address bar before
 * anything else runs, analytics included.
 */
export default async function RedeemPage() {
  const account = await getAccount().catch(() => null);
  return (
    <div className="flex min-h-screen flex-col">
      {account ? (
        <AppNav plan={account.profile.plan} email={account.profile.email} billing={account.profile.billing} />
      ) : (
        <MarketingNav isAuthed={false} loginHref={loginHref("/redeem")} />
      )}
      <main id="main" className="relative -mt-[65px] flex-1 pb-20 pt-[65px]">
        <Morning hue="indigo" low className="h-[340px]" />
        <div className="container relative max-w-md pt-8 sm:pt-12">
          <h1 className="font-display text-5xl font-bold leading-[1.02]">Tester access</h1>
          <RedeemFlow signedIn={!!account} />
        </div>
      </main>
    </div>
  );
}
