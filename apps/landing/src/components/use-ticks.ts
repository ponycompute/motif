import { useReducedMotion } from "motion/react";
import { type RefObject, useEffect, useState } from "react";

/**
 * Counts up every `ms` while the element is on screen, for the page's small animations.
 * Stays at `still` when motion is reduced.
 */
export function useTicks(
  ref: RefObject<Element | null>,
  ms: number,
  still = 0,
): number {
  const reduce = useReducedMotion();
  const [ticks, setTicks] = useState(still);
  useEffect(() => {
    const element = ref.current;
    if (!element || reduce) {
      return;
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearInterval(timer);
      if (entry?.isIntersecting) {
        timer = setInterval(() => setTicks((value) => value + 1), ms);
      }
    });
    observer.observe(element);
    return () => {
      clearInterval(timer);
      observer.disconnect();
    };
  }, [ref, ms, reduce]);
  return ticks;
}
