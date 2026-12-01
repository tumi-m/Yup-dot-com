import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { AppNav } from "@/components/AppNav";
import { DashboardClient } from "@/components/DashboardClient";
import { maxDocumentsFor } from "@/lib/plans";
import type { DocumentRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

// Signed-in pages stay out of search results (robots.txt keeps crawlers out too).
export const metadata = { title: "Your documents", robots: { index: false, follow: false } };

export default async function DashboardPage() {
  const profile = await getProfile();
  if (!profile) redirect("/login?redirect=/dashboard");

  const supabase = await createClient();
  const { data: documents, error } = await supabase
    .from("documents")
    .select("*")
    .order("updated_at", { ascending: false });

  return (
    <div className="min-h-screen">
      <AppNav plan={profile.plan} email={profile.email} billing={profile.billing} />
      <DashboardClient
        initialDocuments={(documents as DocumentRecord[]) ?? []}
        plan={profile.plan}
        maxDocuments={maxDocumentsFor(profile.plan)}
        loadFailed={!!error}
      />
    </div>
  );
}
