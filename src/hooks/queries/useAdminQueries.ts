"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiFetch } from "@/lib/http/client";

// ─── Shared Admin DTOs ──────────────────────────────────────────────────────

export interface AdminSubjectDTO {
  id: string;
  title: string;
  subject_code?: string;
  icon?: string | null;
  description: string;
  display_order: number;
  is_published: boolean;
  is_archived?: boolean;
  updated_at?: string;
  topic_count?: number;
  question_count?: number;
  enrolled_count?: number;
}

export interface AdminTopicDTO {
  id: string;
  subject_id: string;
  title: string;
  description: string;
  display_order: number;
  is_published: boolean;
  is_archived?: boolean;
  mastery_threshold?: number;
}

export interface AdminQuestionSetDTO {
  id: string;
  topic_id: string;
  title: string;
  is_active?: boolean;
  is_published?: boolean;
}

export interface AdminQuestionRowDTO {
  id: string;
  question_type: "mcq" | "short_answer" | "numerical" | "essay";
  prompt_markdown: string;
  difficulty: "easy" | "medium" | "hard" | "very_hard";
  marks: number;
  status: "draft" | "needs_review" | "published" | "archived";
  question_set_id: string;
  subject_id?: string | null;
  topic_id?: string | null;
  question_set_title?: string | null;
  question_set_is_published?: boolean;
  question_set_is_active?: boolean;
  topic_title?: string | null;
  topic_is_published?: boolean;
  subject_title?: string | null;
  subject_is_published?: boolean;
  student_visible?: boolean;
  created_at: string;
}

