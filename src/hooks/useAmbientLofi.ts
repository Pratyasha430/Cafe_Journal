import {useCallback, useEffect, useRef, useState} from 'react';

/**
 * Generates a gentle, warm acoustic felt-piano & soft harp cafe tune
 * purely in-browser via the Web Audio API (zero percussion/noise, no external files).
 * Always starts OFF by default and requires a user click to start.
 */

// Unhurried ~58 BPM -> each gentle arpeggio/melody pulse = 520ms
const PULSE_MS = 520;

interface CozyMeasure {
  // Arpeggiated warm chord notes across the 8 pulses of a bar
  arpeggio: number[];
  // Gentle singing melody notes on select pulses (0..7)
  melody: Partial<Record<number, {hz: number; dur: number; gain: number}>>;
}

// Peaceful, warm G-major acoustic progression: Gmaj7 -> Em9 -> Cmaj9 -> D6add9
const COZY_SONG: CozyMeasure[] = [
  {
    // Gmaj7: G3, D4, F#4, B4, D4, F#4, B4, D4
    arpeggio: [196.0, 293.66, 369.99, 493.88, 293.66, 369.99, 493.88, 293.66],
    melody: {
      0: {hz: 783.99, dur: 1.9, gain: 0.036}, // G5
      4: {hz: 739.99, dur: 1.4, gain: 0.032}, // F#5
      6: {hz: 587.33, dur: 1.5, gain: 0.03}, // D5
    },
  },
  {
    // Em9: E3, B3, F#4, G4, B3, F#4, G4, B3
    arpeggio: [164.81, 246.94, 369.99, 392.0, 246.94, 369.99, 392.0, 246.94],
    melody: {
      0: {hz: 493.88, dur: 2.0, gain: 0.034}, // B4
      4: {hz: 587.33, dur: 1.3, gain: 0.032}, // D5
      6: {hz: 659.25, dur: 1.5, gain: 0.034}, // E5
    },
  },
  {
    // Cmaj9: C3, G3, D4, E4, G4, D4, E4, G4
    arpeggio: [130.81, 196.0, 293.66, 329.63, 392.0, 293.66, 329.63, 392.0],
    melody: {
      0: {hz: 783.99, dur: 1.6, gain: 0.036}, // G5
      3: {hz: 659.25, dur: 1.3, gain: 0.032}, // E5
      5: {hz: 587.33, dur: 1.6, gain: 0.032}, // D5
    },
  },
  {
    // D6add9: D3, A3, E4, F#4, A4, F#4, E4, A3
    arpeggio: [146.83, 220.0, 329.63, 369.99, 440.0, 369.99, 329.63, 220.0],
    melody: {
      0: {hz: 587.33, dur: 1.8, gain: 0.034}, // D5
      4: {hz: 493.88, dur: 1.4, gain: 0.03}, // B4
      6: {hz: 440.0, dur: 1.8, gain: 0.03}, // A4
    },
  },
];

export function useAmbientLofi() {
  const [isPlaying, setIsPlaying] = useState(false);

  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const busRef = useRef<AudioNode | null>(null);
  const timerRef = useRef<number | null>(null);
  const stepRef = useRef<number>(0);

  const cleanupAudio = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    busRef.current = null;
    masterGainRef.current = null;
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, [cleanupAudio]);

  const playFeltPianoNote = (
    ctx: AudioContext,
    dest: AudioNode,
    hz: number,
    startTime: number,
    durationSec: number,
    peakGain: number,
  ) => {
    // Pure warm fundamental
    const main = ctx.createOscillator();
    main.type = 'sine';
    main.frequency.setValueAtTime(hz, startTime);

    // Subtle soft octave warmth (very low level so it sounds plush, never bright)
    const softSub = ctx.createOscillator();
    softSub.type = 'sine';
    softSub.frequency.setValueAtTime(hz * 0.5, startTime);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.18, startTime);

    // Cushion attack + smooth acoustic decay
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.065);
    env.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peakGain * 0.42),
      startTime + durationSec * 0.45,
    );
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    main.connect(env);
    softSub.connect(subGain);
    subGain.connect(env);
    env.connect(dest);

    main.start(startTime);
    softSub.start(startTime);

    const stopAt = startTime + durationSec + 0.06;
    main.stop(stopAt);
    softSub.stop(stopAt);
  };

  const schedulePulse = useCallback((ctx: AudioContext, step: number) => {
    const dest = busRef.current;
    if (!dest) return;

    const barIndex = Math.floor(step / 8) % COZY_SONG.length;
    const pulseIndex = step % 8;
    const measure = COZY_SONG[barIndex];
    const now = ctx.currentTime + 0.05;

    // Gentle acoustic fingerstyle arpeggio note on each pulse
    const arpHz = measure.arpeggio[pulseIndex];
    const isDownbeat = pulseIndex === 0;
    playFeltPianoNote(
      ctx,
      dest,
      arpHz,
      now,
      isDownbeat ? 2.9 : 1.75,
      isDownbeat ? 0.045 : 0.028,
    );

    // Delicate singing melody note on select beats
    const mel = measure.melody[pulseIndex];
    if (mel) {
      playFeltPianoNote(ctx, dest, mel.hz, now + 0.015, mel.dur, mel.gain);
    }
  }, []);

  const start = useCallback(async () => {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;

    cleanupAudio();

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Velvety lowpass filter for soft felt-piano warmth
    const feltFilter = ctx.createBiquadFilter();
    feltFilter.type = 'lowpass';
    feltFilter.frequency.value = 1050;
    feltFilter.Q.value = 0.4;

    // Soft dual-tap room ambiance (gives a dreamy acoustic coffeehouse space)
    const delayA = ctx.createDelay(1.0);
    delayA.delayTime.value = 0.34;
    const delayB = ctx.createDelay(1.0);
    delayB.delayTime.value = 0.51;

    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 720;

    const feedbackA = ctx.createGain();
    feedbackA.gain.value = 0.24;
    const wetMix = ctx.createGain();
    wetMix.gain.value = 0.32;

    feltFilter.connect(delayA);
    delayA.connect(delayB);
    delayB.connect(wetFilter);
    wetFilter.connect(feedbackA);
    feedbackA.connect(delayA);
    wetFilter.connect(wetMix);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.75, ctx.currentTime + 0.7);

    feltFilter.connect(masterGain);
    wetMix.connect(masterGain);
    masterGain.connect(ctx.destination);

    ctxRef.current = ctx;
    masterGainRef.current = masterGain;
    busRef.current = feltFilter;
    stepRef.current = 0;

    schedulePulse(ctx, 0);
    stepRef.current = 1;

    timerRef.current = window.setInterval(() => {
      if (!ctxRef.current) return;
      schedulePulse(ctxRef.current, stepRef.current);
      stepRef.current += 1;
    }, PULSE_MS);

    setIsPlaying(true);
  }, [cleanupAudio, schedulePulse]);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const ctx = ctxRef.current;
    const masterGain = masterGainRef.current;
    setIsPlaying(false);
    if (ctx && masterGain) {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(Math.max(masterGain.gain.value, 0.0001), now);
        masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        window.setTimeout(() => {
          cleanupAudio();
        }, 480);
        return;
      } catch {
        // Fallback immediate cleanup
      }
    }
    cleanupAudio();
  }, [cleanupAudio]);

  const toggle = useCallback(() => {
    if (isPlaying) {
      stop();
    } else {
      void start();
    }
  }, [isPlaying, start, stop]);

  return {isPlaying, toggle};
}
