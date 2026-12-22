/**
 * Comparison pages at /compare/[slug] (ChatDash keeps its own page at /compare/chatdash).
 *
 * Competitor facts are copied from each competitor's own public pages on the date in `asOf`.
 * Prices and features change, so re-check the sources before editing, and update `asOf`.
 * Where a source doesn't say something, write "Not listed", never "No".
 * BuildVoiceAI's own prices come from the tier configs, so they can't drift from billing.
 */
import { getAllTierConfigs, PLATFORM_PER_MINUTE_RATE, type TierConfig } from '@/lib/billing/tiers';

export interface CompareRow {
    label: string;
    ours: string;
    theirs: string;
}

export interface Comparison {
    slug: string;
    name: string;
    title: string;
    description: string;
    /** First paragraph: the answer, in one or two sentences. */
    lede: string;
    asOf: string;
    usSummary: string;
    themSummary: string;
    priceNote: string;
    price: CompareRow[];
    features: CompareRow[];
    pickUs: string[];
    pickThem: string[];
    notes: string[];
    sources: { label: string; url: string }[];
    faq: { q: string; a: string }[];
}

type Tier = 'starter' | 'growth' | 'agency';

function plan(tier: Tier): TierConfig {
    const found = getAllTierConfigs().find((t) => t.tier === tier);
    if (!found) throw new Error(`Unknown tier ${tier}`);
    return found.selfService;
}

/** e.g. "$67/mo (Starter, 3 clients)" */
export function ourPrice(tier: Tier): string {
    const p = plan(tier);
    return `$${p.monthlyPrice}/mo (${p.displayName}, ${p.limits.maxClients} clients)`;
}

const usSummary =
    'Builds voice agents from a plain-English description, runs them on Retell, Vapi, Bland or ElevenLabs, and gives each of your clients a branded portal with calls, analytics and billing.';

const minutes = () =>
    `Plus voice minutes: you pay your voice provider directly, or $${PLATFORM_PER_MINUTE_RATE}/min on a provider account we set up for you.`;

