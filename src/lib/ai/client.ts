import Anthropic from '@anthropic-ai/sdk';

let client: Anthropic | null = null;

/** The app's one Claude client, made on first use so a missing key only breaks AI features */
export function getClaude(): Anthropic {
    if (!client) {
        const apiKey = process.env.ANTHROPIC_API_KEY;
        if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');
        client = new Anthropic({ apiKey });
    }
    return client;
}
