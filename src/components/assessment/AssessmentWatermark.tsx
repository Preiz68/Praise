"use client";

import React, { useMemo } from "react";

interface AssessmentWatermarkProps {
  studentName: string;
  assessmentId: string;
  sessionId: string;
  visible?: boolean;
}

/**
 * Renders a subtle, repeating, non-interactive watermark across the question area.
 * Never includes sensitive tokens or private account credentials.
 */
export function AssessmentWatermark({
  studentName,
  assessmentId,
  sessionId,
  visible = true,
}: AssessmentWatermarkProps) {
  const label = useMemo(() => {
    const cleanName = studentName.trim().slice(0, 28) || "Student";
    const topicRef = assessmentId.slice(0, 6).toUpperCase();
    const sessRef = sessionId.slice(0, 8).toUpperCase();
    return `${cleanName} · ${topicRef} · ${sessRef}`;
  }, [studentName, assessmentId, sessionId]);

  const encodedSvg = useMemo(() => {
    const safeLabel = label.replace(/[<>&"']/g, "");
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='280' height='150' viewBox='0 0 280 150'><text x='140' y='75' text-anchor='middle' dominant-baseline='middle' transform='rotate(-24 140 75)' font-family='system-ui,sans-serif' font-size='11' font-weight='600' fill='currentColor'>${safeLabel}</text></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [label]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 z-10 overflow-hidden opacity-[0.065] text-foreground"
      style={{
        backgroundImage: encodedSvg,
        backgroundRepeat: "repeat",
      }}
    />
  );
}
