// AnimatedNumber — counts a number up/down to its new value (e.g. the
// auction balance dropping after a win). Under reduced motion it jumps
// straight to the new value.
"use client";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

export default function AnimatedNumber({ value, prefix = "" }: { value: number; prefix?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const prevRef = useRef(value);
  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (from === value || reduce) { setShown(value); return; }
    const start = performance.now();
    const dur = 550;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <span className="font-num">{prefix}{shown}</span>;
}
