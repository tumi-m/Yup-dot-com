import type { ResolvingMetadata } from "next";
import { pageMetadata } from "@/lib/page-metadata";
import { MarketingNav } from "@/components/MarketingNav";
import { SiteFooter } from "@/components/SiteFooter";
import { Morning } from "@/components/scene/Landscape";
import { WordReveal } from "@/components/motion/primitives";
import { STAGGER_HERO } from "@/components/motion/tokens";
import { PricingCards } from "@/components/PricingCards";
import { getCurrentUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { getPriceDisplay } from "@/lib/local-prices";
import { OFFICE_ENABLED } from "@/lib/office";
import { HTML_TO_PDF_ENABLED } from "@/lib/web-pdf";

// Its own title and description on shared links too, not the home page's.
export function generateMetadata(_: unknown, parent: ResolvingMetadata) {
  return pageMetadata(
    {
      title: "Pricing",
      description: "Free to start. Pro R49 a month: unlimited edits, no watermark, 1080p video, more AI.",
      path: "/pricing",
    },
    parent
  );
}

export const dynamic = "force-dynamic";

const HEADING = "Simple, honest pricing";

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ currency?: string }>;
}) {
  const [user, display] = await Promise.all([
    getCurrentUser(),
    searchParams.then((sp) => getPriceDisplay(sp.currency)),
  ]);
  const profile = user ? await getProfile().catch(() => null) : null;

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingNav isAuthed={!!user} />
      <main id="main" className="relative -mt-[65px] flex-1 overflow-hidden pt-[65px]">
        {/* --enter-after: the cards settle once the heading's last word is on its way. */}
        <div
          className="relative -mt-[65px] pb-40 pt-[calc(65px+2.5rem)] sm:pb-44 sm:pt-[calc(65px+3.5rem)]"
          style={{ "--enter-after": `${HEADING.split(" ").length * STAGGER_HERO}s` } as React.CSSProperties}
        >
          {/* As tall as the plans, whatever their number of columns: its hills stand in the clear below them. */}
          <Morning hue="indigo" low stretch={560} className="h-full" />
          <div className="container relative">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="text-balance font-display text-5xl font-bold leading-[1.02] sm:text-6xl">
              <WordReveal text={HEADING} />
            </h1>
          </div>
          <div className="mt-14">
            <PricingCards isAuthed={!!user} currentPlan={profile?.plan} billing={profile?.billing} display={display} />
          </div>
          </div>
        </div>

        <div className="container relative pb-12 pt-10">
          <section className="mx-auto max-w-2xl">
            <h2 className="mb-6 text-center font-display text-3xl font-bold sm:text-4xl">FAQ</h2>
            <div className="space-y-3">
              {FAQ.map((f) => (
                <details key={f.q} className="group paper-card rounded-2xl">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 font-medium [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span aria-hidden className="text-xl leading-none text-primary transition-transform duration-base ease-in-out group-open:rotate-45 motion-reduce:transition-none">+</span>
                  </summary>
                  <p className="px-5 pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

const FAQ = [
  { q: "Do I need an account?", a: "No. Every tool works without one." },
  { q: "Are my files uploaded?", a: uploadAnswer() },
  { q: "Can I cancel anytime?", a: "Yes, from the Billing page." },
];

/**
 * Most tools never upload, but some do, as the privacy policy says: the
 * answer names them, with the converters only while they are switched on.
 */
function uploadAnswer(): string {
  const sends = [
    "Chat with PDF and Translate PDF send only a document's text",
    ...(OFFICE_ENABLED ? ["Word and Excel to PDF upload the file and delete it once converted"] : []),
    ...(HTML_TO_PDF_ENABLED ? ["HTML to PDF sends the page's address or HTML"] : []),
  ];
  return `Most tools run in your browser, so your files stay on your device. ${sends.join(". ")}. Logged in, the editor saves to your private library.`;
}
