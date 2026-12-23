'use client';

import { useRef, useEffect, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { HeroComposition } from './HeroComposition';

const COMPOSITION_WIDTH = 1920;
const COMPOSITION_HEIGHT = 1080;
const FPS = 30;
const DURATION_IN_FRAMES = 900; // 30 seconds at 30fps

export function HeroAnimation() {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<PlayerRef>(null);
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
        typeof window !== 'undefined'
            ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
            : false
    );
    const [isDark, setIsDark] = useState(false);

    // Listen for reduced motion preference changes
    useEffect(() => {
        const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
        const onMotionPrefChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
        mql.addEventListener('change', onMotionPrefChange);
        return () => mql.removeEventListener('change', onMotionPrefChange);
    }, []);

    // Detect dark mode
    useEffect(() => {
        const checkDark = () => {
            setIsDark(document.documentElement.classList.contains('dark'));
        };
        checkDark();

        const observer = new MutationObserver(checkDark);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    // Stop drawing frames once the visitor scrolls past, and resume when they come back
    useEffect(() => {
        const wrapper = wrapperRef.current;
        if (!wrapper) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) playerRef.current?.play();
            else playerRef.current?.pause();
        });
        observer.observe(wrapper);
        return () => observer.disconnect();
    }, [prefersReducedMotion]);

    // Don't render if reduced motion
    if (prefersReducedMotion) {
        return null;
    }

    return (
        <div ref={wrapperRef} className="w-full h-full remotion-hero-player">
            <Player
                ref={playerRef}
                component={HeroComposition}
                inputProps={{ isDark }}
                durationInFrames={DURATION_IN_FRAMES}
                fps={FPS}
                compositionWidth={COMPOSITION_WIDTH}
                compositionHeight={COMPOSITION_HEIGHT}
                style={{ width: '100%', height: '100%' }}
                loop
                autoPlay
                controls={false}
                clickToPlay={false}
                acknowledgeRemotionLicense
                numberOfSharedAudioTags={0} // no sound here; the default adds silent audio our security policy blocks
            />
        </div>
    );
}
