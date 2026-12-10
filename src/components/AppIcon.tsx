import { useId } from "react";

const STAR = [0, 45, 90, 135].map((a) => {
  const t = (a * Math.PI) / 180;
  const dx = Math.cos(t) * 6.5;
  const dy = Math.sin(t) * 6.5;
  return [44 - dx, 36 - dy, 44 + dx, 36 + dy];
});

/** The app icon (design/brand/icon-small.svg): a dark window with a glowing purple-to-orange frame.
 *  The small form, without window dots, so it stays clear at rail size. */
export function AppIcon({ size = 30 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="2 2 60 60" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="4" y1="6" x2="60" y2="58">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#ff6a3d" />
        </linearGradient>
        <filter id={`${id}f`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
      <rect x="6" y="10" width="52" height="44" rx="9" fill="none" stroke={`url(#${id}g)`} strokeWidth="3" filter={`url(#${id}f)`} opacity=".9" />
      <rect x="6" y="10" width="52" height="44" rx="9" fill="#111218" stroke={`url(#${id}g)`} strokeWidth="3.2" />
      <polyline points="17,29 24,34 17,39" fill="none" stroke="#f4f5f8" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="27" y1="40" x2="33" y2="40" stroke="#f4f5f8" strokeWidth="4.6" strokeLinecap="round" />
      {STAR.map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ff6a3d" strokeWidth="4" strokeLinecap="round" />
      ))}
    </svg>
  );
}
