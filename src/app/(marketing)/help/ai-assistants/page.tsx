import type { Metadata } from 'next';
import Link from 'next/link';
import { Navbar } from '@/components/landing/Navbar';
import { Footer } from '@/components/landing/Footer';
import { TOOL_GUIDE } from '@/lib/assistants/tool-guide';
import { mcpUrl } from '@/lib/mcp/urls';

const PAGE_URL = 'https://buildvoiceai.com/help/ai-assistants';
const TITLE = 'Connect Claude and other AI assistants to BuildVoiceAI';
const DESCRIPTION =
    'How to connect an AI assistant to your BuildVoiceAI agency account, what it can and can’t do, and how to disconnect it.';

export const metadata: Metadata = {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: PAGE_URL },
    robots: { index: true, follow: true },
    openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, type: 'article', images: [{ url: 'https://buildvoiceai.com/opengraph-image', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

const EXAMPLES = [
    'Which of my clients had the most calls this month?',
    'Show me last month’s report for Cedar Ridge Heating & Air.',
    'Read the last five calls for the front desk agent. What do callers keep asking that it can’t answer?',
    'Draft a receptionist for a florist that’s open 9 to 5, takes messages and never quotes prices.',
    'Change the front desk agent’s greeting to mention our holiday hours.',
];

const PROBLEMS = [
    {
        problem: 'It says this is a client login',
        fix: 'Assistants connect to agency accounts, not client portal logins. Sign in with your agency account and try again.',
    },
    {
        problem: 'You created your account while connecting',
        fix: 'Go back to the assistant and start the connection again. The first request doesn’t carry on after you sign up.',
    },
    {
        problem: 'It says the account is not active',
        fix: 'The assistant works while your trial or subscription is active. Check Billing in BuildVoiceAI.',
    },
    {
        problem: 'Campaigns are not available',
        fix: 'The campaign tools work only if your account includes outbound campaigns.',
    },
    {
        problem: 'It asks you to connect again',
        fix: 'The connection was removed or has ended. Reconnect from the assistant’s connector settings.',
    },
    {
        problem: 'Too many requests',
        fix: 'Each person can make 120 requests a minute. Wait a minute, then ask for fewer things at once.',
    },
];

function ToolList({ tools }: { tools: { name: string; does: string }[] }) {
    return (
        <dl className="divide-y divide-border">
            {tools.map(({ name, does }) => (
                <div key={name} className="py-2 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-4">
                    <dt><code className="text-xs">{name}</code></dt>
                    <dd className="text-muted-foreground">{does}</dd>
                </div>
            ))}
        </dl>
    );
}

export default function AssistantsHelpPage() {
    return (
        <>
            <Navbar />
            <main className="pt-32 pb-20 px-4 sm:px-6">
                <article className="max-w-3xl mx-auto space-y-10 text-sm leading-relaxed">
                    <header>
                        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-3">
                            Connect an AI assistant to BuildVoiceAI
                        </h1>
                        <p className="text-muted-foreground text-base">
                            Ask Claude or another AI assistant about your clients, agents and calls, and have it draft
                            new agents and campaigns for you.
                        </p>
                    </header>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">Before you start</h2>
                        <ul className="list-disc pl-5 space-y-1">
                            <li>You need a BuildVoiceAI agency account with an active trial or subscription. Client portal logins can&rsquo;t connect.</li>
                            <li>Your assistant needs to support remote MCP servers that use OAuth sign-in. MCP is the standard assistants use to connect to other apps.</li>
                        </ul>
                        <p className="mt-4 mb-1 font-medium">The address to add</p>
                        <code className="block rounded-md border border-border bg-muted px-3 py-2 break-all select-all">{mcpUrl()}</code>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">Connect Claude</h2>
                        <ol className="list-decimal pl-5 space-y-2">
                            <li>
                                In Claude, open{' '}
                                <a href="https://claude.ai/customize/connectors" className="underline underline-offset-2">Connectors</a>
                                , choose <strong>Add</strong>, then <strong>Add custom connector</strong>.
                            </li>
                            <li>Paste the address above. Keep the sign-in settings Claude picks, and add the connector.</li>
                            <li>Choose <strong>Connect</strong> and sign in to BuildVoiceAI if asked.</li>
                            <li>Check the approval page. It shows which app is asking and where access goes. Choose <strong>Approve</strong> only if you just started this.</li>
                        </ol>
                        <p className="mt-3 text-muted-foreground">
                            On Claude&rsquo;s Team and Enterprise plans, an owner adds the connector for the organization
                            first. Each person then connects with their own BuildVoiceAI login.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">Connect another assistant</h2>
                        <p>
                            Look for custom connectors or MCP servers in its settings, add the same address and choose
                            OAuth if it asks how to sign in. We&rsquo;ve tested the connection with Claude. Other
                            assistants that support this kind of sign-in should work, but we haven&rsquo;t tested them yet.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">Things to ask</h2>
                        <ul className="list-disc pl-5 space-y-1">
                            {EXAMPLES.map((example) => <li key={example}>&ldquo;{example}&rdquo;</li>)}
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">What it can do</h2>
                        <h3 className="font-semibold mt-4 mb-1">Look things up</h3>
                        <ToolList tools={TOOL_GUIDE.reads} />
                        <h3 className="font-semibold mt-6 mb-1">Make changes</h3>
                        <ToolList tools={TOOL_GUIDE.writes} />
                        <p className="mt-4 rounded-md border border-border p-3">
                            <strong>Changing an agent affects real calls.</strong> There&rsquo;s no undo button, but the
                            assistant is given the old wording each time, so you can ask it to put that back.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">What it can&rsquo;t do</h2>
                        <ul className="list-disc pl-5 space-y-1">
                            <li>Place calls or start a campaign.</li>
                            <li>Delete anything.</li>
                            <li>See your voice provider keys.</li>
                            <li>Change your billing, email or password.</li>
                            <li>See another agency&rsquo;s data.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">Your data</h2>
                        <p>
                            When the assistant uses BuildVoiceAI, the answer goes to the company that runs the assistant.
                            That can include client names and emails, callers&rsquo; phone numbers and call transcripts.
                            That company handles it under its own privacy policy. BuildVoiceAI isn&rsquo;t HIPAA
                            compliant, so don&rsquo;t use this connection with protected health information. More in our{' '}
                            <Link href="/privacy#ai-assistants" className="underline underline-offset-2">Privacy Policy</Link>.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">Disconnect</h2>
                        <p>
                            In BuildVoiceAI, open <strong>Settings</strong>, find <strong>AI Assistants</strong> and
                            choose <strong>Disconnect</strong>. The assistant&rsquo;s tools stop working right away. Anything
                            it already created stays, and so does anything already in your chats with it.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-2">If something goes wrong</h2>
                        <dl className="space-y-3">
                            {PROBLEMS.map(({ problem, fix }) => (
                                <div key={problem}>
                                    <dt className="font-semibold">{problem}</dt>
                                    <dd className="text-muted-foreground">{fix}</dd>
                                </div>
                            ))}
                        </dl>
                        <p className="mt-4">
                            Still stuck? Email{' '}
                            <a href="mailto:hello@buildvoiceai.com" className="underline underline-offset-2">hello@buildvoiceai.com</a>.
                        </p>
                    </section>
                </article>
            </main>
            <Footer />
        </>
    );
}
