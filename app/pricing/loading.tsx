import { Morning } from "@/components/scene/Landscape";
import { NavSkeleton, Skeleton, TopProgress } from "@/components/ui/skeleton";

/** Matches the pricing page: title, then three plan cards. */
export default function PricingLoading() {
  return (
    <div className="flex min-h-screen flex-col">
      <TopProgress />
      <NavSkeleton />
      <main id="main" aria-busy="true" className="relative -mt-[65px] flex-1 overflow-hidden pt-[65px]">
        <Morning hue="indigo" low className="h-[960px]" />
        <div className="container relative pb-12 pt-10 sm:pt-14">
          <Skeleton className="mx-auto h-12 w-80 max-w-full" />
          <div className="mx-auto mt-14 grid max-w-md gap-6 lg:max-w-none lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className={i === 1 ? "h-[30rem] rounded-3xl" : "hidden h-[30rem] rounded-3xl lg:block"} />
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
