'use client';

import dynamic from 'next/dynamic';
import { useInView } from '@/hooks/useInView';

// Same height as the loaded demo at each width, so nothing below it moves
const Placeholder = () => (
    <div className="flex min-h-[770px] sm:min-h-[816px] md:min-h-[673px] lg:min-h-[585px] items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
    </div>
);

const DashboardDemoContent = dynamic(
    () => import('./DashboardDemoContent').then(mod => ({ default: mod.DashboardDemoContent })),
    { ssr: false, loading: Placeholder }
);

export function DashboardDemo() {
    const { ref, isInView } = useInView({ threshold: 0.1 });
    // The demo brings a 113 KB chart library, so fetch it only as the visitor scrolls towards it
    const { ref: frameRef, isInView: isNear } = useInView({ threshold: 0, rootMargin: '600px 0px' });

    return (
        <section ref={ref} className="py-12 sm:py-16 px-4 sm:px-6 relative">
            {/* Ambient glow behind the frame */}
            <div
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/4 w-[80%] h-[60%] pointer-events-none demo-frame-glow"
                style={{
                    background:
                        'radial-gradient(ellipse 70% 50% at 50% 50%, oklch(0.55 0.15 264 / 8%), transparent 70%)',
                }}
                aria-hidden="true"
            />

            {/* Section headline */}
            <div className="text-center max-w-2xl mx-auto mb-12 relative z-10">
                <p
                    className={`text-xs font-medium text-muted-foreground uppercase tracking-widest animate-on-scroll stagger-1 ${isInView ? 'is-visible' : ''}`}
                >
                    Dashboard
                </p>
                <h2
                    className={`text-3xl sm:text-4xl font-bold tracking-tight mt-3 animate-on-scroll stagger-2 ${isInView ? 'is-visible' : ''}`}
                >
                    Your command center, at a glance
                </h2>
                <p
                    className={`text-muted-foreground mt-3 animate-on-scroll stagger-3 ${isInView ? 'is-visible' : ''}`}
                >
                    Call volume, completed calls and costs in one view. Open any call to read the transcript or play the recording.
                </p>
            </div>

            {/* App window frame */}
            <div
                className={`relative z-10 max-w-5xl mx-auto animate-on-scroll-scale stagger-3 ${isInView ? 'is-visible' : ''}`}
            >
                <div
                    ref={frameRef}
                    className="rounded-xl border border-border/50 shadow-2xl shadow-black/[0.08] dark:shadow-black/[0.3] overflow-hidden"
                    role="img"
                    aria-label="BuildVoiceAI dashboard overview showing call analytics, agent performance, and recent call activity, with sample data"
                >
                    {/* Traffic light dots bar */}
                    <div className="flex items-center gap-1.5 px-4 py-2.5 bg-muted/80 border-b border-border/50" aria-hidden="true">
                        <div className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
                        <div className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                    </div>

                    {/* Dashboard content */}
                    {isNear ? <DashboardDemoContent isInView={isInView} /> : <Placeholder />}
                </div>
                <p className="mt-3 text-center text-xs text-muted-foreground">
                    Sample data for illustration.
                </p>
            </div>
        </section>
    );
}
