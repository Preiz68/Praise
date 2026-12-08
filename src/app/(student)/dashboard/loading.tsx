import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="space-y-4 lg:space-y-5">
      <div className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-5 w-40" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-7 w-14 rounded-full" />
          <Skeleton className="h-7 w-24 rounded-full" />
          <Skeleton className="h-7 w-28 rounded-full" />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-12 lg:gap-5">
        <div className="space-y-4 md:col-span-2 lg:col-span-7">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="hidden lg:block h-44 w-full rounded-2xl" />
          <Skeleton className="hidden lg:block h-52 w-full rounded-2xl" />
        </div>
        <div className="grid gap-4 md:col-span-2 md:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
          <Skeleton className="lg:hidden h-44 w-full rounded-2xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="lg:hidden h-44 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
