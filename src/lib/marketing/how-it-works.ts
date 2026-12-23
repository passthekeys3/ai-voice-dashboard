/**
 * The homepage's three steps. Shown by HowItWorksSection and mirrored into the page's HowTo
 * JSON-LD, so both stay in sync. Keep them to what the agent builder really does: it doesn't
 * buy numbers, connect a CRM or set up transfers.
 */
export const HOW_IT_WORKS = [
    {
        label: 'Describe',
        description: 'Tell the AI what your agent should say, what to ask, and how to handle edge cases. Plain English.',
    },
    {
        label: 'Generate',
        description: 'The builder writes the script, picks a voice, and suggests workflows for the tools you’ve connected.',
    },
    {
        label: 'Deploy',
        description: 'Make a test call and tweak anything. Then add a phone number, and your agent starts handling real calls.',
    },
] as const;
