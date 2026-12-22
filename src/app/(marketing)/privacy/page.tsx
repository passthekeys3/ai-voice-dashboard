import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
    title: 'Privacy Policy - BuildVoiceAI',
    description: 'BuildVoiceAI privacy policy — how we collect, use, and protect your data.',
    alternates: { canonical: 'https://buildvoiceai.com/privacy' },
    robots: { index: true, follow: true },
};

export default function PrivacyPage() {
    return (
        <main className="max-w-2xl mx-auto py-24 px-4 sm:px-6">
            <h1 className="text-3xl font-bold tracking-tight mb-2">Privacy Policy</h1>
            <p className="text-sm text-muted-foreground mb-8">Last updated: December 22, 2026</p>

            <div className="prose prose-sm dark:prose-invert text-muted-foreground space-y-6">
                <p>
                    BuildVoiceAI (&ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;) operates the BuildVoiceAI
                    platform. This Privacy Policy explains how we collect, use, store, and protect your
                    information when you use our service.
                </p>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">1. Information We Collect</h2>
                    <ul className="list-disc pl-4 sm:pl-5 space-y-2">
                        <li>
                            <strong>Account Information:</strong> Name, email address, and organization
                            details provided during registration.
                        </li>
                        <li>
                            <strong>Voice Call Data:</strong> Call recordings, transcripts, metadata
                            (duration, timestamps, phone numbers, status), and analytics generated
                            through your voice providers.
                        </li>
                        <li>
                            <strong>Usage Data:</strong> Pages visited, features used, and interaction
                            patterns within the dashboard to help us improve the product.
                        </li>
                        <li>
                            <strong>Payment Information:</strong> Billing details are processed securely
                            by Stripe. We never store credit card numbers, CVVs, or full bank account
                            details on our servers.
                        </li>
                    </ul>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">2. How We Use Your Data</h2>
                    <ul className="list-disc pl-4 sm:pl-5 space-y-2">
                        <li>Provide, maintain, and improve the BuildVoiceAI platform.</li>
                        <li>Sync and display agent, call, and phone number data from your voice providers.</li>
                        <li>Generate analytics and reports for your dashboard.</li>
                        <li>
                            Use AI to summarize and score calls, suggest agent improvements, and write the
                            agents and workflows you describe.
                        </li>
                        <li>Process billing and manage your subscription.</li>
                        <li>Send transactional emails (welcome, trial reminders, payment receipts).</li>
                        <li>Respond to support requests and feedback.</li>
                    </ul>
                    <p>We do not use your data to train AI models.</p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">3. Data Storage &amp; Security</h2>
                    <p>
                        Your data is stored in a PostgreSQL database hosted by Supabase with encryption
                        at rest and in transit. We enforce row-level security (RLS) policies to ensure
                        strict tenant isolation — each agency&apos;s data is accessible only to authorized
                        users within that agency.
                    </p>
                    <p>
                        All connections to our service use HTTPS/TLS encryption. Access to production
                        systems is restricted and monitored.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">4. Third-Party Services</h2>
                    <p>We use the following third-party services to operate the platform:</p>
                    <ul className="list-disc pl-4 sm:pl-5 space-y-2">
                        <li><strong>Stripe</strong> — Payment processing and subscription management.</li>
                        <li><strong>Resend</strong> — Transactional email delivery.</li>
                        <li><strong>Supabase</strong> — Database hosting and sign-in.</li>
                        <li>
                            <strong>Retell AI, Vapi, Bland, ElevenLabs</strong> — The voice providers that run your
                            agents, through accounts you connect or accounts we manage for you. They process the calls
                            and host the recordings. Depending on the model you choose for an agent, they pass the
                            conversation to an AI company such as OpenAI, Anthropic, or Google.
                        </li>
                        <li>
                            <strong>Anthropic (Claude)</strong> — AI features inside BuildVoiceAI. We send call
                            transcripts and summaries, agent prompts, and the descriptions you type when building an
                            agent or workflow.
                        </li>
                        <li><strong>GoHighLevel, HubSpot</strong> — CRM integrations for syncing contacts, deals, and call activity (you authorize access via OAuth).</li>
                        <li><strong>Google Calendar, Calendly</strong> — Checking free times and managing bookings on the calendar you connect.</li>
                        <li><strong>Slack</strong> — Posting call notifications to the channel you choose.</li>
                        <li><strong>Twilio</strong> — Sending text messages from your workflows.</li>
                        <li><strong>Vercel</strong> — Application hosting, serverless infrastructure, and page analytics.</li>
                        <li><strong>Sentry</strong> — Error monitoring and performance tracking.</li>
                    </ul>
                    <p>
                        Each third-party service processes data in accordance with their own privacy
                        policies. We only share the minimum data necessary for each service to function.
                        If you set up a webhook, we also send call data to the address you enter.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">5. AI-Powered Calls</h2>
                    <p>
                        BuildVoiceAI enables you to deploy AI-powered voice agents that make and receive
                        phone calls on your behalf. Call recordings, transcripts, and metadata are collected
                        and stored as described in this policy. You are responsible for disclosing to call
                        recipients that they are interacting with an AI agent where required by applicable
                        law (see our{' '}
                        <Link href="/terms" className="text-foreground underline">
                            Terms of Service
                        </Link>
                        {' '}for compliance obligations).
                    </p>
                </section>

                <section id="ai-assistants" className="scroll-mt-24">
                    <h2 className="text-lg font-semibold text-foreground">6. AI Assistants You Connect</h2>
                    <p>
                        You can connect an AI assistant, such as Claude or ChatGPT, to your agency account. This is
                        optional, and nothing is shared this way until you approve a connection.
                    </p>
                    <ul className="list-disc pl-4 sm:pl-5 space-y-2">
                        <li>
                            <strong>What we send:</strong> When the assistant uses BuildVoiceAI, we send the
                            information it asked for to the company that runs it. This can include client names and
                            email addresses, agent prompts, campaign details, analytics, and call records with
                            callers&apos; phone numbers, summaries, and transcripts, which may contain anything a
                            caller said. We never send your voice provider keys, password, or payment details.
                        </li>
                        <li>
                            <strong>What we receive:</strong> Only what the assistant sends to BuildVoiceAI, such as
                            a search, a new prompt, or a list of contacts for a campaign. We do not receive the rest of
                            your conversation with it.
                        </li>
                        <li>
                            <strong>Their policy applies:</strong> Once the assistant has the information, that
                            company handles it under its own privacy policy and your settings there. We cannot delete
                            it from their systems for you.
                        </li>
                        <li>
                            <strong>How long access lasts:</strong> Until you disconnect it. The assistant holds an
                            access token that lasts about an hour and is renewed while it stays connected.
                        </li>
                        <li>
                            <strong>How to stop it:</strong> Open Settings, find AI Assistants, and choose Disconnect.
                            The assistant&apos;s BuildVoiceAI tools stop working right away, and its last access token
                            expires within about an hour. We keep a record of when you approved and disconnected it
                            until your login is deleted.
                        </li>
                    </ul>
                    <p>
                        Our{' '}
                        <Link href="/help/ai-assistants" className="text-foreground underline">
                            help page
                        </Link>
                        {' '}lists everything a connected assistant can and cannot do.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">7. Health Information</h2>
                    <p>
                        BuildVoiceAI is not HIPAA compliant and we do not sign business associate agreements. Do not
                        use the platform, or an AI assistant connected to it, to collect, store, or share protected
                        health information.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">8. Data Retention</h2>
                    <p>
                        We retain your call data, agent configurations, and account information for as
                        long as your account is active. When you close your account or request deletion,
                        we remove your data from our production systems within 30 days. Backups may
                        retain data for up to 90 days after deletion before being purged.
                    </p>
                    <p>
                        Some records are removed sooner, in a weekly cleanup: workflow and integration logs after
                        90 days, and finished scheduled calls after 30 days.
                    </p>
                    <p>
                        Deleting your BuildVoiceAI account does not delete agents or recordings held by a voice
                        provider, or data already sent to a service or AI assistant you connected. Remove those
                        there.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">9. Your Rights</h2>
                    <p>You have the right to:</p>
                    <ul className="list-disc pl-4 sm:pl-5 space-y-2">
                        <li><strong>Access</strong> the personal data we hold about you.</li>
                        <li><strong>Correct</strong> inaccurate or incomplete information.</li>
                        <li><strong>Delete</strong> your account and associated data.</li>
                        <li><strong>Export</strong> your data in a portable format.</li>
                    </ul>
                    <p>
                        To exercise any of these rights, contact us at the email address below.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">10. Cookies</h2>
                    <p>
                        We use essential cookies for authentication and session management. We do not
                        use third-party advertising or tracking cookies.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">11. Changes to This Policy</h2>
                    <p>
                        We may update this Privacy Policy from time to time. When we make changes, we
                        will update the &ldquo;Last updated&rdquo; date at the top of this page. Continued
                        use of the service after changes constitutes acceptance of the updated policy.
                    </p>
                </section>

                <section>
                    <h2 className="text-lg font-semibold text-foreground">12. Contact Us</h2>
                    <p>
                        If you have questions about this Privacy Policy or our data practices, contact
                        us at{' '}
                        <a href="mailto:hello@buildvoiceai.com" className="text-foreground underline">
                            hello@buildvoiceai.com
                        </a>
                        .
                    </p>
                </section>
            </div>

            <div className="mt-12">
                <Link href="/landing" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                    &larr; Back to home
                </Link>
            </div>
        </main>
    );
}
