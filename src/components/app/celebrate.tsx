"use client";

import { useEffect, useRef } from "react";

/** Spice colours for the burst (decoration only; never on prices or warnings). */
const COLORS = ["var(--turmeric)", "var(--saffron)", "var(--chilli)", "var(--mint)"];
const SHAPES = ["50%", "2px", "50% 0"]; // seed, flake, leaf
const BITS = 26;
const DURATION = 1100; // ms, the whole burst (BRIEF_V2 §4: ≤ 1.1 s, once)

/**
 * One burst of small spice shapes from the centre of its box. Plays once on
 * mount, then removes itself. Renders nothing under reduced motion: zero
 * particles. aria-hidden; the text next to it says what happened.
 */
export function Celebrate({ delay = 0 }: { delay?: number }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bits: HTMLSpanElement[] = [];
    for (let i = 0; i < BITS; i++) {
      const b = document.createElement("span");
      const size = 5 + (i % 4) * 2;
      Object.assign(b.style, {
        position: "absolute",
        left: "50%",
        top: "50%",
        width: `${size}px`,
        height: `${i % 3 === 2 ? size * 1.8 : size}px`,
        background: COLORS[i % COLORS.length],
        borderRadius: SHAPES[i % SHAPES.length],
        opacity: "0",
      });
      el.appendChild(b);
      bits.push(b);
      const angle = (i / BITS) * Math.PI * 2 + (i % 2) * 0.2;
      const dist = 46 + (i % 5) * 12;
      const x = Math.cos(angle) * dist;
      const y = Math.sin(angle) * dist;
      b.animate(
        [
          { transform: "translate(-50%, -50%) scale(0.4) rotate(0deg)", opacity: 1 },
          {
            transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(1) rotate(${(i % 2 ? 1 : -1) * 160}deg)`,
            opacity: 1,
            offset: 0.55,
          },
          {
            transform: `translate(calc(-50% + ${x * 1.1}px), calc(-50% + ${y + 26}px)) scale(0.8) rotate(${(i % 2 ? 1 : -1) * 240}deg)`,
            opacity: 0,
          },
        ],
        {
          duration: DURATION - delay,
          delay,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "both",
        },
      );
    }
    const t = setTimeout(() => bits.forEach((b) => b.remove()), DURATION + 50);
    return () => {
      clearTimeout(t);
      bits.forEach((b) => b.remove());
    };
  }, [delay]);
  return (
    <span
      ref={box}
      aria-hidden
      data-testid="celebrate"
      className="pointer-events-none absolute top-1/2 left-1/2 size-0"
    />
  );
}
