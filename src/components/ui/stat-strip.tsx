import React from "react";
import { cn } from "@/lib/utils/cn";

export interface StatItem {
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  tone?: "default" | "primary" | "success" | "warning" | "destructive";
}

interface StatStripProps {
  items: StatItem[];
  className?: string;
}

const TONE_CLASS: Record<NonNullable<StatItem["tone"]>, string> = {
  default: "text-foreground",
  primary: "text-primary",
  success: "text-emerald-700",
  warning: "text-amber-700",
  destructive: "text-destructive",
};

/**
 * Stripe/Linear-inspired compact hairline metric strip.
 * Avoids bloated floating stat cards while preserving clear numeric hierarchy.
 */
export function StatStrip({ items, className }: StatStripProps) {
  return (
    <div
      className={cn(
        "grid divide-y divide-border overflow-hidden rounded-xl border border-border bg-card sm:divide-x sm:divide-y-0",
        items.length === 2 && "sm:grid-cols-2",
        items.length === 3 && "sm:grid-cols-3",
        items.length === 4 && "sm:grid-cols-2 lg:grid-cols-4",
        items.length >= 5 && "sm:grid-cols-2 lg:grid-cols-5",
        className
      )}
    >
      {items.map((item, index) => (
        <div key={index} className="min-w-0 px-4 py-3.5">
          <p className="truncate text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
            {item.label}
          </p>
          <p
            className={cn(
              "mt-1 truncate text-xl font-semibold tracking-[-0.02em] tabular-nums",
              TONE_CLASS[item.tone ?? "default"]
            )}
          >
            {item.value}
          </p>
          {item.detail && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.detail}</p>
          )}
        </div>
      ))}
    </div>
  );
}
