'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LocalTime } from '@/components/ui/local-time';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/lib/toast';
import { errorText } from '@/lib/error-text';

export interface Workspace {
    id: string;
    label: string;
    last4: string;
    status: 'available' | 'assigned' | 'retired';
    agency_id: string | null;
    assigned_at: string | null;
}

interface Agency {
    id: string;
    name: string;
    plan_type: string | null;
    subscription_status: string | null;
}

const STATUS_BADGE = {
    available: { variant: 'secondary', label: 'Ready' },
    assigned: { variant: 'default', label: 'In use' },
    retired: { variant: 'outline', label: 'Retired' },
} as const;

export function RetellWorkspaces({ workspaces, agencies }: { workspaces: Workspace[]; agencies: Agency[] }) {
    const router = useRouter();
    const [label, setLabel] = useState('');
    const [apiKey, setApiKey] = useState('');
    const [agencyId, setAgencyId] = useState('');
    const [busy, setBusy] = useState(false);
    const [retiring, setRetiring] = useState<Workspace | null>(null);

    const agencyById = new Map(agencies.map((a) => [a.id, a]));
    const inUse = new Set(workspaces.filter((w) => w.status === 'assigned').map((w) => w.agency_id));
    const ready = workspaces.filter((w) => w.status === 'available').length;
    const eligible = agencies.filter((a) => a.subscription_status === 'active' && !inUse.has(a.id));

    /** Returns the response body, or null after showing the error. */
    async function send(url: string, method: string, body: unknown): Promise<Record<string, unknown> | null> {
        setBusy(true);
        try {
            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(errorText(data, 'Something went wrong'));
                return null;
            }
            router.refresh();
            return data;
        } catch {
            toast.error('Could not reach the server');
            return null;
        } finally {
            setBusy(false);
        }
    }

    async function add(e: React.FormEvent) {
        e.preventDefault();
        const data = await send('/api/admin/workspaces', 'POST', { label, api_key: apiKey });
        if (!data) return;
        setLabel('');
        setApiKey('');
        toast.success(data.assigned ? 'Workspace added and given to a waiting customer' : 'Workspace added');
    }

    async function assign() {
        const data = await send('/api/admin/workspaces/assign', 'POST', { agency_id: agencyId });
        if (!data) return;
        setAgencyId('');
        toast.success('Workspace assigned. Add credits and a phone number to it in Retell now.');
    }

    async function retire() {
        if (!retiring) return;
        const id = retiring.id;
        setRetiring(null);
        if (await send(`/api/admin/workspaces/${id}`, 'PATCH', { status: 'retired' })) toast.success('Workspace retired');
    }

    return (
        <>
            <Card>
                <CardHeader>
                    <CardTitle>Add a workspace</CardTitle>
                    <CardDescription>
                        New managed customers get the next ready workspace automatically and pay $0.15/min. We email you each time.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
                        <li>In Retell, create a new, empty workspace and put a card on it.</li>
                        <li>Copy the API key with the webhook badge. With any other key, calls will not be recorded or billed.</li>
                        <li>Paste it here. Wait to add credits until a customer is assigned.</li>
                    </ol>
                    <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div className="space-y-2">
                            <Label htmlFor="workspaceLabel">Name in Retell</Label>
                            <Input id="workspaceLabel" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} placeholder="Pool 1" required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="workspaceKey">API key</Label>
                            <Input id="workspaceKey" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} required />
                        </div>
                        <Button type="submit" disabled={busy}>Add</Button>
                    </form>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                        <CardTitle>Workspaces</CardTitle>
                        <Badge variant={ready <= 2 ? 'destructive' : 'secondary'}>{ready} ready</Badge>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <Select value={agencyId} onValueChange={setAgencyId}>
                            <SelectTrigger className="w-64" aria-label="Customer">
                                <SelectValue placeholder={eligible.length ? 'Choose a paying customer' : 'No paying customers without one'} />
                            </SelectTrigger>
                            <SelectContent>
                                {eligible.map((a) => (
                                    <SelectItem key={a.id} value={a.id}>
                                        {a.name} ({a.plan_type === 'managed' ? 'managed' : 'self-service'})
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Button variant="outline" onClick={assign} disabled={busy || !agencyId}>Give them a workspace</Button>
                    </div>

                    {workspaces.length === 0 ? (
                        <p className="py-8 text-center text-muted-foreground">No workspaces yet.</p>
                    ) : (
                        <div className="rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Name</TableHead>
                                        <TableHead>Key</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead>Customer</TableHead>
                                        <TableHead>Assigned</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {workspaces.map((w) => {
                                        const agency = w.agency_id ? agencyById.get(w.agency_id) : undefined;
                                        const badge = STATUS_BADGE[w.status];
                                        return (
                                            <TableRow key={w.id}>
                                                <TableCell className="font-medium">{w.label}</TableCell>
                                                <TableCell className="font-mono text-xs">…{w.last4}</TableCell>
                                                <TableCell><Badge variant={badge.variant}>{badge.label}</Badge></TableCell>
                                                <TableCell>
                                                    {agency?.name ?? (w.status === 'assigned' ? 'Account deleted' : '—')}
                                                    {w.status === 'assigned' && agency && agency.subscription_status !== 'active' && (
                                                        <span className="block text-xs text-destructive">Not paying ({agency.subscription_status ?? 'no plan'})</span>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-xs"><LocalTime iso={w.assigned_at} dateOnly /></TableCell>
                                                <TableCell className="text-right">
                                                    {w.status !== 'retired' && (
                                                        <Button size="sm" variant="outline" onClick={() => setRetiring(w)} disabled={busy}>Retire</Button>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </CardContent>
            </Card>

            <AlertDialog open={!!retiring} onOpenChange={(open: boolean) => { if (!open) setRetiring(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Retire {retiring?.label}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            {retiring?.status === 'assigned'
                                ? 'This customer’s agents stop working in BuildVoiceAI right away. '
                                : 'It will not be given to anyone. '}
                            This cannot be undone. Retell keeps charging for its phone numbers until you release them there.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={retire}>Retire</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
