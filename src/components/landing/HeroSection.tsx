'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useInView } from '@/hooks/useInView';
import { AgentPreviewDemo } from './AgentPreviewDemo';

const HeroAnimation = dynamic(
    () => import('./remotion/HeroAnimation').then((mod) => ({ default: mod.HeroAnimation })),
    { ssr: false }
);

export function HeroSection() {
    const { ref, isInView } = useInView({ threshold: 0.1 });

    return (
        <section
            ref={ref}
            className="relative flex flex-col items-center justify-center px-4 pt-24 pb-16 sm:pt-40 sm:pb-28 overflow-hidden"
        >
            {/* Gradient mesh glow — base layer + fallback for reduced motion / before Player loads */}
            <div className="hero-glow absolute inset-0 pointer-events-none" aria-hidden="true" />

            {/* Ambient Remotion animation — lazy-loaded, pauses off-screen */}
            <div className="absolute inset-0 pointer-events-none z-[1]" aria-hidden="true">
                <HeroAnimation isInView={isInView} />
            </div>

            {/* Subtle dot grid */}
            <div className="landing-grid-bg absolute inset-0 pointer-events-none opacity-40 z-[2]" aria-hidden="true" />

            <div className="relative z-10 max-w-3xl mx-auto text-center space-y-5 mb-12">
                <h1
                    className={`text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-balance animate-on-scroll stagger-1 ${isInView ? 'is-visible' : ''}`}
                >
                    Launch white-label AI voice agents for your clients
                </h1>
                <p
                    className={`text-lg text-muted-foreground max-w-2xl mx-auto animate-on-scroll stagger-2 ${isInView ? 'is-visible' : ''}`}
                >
                    Describe an agent in plain English and we build it. Each client gets a portal with your logo, their calls and their results.
                </p>
                <div
                    className={`flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 pt-1 animate-on-scroll stagger-3 ${isInView ? 'is-visible' : ''}`}
                >
                    <Button size="lg" className="rounded-full px-7 h-12 text-base" asChild>
                        <Link href="/signup">
                            Start free trial
                            <ArrowRight className="ml-1.5 h-4 w-4" />
                        </Link>
                    </Button>
                    <span className="text-sm text-muted-foreground">7 days, no credit card</span>
                </div>
            </div>

            <div
                className={`relative z-10 w-full max-w-2xl mx-auto animate-on-scroll-scale stagger-4 ${isInView ? 'is-visible' : ''}`}
            >
                <h2 className="mb-3 text-center text-sm font-medium">Or try it now: what should your voice agent do?</h2>
                <AgentPreviewDemo />
                <p className="mt-6 text-center text-xs text-muted-foreground">
                    BuildVoiceAI is a white-label AI voice agent platform for agencies. It works with Retell AI, Vapi, Bland and ElevenLabs.
                </p>
            </div>
        </section>
    );
}
