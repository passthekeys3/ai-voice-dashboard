import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Navbar } from '@/components/landing/Navbar';
import { Footer } from '@/components/landing/Footer';
import { getComparison, getComparisons, type CompareRow } from '@/lib/marketing/comparisons';

const SITE_URL = 'https://buildvoiceai.com';

export const dynamicParams = false;

export function generateStaticParams() {
    return getComparisons().map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const c = getComparison((await params).slug);
    if (!c) return {};
    const url = `${SITE_URL}/compare/${c.slug}`;
    return {
        title: c.title,
        description: c.description,
        alternates: { canonical: url },
        robots: { index: true, follow: true },
        openGraph: {
            title: c.title,
            description: c.description,
            url,
            siteName: 'BuildVoiceAI',
            type: 'article',
            modifiedTime: c.asOf,
            images: [{ url: `${SITE_URL}/opengraph-image`, width: 1200, height: 630 }],
        },
        twitter: { card: 'summary_large_image', title: c.title, description: c.description },
    };
}

function Table({ rows, first, them }: { rows: CompareRow[]; first: string; them: string }) {
    return (
        <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left">
                    <tr>
                        <th className="px-4 py-3 font-medium">{first}</th>
                        <th className="px-4 py-3 font-medium">BuildVoiceAI</th>
                        <th className="px-4 py-3 font-medium">{them}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.label} className="border-t border-border align-top">
                            <td className="px-4 py-3 font-medium">{row.label}</td>
                            <td className="px-4 py-3">{row.ours}</td>
                            <td className="px-4 py-3">{row.theirs}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export default async function ComparePage({ params }: { params: Promise<{ slug: string }> }) {
    const c = getComparison((await params).slug);
    if (!c) notFound();

    const url = `${SITE_URL}/compare/${c.slug}`;
    const asOf = new Date(c.asOf + 'T00:00:00Z').toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });

    const jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebPage',
                name: c.title,
                description: c.description,
                url,
                dateModified: c.asOf,
                author: { '@type': 'Organization', name: 'BuildVoiceAI', url: SITE_URL },
                citation: c.sources.map((s) => s.url),
                breadcrumb: {
                    '@type': 'BreadcrumbList',
                    itemListElement: [
                        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
                        { '@type': 'ListItem', position: 2, name: `BuildVoiceAI vs ${c.name}`, item: url },
                    ],
                },
            },
            {
                '@type': 'FAQPage',
                mainEntity: c.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
            },
        ],
    };

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
            />
            <Navbar />
            <main className="overflow-hidden">
                <section className="pt-32 pb-10 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto text-center">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-3">Compare</p>
                        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4 text-balance">
                            BuildVoiceAI vs {c.name}
                        </h1>
                        <p className="text-lg text-muted-foreground">{c.lede}</p>
                        <p className="text-sm text-muted-foreground mt-4">
                            We make BuildVoiceAI, so read this with that in mind. {c.name} details come from their public
                            pages, checked {asOf} and linked below. Check their site for current terms.
                        </p>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto grid gap-6 sm:grid-cols-2">
                        <div className="rounded-2xl border border-border p-6">
                            <h2 className="text-lg font-semibold mb-2">BuildVoiceAI</h2>
                            <p className="text-sm text-muted-foreground leading-relaxed">{c.usSummary}</p>
                        </div>
                        <div className="rounded-2xl border border-border p-6">
                            <h2 className="text-lg font-semibold mb-2">{c.name}</h2>
                            <p className="text-sm text-muted-foreground leading-relaxed">{c.themSummary}</p>
                        </div>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-2xl font-bold tracking-tight mb-2">Price</h2>
                        <p className="text-sm text-muted-foreground mb-4">{c.priceNote}</p>
                        <Table rows={c.price} first="" them={c.name} />
                        <p className="text-xs text-muted-foreground mt-3">
                            BuildVoiceAI also offers done-for-you Managed plans and annual billing (2 months free). See{' '}
                            <Link href="/#pricing" className="underline underline-offset-2">full pricing</Link>.
                        </p>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-2xl font-bold tracking-tight mb-4">Features</h2>
                        <Table rows={c.features} first="" them={c.name} />
                        <p className="text-xs text-muted-foreground mt-3">
                            &ldquo;Not listed&rdquo; means we didn&rsquo;t find it on their public pages, not that it
                            doesn&rsquo;t exist.
                        </p>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto grid gap-6 sm:grid-cols-2">
                        <div>
                            <h2 className="text-xl font-bold tracking-tight mb-3">Pick BuildVoiceAI if&hellip;</h2>
                            <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5">
                                {c.pickUs.map((p) => (
                                    <li key={p}>{p}</li>
                                ))}
                            </ul>
                        </div>
                        <div>
                            <h2 className="text-xl font-bold tracking-tight mb-3">Pick {c.name} if&hellip;</h2>
                            <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5">
                                {c.pickThem.map((p) => (
                                    <li key={p}>{p}</li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-2xl font-bold tracking-tight mb-4">Questions</h2>
                        <div className="space-y-5">
                            {c.faq.map((f) => (
                                <div key={f.q}>
                                    <h3 className="font-semibold mb-1">{f.q}</h3>
                                    <p className="text-sm text-muted-foreground leading-relaxed">{f.a}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-sm font-semibold mb-2">Sources (checked {asOf})</h2>
                        <ul className="space-y-1 text-sm text-muted-foreground">
                            {c.sources.map((s) => (
                                <li key={s.url}>
                                    <a href={s.url} rel="nofollow noopener noreferrer" target="_blank" className="underline underline-offset-2">
                                        {s.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                        <ul className="space-y-1 text-xs text-muted-foreground mt-3 list-disc pl-5">
                            {c.notes.map((n) => (
                                <li key={n}>{n}</li>
                            ))}
                        </ul>
                    </div>
                </section>

                <section className="py-20 px-4 sm:px-6 border-t border-border">
                    <div className="max-w-2xl mx-auto text-center">
                        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3">Try it for 7 days</h2>
                        <p className="text-muted-foreground mb-8">No credit card required. Connect a provider and see your own agents in a branded portal.</p>
                        <Link
                            href="/signup"
                            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground text-background px-6 py-3 text-sm font-medium hover:bg-foreground/90 transition-colors"
                        >
                            Start free trial
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                    </div>
                </section>
            </main>
            <Footer />
        </>
    );
}
