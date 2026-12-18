import React from "react";
import { redirect } from "next/navigation";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { OnboardingWizard } from "@/components/student/OnboardingWizard";

export const dynamic = "force-dynamic";

export default async function StudentOnboardingPage() {
  const auth = await getCurrentSessionProfile();
  if (!auth) {
    redirect("/login");
  }
  if (!auth.profile.is_active) {
    redirect("/login?error=account_inactive");
  }
  if (auth.profile.role === "admin") {
    redirect("/admin");
  }
  if (auth.profile.onboarding_completed === true) {
    redirect("/dashboard");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <OnboardingWizard
        studentName={auth.profile.full_name}
        initialDepartmentId={auth.profile.department_id ?? null}
        initialSubjectIds={auth.profile.registered_subject_ids ?? []}
      />
    </main>
  );
}
