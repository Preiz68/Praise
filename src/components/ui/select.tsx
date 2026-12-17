import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => {
  return (
    <div className="relative min-w-0">
      <select
        ref={ref}
        className={cn(
          "flex h-10 w-full min-w-0 appearance-none rounded-lg border border-input bg-card pl-3.5 pr-9 py-2 text-base sm:text-sm text-foreground shadow-[0_1px_1px_rgb(11_18_32/0.02)] transition-colors hover:border-slate-400/80 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-secondary/60 disabled:opacity-60 cursor-pointer",
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
});
Select.displayName = "Select";
