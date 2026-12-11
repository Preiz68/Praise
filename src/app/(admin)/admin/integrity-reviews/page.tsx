"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Clock,
  Bell,
  Loader2,
  AlertTriangle,
  Camera,
  Mic,
  Monitor,
  FileText,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils/cn";
import type { IntegrityEventRecord } from "@/modules/assessment-security/integrity-log";
import type {
  AdminNotificationRecord,
  IntegrityReviewRecord,
} from "@/modules/assessment-security/review-service";

interface AuditLogItem {
  id: string;
  admin_id: string;
  previous_status: string;
  new_status: string;
  decision: string;
  notes: string | null;
  timestamp: string;
}

const CONCERN_BADGE: Record<string, "secondary" | "warning" | "destructive" | "success"> = {
  NORMAL: "success",
  LOW: "secondary",
  MODERATE: "warning",
  HIGH: "destructive",
  VERY_HIGH: "destructive",
};

const STATUS_BADGE: Record<string, "warning" | "success" | "destructive" | "secondary"> = {
  PENDING_INTEGRITY_REVIEW: "warning",
  APPROVED: "success",
  INVALIDATED: "destructive",
  INCONCLUSIVE: "secondary",
};

export default function AdminIntegrityReviewsPage() {
  const [reviews, setReviews] = useState<IntegrityReviewRecord[]>([]);
  const [notifications, setNotifications] = useState<AdminNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>("PENDING_INTEGRITY_REVIEW");
  const [loading, setLoading] = useState(true);

  // Selected review case detail
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailReview, setDetailReview] = useState<IntegrityReviewRecord | null>(null);
  const [detailEvents, setDetailEvents] = useState<IntegrityEventRecord[]>([]);
  const [detailAudits, setDetailAudits] = useState<AuditLogItem[]>([]);
  const [monitoringSession, setMonitoringSession] = useState<Record<string, unknown> | null>(null);

  // Decision controls
  const [decisionNotes, setDecisionNotes] = useState("");
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [invalidateDialogOpen, setInvalidateDialogOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [revRes, notifRes] = await Promise.all([
        fetch(`/api/admin/integrity-reviews?status=${encodeURIComponent(statusFilter)}`),
        fetch("/api/admin/notifications"),
      ]);
      const revData = await revRes.json();
      const notifData = await notifRes.json();
      const list = (revData.reviews ?? []) as IntegrityReviewRecord[];
      setReviews(list);
      setNotifications(notifData.notifications ?? []);
      setUnreadCount(Number(notifData.unreadCount ?? 0));
      if (list[0] && !selectedId) {
        setSelectedId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch(`/api/admin/integrity-reviews?status=${encodeURIComponent(statusFilter)}`).then((r) =>
        r.json()
      ),
      fetch("/api/admin/notifications").then((r) => r.json()),
    ])
      .then(([revData, notifData]) => {
        if (!active) return;
        const list = (revData.reviews ?? []) as IntegrityReviewRecord[];
        setReviews(list);
        setNotifications(notifData.notifications ?? []);
        setUnreadCount(Number(notifData.unreadCount ?? 0));
        if (list[0]) {
          setSelectedId((prev) => (list.some((r) => r.id === prev) ? prev : list[0]!.id));
        } else {
          setSelectedId(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [statusFilter]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    fetch(`/api/admin/integrity-reviews/${selectedId}`)
      .then((r) => {
        if (active) setDetailLoading(true);
        return r.json();
      })
      .then((data) => {
        if (!active) return;
        setDetailReview(data.review ?? null);
        setDetailEvents(data.events ?? []);
        setDetailAudits(data.auditLogs ?? []);
        setMonitoringSession(data.monitoringSession ?? null);
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  async function markNotificationRead(notificationId?: string) {
    await fetch("/api/admin/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(notificationId ? { notificationId } : { markAllRead: true }),
    });
    await loadList();
  }

  async function submitDecision(decision: "APPROVED" | "INVALIDATED" | "INCONCLUSIVE") {
    if (!detailReview) return;
    setSubmittingDecision(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/integrity-reviews/${detailReview.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          notes: decisionNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "destructive", text: data.error ?? "Failed to record decision." });
        return;
      }
      setInvalidateDialogOpen(false);
      setDecisionNotes("");
      setFeedback({
        type: "success",
        text:
          decision === "APPROVED"
            ? "Result approved and progression released."
            : decision === "INVALIDATED"
              ? "Attempt invalidated. Original score and evidence preserved in audit history."
              : "Case marked inconclusive. Progression remains held pending further review.",
      });
      await loadList();
      // Refresh detail
      const dRes = await fetch(`/api/admin/integrity-reviews/${detailReview.id}`);
      const dData = await dRes.json();
      setDetailReview(dData.review ?? null);
      setDetailAudits(dData.auditLogs ?? []);
    } finally {
      setSubmittingDecision(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Integrity Governance
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Assessment Integrity Reviews
          </h1>
          <p className="text-sm text-muted-foreground">
            Inspect multi-signal evidence timelines, monitoring limitations, and resolve held 90% mastery outcomes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={unreadCount > 0 ? "destructive" : "secondary"} className="px-3 py-1">
            <Bell className="h-3.5 w-3.5 mr-1.5" />
            {unreadCount} Unread Notification(s)
          </Badge>
          {unreadCount > 0 && (
            <Button size="sm" variant="outline" onClick={() => markNotificationRead()}>
              Mark All Read
            </Button>
          )}
        </div>
      </div>

      {feedback && <Alert variant={feedback.type}>{feedback.text}</Alert>}

      {/* Unread Notifications Strip */}
      {notifications.filter((n) => !n.is_read).length > 0 && (
        <Card className="border-amber-300 bg-amber-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2 text-amber-950">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              Assessment Integrity Review Required
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {notifications
              .filter((n) => !n.is_read)
              .slice(0, 5)
              .map((n) => (
                <div
                  key={n.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-card px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground">{n.student_name}</span> ·{" "}
                    <span>
                      {n.subject_title} — {n.topic_title}
                    </span>{" "}
                    · Score:{" "}
                    <strong className="tabular-nums">{n.score_percentage}%</strong> (Mastery:{" "}
                    {n.mastery_threshold}%) · Concern:{" "}
                    <Badge variant="destructive" className="ml-1">
                      {n.concern_level}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedId(n.review_case_id);
                        void markNotificationRead(n.id);
                      }}
                    >
                      Review Evidence
                    </Button>
                  </div>
                </div>
              ))}
          </CardContent>
        </Card>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["PENDING_INTEGRITY_REVIEW", "Pending Review"],
            ["INCONCLUSIVE", "Inconclusive"],
            ["APPROVED", "Approved"],
            ["INVALIDATED", "Invalidated"],
            ["all", "All Cases"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setStatusFilter(val)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
              statusFilter === val
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-secondary/60"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading review cases...
        </div>
      ) : reviews.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" />}
          title="No integrity review cases in this view"
          description="Flagged attempts near the 90% mastery threshold or severe policy events will appear here for administrator review."
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Case List */}
          <div className="space-y-2.5 lg:col-span-1">
            {reviews.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={cn(
                  "w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-1.5",
                  selectedId === r.id
                    ? "border-primary bg-accent/60 shadow-sm"
                    : "border-border bg-card hover:bg-secondary/40"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-foreground truncate">
                    {r.student_name}
                  </span>
                  <Badge variant={CONCERN_BADGE[r.concern_level] ?? "secondary"}>
                    {r.concern_level}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {r.subject_title} → {r.topic_title}
                </p>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="font-semibold tabular-nums">
                    Score: {r.score_percentage}% / {r.mastery_threshold}%
                  </span>
                  <Badge variant={STATUS_BADGE[r.review_status] ?? "secondary"}>
                    {r.review_status.replaceAll("_", " ")}
                  </Badge>
                </div>
              </button>
            ))}
          </div>

          {/* Evidence Detail Panel */}
          <div className="lg:col-span-2 space-y-4">
            {detailLoading || !detailReview ? (
              <Card>
                <CardContent className="py-12 text-center text-sm text-muted-foreground">
                  {detailLoading ? "Loading case evidence..." : "Select a case to inspect evidence."}
                </CardContent>
              </Card>
            ) : (
              <>
                {/* Review Overview */}
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-lg">{detailReview.student_name}</CardTitle>
                        <CardDescription>
                          {detailReview.subject_title} → {detailReview.topic_title} · Attempt{" "}
                          <span className="font-mono">{detailReview.attempt_id}</span>
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={CONCERN_BADGE[detailReview.concern_level] ?? "secondary"}>
                          {detailReview.concern_level} CONCERN
                        </Badge>
                        <Badge variant={STATUS_BADGE[detailReview.review_status] ?? "secondary"}>
                          {detailReview.review_status.replaceAll("_", " ")}
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-4 rounded-xl border border-border bg-secondary/25 p-3 text-xs">
                      <div>
                        <p className="text-muted-foreground">Final Score</p>
                        <p className="font-bold text-base tabular-nums">
                          {detailReview.score_percentage}%
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Mastery Rule</p>
                        <p className="font-bold text-base tabular-nums">
                          {detailReview.mastery_threshold}%
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Progression</p>
                        <p className="font-semibold">
                          {detailReview.progression_held ? "Held pending review" : "Released"}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Created</p>
                        <p className="font-medium">
                          {new Date(detailReview.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-border/80 bg-secondary/15 p-3.5 text-xs space-y-2">
                      <p className="font-semibold text-foreground">Trigger &amp; Automated Interpretation</p>
                      <p className="text-muted-foreground">{detailReview.trigger_reason}</p>
                      <p className="text-foreground">
                        {detailReview.evidence_summary.summaryText}
                      </p>
                      {detailReview.evidence_summary.monitoringLimitations.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-amber-900">
                          <p className="font-semibold">Monitoring Limitations / Uncertainty</p>
                          <ul className="list-disc pl-4 mt-1 space-y-0.5">
                            {detailReview.evidence_summary.monitoringLimitations.map((lim, i) => (
                              <li key={i}>{lim}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {monitoringSession && (
                        <p className="text-[11px] text-muted-foreground">
                          Consent recorded · Camera:{" "}
                          {String(monitoringSession.camera_status ?? "unknown")} · Mic:{" "}
                          {String(monitoringSession.microphone_status ?? "unknown")} · Raw media
                          retained: No
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Chronological Evidence Timeline */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Clock className="h-4 w-4 text-primary" />
                      Chronological Evidence Timeline ({detailEvents.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 max-h-[360px] overflow-y-auto">
                    {detailEvents.map((ev) => {
                      const SourceIcon =
                        ev.source === "camera"
                          ? Camera
                          : ev.source === "audio"
                            ? Mic
                            : ev.source === "browser"
                              ? Monitor
                              : FileText;
                      return (
                        <div
                          key={ev.id}
                          className="flex items-start justify-between gap-3 rounded-xl border border-border/80 p-3 text-xs"
                        >
                          <div className="flex items-start gap-2.5">
                            <SourceIcon className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-foreground">
                                  {ev.event_type.replaceAll("_", " ")}
                                </span>
                                <Badge variant="outline" className="capitalize">
                                  {ev.source}
                                </Badge>
                                <Badge variant="secondary" className="capitalize">
                                  {ev.confidence} conf.
                                </Badge>
                                {ev.reliability !== "reliable" && (
                                  <Badge variant="warning" className="capitalize">
                                    {ev.reliability}
                                  </Badge>
                                )}
                              </div>
                              {ev.conditions && (
                                <p className="text-muted-foreground">{ev.conditions}</p>
                              )}
                            </div>
                          </div>
                          <div className="text-right text-muted-foreground tabular-nums shrink-0">
                            <p>{new Date(ev.start_timestamp || ev.timestamp).toLocaleTimeString()}</p>
                            {ev.duration_ms > 0 && (
                              <p>{Math.round(ev.duration_ms / 1000)}s</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>

                {/* Administrator Decision Controls */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Administrator Decision</CardTitle>
                    <CardDescription>
                      Automated signals never auto-invalidate results or silently alter scores.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="review-notes">Administrator Notes / Audit Reason</Label>
                      <Textarea
                        id="review-notes"
                        rows={2}
                        value={decisionNotes}
                        onChange={(e) => setDecisionNotes(e.target.value)}
                        placeholder="Record your review reasoning (required for invalidation)..."
                      />
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      <Button
                        disabled={
                          submittingDecision ||
                          detailReview.review_status === "APPROVED" ||
                          detailReview.review_status === "INVALIDATED"
                        }
                        onClick={() => submitDecision("APPROVED")}
                      >
                        <CheckCircle2 className="h-4 w-4" /> Approve Result
                      </Button>
                      <Button
                        variant="outline"
                        disabled={
                          submittingDecision ||
                          detailReview.review_status === "INCONCLUSIVE" ||
                          detailReview.review_status === "INVALIDATED"
                        }
                        onClick={() => submitDecision("INCONCLUSIVE")}
                      >
                        <HelpCircle className="h-4 w-4" /> Mark as Inconclusive
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={
                          submittingDecision || detailReview.review_status === "INVALIDATED"
                        }
                        onClick={() => setInvalidateDialogOpen(true)}
                      >
                        <XCircle className="h-4 w-4" /> Invalidate Attempt
                      </Button>
                    </div>

                    {detailAudits.length > 0 && (
                      <div className="border-t border-border/70 pt-3 space-y-1.5">
                        <p className="text-xs font-semibold text-foreground">Audit History</p>
                        {detailAudits.map((a) => (
                          <div
                            key={a.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
                          >
                            <span>
                              {a.previous_status} → <strong>{a.new_status}</strong>
                              {a.notes ? ` — "${a.notes}"` : ""}
                            </span>
                            <span className="tabular-nums">
                              {new Date(a.timestamp).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>
      )}

      {/* Invalidation Confirmation Dialog */}
      <Dialog open={invalidateDialogOpen} onOpenChange={setInvalidateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Attempt Invalidation</DialogTitle>
            <DialogDescription>
              This marks the attempt as INVALIDATED under the assessment integrity policy and
              prevents it from qualifying for mastery progression. The original score and evidence
              remain preserved in the audit log.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setInvalidateDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={submittingDecision || decisionNotes.trim().length < 5}
              onClick={() => submitDecision("INVALIDATED")}
            >
              Confirm Invalidation
            </Button>
          </div>
          {decisionNotes.trim().length < 5 && (
            <p className="text-xs text-destructive">
              Please enter at least 5 characters in Administrator Notes before invalidating.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
