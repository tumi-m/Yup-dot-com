import type { ResolvingMetadata } from "next";
import { pageMetadata } from "@/lib/page-metadata";
import { MarketingNav } from "@/components/MarketingNav";
import { SiteFooter } from "@/components/SiteFooter";
import { ToolGrid } from "@/components/ToolGrid";
import { MorningAll } from "@/components/scene/Landscape";
import { WordReveal } from "@/components/motion/primitives";
import { YOUTUBE_ENABLED } from "@/lib/media";
import { getCurrentUser } from "@/lib/supabase/server";
import { YourTools } from "@/components/YourTools";

// Its own title and description on shared links too, not the home page's.
export function generateMetadata(_: unknown, parent: ResolvingMetadata) {
  return pageMetadata(
    {
      title: "All PDF tools",
      description: `Merge, split, compress, convert, OCR, protect, edit and sign PDFs. PPTX to PDF, Google Slides downloads, and ${
        YOUTUBE_ENABLED ? "YouTube, X, TikTok and Instagram" : "X, TikTok and Instagram"
      } to MP4 or MP3.`,
      path: "/tools",
    },
    parent
  );
}

export default async function ToolsPage() {
  const user = await getCurrentUser();

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingNav isAuthed={!!user} />
      <main id="main" className="flex-1">
        <section className="relative -mt-[65px] pt-[65px]">
          <MorningAll className="h-full" />
          <div className="container relative pb-44 pt-10 sm:pb-48 text-center">
            <h1 className="font-display text-5xl font-bold sm:text-6xl">
              <WordReveal text="All tools" />
            </h1>
          </div>
        </section>
        <div className="container pb-12 pt-4">
          <YourTools className="mx-auto mb-10 max-w-5xl" />
          <ToolGrid />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
