import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
}

export const BRAND_LOGO_SRC = '/assets/aistudio/file_000000005a4882119ecc164de9380832_4453c2e4.png';

export default function BrandMark({ size = 'md' }: BrandMarkProps) {
  const heightClass = {
    sm: 'h-8 w-auto',
    md: 'h-10 w-auto',
    lg: 'h-14 w-auto',
  }[size];

  return (
    <span className="inline-flex items-center select-none">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={BRAND_LOGO_SRC}
        alt="Nexpulse Dynamics Ltd"
        referrerPolicy="no-referrer"
        className={`${heightClass} max-w-full object-contain`}
      />
    </span>
  );
}
