import * as React from "react";
import { Progress as RadixProgress } from "radix-ui";
import { cn } from "@/lib/utils/cn";

export function Progress({
  className,
  value,
  indicatorClassName,
  thresholdMarker,
  ...props
}: React.ComponentPropsWithoutRef<typeof RadixProgress.Root> & {
  indicatorClassName?: string;
  /** Optional 0-100 benchmark line (e.g. 90 for the mastery threshold) */
  thresholdMarker?: number;
}) {
  const clamped = Math.max(0, Math.min(100, value ?? 0));
  return (
    <RadixProgress.Root
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-secondary",
        className
      )}
      value={clamped}
      {...props}
    >
      <RadixProgress.Indicator
        className={cn(
          "h-full w-full flex-1 rounded-full bg-primary transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)]",
          indicatorClassName
        )}
        style={{ transform: `translateX(-${100 - clamped}%)` }}
      />
      {typeof thresholdMarker === "number" && (
        <span
          aria-hidden="true"
          title={`${thresholdMarker}% mastery threshold`}
          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-foreground/45"
          style={{ left: `${Math.max(0, Math.min(100, thresholdMarker))}%` }}
        />
      )}
    </RadixProgress.Root>
  );
}
