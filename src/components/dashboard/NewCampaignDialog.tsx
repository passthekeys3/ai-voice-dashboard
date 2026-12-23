'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Loader2, Upload } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
    lastCallTime,
    parseContactsCsv,
    planCallTimes,
    DEFAULT_CALLS_PER_BATCH,
    MAX_CALLS_PER_BATCH,
    MAX_CAMPAIGN_CONTACTS,
} from '@/lib/campaigns/contacts';
import { describeCallingWindow } from '@/lib/timezone/calling-window';
import { detectTimezone } from '@/lib/timezone/detector';
import type { CallingWindowConfig } from '@/types/database';

interface NewCampaignDialogProps {
    agents: { id: string; name: string; provider?: string | null }[];
    phoneNumbers: { id: string; phone_number: string; nickname?: string | null }[];
    callingWindow?: CallingWindowConfig;
}

const AUTO_NUMBER = 'auto';

export function NewCampaignDialog({ agents, phoneNumbers, callingWindow }: NewCampaignDialogProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [name, setName] = useState('');
    const [agentId, setAgentId] = useState('');
    const [fromNumberId, setFromNumberId] = useState(AUTO_NUMBER);
    const [csvText, setCsvText] = useState('');
    const [startAt, setStartAt] = useState('');
    const [perBatch, setPerBatch] = useState(String(DEFAULT_CALLS_PER_BATCH));
    const [consent, setConsent] = useState(false);

    const outboundAgents = agents.filter((a) => a.provider !== 'elevenlabs');
    const parsed = useMemo(() => (csvText.trim() ? parseContactsCsv(csvText) : null), [csvText]);

    const perBatchNum = Number(perBatch);
    const finishEstimate = useMemo(() => {
        if (!parsed || parsed.contacts.length === 0 || !Number.isInteger(perBatchNum) || perBatchNum < 1) return null;
        const start = startAt ? new Date(startAt) : new Date();
        if (Number.isNaN(start.getTime())) return null;
        const timeZones = parsed.contacts.map((c) => detectTimezone(c.phone));
        return lastCallTime(planCallTimes(timeZones, start, perBatchNum, callingWindow));
    }, [parsed, perBatchNum, startAt, callingWindow]);

    const reset = () => {
        setName('');
        setAgentId('');
        setFromNumberId(AUTO_NUMBER);
        setCsvText('');
        setStartAt('');
        setPerBatch(String(DEFAULT_CALLS_PER_BATCH));
        setConsent(false);
        setError(null);
    };

    const handleFile = async (file: File | undefined) => {
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) {
            setError('The file is larger than 2 MB');
            return;
        }
        setCsvText(await file.text());
    };

    const handleSubmit = async () => {
        setError(null);
        if (!name.trim()) return setError('Give the campaign a name');
        if (!agentId) return setError('Pick an agent');
        if (!parsed || parsed.headerError) return setError(parsed?.headerError ?? 'Add a contact list');
        if (parsed.contacts.length === 0) return setError('None of the rows has a valid phone number');
        if (parsed.truncated > 0) return setError(`Up to ${MAX_CAMPAIGN_CONTACTS} contacts per campaign`);
        if (!Number.isInteger(perBatchNum) || perBatchNum < 1 || perBatchNum > MAX_CALLS_PER_BATCH) {
            return setError(`Calls per batch must be between 1 and ${MAX_CALLS_PER_BATCH}`);
        }
        if (!consent) return setError('Confirm that these contacts agreed to be called');

        setSaving(true);
        try {
            const res = await fetch('/api/campaigns', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: name.trim(),
                    agent_id: agentId,
                    from_number_id: fromNumberId === AUTO_NUMBER ? null : fromNumberId,
                    starts_at: startAt ? new Date(startAt).toISOString() : null,
                    calls_per_batch: perBatchNum,
                    consent_confirmed: true,
                    contacts: parsed.contacts,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                setError(typeof json.error === 'string' ? json.error : 'Failed to create campaign');
                return;
            }
            const skippedDnc = Number(json.summary?.skipped_do_not_call ?? 0);
            toast.success(
                `Campaign created: ${json.summary?.scheduled ?? parsed.contacts.length} calls scheduled`,
                skippedDnc > 0
                    ? { description: `${skippedDnc} ${skippedDnc === 1 ? 'number was' : 'numbers were'} skipped because ${skippedDnc === 1 ? 'it is' : 'they are'} on your do-not-call list.` }
                    : undefined,
            );
            setOpen(false);
            reset();
            router.push(`/campaigns/${json.data.id}`);
            router.refresh();
        } catch {
            setError('Failed to create campaign');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(o: boolean) => { setOpen(o); if (!o) reset(); }}>
            <DialogTrigger asChild>
                <Button>
                    <Plus className="mr-2 h-4 w-4" />
                    New Campaign
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>New outbound campaign</DialogTitle>
                    <DialogDescription>
                        Upload a contact list and your agent calls each person, a batch every 5 minutes.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="campaign-name">Name</Label>
                        <Input id="campaign-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="March reactivation" />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label>Agent</Label>
                            <Select value={agentId} onValueChange={setAgentId}>
                                <SelectTrigger aria-label="Agent"><SelectValue placeholder="Select an agent" /></SelectTrigger>
                                <SelectContent>
                                    {outboundAgents.map((a) => (
                                        <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label>Call from</Label>
                            <Select value={fromNumberId} onValueChange={setFromNumberId}>
                                <SelectTrigger aria-label="Call from"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={AUTO_NUMBER}>Agent&apos;s outbound number</SelectItem>
                                    {phoneNumbers.map((n) => (
                                        <SelectItem key={n.id} value={n.id}>
                                            {n.nickname ? `${n.nickname} (${n.phone_number})` : n.phone_number}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="campaign-csv">Contacts (CSV)</Label>
                        <div className="flex items-center gap-2">
                            <Button type="button" variant="outline" size="sm" asChild>
                                <label className="cursor-pointer">
                                    <Upload className="mr-2 h-4 w-4" />
                                    Upload CSV
                                    <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => handleFile(e.target.files?.[0])} />
                                </label>
                            </Button>
                            <span className="text-xs text-muted-foreground">or paste below</span>
                        </div>
                        <Textarea
                            id="campaign-csv"
                            rows={5}
                            value={csvText}
                            onChange={(e) => setCsvText(e.target.value)}
                            placeholder={'phone,first_name,appointment_date\n+14155550100,Ana,March 3'}
                            className="font-mono text-xs"
                        />
                        <p className="text-xs text-muted-foreground">
                            Needs a <code>phone</code> column. Other columns, like <code>first_name</code>, are passed to the
                            agent as variables it can use in its prompt, e.g. {'{{first_name}}'}.
                        </p>
                        {parsed && (
                            <div className="rounded-md border p-2 text-xs space-y-1" data-testid="campaign-csv-summary">
                                {parsed.headerError ? (
                                    <p className="text-destructive">{parsed.headerError}</p>
                                ) : (
                                    <>
                                        <p><strong>{parsed.contacts.length}</strong> contacts ready to call.</p>
                                        {parsed.duplicates > 0 && <p>{parsed.duplicates} duplicate numbers skipped.</p>}
                                        {parsed.issues.length > 0 && (
                                            <p className="text-amber-700 dark:text-amber-400">
                                                {parsed.issues.length} rows skipped: {parsed.issues.slice(0, 3).map((i) => `row ${i.row} (${i.reason})`).join(', ')}
                                                {parsed.issues.length > 3 ? '…' : ''}
                                            </p>
                                        )}
                                        {parsed.truncated > 0 && (
                                            <p className="text-destructive">{parsed.truncated} contacts over the {MAX_CAMPAIGN_CONTACTS} limit.</p>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="campaign-start">Start (optional)</Label>
                            <Input id="campaign-start" type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="campaign-batch">Calls every 5 minutes</Label>
                            <Input id="campaign-batch" type="number" min={1} max={MAX_CALLS_PER_BATCH} value={perBatch} onChange={(e) => setPerBatch(e.target.value)} />
                        </div>
                    </div>
                    {finishEstimate && (
                        <p className="text-xs text-muted-foreground">
                            The last call is planned for about {finishEstimate.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.
                        </p>
                    )}
                    {callingWindow?.enabled ? (
                        <p className="text-xs text-muted-foreground">
                            Calls go out {describeCallingWindow(callingWindow)}, in each contact&apos;s time zone.{' '}
                            <Link href="/calling-hours" className="underline underline-offset-4 hover:text-foreground">Change calling hours</Link>
                        </p>
                    ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                            Calling hours are off, so people can be called at any time, day or night.{' '}
                            <Link href="/calling-hours" className="underline underline-offset-4 hover:text-foreground">Set calling hours</Link>
                        </p>
                    )}

                    <div className="flex items-start gap-2">
                        <Checkbox id="campaign-consent" checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
                        <Label htmlFor="campaign-consent" className="text-sm font-normal leading-snug">
                            Every contact on this list agreed to be called by this business, and none is on a do-not-call list.
                        </Label>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Numbers on your own{' '}
                        <Link href="/do-not-call" className="underline underline-offset-4 hover:text-foreground">do-not-call list</Link>{' '}
                        are skipped automatically. That list does not include national or state registries, so checking
                        those is still up to you.
                    </p>

                    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
                    <Button onClick={handleSubmit} disabled={saving}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Start campaign
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
