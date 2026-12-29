import React from "react";

export const LoadingFallback: React.FC<{ label?: string }> = ({ label = "Loading…" }) => (
  <div role="status" aria-label={label} className="route-skeleton space-y-5 py-4">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true" className="space-y-3">
      <span className="block h-9 rounded-xl w-[min(16rem,75%)]" />
      <span className="block h-3 rounded-full w-[min(24rem,90%)]" />
      <div className="grid md:grid-cols-[1.3fr_1fr] gap-4 mt-5">
        {[0, 1].map((i) => <div key={i} className="route-skeleton-paper rounded-3xl border p-6 space-y-4">
          <span className="block h-5 rounded-lg w-2/3" />
          <span className="block h-24 rounded-xl w-full" />
          <span className="block h-3 rounded-full w-4/5" />
          <span className="block h-3 rounded-full w-1/2" />
        </div>)}
      </div>
    </div>
  </div>
);

/** Single fixed inline-SVG paper grain overlay (CSP-safe, pointer-events: none). */
export const PaperGrain: React.FC = () => (
  <svg className="paper-grain-overlay" aria-hidden="true" focusable="false">
    <filter id="aajCottonGrain">
      <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch" />
      <feColorMatrix type="saturate" values="0" />
    </filter>
    <rect width="100%" height="100%" filter="url(#aajCottonGrain)" />
  </svg>
);
