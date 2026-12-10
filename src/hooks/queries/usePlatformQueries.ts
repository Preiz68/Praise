"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/http/client";

export interface HistoryAttemptItem {
  id: string;
  attempt_number: number;
  total_questions: number;
  correct_count: number;
  incorrect_count: number;
  score_percentage: number;
  is_qualified: boolean;
  completed_at: string;
  active_duration_seconds: number;
  subjects: { title?: string } | null;
  topics: { title?: string } | null;
}

export interface StudentHistoryResponse {
  attempts: HistoryAttemptItem[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface UserProfileDTO {
  id: string;
  email: string;
  full_name: string;
  role: "student" | "admin";
  is_active: boolean;
  created_at: string;
}

export interface PracticeCatalogResponse {
  subjects: { id: string; title: string }[];
  topics: { id: string; subject_id: string; title: string }[];
}

export interface PracticeHistoryItem {
  id: string;
  score_percentage: number;
  correct_count: number;
  total_questions: number;
  started_at: string;
  subjects: { title?: string } | null;
}

export interface AdminSettingItem {
  key: string;
  value: { value: number };
  updated_at?: string;
}

export const platformQueryKeys = {
  studentHistory: (page: number, pageSize: number) =>
    ["student", "history", { page, pageSize }] as const,
  profile: ["user", "profile"] as const,
  practiceCatalog: ["practice", "catalog"] as const,
  practiceHistory: ["practice", "history"] as const,
  adminSettings: ["admin", "settings"] as const,
};

export function useStudentHistoryQuery(page: number, pageSize = 15) {
  return useQuery({
    queryKey: platformQueryKeys.studentHistory(page, pageSize),
    queryFn: () =>
      apiFetch<StudentHistoryResponse>(
        `/api/student/history?page=${page}&pageSize=${pageSize}`
      ),
  });
}

export function useProfileQuery() {
  return useQuery({
    queryKey: platformQueryKeys.profile,
    queryFn: () => apiFetch<{ profile: UserProfileDTO }>("/api/profile"),
  });
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { fullName: string }) =>
      apiFetch<{ profile: UserProfileDTO }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(platformQueryKeys.profile, data);
    },
  });
}

export function usePracticeCatalogQuery() {
  return useQuery({
    queryKey: platformQueryKeys.practiceCatalog,
    queryFn: () => apiFetch<PracticeCatalogResponse>("/api/practice/topics"),
  });
}

export function usePracticeHistoryQuery() {
  return useQuery({
    queryKey: platformQueryKeys.practiceHistory,
    queryFn: () => apiFetch<{ attempts: PracticeHistoryItem[] }>("/api/practice/history"),
  });
}

export function useAdminSettingsQuery() {
  return useQuery({
    queryKey: platformQueryKeys.adminSettings,
    queryFn: () => apiFetch<{ settings: AdminSettingItem[] }>("/api/admin/settings"),
  });
}

export function useUpdateAdminSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      maxHeartbeatCapSeconds?: number;
      inactivityTimeoutSeconds?: number;
      difficultyTimings?: {
        easy: number;
        medium: number;
        hard: number;
        very_hard: number;
      };
      assessmentSecurity?: {
        strictExitTermination?: boolean;
        requireFullscreen?: boolean;
        terminateOnFullscreenExit?: boolean;
        enforceSingleSessionLock?: boolean;
        shuffleQuestionsOnAllAttempts?: boolean;
        shuffleOptionsOnAllAttempts?: boolean;
        showWatermark?: boolean;
        heartbeatTimeoutSeconds?: number;
        exitGracePeriodSeconds?: number;
        allowRetakeAfterTermination?: boolean;
        applyToPracticeMode?: boolean;
      };
    }) =>
      apiFetch<{ ok: boolean }>("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: platformQueryKeys.adminSettings });
    },
  });
}