export function getComparisons(): Comparison[] {
    return [
        {
            slug: 'voiceaiwrapper',
            name: 'VoiceAIWrapper',
            title: 'BuildVoiceAI vs VoiceAIWrapper: white-label voice AI platforms compared',
            description:
                'BuildVoiceAI and VoiceAIWrapper compared on price at 3, 10 and 25 clients, voice providers, trial terms and features, with sources and where each is better.',
            lede: 'Pick VoiceAIWrapper if you want its own built-in voice engine, so clients can go live without a provider account. Pick BuildVoiceAI if you want to choose Retell, Vapi, Bland or ElevenLabs per client and pay less as you add clients.',
            asOf: '2026-12-21',
            usSummary,
            themSummary:
                'A white-label voice AI platform with its own voice engine billed in credits, plus the option to connect your own Vapi, Retell or ElevenLabs account. Branded client portals, GoHighLevel and HubSpot integrations, and Stripe rebilling.',
            priceNote: `Monthly prices for the plan that covers each number of clients. VoiceAIWrapper's own-engine minutes are billed in credits; ${minutes()}`,
            price: [
                { label: '3 clients', ours: ourPrice('starter'), theirs: '$79/mo (Growth, 3 clients)' },
                { label: '10 clients', ours: ourPrice('growth'), theirs: 'About $184/mo (Growth plus 7 extra clients at $15)' },
                { label: '25 clients', ours: ourPrice('agency'), theirs: 'About $559/mo (Scale, 20 clients, plus 5 at $12)' },
                { label: 'Lowest entry', ours: ourPrice('starter'), theirs: '$0 pay-as-you-go plan, 1 client, usage-based' },
            ],
            features: [
                { label: 'Voice providers', ours: 'Retell, Vapi, Bland, ElevenLabs', theirs: 'Own voice engine, or your own Vapi, Retell or ElevenLabs account' },
                { label: 'Bland', ours: 'Yes', theirs: 'Not listed' },
                { label: 'Build agents from a description', ours: 'Yes, AI Agent Builder', theirs: 'Yes, from a website, knowledge base or short description' },
                { label: 'Free trial', ours: '7 days, no credit card', theirs: '7 days, card required' },
                { label: 'White-label portal on your domain', ours: 'Every plan', theirs: 'Yes, in 12 languages' },
                { label: 'Client billing through Stripe', ours: 'Growth and up (Stripe Connect)', theirs: 'Yes (Stripe rebilling)' },
                { label: 'GoHighLevel', ours: 'Integration on Growth and up', theirs: 'Native integration; says it is in the GoHighLevel marketplace' },
                { label: 'A/B testing agent versions', ours: 'Growth and up', theirs: 'Not listed' },
                { label: 'Automated agent test suites', ours: 'Agency plan', theirs: 'Not listed' },
            ],
            pickUs: [
                'You want to choose Retell, Vapi, Bland or ElevenLabs per client.',
                'You want a lower price at 3, 10 or 25 clients.',
                'You want to try it without a credit card.',
                'You want A/B tests and test suites before agents take real calls.',
            ],
            pickThem: [
                "You want a built-in voice engine, so clients don't need a provider account.",
                'You want to start on a $0 pay-as-you-go plan.',
                'You need client portals in several languages, or EU hosting (its Enterprise plan, from $2,000 a month).',
            ],
            notes: [
                'VoiceAIWrapper prices are from its pricing page; 10- and 25-client prices are our sums of its listed plan and extra-client fees.',
                'Connecting your own provider account (BYOK) is included once on Growth and costs $29/mo per extra connection, per its pricing page.',
            ],
            sources: [
                { label: 'VoiceAIWrapper pricing', url: 'https://voiceaiwrapper.com/pricing' },
                { label: 'VoiceAIWrapper home', url: 'https://voiceaiwrapper.com/' },
            ],
            faq: [
                {
                    q: 'What is the difference between BuildVoiceAI and VoiceAIWrapper?',
                    a: 'VoiceAIWrapper has its own voice engine and also connects Vapi, Retell or ElevenLabs. BuildVoiceAI runs agents on Retell, Vapi, Bland or ElevenLabs and costs less at 3 to 25 clients.',
                },
                {
                    q: 'Which is cheaper for 10 clients?',
                    a: 'BuildVoiceAI Growth is $147 a month for 10 clients. VoiceAIWrapper Growth is $79 for 3 clients plus $15 per extra client, about $184 for 10 (December 2026). Voice minutes are extra on both.',
                },
            ],
        },
        {
            slug: 'vapify',
            name: 'Vapify',
            title: 'BuildVoiceAI vs Vapify: white-label voice agents beyond Vapi',
            description:
                'BuildVoiceAI and Vapify compared for agencies reselling Vapi agents: price at 1 to 25 clients, providers, trials and features, with sources.',
            lede: 'Pick Vapify if you build only on Vapi and want the cheapest single-client plan or unlimited clients at a flat price. Pick BuildVoiceAI if you also want Retell, Bland or ElevenLabs, an agent builder and A/B tests.',
            asOf: '2026-12-21',
            usSummary,
            themSummary:
                'A white-label dashboard for Vapi agents: your logo, domain and email, rebilling of voice minutes and monthly fees, batch calling and a GoHighLevel marketplace app on its Scale plan.',
            priceNote: `Monthly prices. Neither includes voice minutes. ${minutes()}`,
            price: [
                { label: '1 client', ours: ourPrice('starter'), theirs: '$29/mo (Starter, 1 client)' },
                { label: '3 to 5 clients', ours: ourPrice('starter'), theirs: '$69/mo (Business, up to 5)' },
                { label: '10 clients', ours: ourPrice('growth'), theirs: '$149/mo (Scale, 10)' },
                { label: '25 clients', ours: ourPrice('agency'), theirs: '$399/mo (Partner, unlimited)' },
            ],
            features: [
                { label: 'Voice providers', ours: 'Retell, Vapi, Bland, ElevenLabs', theirs: 'Vapi (its home page also names Retell)' },
                { label: 'Build agents from a description', ours: 'Yes, AI Agent Builder', theirs: 'Not listed' },
                { label: 'Free trial', ours: '7 days, no credit card', theirs: '14 days, no credit card' },
                { label: 'White-label portal, domain and email', ours: 'Every plan', theirs: 'Every plan' },
                { label: 'Charge clients monthly fees', ours: 'Growth and up (Stripe Connect)', theirs: 'Business and up' },
                { label: 'Outbound or batch calling', ours: 'Growth and up', theirs: 'Business and up' },
                { label: 'GoHighLevel', ours: 'Integration on Growth and up', theirs: 'Marketplace app on Scale' },
                { label: 'A/B testing agent versions', ours: 'Growth and up', theirs: 'Not listed' },
                { label: 'Workflows after calls (CRM, calendar, Slack)', ours: 'Yes', theirs: 'Not listed' },
            ],
            pickUs: [
                'You want Retell, Bland or ElevenLabs as well as Vapi.',
                'You want to build agents from a plain-English description.',
                'You want A/B tests and workflows after each call.',
            ],
            pickThem: [
                'You have one client and want the lowest price ($29 a month).',
                'You want unlimited clients at a flat $399 a month.',
                'You want a longer free trial, or a GoHighLevel marketplace app.',
            ],
            notes: [
                "Vapify's $399 Partner plan appears on its home page, not its pricing page.",
                "Which providers each Vapify plan supports isn't stated on its pricing page.",
            ],
            sources: [
                { label: 'Vapify pricing', url: 'https://vapify.agency/pricing' },
                { label: 'Vapify home', url: 'https://vapify.agency/' },
                { label: 'Vapi docs: Vapify', url: 'https://docs.vapi.ai/providers/vapify' },
            ],
            faq: [
                {
                    q: 'Is BuildVoiceAI a Vapify alternative?',
                    a: 'Yes, for agencies that want more than Vapi. BuildVoiceAI runs agents on Retell, Vapi, Bland or ElevenLabs. At 10 clients the prices are about the same ($147 vs $149 a month).',
                },
                {
                    q: 'Which is cheaper for one client?',
                    a: "Vapify, at $29 a month. BuildVoiceAI's smallest plan is $67 a month and covers 3 clients.",
                },
            ],
        },
        {
            slug: 'highlevel-voice-ai',
            name: 'HighLevel Voice AI',
            title: 'BuildVoiceAI vs HighLevel Voice AI: when to add a dedicated voice platform',
            description:
                "HighLevel's built-in Voice AI compared with BuildVoiceAI: pricing, per-minute costs, providers and when agencies use one, the other or both.",
            lede: "Stay with HighLevel Voice AI if you want agents inside the CRM you already pay for and don't need a choice of provider. Add BuildVoiceAI if you want Retell, Vapi, Bland or ElevenLabs per client and a branded client portal outside HighLevel.",
            asOf: '2026-12-21',
            usSummary: `${usSummary} It connects to GoHighLevel, so many agencies use both.`,
            themSummary:
                "Voice AI built into GoHighLevel, the CRM many agencies already run clients on. It's on every HighLevel plan, with usage charges per minute and per token.",
            priceNote: "HighLevel's plan price covers the whole CRM, not just Voice AI. Quote monthly prices; check HighLevel's pricing page for annual terms.",
            price: [
                { label: 'Plan', ours: `${ourPrice('starter')} to ${ourPrice('agency')}`, theirs: 'HighLevel plans $97, $297 or $497/mo, Voice AI on each' },
                { label: 'Voice minutes', ours: `Your own provider's rates, or $${PLATFORM_PER_MINUTE_RATE}/min on an account we set up for you`, theirs: '$0.045/min voice engine, plus text-to-speech ($0.015 to $0.17/min), AI model tokens and phone charges' },
                { label: 'Free trial', ours: '7 days, no credit card', theirs: '14 days' },
            ],
            features: [
                { label: 'Voice providers', ours: 'Retell, Vapi, Bland, ElevenLabs, chosen per client', theirs: "HighLevel's own engine; voices include OpenAI, Cartesia and ElevenLabs" },
                { label: 'Lives inside the CRM', ours: 'Connects to GoHighLevel and HubSpot', theirs: 'Yes, built into GoHighLevel' },
                { label: 'Branded client portal outside the CRM', ours: 'Every plan', theirs: 'Not listed' },
                { label: 'A/B testing agent versions', ours: 'Growth and up', theirs: 'Not listed' },
                { label: 'Automated agent test suites', ours: 'Agency plan', theirs: 'Not listed' },
                { label: 'Clients on HubSpot', ours: 'Yes', theirs: 'Not listed' },
            ],
            pickUs: [
                'You want to pick Retell, Vapi, Bland or ElevenLabs for each client.',
                'You want a branded portal and analytics for clients, separate from the CRM.',
                'You have clients on HubSpot as well as GoHighLevel.',
            ],
            pickThem: [
                "You want voice AI inside the CRM you already pay for, with no extra login or tool.",
                "You're happy with one engine and want usage billed through HighLevel.",
            ],
            notes: [
                'HighLevel figures are from its pricing page and its "AI Product Pricing" help article (modified Dec 10, 2026).',
                "HighLevel's own example puts a 10-minute call at about $0.60 before AI model and phone charges.",
            ],
            sources: [
                { label: 'HighLevel pricing', url: 'https://www.gohighlevel.com/pricing' },
                {
                    label: 'HighLevel help: AI Product Pricing',
                    url: 'https://help.gohighlevel.com/support/solutions/articles/155000006652-ai-product-pricing',
                },
            ],
            faq: [
                {
                    q: 'Do I need BuildVoiceAI if I have GoHighLevel?',
                    a: "Not always. HighLevel Voice AI is built in. Agencies add BuildVoiceAI when they want Retell, Vapi, Bland or ElevenLabs per client, or a branded client portal outside HighLevel. BuildVoiceAI connects to GoHighLevel, so you can use both.",
                },
                {
                    q: 'How much does HighLevel Voice AI cost per minute?',
                    a: '$0.045 a minute for the voice engine since May 20, 2026, plus text-to-speech, AI model tokens and phone charges, per HighLevel\'s help article (December 2026).',
                },
            ],
        },
    ];
}

export function getComparison(slug: string): Comparison | undefined {
    return getComparisons().find((c) => c.slug === slug);
}

export { COMPARE_LINKS } from './compare-links';
