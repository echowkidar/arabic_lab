import React, { useId } from 'react';

/**
 * App logo: a language-lab headset framing a gold Arabic letter ʿayn (ع),
 * on the emerald brand tile. Drawn with shapes only (no font glyphs), so it looks
 * the same on every computer and stays crisp down to a 16px favicon.
 */
export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 40, className = '' }) => {
  const id = useId().replace(/:/g, '');
  const bg = `bm-bg-${id}`, gloss = `bm-gloss-${id}`, gold = `bm-gold-${id}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="Arabic Language Lab" className={`shrink-0 ${className}`}>
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0fa977" />
          <stop offset="1" stopColor="#065f46" />
        </linearGradient>
        <linearGradient id={gloss} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe08a" />
          <stop offset="1" stopColor="#f2b33d" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="12" fill={`url(#${bg})`} />
      <rect width="48" height="48" rx="12" fill={`url(#${gloss})`} />
      <rect x="0.5" y="0.5" width="47" height="47" rx="11.5" fill="none" stroke="#fff" strokeOpacity="0.14" />
      {/* headset */}
      <path d="M12 28v-4.5a12 12 0 0 1 24 0V28" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
      <rect x="9" y="25.5" width="7.2" height="11" rx="3.2" fill="#fff" />
      <rect x="31.8" y="25.5" width="7.2" height="11" rx="3.2" fill="#fff" />
      {/* Arabic letter ʿayn (ع), drawn as a path from IBM Plex Sans Arabic Bold so it never depends on installed fonts */}
      <path transform="translate(24 27.3) scale(1.14)" fill={`url(#${gold})`} d="M-0.24 7Q-2.39 7 -3.58 6Q-4.77 4.99 -4.77 3.16Q-4.77 1.99 -4.1 1.06Q-3.43 0.13 -1.95 -0.58V-0.65Q-2.86 -1.21 -3.29 -1.9Q-3.71 -2.58 -3.71 -3.46Q-3.71 -4.14 -3.47 -4.78Q-3.23 -5.42 -2.78 -5.91Q-2.33 -6.41 -1.69 -6.7Q-1.05 -7 -0.24 -7Q0.86 -7 1.62 -6.5Q2.39 -6 2.86 -5.18L1.28 -3.78Q0.96 -4.3 0.53 -4.54Q0.1 -4.78 -0.53 -4.78Q-1.33 -4.78 -1.78 -4.45Q-2.23 -4.11 -2.23 -3.44Q-2.23 -2.08 -0.03 -2.08Q0.38 -2.08 0.86 -2.13Q1.33 -2.17 1.91 -2.27L3.09 -2.48L3.43 -0.44L1.49 -0.12Q-0.92 0.28 -2.02 0.97Q-3.13 1.67 -3.13 2.79V2.97Q-3.13 3.9 -2.36 4.34Q-1.59 4.78 -0.24 4.78Q0.83 4.78 1.87 4.41Q2.91 4.03 3.66 3.34L4.77 5.08Q3.84 5.98 2.53 6.49Q1.21 7 -0.24 7Z" />
    </svg>
  );
};
