import { useCallback, useEffect, useRef, useState } from 'react';

export interface MicState {
  active: boolean;
  level: number;
  error: string | null;
  start: () => Promise<boolean>;
  stop: () => void;
  toggle: () => Promise<boolean>;
  getStream: () => MediaStream | null;
}

/**
 * Real microphone capture with a live level meter.
 * Uses browser echo cancellation / noise suppression so room audio stays clear.
 */
export function useMic(): MicState {
  const [active, setActive] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const cleanup = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => undefined);
      ctxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setLevel(0);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (streamRef.current) {
      setActive(true);
      return true;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot access the microphone.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteTimeDomainData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i += 1) {
          const v = (buffer[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / buffer.length);
        setLevel(Math.min(1, rms * 4.2));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      setActive(true);
      return true;
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was blocked. Allow mic access to speak.'
          : 'Could not start the microphone on this device.';
      setError(message);
      cleanup();
      setActive(false);
      return false;
    }
  }, [cleanup]);

  const stop = useCallback(() => {
    cleanup();
    setActive(false);
  }, [cleanup]);

  const toggle = useCallback(async () => {
    if (active) {
      stop();
      return false;
    }
    return start();
  }, [active, start, stop]);

  useEffect(() => cleanup, [cleanup]);

  return { active, level, error, start, stop, toggle, getStream: () => streamRef.current };
}
