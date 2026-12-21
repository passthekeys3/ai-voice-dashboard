'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Eye, Loader2, Mail, Plus, Send } from 'lucide-react';
import { toast } from '@/lib/toast';

interface LastSend {
    period_start: string;
    status: 'sending' | 'sent' | 'skipped_no_calls';
    sent_count: number;
    created_at: string;
}

interface ClientReportSettingsProps {
    clientId: string;
    initialEnabled: boolean;
    initialRecipients: string[];
    /** Why the agency can't use monthly reports (plan/billing), or null when it can. */
    accessMessage?: string | null;
}

function monthLabel(periodStart: string): string {
    return new Date(`${periodStart}T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function lastSendText(last: LastSend): string | null {
    const month = monthLabel(last.period_start);
    if (last.status === 'sent') return `Last sent: ${month} to ${last.sent_count} ${last.sent_count === 1 ? 'person' : 'people'}`;
    if (last.status === 'skipped_no_calls') return `Skipped ${month} (no calls)`;
    return null;
}

export function ClientReportSettings({
    clientId,
    initialEnabled,
    initialRecipients,
    accessMessage = null,
}: ClientReportSettingsProps) {
    const disabled = Boolean(accessMessage);
    const endpoint = `/api/clients/${clientId}/report`;

    const [enabled, setEnabled] = useState(initialEnabled);
    const [text, setText] = useState(initialRecipients.join('\n'));
    const [saved, setSaved] = useState({ enabled: initialEnabled, text: initialRecipients.join('\n') });
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [lastSend, setLastSend] = useState<LastSend | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);

    useEffect(() => {
        let cancelled = false;
        fetch(endpoint)
            .then((r) => (r.ok ? r.json() : null))
            .then((body) => {
                if (cancelled || !body?.data) return;
                setSuggestions(body.data.suggestions ?? []);
                setLastSend(body.data.lastSend ?? null);
            })
            .catch(() => { /* suggestions are optional */ });
        return () => { cancelled = true; };
    }, [endpoint]);

    const dirty = enabled !== saved.enabled || text !== saved.text;
    const listed = text.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const visibleSuggestions = suggestions.filter((s) => !listed.includes(s));

    const addSuggestion = (email: string) => {
        setText((t) => (t.trim() ? `${t.replace(/\s+$/, '')}\n${email}` : email));
        setError(null);
    };

    const handleSave = async () => {
        setSaving(true);
        setError(null);
        try {
            const res = await fetch(endpoint, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled, recipients: text }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                const message = body.error?.message || 'Failed to save';
                setError(message);
                toast.error(message);
                return;
            }
            const next = (body.data.recipients as string[]).join('\n');
            setText(next);
            setEnabled(body.data.enabled);
            setSaved({ enabled: body.data.enabled, text: next });
            toast.success('Report settings saved');
        } catch {
            setError('Failed to save');
            toast.error('Failed to save');
        } finally {
            setSaving(false);
        }
    };

    const handleTest = async () => {
        setTesting(true);
        try {
            const res = await fetch(`${endpoint}/test`, { method: 'POST' });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error?.message || 'Failed to send the test');
            toast.success(`Test report sent to ${body.data.sentTo}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to send the test');
        } finally {
            setTesting(false);
        }
    };

    const last = lastSend ? lastSendText(lastSend) : null;

    return (
        <Card className={disabled ? 'opacity-70' : undefined}>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Mail className="h-5 w-5" />
                    Monthly report email
                </CardTitle>
                <CardDescription>
                    Email this client a branded summary of last month&apos;s calls.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {accessMessage && (
                    <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                        {accessMessage}
                    </p>
                )}

                <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="report-enabled" className="font-medium">Send monthly report</Label>
                    <Switch
                        id="report-enabled"
                        checked={enabled}
                        onCheckedChange={(v: boolean) => { setEnabled(v); setError(null); }}
                        disabled={disabled || saving}
                    />
                </div>

                <div className="space-y-2">
                    <Label htmlFor="report-recipients">Recipients (one per line, up to 10)</Label>
                    <Textarea
                        id="report-recipients"
                        value={text}
                        onChange={(e) => { setText(e.target.value); setError(null); }}
                        rows={4}
                        placeholder={'name@example.com'}
                        disabled={disabled || saving}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? 'report-error' : undefined}
                    />
                    {error && <p id="report-error" role="alert" className="text-sm text-destructive">{error}</p>}
                    {!disabled && visibleSuggestions.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {visibleSuggestions.map((s) => (
                                <Button
                                    key={s}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-auto max-w-full py-1"
                                    onClick={() => addSuggestion(s)}
                                >
                                    <Plus className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{s}</span>
                                </Button>
                            ))}
                        </div>
                    )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    <Button onClick={handleSave} disabled={disabled || saving || !dirty}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Save
                    </Button>
                    <Button variant="outline" asChild>
                        <a href={`${endpoint}/preview`} target="_blank" rel="noopener noreferrer">
                            <Eye className="mr-2 h-4 w-4" />
                            Preview
                        </a>
                    </Button>
                    <Button variant="outline" onClick={handleTest} disabled={disabled || testing}>
                        {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                        Send me a test
                    </Button>
                </div>

                <div className="space-y-1 text-sm text-muted-foreground">
                    <p>Goes out on the 1st of each month with last month&apos;s numbers. Months with no calls are skipped.</p>
                    {last && <p>{last}</p>}
                </div>
            </CardContent>
        </Card>
    );
}
