"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  Mic,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { MonitoringMode } from "@/modules/quiz-batches/types";

interface PreAssessmentMediaCheckProps {
  title: string;
  instructions: string;
  monitoringMode: MonitoringMode;
  retentionDays: number;
  onReady: (result: {
    monitoringConsent: boolean;
    cameraVerified: boolean;
    micVerified: boolean;
    stream: MediaStream | null;
  }) => void;
  onCancel: () => void;
}

export function PreAssessmentMediaCheck({
  title,
  instructions,
  monitoringMode,
  retentionDays,
  onReady,
  onCancel,
}: PreAssessmentMediaCheckProps) {
  const requireCamera = monitoringMode !== "DISABLED";
  const requireMic = monitoringMode === "CAMERA_AND_MICROPHONE_REQUIRED";

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const [checking, setChecking] = useState(false);
  const [cameraOk, setCameraOk] = useState(!requireCamera);
  const [micOk, setMicOk] = useState(!requireMic);
  const [micLevel, setMicLevel] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);

  function stopTracks() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }

  useEffect(() => {
    return () => stopTracks();
  }, []);

  async function runMediaCheck() {
    setChecking(true);
    setErrorMessage(null);
    stopTracks();

    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Your browser does not support camera/microphone access or this page is not served over HTTPS."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: requireCamera
          ? {
              width: { ideal: 480, max: 640 },
              height: { ideal: 360, max: 480 },
              frameRate: { ideal: 15, max: 20 },
              facingMode: "user",
            }
          : false,
        audio: requireMic
          ? {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : false,
      });

      streamRef.current = stream;

      if (requireCamera) {
        const videoTracks = stream.getVideoTracks();
        if (videoTracks.length === 0 || videoTracks[0]!.readyState !== "live") {
          throw new Error("No live camera stream detected. Please connect a working camera.");
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraOk(true);
      }

      if (requireMic) {
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0 || audioTracks[0]!.readyState !== "live") {
          throw new Error(
            "No live microphone stream detected. Please connect a working microphone."
          );
        }
        setMicOk(true);

        // Lightweight Web Audio RMS meter
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          const tick = () => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i]! - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            setMicLevel(Math.min(100, Math.round(rms * 350)));
            rafRef.current = requestAnimationFrame(tick);
          };
          tick();
        }
      }
    } catch (err) {
      setCameraOk(!requireCamera);
      setMicOk(!requireMic);
      const msg =
        err instanceof Error
          ? err.message
          : "Camera or microphone permission was denied or hardware is unavailable.";
      setErrorMessage(
        `${msg} You must enable the required media permissions before starting this monitored assessment.`
      );
    } finally {
      setChecking(false);
    }
  }

  const allChecksPass = cameraOk && micOk && consentChecked;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-xl flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Pre-Assessment Setup: {title}
            </CardTitle>
            <Badge variant="warning">Monitoring Required</Badge>
          </div>
          <CardDescription>
            Complete the required device checks and review the privacy notice before starting.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {instructions && (
            <div className="rounded-xl border border-border bg-secondary/40 p-3.5 text-sm text-foreground">
              <p className="font-semibold text-xs uppercase tracking-wider text-muted-foreground mb-1">
                Instructions
              </p>
              <p className="whitespace-pre-line">{instructions}</p>
            </div>
          )}

          {/* Device Status */}
          <div className="grid gap-3 sm:grid-cols-2">
            {requireCamera && (
              <div className="flex items-center justify-between rounded-xl border border-border p-3">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Camera className="h-4 w-4 text-primary" />
                  Camera Status
                </span>
                {cameraOk ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Ready
                  </Badge>
                ) : (
                  <Badge variant="destructive" className="gap-1">
                    <XCircle className="h-3 w-3" /> Required
                  </Badge>
                )}
              </div>
            )}
            {requireMic && (
              <div className="flex items-center justify-between rounded-xl border border-border p-3">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Mic className="h-4 w-4 text-primary" />
                  Microphone Status
                </span>
                {micOk ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Ready ({micLevel}%)
                  </Badge>
                ) : (
                  <Badge variant="destructive" className="gap-1">
                    <XCircle className="h-3 w-3" /> Required
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Camera Preview */}
          {requireCamera && (
            <div className="space-y-2">
              <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-slate-950 flex items-center justify-center">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className="h-full w-full object-cover"
                />
                {!cameraOk && (
                  <span className="absolute text-xs text-slate-300">
                    Camera preview will appear after permission is granted
                  </span>
                )}
              </div>
            </div>
          )}

          {errorMessage && (
            <Alert variant="destructive" className="text-xs">
              <AlertTriangle className="h-4 w-4 inline mr-1.5" />
              {errorMessage}
            </Alert>
          )}

          <Button
            type="button"
            variant={cameraOk && micOk ? "outline" : "default"}
            className="w-full"
            disabled={checking}
            onClick={runMediaCheck}
          >
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            {cameraOk && micOk ? "Re-verify Camera & Microphone" : "Enable & Verify Devices"}
          </Button>

          {/* Privacy Notice */}
          <div className="rounded-xl border border-border bg-secondary/30 p-3.5 text-xs text-muted-foreground space-y-1.5">
            <p className="font-semibold text-foreground">Monitoring &amp; Privacy Notice</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Face presence, sustained head turns, multiple faces, and sustained speech patterns
                are analyzed locally on your device during this assessment.
              </li>
              <li>
                Continuous raw video and audio are <strong>not</strong> recorded or stored.
              </li>
              <li>
                A single movement or brief background noise does not automatically flag or fail your
                attempt; repeated patterns are reviewed by an administrator.
              </li>
              <li>
                If your camera or microphone disconnects during the quiz, the interruption is
                logged for review.
              </li>
              <li>
                Integrity metadata is retained for up to {retentionDays} days under platform
                governance rules.
              </li>
            </ul>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
            <Label htmlFor="monitoring-consent" className="text-xs leading-snug cursor-pointer">
              I understand the monitoring conditions and consent to camera/microphone checks for
              this assessment.
            </Label>
            <Switch
              id="monitoring-consent"
              checked={consentChecked}
              onCheckedChange={setConsentChecked}
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                stopTracks();
                onCancel();
              }}
            >
              Back to Quizzes
            </Button>
            <Button
              type="button"
              disabled={!allChecksPass}
              onClick={() => {
                const activeStream = streamRef.current;
                streamRef.current = null;
                if (rafRef.current !== null) {
                  cancelAnimationFrame(rafRef.current);
                  rafRef.current = null;
                }
                if (audioCtxRef.current) {
                  audioCtxRef.current.close().catch(() => {});
                  audioCtxRef.current = null;
                }
                onReady({
                  monitoringConsent: consentChecked,
                  cameraVerified: cameraOk,
                  micVerified: micOk,
                  stream: activeStream,
                });
              }}
            >
              Start Monitored Assessment
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
