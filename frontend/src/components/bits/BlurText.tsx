import React, { Fragment, useMemo, useRef } from "react";
import { motion, useInView } from "motion/react";

interface BlurTextProps {
  text: string;
  delay?: number;
  className?: string;
  direction?: "top" | "bottom";
  stepDuration?: number;
}

/**
 * Word-level blur reveal inspired by React Bits BlurText.
 * Strictly animates by words (never characters) so Indic script conjuncts
 * and matras (Gujarati, Devanagari, Tamil, etc.) shape without breaking.
 */
export const BlurText: React.FC<BlurTextProps> = ({
  text,
  delay = 65,
  className = "",
  direction = "top",
  stepDuration = 0.32,
}) => {
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.1 });

  const yOffset = direction === "top" ? -10 : 10;

  return (
    <span ref={ref} className={`inline-block ${className}`}>
      {words.map((word, idx) => (
        // Real spaces between words, so copying and screen readers get "Good morning".
        <Fragment key={`${word}-${idx}`}>
          {idx > 0 && " "}
          <motion.span
            initial={{ opacity: 0, y: yOffset, filter: "blur(6px)" }}
            animate={inView ? { opacity: 1, y: 0, filter: "blur(0px)" } : undefined}
            transition={{
              duration: stepDuration,
              delay: (idx * delay) / 1000,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="inline-block will-change-[transform,filter,opacity]"
          >
            {word}
          </motion.span>
        </Fragment>
      ))}
    </span>
  );
};
