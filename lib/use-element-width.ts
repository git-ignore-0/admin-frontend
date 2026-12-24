"use client";

import { useLayoutEffect, useRef, useState } from "react";

/**
 * An element's width, read before the first paint and then kept current. Unlike a width
 * first known after paint, a layout chosen from it does not flash its narrow form each time
 * the element mounts.
 */
export function useElementWidth<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The box has no padding or border: its outer width at mount is its content width.
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}
