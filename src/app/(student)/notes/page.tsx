"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, FileText, Search } from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { PageHeader } from "@/components/ui/page-header";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  StudyNoteReader,
  type AdjacentNoteLink,
  type StudyNoteDetailDTO,
} from "@/components/notes/StudyNoteReader";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils/cn";

interface StudyNoteListItem {
  id: string;
  subjectId: string;
  subjectTitle: string;
  subjectCode: string | null;
  topicId: string;
  topicTitle: string;
  topicOrder: number;
  title: string;
  summary: string;
  pointsCount: number;
  updatedAt: string;
}

function StudyNotesWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryNoteId = searchParams.get("noteId") ?? "";

  const [search, setSearch] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("all");

  const listQuery = useQuery({
    queryKey: ["student", "study-notes"],
    queryFn: () => apiFetch<{ notes: StudyNoteListItem[] }>("/api/study-notes"),
  });

  const notes = useMemo(() => listQuery.data?.notes ?? [], [listQuery.data]);

  const subjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of notes) {
      if (!map.has(n.subjectId)) map.set(n.subjectId, n.subjectTitle);
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (selectedSubjectId !== "all" && n.subjectId !== selectedSubjectId) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.topicTitle.toLowerCase().includes(q) ||
        n.subjectTitle.toLowerCase().includes(q)
      );
    });
  }, [notes, selectedSubjectId, search]);

  const activeNoteId =
    (queryNoteId && notes.some((n) => n.id === queryNoteId) ? queryNoteId : null) ??
    filteredNotes[0]?.id ??
    null;

  const detailQuery = useQuery({
    queryKey: ["student", "study-notes", activeNoteId],
    queryFn: () =>
      apiFetch<{
        note: StudyNoteDetailDTO;
        previousNote?: AdjacentNoteLink | null;
        nextNote?: AdjacentNoteLink | null;
      }>(`/api/study-notes/${activeNoteId}`),
    enabled: Boolean(activeNoteId),
  });

  function selectNote(id: string) {
    router.replace(`/notes?noteId=${encodeURIComponent(id)}`, { scroll: false });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Structured Reading"
        title="Study Notes"
        description="Numbered academic concepts paired with chemical reactions, mathematical equations, worked examples, and key definitions."
      />

      {listQuery.isLoading ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-72 rounded-xl lg:col-span-4" />
          <Skeleton className="h-96 rounded-xl lg:col-span-8" />
        </div>
      ) : notes.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No published study notes yet"
          description="Once your instructors publish structured notes for your subjects, they will appear here for focused reading."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Topic & Note Navigator */}
          <aside className="space-y-3 lg:col-span-4 lg:sticky lg:top-6">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes or topics..."
                className="pl-9"
              />
            </div>

            {subjects.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedSubjectId("all")}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                    selectedSubjectId === "all"
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  All
                </button>
                {subjects.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSubjectId(s.id)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                      selectedSubjectId === s.id
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {s.title}
                  </button>
                ))}
              </div>
            )}

            {/* Compact Mobile Note Selector */}
            <div className="lg:hidden">
              <Select
                aria-label="Select study note"
                value={activeNoteId ?? ""}
                onChange={(e) => {
                  if (e.target.value) selectNote(e.target.value);
                }}
              >
                {filteredNotes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.subjectTitle} · {item.topicTitle} — {item.title}
                  </option>
                ))}
              </Select>
            </div>

            <div className="hidden lg:block max-h-[60vh] overflow-y-auto divide-y divide-border rounded-xl border border-border bg-card">
              {filteredNotes.length === 0 ? (
                <p className="p-4 text-xs text-muted-foreground">No notes match your filter.</p>
              ) : (
                filteredNotes.map((item) => {
                  const active = item.id === activeNoteId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectNote(item.id)}
                      className={cn(
                        "flex w-full flex-col items-start gap-0.5 px-3.5 py-3 text-left transition-colors cursor-pointer",
                        active
                          ? "bg-accent/70 text-foreground"
                          : "hover:bg-secondary/50 text-foreground"
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
                        <BookOpen className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {item.subjectTitle} · {item.topicTitle}
                        </span>
                      </span>
                      <span className="line-clamp-1 text-sm font-semibold">{item.title}</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {item.pointsCount} point{item.pointsCount === 1 ? "" : "s"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Reading Surface */}
          <section className="min-w-0 rounded-xl border border-border bg-card p-5 sm:p-8 lg:col-span-8">
            {detailQuery.isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-7 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : detailQuery.data?.note ? (
              <StudyNoteReader
                note={detailQuery.data.note}
                previousNote={detailQuery.data.previousNote}
                nextNote={detailQuery.data.nextNote}
                onSelectNote={selectNote}
              />
            ) : (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title="Select a study note"
                description="Choose a topic note from the list to begin reading."
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default function StudentStudyNotesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <StudyNotesWorkspace />
    </Suspense>
  );
}