export interface AdminQuestionsFilter {
  subjectId?: string;
  topicId?: string;
  questionSetId?: string;
  questionType?: string;
  status?: string;
  difficulty?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface AdminQuestionsResponse {
  questions: AdminQuestionRowDTO[];
  total: number;
}

export interface AdminImportBatchDTO {
  id: string;
  admin_id: string;
  subject_title: string | null;
  topic_title: string | null;
  question_set_title: string | null;
  status: "completed" | "partial" | "failed";
  source_type: string;
  total_parsed: number;
  imported_count: number;
  failed_count: number;
  errors: { index: number; error: string }[];
  created_at: string;
}

export interface AdminPracticeSetDTO {
  id: string;
  subject_id?: string;
  title: string;
  is_published?: boolean;
  subjects?: { title?: string };
}

export interface AdminPracticeQuestionDTO {
  id: string;
  question_type: string;
  prompt_markdown: string;
  status: string;
}

export interface AdminStudentRowDTO {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  last_active_at: string | null;
  created_at: string;
  masteredTopicsCount: number;
  completedAttemptsCount: number;
  latestAverageScore: number | null;
  totalStudySeconds: number;
}

export interface AdminStudentDetailDTO {
  student: AdminStudentRowDTO;
  unlocks: {
    id: string;
    unlock_source: string;
    unlocked_at: string;
    topics: { title?: string } | null;
    subjects: { title?: string } | null;
  }[];
  attempts: {
    id: string;
    attempt_number: number;
    status: string;
    score_percentage: number;
    is_qualified: boolean;
    active_duration_seconds: number;
    started_at: string;
    topics: { title?: string } | null;
  }[];
}

export interface AdminOverviewDTO {
  kpis: {
    totalStudents: number;
    activeStudents: number;
    totalSubjects: number;
    totalTopics: number;
    totalQuestions: number;
    totalCompletedAttempts: number;
    activeQuizBatches?: number;
    pendingIntegrityReviews?: number;
    overallPerformance: number | null;
  };
  strugglingTopics: {
    topicId: string;
    title: string;
    subjectTitle: string;
    studentCount: number;
    averageLatestScore: number;
    passRate: number;
  }[];
  inactiveStudents: {
    id: string;
    full_name: string;
    email: string;
    is_active: boolean;
    last_active_at: string | null;
  }[];
  recentAttempts: {
    id: string;
    score_percentage: number;
    is_qualified: boolean;
    active_duration_seconds: number;
    profiles: { full_name?: string } | null;
    topics: { title?: string } | null;
  }[];
  recentUnlocks: {
    id: string;
    unlock_source: string;
    unlocked_at: string;
    profiles: { full_name?: string } | null;
    topics: { title?: string } | null;
  }[];
}

// ─── Query Keys ─────────────────────────────────────────────────────────────

export const adminQueryKeys = {
  all: ["admin"] as const,
  overview: ["admin", "overview"] as const,
  subjects: (includeStats = false) =>
    ["admin", "subjects", { includeStats }] as const,
  topics: (subjectId: string) => ["admin", "topics", subjectId] as const,
  questionSets: (topicId?: string) =>
    ["admin", "questionSets", topicId ?? "all"] as const,
  questions: (filters: AdminQuestionsFilter) =>
    ["admin", "questions", filters] as const,
  questionsPrefix: ["admin", "questions"] as const,
  questionDetail: (id: string) => ["admin", "question", id] as const,
  importBatches: ["admin", "importBatches"] as const,
  practiceSets: ["admin", "practiceSets"] as const,
  practiceQuestions: (practiceSetId: string) =>
    ["admin", "practiceQuestions", practiceSetId] as const,
  students: (q: string, status: string) =>
    ["admin", "students", { q, status }] as const,
  studentsPrefix: ["admin", "students"] as const,
  studentDetail: (id: string) => ["admin", "student", id] as const,
};

export function useAdminOverviewQuery(initialData?: AdminOverviewDTO) {
  return useQuery({
    queryKey: adminQueryKeys.overview,
    queryFn: () => apiFetch<AdminOverviewDTO>("/api/admin/overview"),
    initialData,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 10_000,
  });
}

// ─── Subjects, Topics & Question Sets ───────────────────────────────────────

export function useAdminSubjectsQuery(includeStats = false) {
  return useQuery({
    queryKey: adminQueryKeys.subjects(includeStats),
    queryFn: () =>
      apiFetch<{ subjects: AdminSubjectDTO[] }>(
        includeStats ? "/api/admin/subjects?includeStats=1" : "/api/admin/subjects"
      ),
  });
}

export function useAdminTopicsQuery(subjectId: string) {
  return useQuery({
    queryKey: adminQueryKeys.topics(subjectId),
    queryFn: () =>
      apiFetch<{ topics: AdminTopicDTO[] }>(
        `/api/admin/topics?subjectId=${encodeURIComponent(subjectId)}`
      ),
    enabled: Boolean(subjectId),
  });
}

export function useAdminQuestionSetsQuery(topicId?: string, enabled = true) {
  return useQuery({
    queryKey: adminQueryKeys.questionSets(topicId),
    queryFn: () =>
      apiFetch<{ questionSets: AdminQuestionSetDTO[] }>(
        topicId
          ? `/api/admin/question-sets?topicId=${encodeURIComponent(topicId)}`
          : "/api/admin/question-sets"
      ),
    enabled,
  });
}

export function useCreateQuestionSetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      topicId: string;
      title: string;
      isActive?: boolean;
      isPublished?: boolean;
    }) =>
      apiFetch<{ questionSet: AdminQuestionSetDTO }>("/api/admin/question-sets", {
        method: "POST",
        body: JSON.stringify({ isActive: true, isPublished: true, ...payload }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "questionSets"] });
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.topics(vars.topicId) });
    },
  });
}

export function useUpdateQuestionSetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      id: string;
      title?: string;
      description?: string;
      isActive?: boolean;
      isPublished?: boolean;
    }) => {
      const { id, ...body } = payload;
      return apiFetch<{ questionSet: AdminQuestionSetDTO }>(
        `/api/admin/question-sets/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "questionSets"] });
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.questionsPrefix });
    },
  });
}

export function useSaveSubjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id?: string;
      payload: {
        title: string;
        subjectCode?: string;
        description: string;
        displayOrder: number;
        isPublished: boolean;
      };
    }) =>
      apiFetch<{ subject: AdminSubjectDTO }>(
        id ? `/api/admin/subjects/${id}` : "/api/admin/subjects",
        {
          method: id ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function usePatchSubjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Record<string, unknown>;
    }) =>
      apiFetch<{ ok?: boolean; subject?: AdminSubjectDTO }>(
        `/api/admin/subjects/${id}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useDeleteSubjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ ok?: boolean }>(`/api/admin/subjects/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useCreateTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      subjectId: string;
      title: string;
      description: string;
      displayOrder: number;
      isPublished: boolean;
    }) =>
      apiFetch<{ topic: AdminTopicDTO }>("/api/admin/topics", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.topics(vars.subjectId) });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function usePatchTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      subjectId: string;
      payload: Record<string, unknown>;
    }) =>
      apiFetch<{ ok?: boolean }>(`/api/admin/topics/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.topics(vars.subjectId) });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useDeleteTopicMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; subjectId: string }) =>
      apiFetch<{ ok?: boolean }>(`/api/admin/topics/${id}`, {
        method: "DELETE",
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.topics(vars.subjectId) });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useReorderTopicsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { subjectId: string; orderedTopicIds: string[] }) =>
      apiFetch<{ ok?: boolean }>("/api/admin/topics/reorder", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.topics(vars.subjectId) });
    },
  });
}

