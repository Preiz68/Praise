"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Upload, CheckCircle2, AlertTriangle, XCircle, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

interface ImportBatchRow {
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

export default function AdminImportHistoryPage() {
  const [batches, setBatches] = useState<ImportBatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/import-batches")
      .then((r) => r.json())
      .then((data) => {
        if (active) setBatches(data.batches ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Question Bank Studio
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Import History
          </h1>
          <p className="text-sm text-muted-foreground">
            Audit trail of bulk question import batches, validation results, and destinations.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href="/admin/curriculum">
              <ArrowLeft className="h-4 w-4" /> Question Bank
            </Link>
          </Button>
          <Button asChild>
            <Link href="/admin/curriculum/bulk-import">
              <Upload className="h-4 w-4" /> New Bulk Import
            </Link>
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading import batches...
        </div>
      ) : batches.length === 0 ? (
        <EmptyState
          icon={<Upload className="h-6 w-6" />}
          title="No import batches yet"
          description="Run your first bulk paste or CSV import to see batch audit logs here."
          action={
            <Button asChild>
              <Link href="/admin/curriculum/bulk-import">Open Bulk Import</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {batches.map((b) => (
            <Card key={b.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base font-mono">{b.id}</CardTitle>
                      {b.status === "completed" && (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3 mr-1" /> Completed
                        </Badge>
                      )}
                      {b.status === "partial" && (
                        <Badge variant="warning">
                          <AlertTriangle className="h-3 w-3 mr-1" /> Partial
                        </Badge>
                      )}
                      {b.status === "failed" && (
                        <Badge variant="destructive">
                          <XCircle className="h-3 w-3 mr-1" /> Failed
                        </Badge>
                      )}
                      <Badge variant="outline" className="uppercase">
                        {b.source_type}
                      </Badge>
                    </div>
                    <CardDescription>
                      {b.subject_title ?? "Subject"} → {b.topic_title ?? "Topic"} →{" "}
                      {b.question_set_title ?? "Question Set"} ·{" "}
                      {new Date(b.created_at).toLocaleString()}
                    </CardDescription>
                  </div>

                  <div className="flex items-center gap-4 text-sm tabular-nums">
                    <div>
                      <span className="text-muted-foreground">Parsed: </span>
                      <span className="font-semibold">{b.total_parsed}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Imported: </span>
                      <span className="font-semibold text-emerald-700">{b.imported_count}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Failed: </span>
                      <span className="font-semibold text-rose-700">{b.failed_count}</span>
                    </div>
                    {b.errors.length > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setExpandedId(expandedId === b.id ? null : b.id)}
                      >
                        {expandedId === b.id ? "Hide Errors" : "View Errors"}
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              {expandedId === b.id && b.errors.length > 0 && (
                <CardContent className="border-t border-border/70 pt-3">
                  <ul className="space-y-1 text-xs text-rose-700">
                    {b.errors.map((err, i) => (
                      <li key={i}>
                        Row #{err.index + 1}: {err.error}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
