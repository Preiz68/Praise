"use client";

import React, { useState } from "react";
import {
  Search,
  Eye,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  Loader2,
  Trash2,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import {
  useAdminStudentDetailQuery,
  useAdminStudentsQuery,
  useDeleteStudentMutation,
  useToggleStudentStatusMutation,
  type AdminStudentRowDTO,
} from "@/hooks/queries/useAdminQueries";

type StudentRow = AdminStudentRowDTO;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export default function AdminStudentsPage() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudentRow | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const studentsQuery = useAdminStudentsQuery(query, statusFilter);
  const detailQuery = useAdminStudentDetailQuery(selectedStudentId, detailOpen);
  const toggleMutation = useToggleStudentStatusMutation();
  const deleteMutation = useDeleteStudentMutation();

  const students = studentsQuery.data?.students ?? [];
  const loading = studentsQuery.isLoading;
  const selectedDetail = detailQuery.data ?? null;

  async function toggleStatus(student: StudentRow) {
    setActionError(null);
    setTogglingId(student.id);
    try {
      await toggleMutation.mutateAsync({
        studentId: student.id,
        isActive: !student.is_active,
        reason: student.is_active ? "Admin deactivated account" : "Admin reactivated account",
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update student status");
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmDeleteStudent() {
    if (!deleteTarget) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      if (selectedStudentId === deleteTarget.id) {
        setDetailOpen(false);
        setSelectedStudentId(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to delete student");
    }
  }

  function inspectStudent(id: string) {
    setSelectedStudentId(id);
    setDetailOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">Directory</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Student Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Monitor profiles, topic mastery, active study time, and account activation.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => studentsQuery.refetch()}
          disabled={studentsQuery.isFetching}
        >
          <RefreshCw className={`h-4 w-4 ${studentsQuery.isFetching ? "animate-spin" : ""}`} />
          {studentsQuery.isFetching ? "Syncing..." : "Refresh"}
        </Button>
      </div>

      {actionError && <Alert variant="destructive">{actionError}</Alert>}

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search by name or email..."
                aria-label="Search students"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Deactivated Only</option>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="space-y-3 py-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          ) : students.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No matching students found"
              description="Try adjusting your search query or status filter."
            />
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {students.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-border bg-background/50 p-3.5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                          {getInitials(s.full_name)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">{s.full_name}</p>
                          <p className="truncate text-xs text-muted-foreground">{s.email}</p>
                        </div>
                      </div>
                      <Badge
                        variant={s.is_active ? "success" : "destructive"}
                        className="shrink-0"
                      >
                        {s.is_active ? "Active" : "Deactivated"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/50 px-3 py-2 text-xs tabular-nums">
                      <div>
                        <p className="text-[10px] text-muted-foreground">Mastered</p>
                        <p className="font-semibold text-foreground">{s.masteredTopicsCount}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Latest Avg</p>
                        <p className="font-semibold text-foreground">
                          {formatPercent(s.latestAverageScore)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Study Time</p>
                        <p className="font-semibold text-foreground">
                          {formatDuration(s.totalStudySeconds)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => inspectStudent(s.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
                      </Button>
                      <Button
                        size="sm"
                        variant={s.is_active ? "ghost" : "secondary"}
                        disabled={togglingId === s.id}
                        onClick={() => toggleStatus(s)}
                      >
                        {togglingId === s.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : s.is_active ? (
                          <UserX className="h-3.5 w-3.5" />
                        ) : (
                          <UserCheck className="h-3.5 w-3.5" />
                        )}
                        {s.is_active ? "Deactivate" : "Activate"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={deleteMutation.isPending}
                        onClick={() => setDeleteTarget(s)}
                        aria-label={`Delete ${s.full_name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                    <th className="pb-3 pr-4">Student</th>
                    <th className="pb-3 pr-4">Status</th>
                    <th className="pb-3 pr-4">Mastered</th>
                    <th className="pb-3 pr-4">Latest Avg</th>
                    <th className="pb-3 pr-4">Study Time</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/80">
                  {students.map((s) => (
                    <tr key={s.id} className="transition-colors hover:bg-secondary/45">
                      <td className="py-3.5 pr-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                            {getInitials(s.full_name)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{s.full_name}</p>
                            <p className="truncate text-xs text-muted-foreground">{s.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 pr-4">
                        <Badge variant={s.is_active ? "success" : "destructive"}>
                          {s.is_active ? "Active" : "Deactivated"}
                        </Badge>
                      </td>
                      <td className="py-3.5 pr-4 tabular-nums font-medium">
                        {s.masteredTopicsCount} topics
                      </td>
                      <td className="py-3.5 pr-4 tabular-nums font-semibold">
                        {formatPercent(s.latestAverageScore)}
                      </td>
                      <td className="py-3.5 pr-4 tabular-nums text-muted-foreground">
                        {formatDuration(s.totalStudySeconds)}
                      </td>
                      <td className="py-3.5 text-right whitespace-nowrap space-x-2">
                        <Button size="sm" variant="outline" onClick={() => inspectStudent(s.id)}>
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </Button>
                        <Button
                          size="sm"
                          variant={s.is_active ? "ghost" : "secondary"}
                          disabled={togglingId === s.id}
                          onClick={() => toggleStatus(s)}
                        >
                          {togglingId === s.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : s.is_active ? (
                            <UserX className="h-3.5 w-3.5" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5" />
                          )}
                          {s.is_active ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          disabled={deleteMutation.isPending}
                          onClick={() => setDeleteTarget(s)}
                          aria-label={`Delete ${s.full_name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent>
          {selectedDetail && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/12 text-xs font-bold text-primary">
                    {getInitials(selectedDetail.student.full_name)}
                  </div>
                  <div>
                    <DialogTitle>{selectedDetail.student.full_name}</DialogTitle>
                    <DialogDescription>{selectedDetail.student.email}</DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-5 text-sm">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-border bg-secondary/35 p-3">
                    <p className="text-[11px] text-muted-foreground">Status</p>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {selectedDetail.student.is_active ? "Active" : "Deactivated"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-secondary/35 p-3">
                    <p className="text-[11px] text-muted-foreground">Unlocks</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                      {selectedDetail.unlocks.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-secondary/35 p-3">
                    <p className="text-[11px] text-muted-foreground">Attempts</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                      {selectedDetail.attempts.length}
                    </p>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 font-semibold text-foreground">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Permanent Topic Unlocks ({selectedDetail.unlocks.length})
                  </h4>
                  {selectedDetail.unlocks.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No permanent unlocks recorded.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {selectedDetail.unlocks.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium">
                            {u.subjects?.title} · {u.topics?.title}
                          </span>
                          <Badge variant="outline">{u.unlock_source}</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="mb-2 font-semibold text-foreground">
                    Recent Assessment Attempts ({selectedDetail.attempts.length})
                  </h4>
                  {selectedDetail.attempts.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No attempts recorded yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {selectedDetail.attempts.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-medium text-foreground">{a.topics?.title}</span> · #
                            {a.attempt_number} ({a.status})
                          </div>
                          <Badge variant={a.is_qualified ? "success" : "warning"} className="tabular-nums">
                            {formatPercent(a.score_percentage)}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Student Account</DialogTitle>
            <DialogDescription>
              This permanently removes{" "}
              <span className="font-semibold text-foreground">{deleteTarget?.full_name}</span> (
              {deleteTarget?.email}) and clears all connected assessment attempts, history,
              unlocks, activity, and arena records.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDeleteStudent}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete Student
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
