import { Dusk } from "@/components/scene/Landscape";
import { HatArt } from "@/components/scene/HatArt";

/** The themed body shared by the 404 and error pages: hat, heading, actions. */
export function LostPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main" data-sky className="on-night relative isolate -mt-[65px] flex flex-1 items-center justify-center overflow-hidden bg-indigo-900 px-4 pb-20 pt-36">
      <Dusk sun="left-1/2 top-[calc(50%-68px)] [--u:24rem] sm:[--u:24rem] lg:[--u:24rem]" ground={false} tower={false} />
      <div className="relative flex flex-col items-center text-center">
        <div className="relative h-40 w-40 motion-safe:animate-pop">
          <div className="h-full w-full origin-bottom motion-safe:animate-wobble">
            <HatArt shadow />
          </div>
        </div>
        <h1 className="mt-20 font-display text-4xl font-bold motion-safe:animate-rise [animation-delay:0.1s] sm:text-5xl">
          {title}
        </h1>
        <div className="mt-8 flex flex-wrap justify-center gap-3 motion-safe:animate-rise [animation-delay:0.15s]">
          {children}
        </div>
      </div>
    </main>
  );
}
