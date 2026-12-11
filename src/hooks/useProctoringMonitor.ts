"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/http/client";
import { CameraProctoringMonitor, type ProctoringSignal } from "@/modules/assessment-security/camera-monitor";
import { AudioProctoringMonitor } from "@/modules/assessment-security/audio-monitor";
import type { AssessmentSecurityConfig } from "@/modules/assessment-security/types";

interface UseProctoringMonitorParams {
  enabled: boolean;
  attemptId: string | null;
  assessmentId: string;
  sessionId: string | null;
  stream: MediaStream | null;
  securityConfig: AssessmentSecurityConfig;
}

export function useProctoringMonitor({
  enabled,
  attemptId,
  assessmentId,
  sessionId,
  stream,
  securityConfig,
}: UseProctoringMonitorParams) {
  const [cameraLimitation, setCameraLimitation] = useState<string | null>(null);
  const [audioLimitation, setAudioLimitation] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !attemptId || !stream) return;

    const sendSignal = (sig: ProctoringSignal) => {
      void apiFetch(`/api/assessments/${attemptId}/events`, {
        method: "POST",
        body: JSON.stringify({
          assessmentId,
          ...(sessionId ? { sessionId } : {}),
          ...sig,
        }),
      }).catch(() => {});
    };

    let cameraMonitor: CameraProctoringMonitor | null = null;
    let audioMonitor: AudioProctoringMonitor | null = null;

    if (securityConfig.cameraMonitoringEnabled && stream.getVideoTracks().length > 0) {
      cameraMonitor = new CameraProctoringMonitor({
        stream,
        config: securityConfig,
        onSignal: sendSignal,
        onStatusChange: (s) => setCameraLimitation(s.limitation),
      });
      void cameraMonitor.start();
    }

    if (securityConfig.audioMonitoringEnabled && stream.getAudioTracks().length > 0) {
      audioMonitor = new AudioProctoringMonitor({
        stream,
        config: securityConfig,
        onSignal: sendSignal,
        onStatusChange: (s) => setAudioLimitation(s.limitation),
      });
      void audioMonitor.start();
    }

    return () => {
      cameraMonitor?.stop();
      audioMonitor?.stop();
    };
  }, [enabled, attemptId, assessmentId, sessionId, stream, securityConfig]);

  return {
    cameraLimitation,
    audioLimitation,
  };
}
