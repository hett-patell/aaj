import React, { useEffect, useRef, useState } from "react";
import { animate, useInView } from "motion/react";

interface CounterProps {
  value: number;
  duration?: number;
  className?: string;
  suffix?: string;
  decimals?: number;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

/**
 * Smooth editorial count-up inspired by React Bits CountUp / Counter.
 * Uses tabular-nums so digits never jitter horizontally.
 */
export const Counter: React.FC<CounterProps> = ({
  value,
  duration = 0.75,
  className = "",
  suffix = "",
  decimals = 0,
}) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  const [display, setDisplay] = useState<number>(() => (prefersReducedMotion() ? value : 0));
  const prevRef = useRef<number>(prefersReducedMotion() ? value : 0);

  useEffect(() => {
    if (!inView) return;
    if (prefersReducedMotion()) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }
    const from = prevRef.current;
    const controls = animate(from, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        prevRef.current = latest; // an interrupted count carries on from here
        setDisplay(latest);
      },
    });
    return () => controls.stop();
  }, [value, duration, inView]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString("en-IN");

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
};
