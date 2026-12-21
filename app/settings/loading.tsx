import { Morning } from "@/components/scene/Landscape";
import { NavSkeleton, Skeleton, TopProgress } from "@/components/ui/skeleton";

/** Matches billing: heading, current plan, then the plan cards. */
export default function SettingsLoading() {
  return (
    <div className="min-h-screen">
      <TopProgress />
      <NavSkeleton />
      <main id="main" aria-busy="true" className="relative -mt-[65px] pt-[65px]">
        <Morning hue="indigo" low className="h-[340px]" />
        <div className="container relative max-w-5xl pt-8 sm:pt-12">
        <Skeleton className="h-12 w-40 rounded-lg" />
        <Skeleton className="mt-7 h-44 rounded-3xl" />
        <div className="mx-auto mt-12 grid max-w-md gap-6 lg:max-w-none lg:grid-cols-3">
          <Skeleton className="h-[26rem] rounded-3xl" />
          <Skeleton className="hidden h-[26rem] rounded-3xl lg:block" />
          <Skeleton className="hidden h-[26rem] rounded-3xl lg:block" />
        </div>
        </div>
      </main>
    </div>
  );
}
