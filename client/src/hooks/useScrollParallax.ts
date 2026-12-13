import { RefObject, useEffect, useRef } from "react";

export function useScrollParallax<T extends HTMLElement>(strength = 0.12): RefObject<T | null> {
    const elementRef = useRef<T | null>(null);

    useEffect(() => {
        const element = elementRef.current;
        if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        let frame = 0;
        const updatePosition = () => {
            frame = 0;
            const bounds = element.getBoundingClientRect();
            if (bounds.bottom < 0 || bounds.top > window.innerHeight) return;

            const offset = Math.max(-36, Math.min(36, -bounds.top * strength));
            element.style.setProperty("--parallax-y", `${offset.toFixed(1)}px`);
        };
        const onScroll = () => {
            if (!frame) frame = window.requestAnimationFrame(updatePosition);
        };

        updatePosition();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll, { passive: true });
        return () => {
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onScroll);
            if (frame) window.cancelAnimationFrame(frame);
        };
    }, [strength]);

    return elementRef;
}
