import { useId, type SVGProps } from 'react';

/** S7G mark: a hexagonal cut gem with a gold bezel. Clean facets, no clutter. */
export default function BrandEmblem({ className, ...props }: SVGProps<SVGSVGElement>) {
  const id = useId().replace(/:/g, '');
  const g = (n: string) => `${n}${id}`;
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true" focusable="false" {...props}>
      <defs>
        <linearGradient id={g('bz')} x1="20" y1="10" x2="100" y2="110" gradientUnits="userSpaceOnUse"><stop stopColor="#FFF1CC" /><stop offset=".5" stopColor="#E3B964" /><stop offset="1" stopColor="#8E6429" /></linearGradient>
        <linearGradient id={g('tb')} x1="48" y1="38" x2="74" y2="82" gradientUnits="userSpaceOnUse"><stop stopColor="#F2FBFF" /><stop offset=".6" stopColor="#7CC9EE" /><stop offset="1" stopColor="#2E86BA" /></linearGradient>
        <linearGradient id={g('f1')} x1="60" y1="14" x2="40" y2="40" gradientUnits="userSpaceOnUse"><stop stopColor="#D6F2FF" /><stop offset="1" stopColor="#8FD4F6" /></linearGradient>
        <linearGradient id={g('f2')} x1="60" y1="14" x2="100" y2="40" gradientUnits="userSpaceOnUse"><stop stopColor="#7CCBF0" /><stop offset="1" stopColor="#3B97CC" /></linearGradient>
        <linearGradient id={g('f3')} x1="100" y1="37" x2="80" y2="80" gradientUnits="userSpaceOnUse"><stop stopColor="#2F88BE" /><stop offset="1" stopColor="#1B5F94" /></linearGradient>
        <linearGradient id={g('f4')} x1="80" y1="82" x2="60" y2="106" gradientUnits="userSpaceOnUse"><stop stopColor="#164E7E" /><stop offset="1" stopColor="#0B2B4E" /></linearGradient>
        <linearGradient id={g('f5')} x1="60" y1="106" x2="20" y2="83" gradientUnits="userSpaceOnUse"><stop stopColor="#1A5C8F" /><stop offset="1" stopColor="#2C80B5" /></linearGradient>
        <linearGradient id={g('f6')} x1="20" y1="83" x2="20" y2="37" gradientUnits="userSpaceOnUse"><stop stopColor="#5DB6E3" /><stop offset="1" stopColor="#A9E1FA" /></linearGradient>
      </defs>
      <path d="M60 14 99.8 37 99.8 83 60 106 20.2 83 20.2 37Z" fill="#06101F" />
      <path d="M60 14 99.8 37 79 49 60 38Z" fill={`url(#${g('f2')})`} />
      <path d="M99.8 37 99.8 83 79 71 79 49Z" fill={`url(#${g('f3')})`} />
      <path d="M99.8 83 60 106 60 82 79 71Z" fill={`url(#${g('f4')})`} />
      <path d="M60 106 20.2 83 41 71 60 82Z" fill={`url(#${g('f5')})`} />
      <path d="M20.2 83 20.2 37 41 49 41 71Z" fill={`url(#${g('f6')})`} />
      <path d="M20.2 37 60 14 60 38 41 49Z" fill={`url(#${g('f1')})`} />
      <path d="M60 38 79 49 79 71 60 82 41 71 41 49Z" fill={`url(#${g('tb')})`} />
      <path d="M60 38 79 49 79 71 60 82 41 71 41 49ZM60 14V38M99.8 37 79 49M99.8 83 79 71M60 106V82M20.2 83 41 71M20.2 37 41 49" stroke="#fff" strokeOpacity=".5" strokeWidth=".9" strokeLinejoin="round" />
      <path d="M47 50 58 44 52 56Z" fill="#fff" fillOpacity=".55" />
      <path d="M60 14 99.8 37 99.8 83 60 106 20.2 83 20.2 37Z" stroke={`url(#${g('bz')})`} strokeWidth="3" strokeLinejoin="round" />
      <path d="m96 9 1.8 4.7L102.5 15.5l-4.7 1.8L96 22l-1.8-4.7-4.7-1.8 4.7-1.8Z" fill="#FFE7A8" />
    </svg>
  );
}
