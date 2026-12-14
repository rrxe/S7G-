import { useEffect, useRef, useState } from 'react';

/** Telegram haptics (silently ignored outside Telegram). */
export function haptic(kind: 'light' | 'medium' | 'success' = 'light') {
  try {
    const h = (window as any).Telegram?.WebApp?.HapticFeedback;
    if (kind === 'success') h?.notificationOccurred?.('success');
    else h?.impactOccurred?.(kind);
  } catch { /* ignore */ }
}

const PRESS = '.primary-btn,.secondary-btn,.task-button,.verify-task,.quick-row button,.bottom-nav button,.language-option,.icon-button,.language-trigger,.sub-action';

/** One passive delegated listener: haptic tap on buttons. No per-frame work, no DOM churn. */
export function installFX() {
  const down = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>(PRESS);
    if (el && !(el as HTMLButtonElement).disabled) haptic('light');
  };
  document.addEventListener('pointerdown', down, { passive: true });
  return () => document.removeEventListener('pointerdown', down);
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Animated number that re-renders ONLY itself (not the whole app). */
export function CountUp({ value, format, ms = 1100 }: { value: number; format: (n: number) => string; ms?: number }) {
  const [shown, setShown] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current, to = Number(value) || 0;
    if (from === to || reduced()) { prev.current = to; setShown(to); return; }
    const t0 = performance.now(); let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 4);
      const v = from + (to - from) * e; prev.current = v; setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{format(shown)}</>;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** HH:MM:SS countdown that ticks every second on its own; calls onDone once at zero. */
export function Countdown({ endsAt, onDone }: { endsAt: number; onDone?: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.floor((endsAt - Date.now()) / 1000)));
  useEffect(() => {
    let fired = false;
    const tick = () => {
      const s = Math.max(0, Math.floor((endsAt - Date.now()) / 1000));
      setLeft(s);
      if (s === 0 && !fired) { fired = true; onDone?.(); }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [endsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{pad(Math.floor(left / 3600))}:{pad(Math.floor((left % 3600) / 60))}:{pad(left % 60)}</>;
}
