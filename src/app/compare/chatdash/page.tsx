import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Navbar } from '@/components/landing/Navbar';
import { Footer } from '@/components/landing/Footer';
import { getAllTierConfigs } from '@/lib/billing/tiers';
import { CHATDASH } from '@/lib/marketing/competitors';

const SITE_URL = 'https://buildvoiceai.com';
const URL = `${SITE_URL}/compare/chatdash`;
const TITLE = 'BuildVoiceAI vs ChatDash: prices and features';
const DESCRIPTION =
    'How BuildVoiceAI and ChatDash compare on price, providers and features for agencies reselling voice AI agents, with sources and what each does better.';

export const metadata: Metadata = {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: URL },
    robots: { index: true, follow: true },
    openGraph: {
        title: TITLE,
        description: DESCRIPTION,
        url: URL,
        siteName: 'BuildVoiceAI',
        type: 'article',
        images: [{ url: `${SITE_URL}/opengraph-image`, width: 1200, height: 630 }],
    },
    twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

export default function CompareChatDashPage() {
    const ours = getAllTierConfigs().map((t) => t.selfService);
    const starter = ours.find((c) => c.tier === 'starter')!;
    const growth = ours.find((c) => c.tier === 'growth')!;
    const asOf = new Date(CHATDASH.asOf + 'T00:00:00Z').toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });

    const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: TITLE,
        description: DESCRIPTION,
        url: URL,
        dateModified: CHATDASH.asOf,
        breadcrumb: {
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
                { '@type': 'ListItem', position: 2, name: 'BuildVoiceAI vs ChatDash', item: URL },
            ],
        },
    };

    const priceRows = [
        {
            clients: '3 clients',
            ours: `${usd(starter.yearlyPrice)}/yr (Starter)`,
            theirs: `${usd(CHATDASH.plans[0].yearlyPrice)}/yr (Starter)`,
        },
        {
            clients: '10 clients',
            ours: `${usd(growth.yearlyPrice)}/yr (Growth)`,
            theirs: `${usd(CHATDASH.plans[2].yearlyPrice)}/yr (Ultimate)`,
        },
    ];

    const featureRows: { label: string; ours: string; theirs: string }[] = [
        {
            label: 'Voice providers',
            ours: 'Retell, Vapi, ElevenLabs',
            theirs: CHATDASH.providers.join(', '),
        },
        { label: 'White-label portal and custom domain', ours: 'Every plan', theirs: 'Custom domain from Starter' },
        { label: 'Client billing through Stripe', ours: 'Growth and up (Stripe Connect)', theirs: 'Listed from Starter' },
        { label: 'Build agents from a text description', ours: 'Yes, AI Agent Builder', theirs: 'Not listed' },
        { label: 'Automated agent test suites', ours: 'Agency plan', theirs: 'Not listed' },
        { label: 'A/B testing agent versions', ours: 'Growth and up, on outbound calls', theirs: 'Not listed' },
        { label: 'Workflow automation after calls', ours: 'Yes (webhooks on every plan; GoHighLevel and Google Calendar on Growth and up)', theirs: 'Not listed' },
        { label: 'Outbound campaigns', ours: 'Growth and up (upload a contact list)', theirs: 'Growth and up' },
        { label: 'Client emails in your brand', ours: 'Every plan (your name and logo, sent from our address)', theirs: 'White-label email from Growth' },
        { label: 'Custom client portal CSS', ours: 'Every plan', theirs: 'Growth and up' },
        { label: 'Custom KPIs', ours: 'Growth and up', theirs: 'Growth and up' },
        { label: 'Per-outcome client billing', ours: 'Not yet', theirs: 'Described on their site' },
    ];

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
            <Navbar />
            <main className="overflow-hidden">
                <section className="pt-32 pb-10 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto text-center">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-3">Compare</p>
                        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4 text-balance">
                            BuildVoiceAI vs ChatDash
                        </h1>
                        <p className="text-lg text-muted-foreground">
                            Both let an agency put its own brand on a client dashboard for voice AI agents. They differ in
                            price and in how much of the work each one does.
                        </p>
                        <p className="text-sm text-muted-foreground mt-4">
                            We make BuildVoiceAI, so read this with that in mind. ChatDash details come from their public
                            pages as of {asOf}, linked below. Check their site for current terms.
                        </p>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto grid gap-6 sm:grid-cols-2">
                        <div className="rounded-2xl border border-border p-6">
                            <h2 className="text-lg font-semibold mb-2">BuildVoiceAI</h2>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                A platform to build, test, run and white-label voice agents, with a client portal on top.
                                Works with Retell, Vapi and ElevenLabs.
                            </p>
                        </div>
                        <div className="rounded-2xl border border-border p-6">
                            <h2 className="text-lg font-semibold mb-2">{CHATDASH.name}</h2>
                            <p className="text-sm text-muted-foreground leading-relaxed">{CHATDASH.summary}</p>
                        </div>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-2xl font-bold tracking-tight mb-2">Price</h2>
                        <p className="text-sm text-muted-foreground mb-4">
                            Annual billing, per plan at the number of clients it includes. Both charge extra per additional
                            client, and neither price includes your voice provider&rsquo;s per-minute fees.
                        </p>
                        <div className="overflow-x-auto rounded-2xl border border-border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left">
                                    <tr>
                                        <th className="px-4 py-3 font-medium">Clients included</th>
                                        <th className="px-4 py-3 font-medium">BuildVoiceAI</th>
                                        <th className="px-4 py-3 font-medium">{CHATDASH.name}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {priceRows.map((row) => (
                                        <tr key={row.clients} className="border-t border-border">
                                            <td className="px-4 py-3">{row.clients}</td>
                                            <td className="px-4 py-3 font-medium">{row.ours}</td>
                                            <td className="px-4 py-3">{row.theirs}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <p className="text-xs text-muted-foreground mt-3">
                            BuildVoiceAI also offers a 25-client Agency plan and done-for-you Managed plans. You pay your
                            voice provider directly for minutes, or $0.15/min on an account we set up for you. See{' '}
                            <Link href="/#pricing" className="underline underline-offset-2">full pricing</Link>.
                        </p>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-2xl font-bold tracking-tight mb-4">Features</h2>
                        <div className="overflow-x-auto rounded-2xl border border-border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left">
                                    <tr>
                                        <th className="px-4 py-3 font-medium">&nbsp;</th>
                                        <th className="px-4 py-3 font-medium">BuildVoiceAI</th>
                                        <th className="px-4 py-3 font-medium">{CHATDASH.name}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {featureRows.map((row) => (
                                        <tr key={row.label} className="border-t border-border align-top">
                                            <td className="px-4 py-3 font-medium">{row.label}</td>
                                            <td className="px-4 py-3">{row.ours}</td>
                                            <td className="px-4 py-3">{row.theirs}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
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
                                <li>You want one tool to build, test, run and white-label agents.</li>
                                <li>You want to mix providers across clients.</li>
                                <li>You want a lower price at 3 to 10 clients.</li>
                                <li>You want call results to trigger CRM and calendar workflows.</li>
                            </ul>
                        </div>
                        <div>
                            <h2 className="text-xl font-bold tracking-tight mb-3">Pick {CHATDASH.name} if&hellip;</h2>
                            <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5">
                                <li>You already build agents in your provider and only want a client-facing portal.</li>
                                <li>You need per-outcome client billing today.</li>
                                <li>
                                    You want a vendor with a longer track record: they report {CHATDASH.claimedAgencies}.
                                </li>
                                <li>You&rsquo;re on Voiceflow or n8n.</li>
                            </ul>
                        </div>
                    </div>
                </section>

                <section className="pb-12 px-4 sm:px-6">
                    <div className="max-w-3xl mx-auto">
                        <h2 className="text-sm font-semibold mb-2">Sources (checked {asOf})</h2>
                        <ul className="space-y-1 text-sm text-muted-foreground">
                            {CHATDASH.sources.map((s) => (
                                <li key={s.url}>
                                    <a href={s.url} rel="nofollow noopener noreferrer" target="_blank" className="underline underline-offset-2">
                                        {s.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                        <ul className="space-y-1 text-xs text-muted-foreground mt-3 list-disc pl-5">
                            {CHATDASH.notes.map((n) => (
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
