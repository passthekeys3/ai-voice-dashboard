'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CalendarCheck, Loader2 } from 'lucide-react';

type CalendarKind = 'google' | 'ghl' | 'calendly';

const CALENDAR_NAMES: Record<CalendarKind, string> = {
    google: 'Google Calendar',
    ghl: 'GoHighLevel',
    calendly: 'Calendly',
};

interface Settings {
    enabled: boolean;
    calendar: CalendarKind;
    calendar_id?: string;
    event_type_uri?: string;
    ghl_calendar_id?: string;
    duration_minutes: number;
    timezone: string;
    start_hour: number;
    end_hour: number;
    weekdays: number[];
    days_ahead: number;
}

interface LoadedData {
    supported: boolean;
    settings: Settings | null;
    connected: Record<CalendarKind, boolean>;
    options: {
        calendars: { id: string; name: string; primary?: boolean; time_zone?: string }[];
        event_types: { uri: string; name: string; duration: number }[];
        ghl_calendars: { id: string; name: string; duration: number }[];
    };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 25 }, (_, h) => h);

function hourLabel(h: number): string {
    if (h === 0 || h === 24) return '12 AM';
    if (h === 12) return '12 PM';
    return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

function browserTimeZone(): string {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'; } catch { return 'America/New_York'; }
}

export function LiveBookingSettings({ agentId }: { agentId: string }) {
    const [data, setData] = useState<LoadedData | null>(null);
    const [form, setForm] = useState<Settings | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/agents/${agentId}/live-booking`);
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to load live booking');
            const d = json.data as LoadedData;
            setData(d);
            const calendar: CalendarKind = d.settings?.calendar
                ?? (Object.keys(CALENDAR_NAMES) as CalendarKind[]).find(k => d.connected[k]) ?? 'google';
            const primary = d.options.calendars.find(c => c.primary) ?? d.options.calendars[0];
            setForm(d.settings ?? {
                enabled: false,
                calendar,
                calendar_id: primary?.id,
                event_type_uri: d.options.event_types[0]?.uri,
                ghl_calendar_id: d.options.ghl_calendars[0]?.id,
                duration_minutes: 30,
                timezone: primary?.time_zone || browserTimeZone(),
                start_hour: 9,
                end_hour: 17,
                weekdays: [1, 2, 3, 4, 5],
                days_ahead: 14,
            });
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to load live booking');
        } finally {
            setLoading(false);
        }
    }, [agentId]);

    useEffect(() => { load(); }, [load]);

    const save = async (next: Settings) => {
        setSaving(true);
        setError(null);
        setSaved(null);
        try {
            const res = await fetch(`/api/agents/${agentId}/live-booking`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(next),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to save');
            setForm(json.data.settings);
            setSaved(next.enabled ? 'Live booking is on for this agent.' : 'Saved. Live booking is off.');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to save');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <Card><CardContent className="py-6 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading live booking…
            </CardContent></Card>
        );
    }
    if (!data || !form) {
        return <Card><CardContent className="py-6 text-sm text-red-600 dark:text-red-400">{error || 'Failed to load live booking'}</CardContent></Card>;
    }

    const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm({ ...form, [k]: v });
    const connected = data.connected[form.calendar];
    const calendarName = CALENDAR_NAMES[form.calendar];

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2"><CalendarCheck className="h-5 w-5" /> Live booking</CardTitle>
                <CardDescription>
                    Let this agent check open times and book appointments while it&apos;s on the call.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
                {!data.supported ? (
                    <p className="text-sm text-muted-foreground">Live booking works with Retell and Vapi agents.</p>
                ) : (
                    <>
                        <div className="flex items-center justify-between">
                            <Label htmlFor="live-booking-enabled">Book during calls</Label>
                            <Switch
                                id="live-booking-enabled"
                                checked={form.enabled}
                                onCheckedChange={(v: boolean) => set('enabled', v)}
                            />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Calendar</Label>
                                <Select value={form.calendar} onValueChange={(v: string) => set('calendar', v as CalendarKind)}>
                                    <SelectTrigger aria-label="Calendar"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        {Object.entries(CALENDAR_NAMES).map(([value, name]) => (
                                            <SelectItem key={value} value={value}>{name}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            {connected && form.calendar === 'google' && (
                                <div className="space-y-2">
                                    <Label>Which calendar</Label>
                                    <Select value={form.calendar_id ?? ''} onValueChange={(v: string) => set('calendar_id', v)}>
                                        <SelectTrigger aria-label="Google calendar"><SelectValue placeholder="Pick a calendar" /></SelectTrigger>
                                        <SelectContent>
                                            {data.options.calendars.map(c => (
                                                <SelectItem key={c.id} value={c.id}>{c.name}{c.primary ? ' (main)' : ''}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}

                            {connected && form.calendar === 'ghl' && (
                                <div className="space-y-2">
                                    <Label>Which calendar</Label>
                                    <Select value={form.ghl_calendar_id ?? ''} onValueChange={(v: string) => set('ghl_calendar_id', v)}>
                                        <SelectTrigger aria-label="GoHighLevel calendar"><SelectValue placeholder="Pick a calendar" /></SelectTrigger>
                                        <SelectContent>
                                            {data.options.ghl_calendars.map(c => (
                                                <SelectItem key={c.id} value={c.id}>{c.name} ({c.duration} min)</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    {data.options.ghl_calendars.length === 0 && (
                                        <p className="text-xs text-muted-foreground">
                                            No active calendars found. Create one in GoHighLevel, then reload this page.
                                        </p>
                                    )}
                                </div>
                            )}

                            {connected && form.calendar === 'calendly' && (
                                <div className="space-y-2">
                                    <Label>Event type</Label>
                                    <Select value={form.event_type_uri ?? ''} onValueChange={(v: string) => set('event_type_uri', v)}>
                                        <SelectTrigger aria-label="Calendly event type"><SelectValue placeholder="Pick an event type" /></SelectTrigger>
                                        <SelectContent>
                                            {data.options.event_types.map(t => (
                                                <SelectItem key={t.uri} value={t.uri}>{t.name} ({t.duration} min)</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                        </div>

                        {!connected && (
                            <p className="text-sm text-muted-foreground">
                                Connect {calendarName} on the <Link href="/integrations" className="underline">Integrations</Link> page first.
                            </p>
                        )}

                        {connected && (
                            <>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-2">
                                        <Label htmlFor="live-booking-tz">Time zone</Label>
                                        <Input id="live-booking-tz" value={form.timezone} onChange={(e) => set('timezone', e.target.value)} placeholder="America/New_York" />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="live-booking-days">Book up to (days ahead)</Label>
                                        <Input id="live-booking-days" type="number" min={1} max={60} value={form.days_ahead}
                                            onChange={(e) => set('days_ahead', Number(e.target.value))} />
                                    </div>
                                </div>

                                {form.calendar === 'google' && (
                                    <>
                                        <div className="grid gap-4 sm:grid-cols-3">
                                            <div className="space-y-2">
                                                <Label htmlFor="live-booking-length">Appointment length (min)</Label>
                                                <Input id="live-booking-length" type="number" min={5} max={240} value={form.duration_minutes}
                                                    onChange={(e) => set('duration_minutes', Number(e.target.value))} />
                                            </div>
                                            <div className="space-y-2">
                                                <Label>From</Label>
                                                <Select value={String(form.start_hour)} onValueChange={(v: string) => set('start_hour', Number(v))}>
                                                    <SelectTrigger aria-label="Start hour"><SelectValue /></SelectTrigger>
                                                    <SelectContent>{HOURS.slice(0, 24).map(h => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
                                                </Select>
                                            </div>
                                            <div className="space-y-2">
                                                <Label>Until</Label>
                                                <Select value={String(form.end_hour)} onValueChange={(v: string) => set('end_hour', Number(v))}>
                                                    <SelectTrigger aria-label="End hour"><SelectValue /></SelectTrigger>
                                                    <SelectContent>{HOURS.slice(1).map(h => <SelectItem key={h} value={String(h)}>{hourLabel(h)}</SelectItem>)}</SelectContent>
                                                </Select>
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            <Label>Bookable days</Label>
                                            <div className="flex flex-wrap gap-2">
                                                {DAYS.map((d, i) => {
                                                    const on = form.weekdays.includes(i);
                                                    return (
                                                        <Button key={d} type="button" size="sm" variant={on ? 'default' : 'outline'}
                                                            aria-pressed={on}
                                                            onClick={() => set('weekdays', on ? form.weekdays.filter(x => x !== i) : [...form.weekdays, i].sort())}>
                                                            {d}
                                                        </Button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </>
                                )}

                                {form.calendar === 'ghl' && (
                                    <p className="text-sm text-muted-foreground">
                                        GoHighLevel decides the open times and length from the calendar. Each booking is added to the caller&apos;s contact, or a new one if they aren&apos;t in GoHighLevel yet.
                                    </p>
                                )}

                                {form.calendar === 'calendly' && (
                                    <p className="text-sm text-muted-foreground">
                                        Calendly decides the open times and length from the event type. The agent asks callers for their email, which Calendly needs to book.
                                    </p>
                                )}
                            </>
                        )}

                        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
                        {saved && <p className="text-sm text-green-700 dark:text-green-400">{saved}</p>}

                        <Button onClick={() => save(form)} disabled={saving || (form.enabled && !connected)}>
                            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                            Save live booking
                        </Button>
                    </>
                )}
            </CardContent>
        </Card>
    );
}
