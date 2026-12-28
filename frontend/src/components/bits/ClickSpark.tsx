import React, { useCallback, useEffect, useRef, useState } from "react";

interface Spark {
  id: number;
  x: number;
  y: number;
  angle: number;
}

interface ClickSparkProps {
  children: React.ReactNode;
  sparkColor?: string;
  sparkCount?: number;
  sparkRadius?: number;
  className?: string;
}

/**
 * Warm tactile click-spark burst inspired by React Bits ClickSpark.
 * Uses lightweight SVG rays; automatically silent under prefers-reduced-motion.
 */
export const ClickSpark: React.FC<ClickSparkProps> = ({
  children,
  sparkColor = "var(--warm)",
  sparkCount = 6,
  sparkRadius = 18,
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sparks, setSparks] = useState<Spark[]>([]);
  const seqRef = useRef(1);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
    };
  }, []);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ) {
        return;
      }
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      // A click from Enter or Space has no pointer position: burst from the middle.
      const fromKeyboard = e.detail === 0;
      const x = fromKeyboard ? rect.width / 2 : e.clientX - rect.left;
      const y = fromKeyboard ? rect.height / 2 : e.clientY - rect.top;
      const batchId = seqRef.current++;
      const next: Spark[] = Array.from({ length: sparkCount }, (_, i) => ({
        id: batchId * 100 + i,
        x,
        y,
        angle: (360 / sparkCount) * i + (batchId % 2 === 0 ? 15 : 0),
      }));
      setSparks((prev) => [...prev.slice(-18), ...next]);
      const timerId = window.setTimeout(() => {
        setSparks((prev) => prev.filter((s) => Math.floor(s.id / 100) !== batchId));
        timersRef.current = timersRef.current.filter((t) => t !== timerId);
      }, 460);
      timersRef.current.push(timerId);
    },
    [sparkCount]
  );

  return (
    <div ref={containerRef} onClick={handleClick} className={`relative inline-block ${className}`}>
      {children}
      {sparks.length > 0 && (
        <span className="pointer-events-none absolute inset-0 overflow-visible z-20" aria-hidden="true">
          {sparks.map((s) => {
            const rad = (s.angle * Math.PI) / 180;
            const dx = Math.cos(rad) * sparkRadius;
            const dy = Math.sin(rad) * sparkRadius;
            return (
              <span
                key={s.id}
                className="click-spark-ray"
                style={
                  {
                    left: `${s.x}px`,
                    top: `${s.y}px`,
                    backgroundColor: sparkColor,
                    "--spark-dx": `${dx.toFixed(1)}px`,
                    "--spark-dy": `${dy.toFixed(1)}px`,
                    "--spark-rot": `${s.angle}deg`,
                  } as React.CSSProperties
                }
              />
            );
          })}
        </span>
      )}
    </div>
  );
};
