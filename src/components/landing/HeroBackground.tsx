'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const HeroAnimation = dynamic(
    () => import('./remotion/HeroAnimation').then((mod) => ({ default: mod.HeroAnimation })),
    { ssr: false }
);

/**
 * Moving backdrop behind the hero. Decoration that costs 118 KB and constant rendering, so phones
 * never download it, and larger screens wait until the page has finished its real work.
 */
export function HeroBackground() {
    const [show, setShow] = useState(false);

    useEffect(() => {
        if (!window.matchMedia('(min-width: 768px) and (prefers-reduced-motion: no-preference)').matches) return;
        const start = () => setShow(true);
        // Safari has no requestIdleCallback
        if (typeof window.requestIdleCallback !== 'function') {
            const timer = setTimeout(start, 1500);
            return () => clearTimeout(timer);
        }
        const id = window.requestIdleCallback(start, { timeout: 4000 });
        return () => window.cancelIdleCallback(id);
    }, []);

    if (!show) return null;
    return (
        <div className="absolute inset-0 pointer-events-none z-[1] animate-in fade-in duration-1000" aria-hidden="true">
            <HeroAnimation />
        </div>
    );
}
