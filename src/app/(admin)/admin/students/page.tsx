"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Search, Eye, ShieldCheck, UserCheck, UserX, Users, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

interface StudentRow {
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

interface StudentDetail {
  student: StudentRow;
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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export default function AdminStudentsPage() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<StudentDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (statusFilter) params.set("status", statusFilter);
    const res = await fetch(`/api/admin/students?${params.toString()}`);
    const data = await res.json();
    setStudents(data.students ?? []);
    setLoading(false);
  }, [query, statusFilter]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (statusFilter) params.set("status", statusFilter);
    fetch(`/api/admin/students?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setStudents(data.students ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, statusFilter]);

  async function toggleStatus(student: StudentRow) {
    setTogglingId(student.id);
    try {
      await fetch(`/api/admin/students/${student.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isActive: !student.is_active,
          reason: student.is_active ? "Admin deactivated account" : "Admin reactivated account",
        }),
      });
      await loadStudents();
    } finally {
      setTogglingId(null);
    }
  }

  async function inspectStudent(id: string) {
    const res = await fetch(`/api/admin/students/${id}`);
    const data = await res.json();
    if (res.ok) {
      setSelectedDetail(data);
      setDetailOpen(true);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">Directory</p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Student Management
        </h1>
        <p className="text-sm text-muted-foreground">
          Monitor profiles, topic mastery, active study time, and account activation.
        </p>
      </div>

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
            <div className="overflow-x-auto">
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
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
    </div>
  );
}
