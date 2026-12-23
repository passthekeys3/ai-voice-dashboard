'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/error-text';
import { Loader2 } from 'lucide-react';

export function ResendVerificationButton({ email }: { email: string }) {
    const [sending, setSending] = useState(false);
    const [status, setStatus] = useState<string | null>(null);

    const resend = async () => {
        setSending(true);
        setStatus(null);
        try {
            const response = await fetch('/api/auth/resend-verification', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            });
            const data = await response.json();
            setStatus(response.ok ? data.message : errorText(data, 'Could not send the email'));
        } catch {
            setStatus('Could not send the email');
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="space-y-2">
            <Button type="button" variant="outline" className="w-full" onClick={resend} disabled={sending}>
                {sending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Resend email
            </Button>
            {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
        </div>
    );
}
