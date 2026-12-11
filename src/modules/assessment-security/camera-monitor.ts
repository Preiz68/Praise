"use client";

import type { ConfidenceCategory, IntegrityEventType, SensorReliability } from "./integrity-log";
import type { AssessmentSecurityConfig } from "./types";

export interface ProctoringSignal {
  eventType: IntegrityEventType;
  source: "camera" | "audio";
  startTimestamp: string;
  endTimestamp: string;
  durationMs: number;
  frequency: number;
  confidence: ConfidenceCategory;
  reliability: SensorReliability;
  isRepeated: boolean;
  conditions?: string | null;
  dedupeKey: string;
  metadata?: Record<string, string | number | boolean | null>;
}

interface CameraMonitorOptions {
  stream: MediaStream;
  config: Pick<
    AssessmentSecurityConfig,
    "headDeviationDurationMs" | "faceAbsenceGraceMs" | "gazeDeviationDurationMs" | "eventCooldownMs"
  >;
  onSignal: (signal: ProctoringSignal) => void;
  onStatusChange?: (status: { reliable: boolean; limitation: string | null }) => void;
}

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm";
const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export class CameraProctoringMonitor {
  private readonly stream: MediaStream;
  private readonly config: CameraMonitorOptions["config"];
  private readonly onSignal: CameraMonitorOptions["onSignal"];
  private readonly onStatusChange?: CameraMonitorOptions["onStatusChange"];

  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private landmarker: {
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => {
      faceLandmarks?: Array<Array<{ x: number; y: number; z?: number }>>;
    };
    close?: () => void;
  } | null = null;

  private timerId: number | null = null;
  private stopped = false;
  private sampleIntervalMs = 500; // 2 FPS default for low-end Android battery/CPU

  // State trackers
  private absenceStartMs: number | null = null;
  private headDevStartMs: number | null = null;
  private headTurnCount = 0;
  private gazeDevStartMs: number | null = null;
  private gazeDevCount = 0;
  private multiFaceStartMs: number | null = null;
  private obstructionStartMs: number | null = null;
  private poorLightingNotified = false;
  private lastEmitMs = new Map<string, number>();

  constructor(options: CameraMonitorOptions) {
    this.stream = options.stream;
    this.config = options.config;
    this.onSignal = options.onSignal;
    this.onStatusChange = options.onStatusChange;
  }

  async start(): Promise<void> {
    if (this.stopped) return;

    const videoTrack = this.stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener("ended", this.handleTrackEnded);
      videoTrack.addEventListener("mute", this.handleTrackMuted);
    }

    this.video = document.createElement("video");
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});

    this.canvas = document.createElement("canvas");
    this.canvas.width = 64;
    this.canvas.height = 48;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });

    try {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        numFaces: 3,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      this.onStatusChange?.({ reliable: true, limitation: null });
    } catch {
      this.onStatusChange?.({
        reliable: false,
        limitation: "Face landmarker unavailable on this device/network.",
      });
      this.emit({
        eventType: "MONITORING_UNAVAILABLE",
        startMs: Date.now(),
        endMs: Date.now(),
        confidence: "high",
        reliability: "unavailable",
        isRepeated: false,
        conditions: "MediaPipe Face Landmarker could not initialize; camera monitoring unavailable.",
      });
      return;
    }

    this.scheduleNextSample();
  }

  private handleTrackEnded = () => {
    if (this.stopped) return;
    const now = Date.now();
    this.onStatusChange?.({ reliable: false, limitation: "Camera disconnected" });
    this.emit({
      eventType: "CAMERA_INTERRUPTED",
      startMs: now,
      endMs: now,
      confidence: "high",
      reliability: "unavailable",
      isRepeated: false,
      conditions: "Camera track ended during assessment.",
    });
  };

  private handleTrackMuted = () => {
    if (this.stopped) return;
    this.onStatusChange?.({ reliable: false, limitation: "Camera stream muted/paused" });
  };

  private scheduleNextSample() {
    if (this.stopped) return;
    this.timerId = window.setTimeout(() => this.processFrame(), this.sampleIntervalMs);
  }

  private processFrame() {
    if (this.stopped || !this.video || !this.landmarker) return;
    if (this.video.readyState < 2 || this.video.videoWidth === 0) {
      this.scheduleNextSample();
      return;
    }

    const t0 = performance.now();
    const nowMs = Date.now();

    // 1. Lighting & Obstruction check on 64x48 canvas
    const lighting = this.inspectLighting();
    if (lighting.obstructed) {
      if (this.obstructionStartMs === null) this.obstructionStartMs = nowMs;
      if (nowMs - this.obstructionStartMs >= 4000) {
        this.emit({
          eventType: "CAMERA_OBSTRUCTION",
          startMs: this.obstructionStartMs,
          endMs: nowMs,
          confidence: "medium",
          reliability: "degraded",
          isRepeated: false,
          conditions: "Very dark/uniform frame indicating possible camera obstruction.",
        });
        this.obstructionStartMs = nowMs;
      }
      this.scheduleNextSample();
      return;
    } else {
      this.obstructionStartMs = null;
    }

    if (lighting.poor && !this.poorLightingNotified) {
      this.poorLightingNotified = true;
      this.onStatusChange?.({ reliable: false, limitation: "Poor lighting detected" });
      this.emit({
        eventType: "POOR_LIGHTING",
        startMs: nowMs,
        endMs: nowMs,
        confidence: "medium",
        reliability: "unavailable",
        isRepeated: false,
        conditions: "Low ambient brightness; face tracking reliability reduced.",
      });
    } else if (!lighting.poor && this.poorLightingNotified) {
      this.poorLightingNotified = false;
      this.onStatusChange?.({ reliable: true, limitation: null });
    }

    // 2. Run Face Landmarker
    try {
      const result = this.landmarker.detectForVideo(this.video, t0);
      const faces = result.faceLandmarks ?? [];

      // Face absence
      if (faces.length === 0) {
        this.headDevStartMs = null;
        this.gazeDevStartMs = null;
        this.multiFaceStartMs = null;
        if (this.absenceStartMs === null) this.absenceStartMs = nowMs;
        if (nowMs - this.absenceStartMs >= this.config.faceAbsenceGraceMs) {
          this.emit({
            eventType: "FACE_ABSENCE",
            startMs: this.absenceStartMs,
            endMs: nowMs,
            confidence: lighting.poor ? "low" : "high",
            reliability: lighting.poor ? "degraded" : "reliable",
            isRepeated: false,
            conditions: lighting.poor ? "Low lighting during face absence" : null,
          });
          this.absenceStartMs = nowMs;
        }
      } else {
        this.absenceStartMs = null;

        // Multiple faces
        if (faces.length > 1) {
          if (this.multiFaceStartMs === null) this.multiFaceStartMs = nowMs;
          if (nowMs - this.multiFaceStartMs >= 2000) {
            this.emit({
              eventType: "MULTIPLE_FACES_PRESENT",
              startMs: this.multiFaceStartMs,
              endMs: nowMs,
              confidence: "high",
              reliability: "reliable",
              isRepeated: false,
              metadata: { faceCount: faces.length },
            });
            this.multiFaceStartMs = nowMs;
          }
        } else {
          this.multiFaceStartMs = null;
        }

        // Primary face head orientation & gaze estimation
        const lm = faces[0]!;
        const headDeviated = this.isHeadDeviated(lm);
        if (headDeviated.deviated) {
          if (this.headDevStartMs === null) this.headDevStartMs = nowMs;
          if (nowMs - this.headDevStartMs >= this.config.headDeviationDurationMs) {
            this.headTurnCount++;
            this.emit({
              eventType:
                this.headTurnCount >= 2 ? "REPEATED_HEAD_TURNS" : "SUSTAINED_HEAD_DEVIATION",
              startMs: this.headDevStartMs,
              endMs: nowMs,
              confidence: lighting.poor ? "low" : "medium",
              reliability: lighting.poor ? "degraded" : "reliable",
              isRepeated: this.headTurnCount >= 2,
              metadata: { direction: headDeviated.direction },
            });
            this.headDevStartMs = nowMs;
          }
        } else {
          this.headDevStartMs = null;
        }

        const gazeDeviated = this.isGazeDeviated(lm);
        if (gazeDeviated) {
          if (this.gazeDevStartMs === null) this.gazeDevStartMs = nowMs;
          if (nowMs - this.gazeDevStartMs >= this.config.gazeDeviationDurationMs) {
            this.gazeDevCount++;
            this.emit({
              eventType:
                this.gazeDevCount >= 2 ? "REPEATED_GAZE_DEVIATION" : "SUSTAINED_GAZE_DEVIATION",
              startMs: this.gazeDevStartMs,
              endMs: nowMs,
              confidence: "low",
              reliability: lighting.poor ? "degraded" : "reliable",
              isRepeated: this.gazeDevCount >= 2,
            });
            this.gazeDevStartMs = nowMs;
          }
        } else {
          this.gazeDevStartMs = null;
        }
      }
    } catch {
      // Ignore transient frame errors
    }

    // Adaptive throttling for low-end Android phones
    const elapsed = performance.now() - t0;
    if (elapsed > 180 && this.sampleIntervalMs < 1000) {
      this.sampleIntervalMs = 1000;
    }

    this.scheduleNextSample();
  }

  private inspectLighting(): { poor: boolean; obstructed: boolean } {
    if (!this.ctx || !this.video || !this.canvas) return { poor: false, obstructed: false };
    this.ctx.drawImage(this.video, 0, 0, 64, 48);
    const data = this.ctx.getImageData(0, 0, 64, 48).data;
    let sum = 0;
    let sumSq = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      sum += luma;
      sumSq += luma * luma;
    }
    const mean = sum / pixels;
    const variance = sumSq / pixels - mean * mean;
    return {
      obstructed: mean < 10 && variance < 6,
      poor: mean < 28,
    };
  }

  private isHeadDeviated(lm: Array<{ x: number; y: number }>): {
    deviated: boolean;
    direction: string;
  } {
    const nose = lm[1];
    const leftEye = lm[33];
    const rightEye = lm[263];
    if (!nose || !leftEye || !rightEye) return { deviated: false, direction: "center" };

    const eyeSpan = Math.abs(rightEye.x - leftEye.x);
    if (eyeSpan < 0.04) return { deviated: false, direction: "center" };

    const eyeMidX = (leftEye.x + rightEye.x) / 2;
    const yawRatio = (nose.x - eyeMidX) / eyeSpan;

    // Require significant turn (> 0.28 normalized ratio) so natural reading/posture shifts are ignored
    if (yawRatio > 0.28) return { deviated: true, direction: "right" };
    if (yawRatio < -0.28) return { deviated: true, direction: "left" };
    return { deviated: false, direction: "center" };
  }

  private isGazeDeviated(lm: Array<{ x: number; y: number }>): boolean {
    // Supporting gaze estimate: ignore blinks and downward reading
    const outerLeft = lm[33];
    const innerLeft = lm[133];
    const leftIris = lm[468];
    const topLid = lm[159];
    const botLid = lm[145];
    if (!outerLeft || !innerLeft || !leftIris || !topLid || !botLid) return false;

    const eyeHeight = Math.abs(botLid.y - topLid.y);
    const eyeWidth = Math.abs(innerLeft.x - outerLeft.x);
    if (eyeWidth < 0.01 || eyeHeight / eyeWidth < 0.15) {
      // Blinking or eyes closed
      return false;
    }

    const horizRatio = (leftIris.x - outerLeft.x) / eyeWidth;
    return horizRatio < 0.22 || horizRatio > 0.78;
  }

  private emit(params: {
    eventType: IntegrityEventType;
    startMs: number;
    endMs: number;
    confidence: ConfidenceCategory;
    reliability: SensorReliability;
    isRepeated: boolean;
    conditions?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
  }) {
    const prev = this.lastEmitMs.get(params.eventType) ?? 0;
    if (params.endMs - prev < this.config.eventCooldownMs) return;
    this.lastEmitMs.set(params.eventType, params.endMs);

    const bucket = Math.floor(params.endMs / Math.max(1000, this.config.eventCooldownMs));
    this.onSignal({
      eventType: params.eventType,
      source: "camera",
      startTimestamp: new Date(params.startMs).toISOString(),
      endTimestamp: new Date(params.endMs).toISOString(),
      durationMs: Math.max(0, params.endMs - params.startMs),
      frequency: 1,
      confidence: params.confidence,
      reliability: params.reliability,
      isRepeated: params.isRepeated,
      conditions: params.conditions ?? null,
      dedupeKey: `cam_${params.eventType}_${bucket}`,
      metadata: params.metadata,
    });
  }

  stop() {
    this.stopped = true;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    const videoTrack = this.stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.removeEventListener("ended", this.handleTrackEnded);
      videoTrack.removeEventListener("mute", this.handleTrackMuted);
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    this.landmarker?.close?.();
    this.landmarker = null;
  }
}
