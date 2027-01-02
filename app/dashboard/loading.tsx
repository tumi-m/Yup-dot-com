import { Morning } from "@/components/scene/Landscape";
import { NavSkeleton, Skeleton, TopProgress } from "@/components/ui/skeleton";

/** Matches the dashboard: heading, then the document grid. */
export default function DashboardLoading() {
  return (
    <div className="min-h-screen">
      <TopProgress />
      <NavSkeleton />
      <main id="main" aria-busy="true" className="relative -mt-[65px] pt-[65px]">
        <Morning hue="indigo" low stretch={250} className="h-[420px] sm:h-[400px]" />
        <div className="container relative pt-8 sm:pt-12">
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-3">
            <Skeleton className="h-12 w-80 max-w-full rounded-lg" />
            <Skeleton className="h-4 w-24 rounded-md" />
          </div>
          <Skeleton className="h-12 w-36 rounded-full" />
        </div>
        <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className={i > 1 ? "hidden h-72 lg:block" : "h-72"} />
          ))}
        </div>
        </div>
      </main>
    </div>
  );
}
