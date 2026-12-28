import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";

interface AnimatedListProps<T> {
  items: T[];
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number, isFocused: boolean) => React.ReactNode;
  enableArrowNavigation?: boolean;
  onSelect?: (item: T) => void;
  className?: string;
}

/**
 * Staggered animated list with optional keyboard arrow navigation,
 * inspired by React Bits AnimatedList.
 */
export function AnimatedList<T>({
  items,
  keyExtractor,
  renderItem,
  enableArrowNavigation = false,
  onSelect,
  className = "space-y-3",
}: AnimatedListProps<T>): React.ReactElement {
  const [focusedIdx, setFocusedIdx] = useState<number>(-1);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    setFocusedIdx(-1);
  }, [items.length]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!enableArrowNavigation || items.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIdx((prev) => {
          const next = prev < items.length - 1 ? prev + 1 : 0;
          itemRefs.current[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
          return next;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIdx((prev) => {
          const next = prev > 0 ? prev - 1 : items.length - 1;
          itemRefs.current[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
          return next;
        });
      } else if (e.key === "Enter" && focusedIdx >= 0 && items[focusedIdx] && onSelect) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === "BUTTON" || target.tagName === "A")) return;
        e.preventDefault();
        onSelect(items[focusedIdx]);
      }
    },
    [enableArrowNavigation, items, focusedIdx, onSelect]
  );

  return (
    <div
      className={className}
      tabIndex={enableArrowNavigation ? 0 : undefined}
      onKeyDown={enableArrowNavigation ? handleKeyDown : undefined}
      role={enableArrowNavigation ? "region" : undefined}
      aria-label={enableArrowNavigation ? "Entries list (use up and down arrows to move)" : undefined}
    >
      {items.map((item, idx) => (
        <motion.div
          key={keyExtractor(item)}
          ref={(el) => {
            itemRefs.current[idx] = el;
          }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.28,
            delay: Math.min(idx, 6) * 0.045,
            ease: [0.22, 1, 0.36, 1],
          }}
          className={focusedIdx === idx ? "rounded-2xl ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)]" : undefined}
        >
          {renderItem(item, idx, focusedIdx === idx)}
        </motion.div>
      ))}
    </div>
  );
}
