import { SELF_SERVICE_MINUTES } from '@/lib/billing/tiers';

/**
 * Landing page FAQ. Rendered by FAQSection and mirrored into the page's
 * FAQPage JSON-LD, so both stay in sync. Keep answers to things the product
 * actually does today.
 */
export const faqs = [
    {
        question: 'How long does it take to set up a voice agent?',
        answer: 'Describe what your agent should do in plain English and the builder writes the prompt, picks a voice, and sets up the agent on your voice provider. Make a test call, adjust anything, and connect a phone number when you are ready to go live.',
    },
    {
        question: 'Can I use my own phone numbers?',
        answer: 'Yes. Buy new numbers directly from the dashboard, or sync the numbers you already have in your voice provider account.',
    },
    {
        question: 'Which CRMs do you integrate with?',
        answer: 'GoHighLevel connects directly, on the Growth plan and up. When a call ends, workflows can update contacts, book appointments there or in Google Calendar, and trigger follow-ups. On every plan, webhooks can send calls to other tools through Zapier, Make or n8n. HubSpot, Calendly and Slack connections are coming soon.',
    },
    {
        question: 'How does white-labeling work?',
        answer: 'On every plan, the client portal carries your logo, your colors and your own domain. Your clients log in there and only see their own data. Emails to them show your name and logo too, but the sending address ends in buildvoiceai.com.',
    },
    {
        question: 'Which voice providers can I use?',
        answer: 'Retell AI, Vapi, and ElevenLabs. You can preview voices before going live and mix providers across clients.',
    },
    {
        question: 'Is my data private and secure?',
        answer: 'All data is encrypted at rest and in transit. Call recordings and transcripts are scoped per account with row-level security. We don’t use your data to train AI models, and our privacy policy lists every service that processes it.',
    },
    {
        question: "What happens if the AI can't answer a question?",
        answer: 'You decide in the agent’s instructions. It can take a message or offer a callback, and Retell and Vapi agents can transfer the call to a person at a number you choose.',
    },
    {
        question: 'Can I try it before committing to a plan?',
        answer: 'Yes. Every plan starts with a 7-day free trial, and no credit card is needed to sign up. The trial includes every Agency feature, so you can build agents, make test calls and set up a client before you pay.',
    },
    {
        question: 'How are calls billed?',
        answer: `Plans are priced by number of clients, with unlimited agents. ${SELF_SERVICE_MINUTES} The dashboard shows what each call cost once it ends.`,
    },
    {
        question: 'Is the platform HIPAA or SOC 2 compliant?',
        answer: 'Not yet. Call data is encrypted at rest and in transit, and access controls are enforced at the row level. If you work in healthcare or another regulated industry, contact us before handling protected data.',
    },
];
