import { PropsWithChildren, useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const SCROLL_STORAGE_KEY = "anime-rep-scroll-positions";

function readScrollPositions(): Record<string, number> {
    try {
        return JSON.parse(sessionStorage.getItem(SCROLL_STORAGE_KEY) || "{}") as Record<string, number>;
    } catch {
        return {};
    }
}

export function ScrollPositionManager() {
    const location = useLocation();
    const navigationType = useNavigationType();

    useLayoutEffect(() => {
        const positions = readScrollPositions();
        const targetY = navigationType === "POP" ? positions[location.key] || 0 : 0;

        window.scrollTo({ top: targetY, left: 0, behavior: "instant" as ScrollBehavior });

        const savePosition = () => {
            positions[location.key] = window.scrollY;
            try {
                sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(positions));
            } catch {
                // Keep navigation functional when browser storage is unavailable.
            }
        };
        savePosition();
        window.addEventListener("scroll", savePosition, { passive: true });
        return () => {
            savePosition();
            window.removeEventListener("scroll", savePosition);
        };
    }, [location.key, navigationType]);

    return null;
}

export function RouteTransition({ children }: PropsWithChildren) {
    const location = useLocation();
    const navigationType = useNavigationType();

    return (
        <div key={location.key} className={`route-stage${navigationType === "POP" ? " route-stage-pop" : ""}`}>
            {children}
        </div>
    );
}
