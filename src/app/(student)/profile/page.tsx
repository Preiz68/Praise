"use client";

import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save } from "lucide-react";
import { updateProfileSchema } from "@/lib/validation/schemas";
import { useProfileQuery, useUpdateProfileMutation } from "@/hooks/queries/usePlatformQueries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { z } from "zod";

type ProfileFormValues = z.infer<typeof updateProfileSchema>;

export default function ProfilePage() {
  const { data, isLoading, isError, error } = useProfileQuery();
  const updateProfile = useUpdateProfileMutation();
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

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

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Profile Settings</h1>
        <p className="text-sm text-muted-foreground">Manage your student account details.</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Account Information</CardTitle>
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
    </div>
  );
}
