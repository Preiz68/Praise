import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-[-0.005em] transition-colors",
  {
    variants: {
      variant: {
        default: "border-primary/15 bg-accent text-accent-foreground",
        spark: "border-[#d95f2b]/25 bg-[#fdf1eb] text-[#b4481a]",
        secondary: "border-border/80 bg-secondary text-secondary-foreground",
        success: "border-emerald-200/90 bg-emerald-50 text-emerald-800",
        warning: "border-amber-200/90 bg-amber-50 text-amber-800",
        destructive: "border-red-200/90 bg-red-50 text-red-700",
        outline: "border-border bg-card text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
