'use client';

import { useInView } from '@/hooks/useInView';
import { HOW_IT_WORKS } from '@/lib/marketing/how-it-works';

const ACCENTS = [
    'border-blue-500 text-blue-600 dark:text-blue-400',
    'border-green-500 text-green-700 dark:text-green-400',
    'border-amber-500 text-amber-700 dark:text-amber-400',
];

const steps = HOW_IT_WORKS.map((step, i) => ({ ...step, accent: ACCENTS[i] }));

export function HowItWorksSection() {
    const { ref: headerRef, isInView: headerVisible } = useInView({ threshold: 0.2 });
    const { ref: stepsRef, isInView: stepsVisible } = useInView({ threshold: 0.1 });

    return (
        <section id="how-it-works" className="py-12 sm:py-16 px-4 sm:px-6">
            <div className="max-w-5xl mx-auto">
                {/* Header */}
                <div ref={headerRef} className="mb-8">
                    <p
                        className={`text-xs font-medium text-muted-foreground uppercase tracking-widest mb-3 animate-on-scroll stagger-1 ${headerVisible ? 'is-visible' : ''}`}
                    >
                        How it works
                    </p>
                    <h2
                        className={`text-3xl sm:text-4xl font-bold tracking-tight animate-on-scroll stagger-2 ${headerVisible ? 'is-visible' : ''}`}
                    >
                        Three steps. No code.
                    </h2>
                </div>

                {/* Steps */}
                <div ref={stepsRef} className="grid gap-6 md:grid-cols-3 md:gap-8">
                    {steps.map((step, index) => (
                        <div
                            key={step.label}
                            className={`border-l-2 ${step.accent.split(' ')[0]} pl-5 py-1 animate-on-scroll stagger-${index + 1} ${stepsVisible ? 'is-visible' : ''}`}
                        >
                            <p
                                className={`text-sm font-semibold uppercase tracking-wide mb-1.5 ${step.accent.split(' ').slice(1).join(' ')}`}
                            >
                                {step.label}
                            </p>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                {step.description}
                            </p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}
