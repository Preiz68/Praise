import * as React from "react";
import { cn } from "@/lib/utils/cn";

export function Alert({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  variant?: "default" | "success" | "destructive" | "warning";
}) {
  const styles = {
    default: "border-border bg-secondary/70 text-foreground",
    success: "border-emerald-200/90 bg-emerald-50/90 text-emerald-950",
    destructive: "border-red-200/90 bg-red-50/90 text-red-950",
    warning: "border-amber-200/90 bg-amber-50/90 text-amber-950",
  };
  return (
    <div
      role="alert"
      className={cn("rounded-xl border px-4 py-3.5 text-sm leading-relaxed", styles[variant], className)}
      {...props}
    />
  );
}
