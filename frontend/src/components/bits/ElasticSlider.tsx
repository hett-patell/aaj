import React, { useCallback, useRef, useState } from "react";
import { motion } from "motion/react";

interface ElasticSliderProps {
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Tactile spring audio scrubber inspired by React Bits ElasticSlider.
 * Supports pointer dragging, click-to-seek, and full keyboard accessibility.
 */
export const ElasticSlider: React.FC<ElasticSliderProps> = ({
  value,
  min = 0,
  max,
  onChange,
  ariaLabel = "Playback progress",
  className = "",
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [stretch, setStretch] = useState(0);

  const safeMax = Math.max(min + 0.01, max);
  const pct = Math.max(0, Math.min(100, ((value - min) / (safeMax - min)) * 100));

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const raw = (clientX - rect.left) / rect.width;
      if (raw < 0) {
        setStretch(Math.max(-8, raw * 22));
      } else if (raw > 1) {
        setStretch(Math.min(8, (raw - 1) * 22));
      } else {
        setStretch(0);
      }
      const clamped = Math.max(0, Math.min(1, raw));
      onChange(min + clamped * (safeMax - min));
    },
    [min, safeMax, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    setStretch(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = Math.max(1, (safeMax - min) / 20);
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChange(Math.min(safeMax, value + step));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChange(Math.max(min, value - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(safeMax);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={Math.round(safeMax)}
      aria-valuenow={Math.round(value)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={`relative flex-1 min-w-[140px] h-8 flex items-center cursor-pointer select-none touch-none ${className}`}
    >
      <motion.div
        animate={{
          scaleY: dragging ? 1.45 : 1,
          x: stretch,
        }}
        transition={{ type: "spring", stiffness: 420, damping: 28 }}
        className="relative w-full h-2 rounded-full overflow-hidden"
        style={{ backgroundColor: "var(--surface-well)" }}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            backgroundColor: "var(--accent)",
          }}
        />
      </motion.div>

      <motion.span
        aria-hidden="true"
        animate={{
          scale: dragging ? 1.25 : 1,
        }}
        transition={{ type: "spring", stiffness: 450, damping: 24 }}
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full border-2 shadow-sm pointer-events-none"
        style={{
          left: `${pct}%`,
          backgroundColor: "var(--surface)",
          borderColor: "var(--accent)",
        }}
      />
    </div>
  );
};
