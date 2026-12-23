import Link from 'next/link';
import { ALL_SOLUTIONS } from '@/lib/marketing/solutions';

export function IndustriesSection() {
    return (
        <section className="py-12 sm:py-16 px-4 sm:px-6 bg-muted/30">
            <div className="max-w-5xl mx-auto">
                <div className="text-center mb-8">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-3">
                        Solutions
                    </p>
                    <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
                        Start from your industry
                    </h2>
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                    {ALL_SOLUTIONS.map(({ slug, name, icon: Icon }) => (
                        <Link
                            key={slug}
                            href={`/solutions/${slug}`}
                            className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2.5 text-sm font-medium hover:border-foreground/20 transition-colors"
                        >
                            <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            {name}
                        </Link>
                    ))}
                    <Link
                        href="/solutions"
                        className="inline-flex items-center px-4 py-2.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                        See all solutions
                    </Link>
                </div>
            </div>
        </section>
    );
}
