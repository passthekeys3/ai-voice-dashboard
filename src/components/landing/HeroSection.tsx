import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AgentPreviewDemo } from './AgentPreviewDemo';
import { HeroBackground } from './HeroBackground';

// The text is visible in the HTML and only slides, never fades: hidden text would wait for the
// page's JavaScript, which takes seconds on a slow phone.
export function HeroSection() {
    return (
        <section
            className="relative flex flex-col items-center justify-center px-4 pt-24 pb-16 sm:pt-40 sm:pb-28 overflow-hidden"
        >
            {/* Gradient mesh glow — all that phones and reduced motion get */}
            <div className="hero-glow absolute inset-0 pointer-events-none" aria-hidden="true" />

            <HeroBackground />

            {/* Subtle dot grid */}
            <div className="landing-grid-bg absolute inset-0 pointer-events-none opacity-40 z-[2]" aria-hidden="true" />

            <div className="relative z-10 max-w-4xl mx-auto text-center space-y-5 mb-12">
                <h1
                    className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-balance hero-enter stagger-1"
                >
                    Launch white-label AI voice agents for your clients
                </h1>
                <p
                    className="text-lg text-muted-foreground max-w-2xl mx-auto hero-enter stagger-2"
                >
                    Describe an agent in plain English and we build it. Each client gets a portal with your logo, their calls and their results.
                </p>
                <div
                    className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 pt-1 hero-enter stagger-3"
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
                className="relative z-10 w-full max-w-2xl mx-auto hero-enter stagger-4"
            >
                <h2 className="mb-3 text-center text-sm font-medium">Or try it now: what should your voice agent do?</h2>
                <AgentPreviewDemo />
                <p className="mt-6 text-center text-xs text-muted-foreground">
                    BuildVoiceAI is a white-label AI voice agent platform for agencies. It works with Retell AI, Vapi and ElevenLabs.
                </p>
            </div>
        </section>
    );
}
