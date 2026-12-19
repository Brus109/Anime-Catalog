import { CSSProperties, ElementType, PropsWithChildren, useEffect, useRef } from "react";

type ScrollRevealProps = PropsWithChildren<{
    className?: string;
    delay?: number;
    as?: "div" | "section" | "article" | "aside";
    style?: CSSProperties;
}>;

function ScrollReveal({ children, className = "", delay = 0, as = "div", style }: ScrollRevealProps) {
    const elementRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const element = elementRef.current;
        if (!element) return;

        const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        if (prefersReducedMotion || !("IntersectionObserver" in window)) {
            element.classList.add("is-revealed");
            return;
        }

        let observer: IntersectionObserver;
        try {
            observer = new IntersectionObserver(([entry]) => {
                if (entry?.isIntersecting) {
                    element.classList.add("is-revealed");
                    observer.unobserve(element);
                }
            }, { threshold: 0.14, rootMargin: "0px 0px -5% 0px" });

            observer.observe(element);
        } catch {
            element.classList.add("is-revealed");
            return;
        }
        return () => observer.disconnect();
    }, []);

    const Tag = as as ElementType;
    return <Tag ref={elementRef} className={`scroll-reveal ${className}`} style={{ ...style, "--reveal-delay": `${delay}ms` } as CSSProperties}>{children}</Tag>;
}

export default ScrollReveal;
