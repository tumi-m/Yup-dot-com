import type { Metadata, ResolvingMetadata } from "next";
import { MarketingNav } from "@/components/MarketingNav";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolShelf } from "@/components/ToolShelf";
import { Reveal } from "@/components/motion/primitives";
import { AfterHero, FinalCta, Hero, HeroFlow } from "@/components/landing/Sections";
import { PickUp } from "@/components/landing/PickUp";
import { getCurrentUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import type { Tier } from "@/lib/limits";
import { siteUrl } from "@/lib/site";
import { siteJsonLd } from "@/lib/structured-data";
import { JsonLd } from "@/components/JsonLd";

// The site's own title, description and image (app/layout.tsx), at its own address.
export async function generateMetadata(_: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  const og = (await parent).openGraph;
  return {
    alternates: { canonical: "/" },
    openGraph: { type: "website", title: og?.title?.absolute, description: og?.description, images: og?.images, url: "/" },
  };
}

export default async function HomePage() {
  const user = await getCurrentUser();
  // The home page offers tools for a dropped file, so it needs the plan's size limit.
  const profile = user ? await getProfile().catch(() => null) : null;
  const tier: Tier = profile?.plan ?? "guest";

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingNav isAuthed={!!user} night />
      <main id="main" className="flex-1">
        <HeroFlow>
        <Hero isAuthed={!!user} tier={tier} />

        <AfterHero>
        <PickUp />
        <section className="py-14 sm:py-20">
          <div className="container">
            <Reveal>
              <h2 className="font-display text-4xl font-bold sm:text-5xl">All tools</h2>
            </Reveal>
            <div className="mt-8 sm:mt-10">
              <ToolShelf />
            </div>
          </div>
        </section>

        <FinalCta />
        </AfterHero>
        </HeroFlow>
      </main>
      <SiteFooter />
      <JsonLd data={siteJsonLd(siteUrl())} />
    </div>
  );
}
