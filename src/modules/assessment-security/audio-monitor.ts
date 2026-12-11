"use client";

import type { ProctoringSignal } from "./camera-monitor";
import type { AssessmentSecurityConfig } from "./types";

interface AudioMonitorOptions {
  stream: MediaStream;
  config: Pick<AssessmentSecurityConfig, "speechActivityDurationMs" | "eventCooldownMs">;
  onSignal: (signal: ProctoringSignal) => void;
  onStatusChange?: (status: { reliable: boolean; limitation: string | null }) => void;
}

export class AudioProctoringMonitor {
  private readonly stream: MediaStream;
  private readonly config: AudioMonitorOptions["config"];
  private readonly onSignal: AudioMonitorOptions["onSignal"];
  private readonly onStatusChange?: AudioMonitorOptions["onStatusChange"];

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private timerId: number | null = null;
  private stopped = false;

  private noiseFloor = 18;
  private calibrationSamples = 0;
  private speechStartMs: number | null = null;
  private speechEventCount = 0;
  private centroidHistory: number[] = [];
  private lastEmitMs = new Map<string, number>();

  constructor(options: AudioMonitorOptions) {
    this.stream = options.stream;
    this.config = options.config;
    this.onSignal = options.onSignal;
    this.onStatusChange = options.onStatusChange;
  }

  async start(): Promise<void> {
    if (this.stopped) return;

    const audioTrack = this.stream.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.addEventListener("ended", this.handleTrackEnded);
      audioTrack.addEventListener("mute", this.handleTrackMuted);
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.6;
      source.connect(this.analyser);
      this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.onStatusChange?.({ reliable: true, limitation: null });
      this.scheduleNextSample();
    } catch {
      this.onStatusChange?.({
        reliable: false,
        limitation: "Audio monitoring unavailable on this device.",
      });
    }
  }

  private handleTrackEnded = () => {
    if (this.stopped) return;
    const now = Date.now();
    this.onStatusChange?.({ reliable: false, limitation: "Microphone disconnected" });
    this.emit("MICROPHONE_INTERRUPTED", now, now, "high", "unavailable", false, "Microphone track ended.");
  };

  private handleTrackMuted = () => {
    if (this.stopped) return;
    this.onStatusChange?.({ reliable: false, limitation: "Microphone muted" });
  };

  private scheduleNextSample() {
    if (this.stopped) return;
    this.timerId = window.setTimeout(() => this.sampleAudio(), 250);
  }

  private sampleAudio() {
    if (this.stopped || !this.analyser || !this.freqData || !this.audioCtx) return;

    this.analyser.getByteFrequencyData(this.freqData);
    const sampleRate = this.audioCtx.sampleRate || 48000;
    const binHz = sampleRate / this.analyser.fftSize;
    const startBin = Math.max(1, Math.floor(300 / binHz));
    const endBin = Math.min(this.freqData.length - 1, Math.ceil(3400 / binHz));

    let speechSum = 0;
    let weightedFreqSum = 0;
    let binCount = 0;

    for (let i = startBin; i <= endBin; i++) {
      const mag = this.freqData[i]!;
      speechSum += mag;
      weightedFreqSum += mag * (i * binHz);
      binCount++;
    }

    const avgEnergy = binCount > 0 ? speechSum / binCount : 0;

    // Adaptive ambient noise floor calibration over first ~2 seconds (8 samples)
    if (this.calibrationSamples < 8) {
      this.noiseFloor =
        this.calibrationSamples === 0
          ? Math.max(12, avgEnergy)
          : this.noiseFloor * 0.7 + avgEnergy * 0.3;
      this.calibrationSamples++;
      this.scheduleNextSample();
      return;
    }

    // Require clear speech-band energy above adaptive noise floor
    const threshold = Math.max(24, this.noiseFloor * 1.75);
    const nowMs = Date.now();

    if (avgEnergy > threshold) {
      if (this.speechStartMs === null) {
        this.speechStartMs = nowMs;
        this.centroidHistory = [];
      }
      if (speechSum > 0) {
        this.centroidHistory.push(weightedFreqSum / speechSum);
      }

      if (nowMs - this.speechStartMs >= this.config.speechActivityDurationMs) {
        this.speechEventCount++;
        const isRepeated = this.speechEventCount >= 2;
        this.emit(
          isRepeated ? "REPEATED_SPEECH_ACTIVITY" : "SUSTAINED_SPEECH_ACTIVITY",
          this.speechStartMs,
          nowMs,
          "medium",
          "reliable",
          isRepeated
        );

        // Heuristic spectral-centroid shift check for possible multiple voices (low confidence, supporting only)
        if (this.centroidHistory.length >= 6) {
          const minC = Math.min(...this.centroidHistory);
          const maxC = Math.max(...this.centroidHistory);
          if (maxC - minC > 650) {
            this.emit(
              "POSSIBLE_MULTIPLE_VOICES",
              this.speechStartMs,
              nowMs,
              "low",
              "degraded",
              isRepeated,
              "Distinct pitch/spectral shifts observed; cannot confirm speaker identity."
            );
          }
        }

        this.speechStartMs = nowMs;
        this.centroidHistory = [];
      }
    } else {
      // Slowly adapt noise floor upward/downward during quiet periods
      this.noiseFloor = this.noiseFloor * 0.96 + avgEnergy * 0.04;
      this.speechStartMs = null;
      this.centroidHistory = [];
    }

    this.scheduleNextSample();
  }

  private emit(
    eventType: ProctoringSignal["eventType"],
    startMs: number,
    endMs: number,
    confidence: ProctoringSignal["confidence"],
    reliability: ProctoringSignal["reliability"],
    isRepeated: boolean,
    conditions?: string
  ) {
    const prev = this.lastEmitMs.get(eventType) ?? 0;
    if (endMs - prev < this.config.eventCooldownMs) return;
    this.lastEmitMs.set(eventType, endMs);

    const bucket = Math.floor(endMs / Math.max(1000, this.config.eventCooldownMs));
    this.onSignal({
      eventType,
      source: "audio",
      startTimestamp: new Date(startMs).toISOString(),
      endTimestamp: new Date(endMs).toISOString(),
      durationMs: Math.max(0, endMs - startMs),
      frequency: 1,
      confidence,
      reliability,
      isRepeated,
      conditions: conditions ?? null,
      dedupeKey: `aud_${eventType}_${bucket}`,
    });
  }

  stop() {
    this.stopped = true;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    const audioTrack = this.stream.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.removeEventListener("ended", this.handleTrackEnded);
      audioTrack.removeEventListener("mute", this.handleTrackMuted);
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
