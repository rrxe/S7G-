import { useId, type CSSProperties } from 'react';

export type ReactorState = 'idle' | 'mining' | 'ready';

const R = 128;
const C = 2 * Math.PI * R;
const hand = (a0: number): CSSProperties => ({ ['--a0' as any]: `${a0}deg` });

/**
 * S7G mining chronometer. The gold arc is the real 24h progress; the hands race while
 * mining is running, rest at 10:10 when idle, and snap to 12:00 with a golden glow when ready.
 * Every moving part is its own layer animated with transform only (GPU, no repaint).
 */
export default function MiningReactor({ state, progress }: { state: ReactorState; progress: number }) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `${n}${id}`;
  const p = state === 'ready' ? 100 : Math.max(0, Math.min(100, progress));
  const a = (p / 100) * Math.PI * 2 - Math.PI / 2;
  const hx = 160 + R * Math.cos(a), hy = 160 + R * Math.sin(a);
  const ready = state === 'ready';
  // resting pose 10:10:35 (idle) — ready = all hands up
  const H = ready ? 0 : 305, M = ready ? 0 : 62, S = ready ? 0 : 210;
  return (
    <div className={`reactor is-${state}`} aria-hidden="true">
      <div className="rx-glow" />
      <div className="rx-case" />
      <div className="rx-face" />
      <svg className="rx-dial" viewBox="0 0 320 320" fill="none">
        <defs>
          <linearGradient id={u('arc')} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#8FD0F5" /><stop offset=".55" stopColor="#FFE6A8" /><stop offset="1" stopColor="#E3B964" /></linearGradient>
          <linearGradient id={u('gold')} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#FFF1CC" /><stop offset=".5" stopColor="#E3B964" /><stop offset="1" stopColor="#8E6429" /></linearGradient>
        </defs>
        {/* knurled bezel + minute track */}
        <circle cx="160" cy="160" r="150" stroke={`url(#${u('gold')})`} strokeOpacity=".55" strokeWidth="7" strokeDasharray={`1.4 ${(2 * Math.PI * 150) / 100 - 1.4}`} />
        <circle cx="160" cy="160" r="154" stroke={`url(#${u('gold')})`} strokeWidth="2" />
        <circle cx="160" cy="160" r="144" stroke="#8FD0F5" strokeOpacity=".25" strokeWidth="1" />
        {/* progress */}
        <circle cx="160" cy="160" r={R} stroke="#fff" strokeOpacity=".07" strokeWidth="6" />
        <circle className="rx-arc" cx="160" cy="160" r={R} stroke={`url(#${u('arc')})`} strokeWidth="6" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - p / 100)} transform="rotate(-90 160 160)" opacity={p > 0 ? 1 : 0} />
        {p > 0 && <><circle cx={hx} cy={hy} r="10" fill="#FFE6A8" fillOpacity=".22" /><circle cx={hx} cy={hy} r="3.8" fill="#fff" /></>}
        {/* dial: minute ticks + hour bars */}
        <circle cx="160" cy="160" r="110" stroke="#cfe6f7" strokeOpacity=".5" strokeWidth="5" strokeDasharray={`.9 ${(2 * Math.PI * 110) / 60 - .9}`} strokeDashoffset=".45" transform="rotate(-90 160 160)" />
        <circle cx="160" cy="160" r="104" stroke={`url(#${u('gold')})`} strokeWidth="13" strokeDasharray={`3.4 ${(2 * Math.PI * 104) / 12 - 3.4}`} strokeDashoffset="1.7" transform="rotate(-90 160 160)" />
        <circle cx="160" cy="160" r="104" stroke="#FFF1CC" strokeWidth="19" strokeDasharray={`4 ${(2 * Math.PI * 104) / 4 - 4}`} strokeDashoffset="2" transform="rotate(-90 160 160)" />
        {/* wordmark + sub-dial */}
        <text x="160" y="116" textAnchor="middle" fontFamily="Sora, Inter, sans-serif" fontWeight="800" fontSize="13" letterSpacing="5" fill="#FFE6A8" opacity=".92">S7G</text>
        <text x="160" y="127" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="5.4" letterSpacing="2.6" fill="#8FD0F5" opacity=".75">MINING · 24H</text>
        <circle cx="160" cy="206" r="21" fill="#050b16" stroke={`url(#${u('gold')})`} strokeWidth="1.4" />
        <circle cx="160" cy="206" r="17" stroke="#8FD0F5" strokeOpacity=".45" strokeWidth="3" strokeDasharray="1 4.35" />
      </svg>
      {/* sub-dial hand */}
      <svg className={`rx-sub ${state === 'mining' ? 'spin' : ''}`} viewBox="0 0 320 320" fill="none" style={hand(90)}>
        <path d="M160 206V191" stroke="#FFE6A8" strokeWidth="1.6" strokeLinecap="round" /><circle cx="160" cy="206" r="2" fill="#FFE6A8" />
      </svg>
      {/* hands */}
      <svg className={`rx-hand h ${state === 'mining' ? 'spin' : ''}`} viewBox="0 0 320 320" fill="none" style={hand(H)}>
        <path d="M160 96 154.5 150 160 170Z" fill="#E8F6FF" /><path d="M160 96 165.5 150 160 170Z" fill="#8CC6E8" />
        <path d="M160 96 154.5 150 160 170 165.5 150Z" stroke="#E3B964" strokeWidth=".9" strokeLinejoin="round" />
      </svg>
      <svg className={`rx-hand m ${state === 'mining' ? 'spin' : ''}`} viewBox="0 0 320 320" fill="none" style={hand(M)}>
        <path d="M160 62 155 148 160 172Z" fill="#F4FBFF" /><path d="M160 62 165 148 160 172Z" fill="#9AD0EE" />
        <path d="M160 62 155 148 160 172 165 148Z" stroke="#E3B964" strokeWidth=".9" strokeLinejoin="round" />
      </svg>
      <svg className={`rx-hand s ${state === 'mining' ? 'spin' : ''}`} viewBox="0 0 320 320" fill="none" style={hand(S)}>
        <path d="M160 188V54" stroke="#FFD27A" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M160 178V190" stroke="#FFD27A" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M160 74 157.4 86 160 98 162.6 86Z" fill="#FFD27A" />
        <circle cx="160" cy="160" r="5" fill="#FFD27A" />
      </svg>
      <div className="rx-cap" />
      <div className="rx-glass" />
      <div className="rx-orbit"><i /></div>
    </div>
  );
}
