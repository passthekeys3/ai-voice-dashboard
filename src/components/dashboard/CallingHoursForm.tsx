'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { describeCallingWindow, goesBeyondUsHours, hourLabel, parseCallingWindow } from '@/lib/timezone/calling-window';
import { toast } from '@/lib/toast';
import type { CallingWindowConfig } from '@/types/database';

/** Monday first, as calling weeks are usually thought of */
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const;
const HOURS = Array.from({ length: 25 }, (_, hour) => hour);

export function CallingHoursForm({ initial }: { initial: CallingWindowConfig }) {
    const router = useRouter();
    const [form, setForm] = useState(initial);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const set = (change: Partial<CallingWindowConfig>) => {
        setForm((current) => ({ ...current, ...change }));
        setError(null);
    };

    const save = async () => {
        const checked = parseCallingWindow(form);
        if ('error' in checked) return setError(checked.error);

        setSaving(true);
        setError(null);
        try {
            const res = await fetch('/api/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ calling_window: checked.window }),
            });
            if (!res.ok) {
                const json = await res.json().catch(() => ({}));
                setError(typeof json.error === 'string' ? json.error : 'Failed to save calling hours');
                return;
            }
            toast.success(
                'Calling hours saved',
                { description: checked.window.enabled ? `${describeCallingWindow(checked.window)}, in each contact's time zone.` : 'Calls can go out at any time.' },
            );
            router.refresh();
        } catch {
            setError('Failed to save calling hours');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="max-w-2xl space-y-4">
            <div>
                <h1 className="text-lg font-semibold">Calling hours</h1>
                <p className="text-sm text-muted-foreground">
                    When your agents may call people. This covers campaigns, scheduled calls and calls started through
                    the API, for every client.
                </p>
            </div>

            <Card>
                <CardContent className="space-y-6">
                    <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                            <Label htmlFor="calling-hours-on">Limit when agents can call</Label>
                            <p className="text-sm text-muted-foreground">Calls outside your hours wait until the next time they start.</p>
                        </div>
                        <Switch id="calling-hours-on" checked={form.enabled} onCheckedChange={(enabled: boolean) => set({ enabled })} />
                    </div>

                    {form.enabled && (
                        <>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label>From</Label>
                                    <Select value={String(form.start_hour)} onValueChange={(v: string) => set({ start_hour: Number(v) })}>
                                        <SelectTrigger aria-label="From" className="w-full"><SelectValue /></SelectTrigger>
                                        <SelectContent>{HOURS.slice(0, 24).map((h) => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label>Until</Label>
                                    <Select value={String(form.end_hour)} onValueChange={(v: string) => set({ end_hour: Number(v) })}>
                                        <SelectTrigger aria-label="Until" className="w-full"><SelectValue /></SelectTrigger>
                                        <SelectContent>{HOURS.slice(1).map((h) => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className="space-y-2" role="group" aria-label="Days">
                                <Label>Days</Label>
                                <div className="flex flex-wrap gap-2">
                                    {DAYS.map(([day, name]) => {
                                        const on = form.days_of_week.includes(day);
                                        return (
                                            <Button
                                                key={day}
                                                type="button"
                                                size="sm"
                                                variant={on ? 'default' : 'outline'}
                                                aria-pressed={on}
                                                onClick={() => set({ days_of_week: on ? form.days_of_week.filter((d) => d !== day) : [...form.days_of_week, day] })}
                                            >
                                                {name}
                                            </Button>
                                        );
                                    })}
                                </div>
                            </div>

                            <p className="text-sm text-muted-foreground">
                                Hours follow each contact&apos;s own clock, worked out from their area code or country code.
                                Someone who moved and kept their number is called on their old time zone. If a number
                                doesn&apos;t say where it is, US Eastern time is used.
                            </p>
                        </>
                    )}

                    {goesBeyondUsHours(form) && (
                        <p className="text-sm text-amber-700 dark:text-amber-400">
                            {form.enabled ? 'These hours are wider than usual.' : 'Your agents can call people at any time, day or night.'}{' '}
                            US rules generally limit sales calls to 8 AM to 9 PM where the person lives.
                        </p>
                    )}

                    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

                    <Button onClick={save} disabled={saving}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Save calling hours
                    </Button>
                </CardContent>
            </Card>
        </div>
    );
}
