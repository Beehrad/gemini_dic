import { useEffect, useRef } from 'react';

interface WaveformBarProps {
  isActive: boolean;
  isMuted: boolean;
  isSpeakingOutput: boolean;
  getInputAnalyser: () => AnalyserNode | null;
  getOutputAnalyser: () => AnalyserNode | null;
}

const BAR_COUNT = 28;

export function WaveformBar({
  isActive,
  isMuted,
  isSpeakingOutput,
  getInputAnalyser,
  getOutputAnalyser,
}: WaveformBarProps) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resetBars = () => {
      for (let i = 0; i < BAR_COUNT; i++) {
        const el = barRefs.current[i];
        if (el) {
          el.style.transform = 'scaleY(0.14)';
        }
      }
    };

    if (!isActive || prefersReduced) {
      resetBars();
      return;
    }

    const inputData = new Uint8Array(64);
    const outputData = new Uint8Array(64);

    const draw = () => {
      const outputAnalyser = isSpeakingOutput ? getOutputAnalyser() : null;
      const inputAnalyser = !isMuted ? getInputAnalyser() : null;
      const activeAnalyser = outputAnalyser || inputAnalyser;
      const data = outputAnalyser ? outputData : inputData;

      if (activeAnalyser) {
        activeAnalyser.getByteFrequencyData(data);
        for (let i = 0; i < BAR_COUNT; i++) {
          const el = barRefs.current[i];
          if (!el) continue;
          const idx = Math.floor((i / BAR_COUNT) * Math.min(32, data.length));
          const value = data[idx] / 255;
          const scale = Math.max(0.14, Math.min(1, value * 1.35 + 0.1));
          el.style.transform = `scaleY(${scale.toFixed(3)})`;
        }
      } else {
        resetBars();
      }

      rafRef.current = window.requestAnimationFrame(draw);
    };

    rafRef.current = window.requestAnimationFrame(draw);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [getInputAnalyser, getOutputAnalyser, isActive, isMuted, isSpeakingOutput]);

  return (
    <div
      className="flex h-8 items-center gap-[3px]"
      aria-hidden="true"
    >
      {Array.from({ length: BAR_COUNT }).map((_, i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          style={{ transform: 'scaleY(0.14)' }}
          className={`h-7 w-[2px] rounded-full transition-colors duration-150 ${
            !isActive
              ? 'bg-[#D6D6D0]'
              : isSpeakingOutput
                ? 'bg-[#0F766E]'
                : isMuted
                  ? 'bg-[#C4C4BC]'
                  : 'bg-[#C2410C]'
          }`}
        />
      ))}
    </div>
  );
}
