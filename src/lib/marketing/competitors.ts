/**
 * Competitor facts used on comparison pages.
 *
 * Everything here is copied from the competitor's own public pages, with the date it was
 * read. Competitors change prices and features, so keep `asOf` current and re-check the
 * sources before editing. Where a source doesn't say something, the page says "not listed",
 * never "no".
 */

export interface CompetitorPlan {
    name: string;
    yearlyPrice: number;
    clients: number;
    extraClientPrice: number;
    highlights: string[];
}

export interface Competitor {
    name: string;
    website: string;
    asOf: string; // ISO date the facts were last checked
    sources: { label: string; url: string }[];
    summary: string;
    plans: CompetitorPlan[];
    providers: string[];
    claimedAgencies: string;
    trial: string;
    notes: string[];
}

export const CHATDASH: Competitor = {
    name: 'ChatDash',
    website: 'https://chat-dash.com',
    asOf: '2026-12-19',
    sources: [
        { label: 'ChatDash pricing', url: 'https://chat-dash.com/pricing' },
        { label: 'ChatDash home', url: 'https://chat-dash.com/' },
        { label: 'Vapi docs: ChatDash', url: 'https://docs.vapi.ai/providers/chat-dash' },
        { label: 'Retell partner page: ChatDash', url: 'https://www.retellai.com/app-partner/chatdash' },
    ],
    summary:
        'A white-label client dashboard for voice and AI agent agencies. You build agents in your provider, connect them to ChatDash with an agent ID and API key, and clients see call logs and analytics in a branded portal.',
    plans: [
        {
            name: 'Starter',
            yearlyPrice: 1200,
            clients: 3,
            extraClientPrice: 15,
            highlights: ['Unlimited agents', 'Custom domain', 'Stripe usage billing'],
        },
        {
            name: 'Growth',
            yearlyPrice: 3000,
            clients: 5,
            extraClientPrice: 12,
            highlights: ['Custom KPIs', 'Outbound call campaigns'],
        },
        {
            name: 'Ultimate',
            yearlyPrice: 6000,
            clients: 10,
            extraClientPrice: 10,
            highlights: ['White-label backend', 'Priority support'],
        },
    ],
    providers: ['Retell', 'Vapi', 'ElevenLabs'],
    claimedAgencies: '600+ agencies (their own figure, not independently verified)',
    trial: '7-day free trial, no credit card',
    notes: [
        'Partner listings also mention Voiceflow and n8n.',
        'Their site describes billing clients automatically for outcomes such as booked appointments or qualified leads.',
        'Prices shown are their annual-billing prices. Whether the per-extra-client fee is monthly or yearly is not stated on the pricing page.',
    ],
};
