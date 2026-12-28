import React from "react";
import { motion } from "motion/react";

interface AnimatedListProps<T> {
  items: T[];
  keyExtractor: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  /** Up and Down move focus between the items' main buttons. */
  enableArrowNavigation?: boolean;
  className?: string;
}

/** Staggered animated list inspired by React Bits AnimatedList. */
export function AnimatedList<T>({
  items,
  keyExtractor,
  renderItem,
  enableArrowNavigation = false,
  className = "space-y-3",
}: AnimatedListProps<T>): React.ReactElement {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const rows = Array.from(e.currentTarget.children);
    const current = rows.findIndex((row) => row.contains(e.target as Node));
    if (current < 0) return;
    e.preventDefault();
    const next = (current + step + rows.length) % rows.length;
    rows[next].querySelector("button")?.focus();
  };

  return (
    <div className={className} onKeyDown={enableArrowNavigation ? handleKeyDown : undefined}>
      {items.map((item, idx) => (
        <motion.div
          key={keyExtractor(item)}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.28,
            delay: Math.min(idx, 6) * 0.045,
            ease: [0.22, 1, 0.36, 1],
          }}
        >
          {renderItem(item, idx)}
        </motion.div>
      ))}
    </div>
  );
}
