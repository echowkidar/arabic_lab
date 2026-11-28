import React from 'react';

/** App logo: the Arabic letter ʿayn (ع, for عربي) on the brand tile. */
export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 40, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label="Arabic Language Lab" className={`shrink-0 ${className}`}>
    <defs>
      <linearGradient id="brandmark-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#14b88a" />
        <stop offset="1" stopColor="#0b7a5c" />
      </linearGradient>
    </defs>
    <rect width="40" height="40" rx="10" fill="url(#brandmark-bg)" />
    <rect x="0.5" y="0.5" width="39" height="39" rx="9.5" fill="none" stroke="rgba(255,255,255,0.18)" />
    <text x="20" y="27.5" textAnchor="middle" fontFamily="'IBM Plex Sans Arabic', 'Amiri', serif" fontWeight="700" fontSize="24" fill="#ffffff">ع</text>
  </svg>
);
