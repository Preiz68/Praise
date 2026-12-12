"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { Award, ArrowRight, Loader2, Save } from "lucide-react";
import { updateProfileSchema } from "@/lib/validation/schemas";
import { apiFetch } from "@/lib/http/client";
import { useProfileQuery, useUpdateProfileMutation } from "@/hooks/queries/usePlatformQueries";
import { AcademicStatusCard } from "@/components/arena/AcademicStatusCard";
import { AchievementBadgeCard } from "@/components/arena/AchievementBadgeCard";
import { SubjectCombinationCard } from "@/components/student/SubjectCombinationCard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import type { CompetitiveProfileDTO } from "@/types/arena";
import type { z } from "zod";

type ProfileFormValues = z.infer<typeof updateProfileSchema>;

export default function ProfilePage() {
  const { data, isLoading, isError, error } = useProfileQuery();
  const updateProfile = useUpdateProfileMutation();
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  const academicQuery = useQuery({
    queryKey: ["arena", "profile", "me"],
    queryFn: () => apiFetch<{ profile: CompetitiveProfileDTO }>("/api/arena/profile/me"),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(updateProfileSchema),
  });

  useEffect(() => {
    if (data?.profile) {
      reset({ fullName: data.profile.full_name });
    }
  }, [data?.profile, reset]);

  async function onSubmit(values: ProfileFormValues) {
    setMessage(null);
    try {
      await updateProfile.mutateAsync(values);
      setMessage({ type: "success", text: "Profile updated." });
    } catch (err) {
      setMessage({
        type: "destructive",
        text: err instanceof Error ? err.message : "Could not update profile.",
      });
    }
  }

  const profile = data?.profile;
  const academic = academicQuery.data?.profile;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Student Profile
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Account &amp; Academic Profile
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage your account details and review your academic status, milestones, and badges.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/arena/profile/me">
            Public Competitive Card
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Account Settings */}
        <div className="space-y-6 lg:col-span-5">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Account Information</CardTitle>
              <Badge variant="secondary" className="capitalize">
                {profile?.role ?? "student"}
              </Badge>
            </div>
            <CardDescription>
              Role and progression status are managed strictly by the platform.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isError && (
              <Alert variant="destructive">
                {error instanceof Error ? error.message : "Unable to load profile."}
              </Alert>
            )}
            {message && <Alert variant={message.type}>{message.text}</Alert>}

            {isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-10 w-full rounded-lg" />
                <Skeleton className="h-10 w-full rounded-lg" />
                <Skeleton className="h-10 w-36 rounded-lg" />
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input id="fullName" {...register("fullName")} />
                  {errors.fullName && (
                    <p className="text-xs text-destructive">{errors.fullName.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email Address</Label>
                  <Input id="email" value={profile?.email ?? ""} disabled />
                </div>

                {profile?.created_at && (
                  <p className="text-xs text-muted-foreground">
                    Member since {new Date(profile.created_at).toLocaleDateString()}
                  </p>
                )}

                <Button type="submit" disabled={updateProfile.isPending}>
                  {updateProfile.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Changes
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
        <SubjectCombinationCard />
        </div>

        {/* Academic Status & Milestones */}
        <div className="space-y-6 lg:col-span-7">
          {academicQuery.isLoading ? (
            <Skeleton className="h-44 w-full rounded-2xl" />
          ) : academic ? (
            <>
              <AcademicStatusCard status={academic.academicStatus} />

              {academic.nextMilestone && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Next Academic Milestone</CardTitle>
                    <CardDescription>{academic.nextMilestone.title}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        {academic.nextMilestone.description}
                      </span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {academic.nextMilestone.currentValue} /{" "}
                        {academic.nextMilestone.targetValue}
                      </span>
                    </div>
                    <Progress
                      value={Math.min(
                        100,
                        Math.round(
                          (academic.nextMilestone.currentValue /
                            Math.max(1, academic.nextMilestone.targetValue)) *
                            100
                        )
                      )}
                    />
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Award className="h-4 w-4 text-primary" />
                    Achievements &amp; Badges ({academic.achievements.length})
                  </CardTitle>
                  <CardDescription>
                    Verified academic and competitive milestones earned on Praevail
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {academic.achievements.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No badges unlocked yet. Master topics or win Academic Battles to earn your
                      first badge.
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {academic.achievements.map((badge) => (
                        <AchievementBadgeCard key={badge.code} badge={badge} />
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
