"use client";

import React, { useEffect, useRef, useState } from "react";
import { formatSoles } from "@/lib/finance-math";

/**
 * #42 Rolling Counter (Fase 05) — interpolación suave en céntimos respetando prefers-reduced-motion.
 */
export function AnimatedSoles({ cents }: { cents: number }) {
  const [displayCents, setDisplayCents] = useState(cents);
  const prevRef = useRef(cents);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = cents;
    prevRef.current = cents;

    if (startVal === endVal) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setDisplayCents(endVal);
      return;
    }

    let rafId = 0;
    const duration = 360;
    const startTime = performance.now();

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      // ease-out cubic
      const eased = 1 - (1 - progress) ** 3;
      setDisplayCents(Math.round(startVal + (endVal - startVal) * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cents]);

  return <>{formatSoles(displayCents)}</>;
}