// ─── Questions & Bulk Operations ────────────────────────────────────────────

export function useAdminQuestionsQuery(filters: AdminQuestionsFilter, enabled = true) {
  return useQuery({
    queryKey: adminQueryKeys.questions(filters),
    placeholderData: keepPreviousData,
    enabled,
    queryFn: () => {
      const params = new URLSearchParams();
      if (filters.subjectId) params.set("subjectId", filters.subjectId);
      if (filters.topicId) params.set("topicId", filters.topicId);
      if (filters.questionSetId) params.set("questionSetId", filters.questionSetId);
      if (filters.questionType && filters.questionType !== "all") {
        params.set("questionType", filters.questionType);
      }
      if (filters.status && filters.status !== "all") {
        params.set("status", filters.status);
      }
      if (filters.difficulty && filters.difficulty !== "all") {
        params.set("difficulty", filters.difficulty);
      }
      if (filters.search?.trim()) params.set("search", filters.search.trim());
      if (filters.limit != null) params.set("limit", String(filters.limit));
      if (filters.offset != null) params.set("offset", String(filters.offset));
      return apiFetch<AdminQuestionsResponse>(
        `/api/admin/questions?${params.toString()}`
      );
    },
  });
}

export function useAdminQuestionDetailQuery(questionId: string | null, enabled = true) {
  return useQuery({
    queryKey: adminQueryKeys.questionDetail(questionId ?? ""),
    queryFn: () =>
      apiFetch<{ question: Record<string, unknown> }>(
        `/api/admin/questions/${questionId}`
      ),
    enabled: Boolean(questionId) && enabled,
  });
}

