"use client";

import React from "react";

interface Point {
  rating: number;
  accuracy: number;
  recordedAt: string;
}

export function RatingSparkline({ points }: { points: readonly Point[] }) {
  if (points.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-border bg-secondary/30 text-xs text-muted-foreground">
        Complete at least 2 Academic Battles to plot rating trajectory.
      </div>
    );
  }

  const width = 520;
  const height = 140;
  const padX = 18;
  const padY = 20;

  const ratings = points.map((p) => p.rating);
  const minR = Math.min(...ratings) - 15;
  const maxR = Math.max(...ratings) + 15;
  const range = Math.max(30, maxR - minR);

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.rating - minR) / range) * (height - padY * 2);
    return { x, y, rating: p.rating, date: p.recordedAt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = `M ${coords[0]!.x.toFixed(1)} ${height - padY} L ${coords
    .map((c) => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" L ")} L ${coords[coords.length - 1]!.x.toFixed(1)} ${height - padY} Z`;

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full overflow-visible rounded-xl border border-border/80 bg-secondary/25 p-2"
        role="img"
        aria-label="Competitive rating trajectory chart"
      >
        <defs>
          <linearGradient id="arenaRatingFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0c6e5c" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#0c6e5c" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#arenaRatingFill)" />
        <polyline
          fill="none"
          stroke="#0c6e5c"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
        {coords.map((c, idx) => (
          <circle
            key={idx}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 4.5 : 3}
            fill={idx === coords.length - 1 ? "#d95f2b" : "#ffffff"}
            stroke={idx === coords.length - 1 ? "#d95f2b" : "#0c6e5c"}
            strokeWidth="2"
          />
        ))}
      </svg>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>Start: {points[0]?.rating}</span>
        <span>Peak: {Math.max(...ratings)}</span>
        <span className="font-semibold text-foreground">
          Current: {points[points.length - 1]?.rating}
        </span>
      </div>
    </div>
  );
}
