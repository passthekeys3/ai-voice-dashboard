'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, PhoneForwarded, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { errorText } from '@/lib/error-text';
import { LABEL_MAX, MAX_TRANSFERS, WHEN_MAX, type TransferDestination } from '@/lib/transfers';

const EMPTY: TransferDestination = { label: '', number: '', when: '' };

export function TransferSettings({ agentId, saved }: { agentId: string; saved: TransferDestination[] }) {
    const router = useRouter();
    const [rows, setRows] = useState(saved);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const change = (next: TransferDestination[]) => {
        setRows(next);
        setNotice(null);
    };
    const set = (index: number, key: keyof TransferDestination, value: string) =>
        change(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const res = await fetch(`/api/agents/${agentId}/transfers`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transfers: rows }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(errorText(json, 'Failed to save'));
            setRows(json.data.transfers);
            setNotice(json.data.transfers.length > 0
                ? 'Saved. Call the agent from a phone to try it.'
                : 'Saved. This agent does not transfer calls.');
            router.refresh();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to save');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2"><PhoneForwarded className="h-5 w-5" /> Call transfers</CardTitle>
                <CardDescription>
                    Let this agent pass a call to a person. Transfers work on phone calls, not on test calls in the browser.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <form onSubmit={save} className="space-y-5">
                    {rows.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            This agent has nobody to transfer to yet.
                        </p>
                    )}
                    {rows.map((row, i) => (
                        <fieldset key={i} className="space-y-4 rounded-lg border p-4">
                            <legend className="sr-only">Transfer {i + 1}</legend>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor={`transfer-label-${i}`}>Who answers</Label>
                                    <Input id={`transfer-label-${i}`} value={row.label} required maxLength={LABEL_MAX}
                                        onChange={(e) => set(i, 'label', e.target.value)} placeholder="On-call plumber" />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor={`transfer-number-${i}`}>Phone number</Label>
                                    <Input id={`transfer-number-${i}`} type="tel" value={row.number} required
                                        onChange={(e) => set(i, 'number', e.target.value)} placeholder="+1 415 555 0142" />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor={`transfer-when-${i}`}>When to transfer</Label>
                                <Textarea id={`transfer-when-${i}`} value={row.when} required maxLength={WHEN_MAX} rows={2}
                                    onChange={(e) => set(i, 'when', e.target.value)}
                                    placeholder="The caller has flooding, a burst pipe or no water." />
                            </div>
                            <Button type="button" variant="ghost" size="sm" onClick={() => change(rows.filter((_, x) => x !== i))}>
                                <Trash2 className="h-4 w-4 mr-2" />
                                Remove{row.label && ` ${row.label}`}
                            </Button>
                        </fieldset>
                    ))}

                    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
                    {notice && <p role="status" className="text-sm text-green-700 dark:text-green-400">{notice}</p>}

                    <div className="flex flex-wrap gap-2">
                        {(rows.length > 0 || saved.length > 0) && (
                            <Button type="submit" disabled={saving}>
                                {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                                Save transfers
                            </Button>
                        )}
                        {rows.length < MAX_TRANSFERS && (
                            <Button type="button" variant="outline" onClick={() => change([...rows, EMPTY])}>
                                <Plus className="h-4 w-4 mr-2" />
                                Add a person or team
                            </Button>
                        )}
                    </div>
                </form>
            </CardContent>
        </Card>
    );
}
