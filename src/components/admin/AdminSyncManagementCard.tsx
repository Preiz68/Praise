"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CloudDownload, RefreshCw, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { apiFetch } from "@/lib/http/client";
import { formatRelativeDate } from "@/lib/utils/format";
import type { OfflineAvailabilityPolicy, QuestionSetKind } from "@/types/offline";

interface AdminSyncSetItem {
  id: string;
  kind: QuestionSetKind;
  title: string;
  isPublished: boolean;
  isWithdrawn: boolean;
  version: number;
  offlinePolicy: OfflineAvailabilityPolicy;
  syncedStudentsCount: number;
  latestSyncedAt: string | null;
  updatedAt: string;
}

export function AdminSyncManagementCard() {
  const [sets, setSets] = useState<AdminSyncSetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadSets = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ sets: AdminSyncSetItem[] }>("/api/admin/sync-overview", {
        method: "GET",
      });
      setSets(res.sets);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sync overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ sets: AdminSyncSetItem[] }>("/api/admin/sync-overview", { method: "GET" })
      .then((res) => {
        if (!cancelled) setSets(res.sets);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load sync overview.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function updateSet(
    item: AdminSyncSetItem,
    patch: {
      offlinePolicy?: OfflineAvailabilityPolicy;
      isWithdrawn?: boolean;
      bumpVersion?: boolean;
    }
  ) {
    setUpdatingId(item.id);
    setError(null);
    try {
      await apiFetch("/api/admin/sync-overview", {
        method: "PATCH",
        body: JSON.stringify({
          setId: item.id,
          kind: item.kind,
          ...patch,
        }),
      });
      await loadSets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update offline policy.");
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <CloudDownload className="h-4 w-4 text-primary" />
            Offline &amp; Question-Sync Management
          </CardTitle>
          <CardDescription>
            All question sets are available for offline practice by default. Disable offline
            access for admin-organized quizzes or enable offline formal assessments where needed.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadSets()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <Alert variant="destructive">{error}</Alert>}

        {loading && sets.length === 0 ? (
          <p className="text-xs text-muted-foreground">Loading question-set sync controls...</p>
        ) : sets.length === 0 ? (
          <p className="text-xs text-muted-foreground">No question sets found.</p>
        ) : (
          <div className="space-y-2.5">
            {sets.slice(0, 20).map((item) => (
              <div
                key={`${item.kind}-${item.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 p-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{item.title}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {item.kind === "practice" ? "Practice" : "Curriculum"} • v{item.version}
                    </Badge>
                    {!item.isPublished && (
                      <Badge variant="secondary" className="text-[10px]">
                        Draft
                      </Badge>
                    )}
                    {item.isWithdrawn && (
                      <Badge variant="destructive" className="text-[10px]">
                        Withdrawn
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground">
                    Synced acknowledgments: {item.syncedStudentsCount} student
                    {item.syncedStudentsCount === 1 ? "" : "s"}
                    {item.latestSyncedAt
                      ? ` • Last ack ${formatRelativeDate(item.latestSyncedAt)}`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Offline policy for ${item.title}`}
                    value={item.offlinePolicy}
                    disabled={updatingId === item.id}
                    onChange={(e) =>
                      void updateSet(item, {
                        offlinePolicy: e.target.value as OfflineAvailabilityPolicy,
                      })
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="disabled">Offline Disabled (Online Only)</option>
                    <option value="practice_only">Offline Practice Only</option>
                    {item.kind === "curriculum" && (
                      <option value="offline_assessment">
                        Offline Formal Assessment (Review Required)
                      </option>
                    )}
                  </select>

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={updatingId === item.id}
                    onClick={() => void updateSet(item, { bumpVersion: true })}
                  >
                    Bump Version
                  </Button>

                  <Button
                    size="sm"
                    variant={item.isWithdrawn ? "secondary" : "ghost"}
                    className="h-8 text-xs"
                    disabled={updatingId === item.id}
                    onClick={() => void updateSet(item, { isWithdrawn: !item.isWithdrawn })}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {item.isWithdrawn ? "Restore" : "Withdraw"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
