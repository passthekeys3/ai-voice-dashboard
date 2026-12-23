import { ExternalLink } from 'lucide-react';
import { KEY_HELP } from '@/lib/providers/key-help';
import type { VoiceProvider } from '@/types';

/** Numbered steps for getting a key, starting from no account at all. */
export function ProviderKeySteps({ provider }: { provider: VoiceProvider }) {
    const help = KEY_HELP[provider];
    const link = 'inline-flex items-center gap-1 text-primary hover:underline';
    return (
        <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
            <li>
                <a href={help.signupUrl} target="_blank" rel="noopener noreferrer" className={link}>
                    Create a {help.label} account <ExternalLink className="h-3 w-3" />
                </a>
                {help.keysUrl !== help.signupUrl && (
                    <>
                        , or{' '}
                        <a href={help.keysUrl} target="_blank" rel="noopener noreferrer" className={link}>
                            open yours <ExternalLink className="h-3 w-3" />
                        </a>
                    </>
                )}
                {help.keysUrl === help.signupUrl && ' or sign in'}
                . {help.free}
            </li>
            {help.steps.map((step) => <li key={step}>{step}</li>)}
            <li>Paste it below.</li>
        </ol>
    );
}
