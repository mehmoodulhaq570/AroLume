import { useId } from "react";

/** Four-point spark right of the prompt, centred at (44, 35) with radius r. */
const spark = (r: number) =>
  `M44 ${35 - r} Q45.6 33.4 ${44 + r} 35 Q45.6 36.6 44 ${35 + r} Q42.4 36.6 ${44 - r} 35 Q42.4 33.4 44 ${35 - r}Z`;

/** The app icon (design/brand/icon.svg): a dark window with a glowing purple-to-orange frame,
 *  a prompt and a purple spark. By default the small form (design/brand/icon-small.svg): no window
 *  dots and thicker lines, so it stays clear at rail size. `full` draws the large form. */
export function AppIcon({ size = 30, full = false }: { size?: number; full?: boolean }) {
  const id = useId().replace(/:/g, "");
  const w = full ? 3.6 : 4.6;
  return (
    <svg width={size} height={size} viewBox={full ? "0 0 64 64" : "2 2 60 60"} overflow="visible" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="4" y1="6" x2="60" y2="58">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#ff6a3d" />
        </linearGradient>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c4a6ff" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
        <filter id={`${id}f`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
      <rect x="6" y="10" width="52" height="44" rx="9" fill="none" stroke={`url(#${id}g)`} strokeWidth="3" filter={`url(#${id}f)`} opacity=".9" />
      <rect x="6" y="10" width="52" height="44" rx="9" fill="#111218" stroke={`url(#${id}g)`} strokeWidth={full ? 2.4 : 3.2} />
      {full ? (
        <>
          <line x1="7" y1="21" x2="57" y2="21" stroke="#23252e" strokeWidth="1.2" />
          <circle cx="13" cy="16" r="2.1" fill="#ff5f57" />
          <circle cx="18.5" cy="16" r="2.1" fill="#febc2e" />
          <circle cx="24" cy="16" r="2.1" fill="#28c840" />
        </>
      ) : null}
      <polyline points="17,29 24,34 17,39" fill="none" stroke="#f4f5f8" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
      <line x1="27" y1="40" x2="33" y2="40" stroke="#f4f5f8" strokeWidth={w} strokeLinecap="round" />
      <path d={spark(full ? 8.5 : 9.775)} fill={`url(#${id}m)`} />
    </svg>
  );
}
