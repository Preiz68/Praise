import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentSessionProfile, SESSION_COOKIE_NAMES } from "@/modules/auth/server";
import { AppShell, STUDENT_NAV_ITEMS } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const auth = await getCurrentSessionProfile();
  if (!auth) {
    const cookieStore = await cookies();
    if (SESSION_COOKIE_NAMES.some((n) => cookieStore.has(n))) {
      redirect("/login?error=session_expired");
    }
    redirect("/login");
  }
  if (!auth.profile.is_active) {
    redirect("/login?error=account_inactive");
  }
  if (auth.profile.role === "admin") {
    redirect("/admin");
  }
  if (auth.profile.onboarding_completed === false) {
    redirect("/onboarding");
  }

  return (
    <AppShell
      role="student"
      userId={auth.userId}
      userName={auth.profile.full_name}
      userEmail={auth.profile.email}
      navItems={STUDENT_NAV_ITEMS}
    >
      {children}
    </AppShell>
  );
}
