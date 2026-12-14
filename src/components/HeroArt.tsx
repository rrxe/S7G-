/** Decorative hex-lattice for the balance card corner. Static, very light. */
export default function HeroArt() {
  const hex = (r: number) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i - Math.PI / 2; return `${(130 + r * Math.cos(a)).toFixed(1)},${(105 + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  return (
    <svg className="hero-art" viewBox="0 0 260 210" fill="none" aria-hidden="true">
      <polygon points={hex(96)} stroke="#E3B964" strokeOpacity=".55" strokeWidth="1" />
      <polygon points={hex(72)} stroke="#8FD0F5" strokeOpacity=".5" strokeWidth="1" />
      <polygon points={hex(48)} stroke="#8FD0F5" strokeOpacity=".4" strokeWidth="1" />
      <polygon points={hex(24)} stroke="#E3B964" strokeOpacity=".5" strokeWidth="1" />
      {Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i - Math.PI / 2; return <line key={i} x1={130 + 24 * Math.cos(a)} y1={105 + 24 * Math.sin(a)} x2={130 + 96 * Math.cos(a)} y2={105 + 96 * Math.sin(a)} stroke="#8FD0F5" strokeOpacity=".28" strokeWidth="1" />; })}
    </svg>
  );
}
