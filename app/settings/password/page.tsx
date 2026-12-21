import { redirect } from "next/navigation";
import { getProfile } from "@/lib/profile";
import { AppNav } from "@/components/AppNav";
import { PasswordForm } from "@/components/PasswordForm";
import { Morning } from "@/components/scene/Landscape";
import { loginHref, newPasswordPath, safeRedirect } from "@/components/auth-redirect";

export const dynamic = "force-dynamic";
export const metadata = { title: "Password", robots: { index: false, follow: false } };

/** Where a password reset link lands, signed in. Also for changing a password. */
export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ redirect?: string }> }) {
  // Where logging in started (say, pricing), to carry on there afterwards.
  const back = safeRedirect((await searchParams).redirect, "");
  const profile = await getProfile();
  if (!profile) redirect(loginHref(newPasswordPath(back)));

  return (
    <div className="min-h-screen">
      <AppNav plan={profile.plan} email={profile.email} billing={profile.billing} />
      <main id="main" className="relative -mt-[65px] pb-20 pt-[65px]">
        <Morning hue="indigo" low className="h-[340px]" />
        <div className="container relative max-w-md pt-8 sm:pt-12">
        <h1 className="font-display text-5xl font-bold leading-[1.02]">New password</h1>
        {/* A long email wraps instead of pushing the page sideways on a phone. */}
        <p className="mt-1 text-sm text-muted-foreground">
          For <span className="break-all">{profile.email}</span>
        </p>
        <PasswordForm next={back} />
        </div>
      </main>
    </div>
  );
}