export function useDeleteQuestionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ deleted?: boolean; archived?: boolean }>(
        `/api/admin/questions/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, id) => {
      // Update all cached question lists immediately before background refetch
      queryClient.setQueriesData<AdminQuestionsResponse>(
        { queryKey: adminQueryKeys.questionsPrefix },
        (old) => {
          if (!old) return old;
          if (data.archived) {
            return {
              ...old,
              questions: old.questions.map((q) =>
                q.id === id ? { ...q, status: "archived" } : q
              ),
            };
          }
          const filtered = old.questions.filter((q) => q.id !== id);
          return {
            questions: filtered,
            total: Math.max(0, old.total - (old.questions.length - filtered.length)),
          };
        }
      );
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.questionsPrefix });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useBulkQuestionActionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      questionIds: string[];
      action: "move" | "set_difficulty" | "set_marks" | "set_status" | "duplicate" | "delete";
      targetQuestionSetId?: string;
      difficulty?: string;
      marks?: number;
      status?: string;
    }) =>
      apiFetch<{
        ok: boolean;
        affectedCount: number;
        deletedCount?: number;
        archivedCount?: number;
      }>("/api/admin/questions/bulk-action", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.questionsPrefix });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useSaveQuestionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      targetUrl,
      method,
      payload,
    }: {
      targetUrl: string;
      method: "POST" | "PATCH";
      payload: Record<string, unknown>;
      questionId?: string | null;
    }) =>
      apiFetch<{ ok?: boolean; id?: string }>(targetUrl, {
        method,
        body: JSON.stringify(payload),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.questionsPrefix });
      if (vars.questionId) {
        queryClient.invalidateQueries({
          queryKey: adminQueryKeys.questionDetail(vars.questionId),
        });
      }
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.practiceSets });
      queryClient.invalidateQueries({ queryKey: ["admin", "practiceQuestions"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useBulkImportQuestionsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      questionSetId: string;
      idempotencyKey: string;
      sourceType: "csv" | "paste";
      questions: unknown[];
    }) =>
      apiFetch<{
        batchId: string;
        importedCount: number;
        failedCount: number;
      }>("/api/admin/questions/import", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.questionsPrefix });
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.importBatches });
      queryClient.invalidateQueries({ queryKey: ["admin", "subjects"] });
    },
  });
}

export function useAdminImportBatchesQuery() {
  return useQuery({
    queryKey: adminQueryKeys.importBatches,
    queryFn: () =>
      apiFetch<{ batches: AdminImportBatchDTO[] }>("/api/admin/import-batches"),
  });
}

// ─── Practice Bank ──────────────────────────────────────────────────────────

export function useAdminPracticeSetsQuery() {
  return useQuery({
    queryKey: adminQueryKeys.practiceSets,
    queryFn: () =>
      apiFetch<{ practiceSets: AdminPracticeSetDTO[] }>("/api/admin/practice/sets"),
  });
}

export function useAdminPracticeQuestionsQuery(practiceSetId: string) {
  return useQuery({
    queryKey: adminQueryKeys.practiceQuestions(practiceSetId),
    queryFn: () =>
      apiFetch<{ questions: AdminPracticeQuestionDTO[] }>(
        `/api/admin/practice/questions?practiceSetId=${encodeURIComponent(practiceSetId)}`
      ),
    enabled: Boolean(practiceSetId),
  });
}

export function useCreatePracticeSetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      subjectId: string;
      title: string;
      isPublished: boolean;
    }) =>
      apiFetch<{ practiceSet: AdminPracticeSetDTO }>("/api/admin/practice/sets", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.practiceSets });
    },
  });
}

// ─── Students Management ────────────────────────────────────────────────────

export function useAdminStudentsQuery(query: string, status: string) {
  return useQuery({
    queryKey: adminQueryKeys.students(query, status),
    placeholderData: keepPreviousData,
    queryFn: () => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (status) params.set("status", status);
      return apiFetch<{ students: AdminStudentRowDTO[] }>(
        `/api/admin/students?${params.toString()}`
      );
    },
  });
}

export function useAdminStudentDetailQuery(studentId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: adminQueryKeys.studentDetail(studentId ?? ""),
    queryFn: () =>
      apiFetch<AdminStudentDetailDTO>(`/api/admin/students/${studentId}`),
    enabled: Boolean(studentId) && enabled,
  });
}

export function useToggleStudentStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { studentId: string; isActive: boolean; reason: string }) =>
      apiFetch<{ ok?: boolean }>(`/api/admin/students/${payload.studentId}`, {
        method: "PATCH",
        body: JSON.stringify({
          isActive: payload.isActive,
          reason: payload.reason,
        }),
      }),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: adminQueryKeys.studentsPrefix });
      const prev = queryClient.getQueriesData<{ students: AdminStudentRowDTO[] }>({
        queryKey: adminQueryKeys.studentsPrefix,
      });
      queryClient.setQueriesData<{ students: AdminStudentRowDTO[] }>(
        { queryKey: adminQueryKeys.studentsPrefix },
        (old) =>
          old
            ? {
                students: old.students.map((s) =>
                  s.id === vars.studentId ? { ...s, is_active: vars.isActive } : s
                ),
              }
            : old
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        for (const [key, data] of ctx.prev) {
          queryClient.setQueryData(key, data);
        }
      }
    },
    onSettled: (_data, _err, vars) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.studentsPrefix });
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview });
      queryClient.invalidateQueries({
        queryKey: adminQueryKeys.studentDetail(vars.studentId),
      });
    },
  });
}

export function useDeleteStudentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (studentId: string) =>
      apiFetch<{ ok: boolean; deletedRecords: number }>(
        `/api/admin/students/${studentId}`,
        { method: "DELETE" }
      ),
    onSuccess: (_data, studentId) => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.studentsPrefix });
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview });
      queryClient.removeQueries({ queryKey: adminQueryKeys.studentDetail(studentId) });
    },
  });
}

export function useCleanupOrphansMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{
        deletedCount: number;
        orphanedUserIds: string[];
        collectionsCleaned: string[];
        errors: string[];
      }>("/api/admin/cleanup", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.all });
    },
  });
}

export function useRevokeUnlockMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { studentId: string; unlockId: string }) =>
      apiFetch<{ ok?: boolean }>(`/api/admin/students/${payload.studentId}`, {
        method: "PATCH",
        body: JSON.stringify({
          revokeUnlockId: payload.unlockId,
          reason: "Admin revoked unlock",
        }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({
        queryKey: adminQueryKeys.studentDetail(vars.studentId),
      });
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.studentsPrefix });
    },
  });
}
