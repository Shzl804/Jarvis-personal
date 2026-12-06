import { useEffect, useRef } from 'react';
import type { VoiceState } from '../../shared/types.ts';

interface VoiceOrbProps {
  state: VoiceState;
  audioLevel: number;
  accent: 'cyan' | 'azure' | 'emerald';
  reducedMotion: boolean;
  onClick: () => void;
}

const ACCENT_PALETTES = {
  cyan: { primary: '34, 211, 238', secondary: '59, 130, 246' },
  azure: { primary: '59, 130, 246', secondary: '99, 102, 241' },
  emerald: { primary: '16, 185, 129', secondary: '34, 211, 238' },
};

const STATE_LABEL: Record<VoiceState, string> = {
  idle: 'Standby',
  listening: 'Listening',
  processing: 'Processing',
  speaking: 'Speaking',
  executing: 'Executing Tools',
  error: 'Attention Needed',
};

export function VoiceOrb({
  state,
  audioLevel,
  accent,
  reducedMotion,
  onClick,
}: VoiceOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(audioLevel);
  const accentRef = useRef(accent);
  stateRef.current = state;
  levelRef.current = audioLevel;
  accentRef.current = accent;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    let smoothLevel = 0;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 240;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const curState = stateRef.current;
      const palette = ACCENT_PALETTES[accentRef.current];
      const rgb =
        curState === 'error'
          ? '239, 68, 68'
          : curState === 'executing'
            ? '245, 158, 11'
            : palette.primary;

      const targetLevel =
        curState === 'listening'
          ? Math.max(0.15, levelRef.current)
          : curState === 'speaking'
            ? 0.35 + Math.abs(Math.sin(phase * 3.4)) * 0.45
            : curState === 'processing' || curState === 'executing'
              ? 0.28
              : 0.06;
      smoothLevel += (targetLevel - smoothLevel) * 0.18;

      if (!reducedMotion) {
        phase +=
          curState === 'processing' || curState === 'executing'
            ? 0.045
            : curState === 'speaking'
              ? 0.055
              : curState === 'listening'
                ? 0.035
                : 0.015;
      }

      // Soft radial core glow
      const glowRadius = 86 + smoothLevel * 24;
      const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, glowRadius);
      grad.addColorStop(0, `rgba(${rgb}, ${0.22 + smoothLevel * 0.22})`);
      grad.addColorStop(0.55, `rgba(${palette.secondary}, 0.08)`);
      grad.addColorStop(1, 'rgba(7, 10, 16, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Outer segmented precision ring
      ctx.strokeStyle = `rgba(${rgb}, 0.35)`;
      ctx.lineWidth = 1.5;
      const outerR = 92;
      const segments = curState === 'executing' ? 12 : 6;
      const segSpan = (Math.PI * 2) / segments;
      for (let i = 0; i < segments; i++) {
        const start = i * segSpan + phase * 0.45;
        const end = start + segSpan * (curState === 'executing' ? 0.55 : 0.72);
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, start, end);
        ctx.stroke();
      }

      // Counter-rotating mid orbital arc
      ctx.strokeStyle = `rgba(${palette.secondary}, 0.55)`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a0 = (i * Math.PI * 2) / 3 - phase * 0.8;
        ctx.beginPath();
        ctx.arc(cx, cy, 74, a0, a0 + Math.PI * 0.36);
        ctx.stroke();
      }

      // Audio-reactive harmonic waveform ring
      const points = 64;
      const baseR = 54 + smoothLevel * 6;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2;
        const wave =
          Math.sin(angle * 6 + phase * 2.5) * (smoothLevel * 10) +
          Math.cos(angle * 4 - phase * 1.8) * (smoothLevel * 5);
        const r = baseR + wave;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner Arc-Reactor core aperture
      ctx.beginPath();
      ctx.arc(cx, cy, 32 + smoothLevel * 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, 0.12)`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${rgb}, 0.65)`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 10 + smoothLevel * 3, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, 0.92)`;
      ctx.fill();

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`JARVIS Core (${STATE_LABEL[state]}). Click to toggle microphone or interrupt speech.`}
      className="group relative flex flex-col items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded-full p-2 transition-transform duration-150 active:scale-[0.98]"
    >
      <canvas
        ref={canvasRef}
        className="w-[240px] h-[240px] cursor-pointer"
      />
      <span className="mt-1 text-xs font-medium tracking-wide text-slate-300 group-hover:text-cyan-300 transition-colors">
        {STATE_LABEL[state]}
      </span>
    </button>
  );
}
