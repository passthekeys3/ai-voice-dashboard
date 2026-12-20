'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, Upload, ShieldBan } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/lib/toast';
import { parseDncText, MAX_DNC_IMPORT } from '@/lib/dnc/parse';
import type { DoNotCallSource } from '@/types/database';

interface Row {
    id: string;
    phone: string;
    source: DoNotCallSource;
    reason: string | null;
    created_at: string;
}

const PAGE_SIZE = 50;

function describeSource(row: Row): { label: string; detail?: string } {
    switch (row.source) {
        case 'manual': return { label: 'Added by hand' };
        case 'import': return { label: 'Imported' };
        case 'call_request': return { label: 'Asked during a call', detail: row.reason ? `"${row.reason}"` : undefined };
        default: return { label: 'Added' };
    }
}

export function DoNotCallManager() {
    const [rows, setRows] = useState<Row[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [newPhone, setNewPhone] = useState('');
    const [newReason, setNewReason] = useState('');
    const [adding, setAdding] = useState(false);
    const [addError, setAddError] = useState<string | null>(null);

    const [importOpen, setImportOpen] = useState(false);
    const [importText, setImportText] = useState('');
    const [importing, setImporting] = useState(false);
    const [importError, setImportError] = useState<string | null>(null);

    const [removing, setRemoving] = useState<Row | null>(null);
    const [removeBusy, setRemoveBusy] = useState(false);

    // Debounce the search box
    useEffect(() => {
        const t = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
        return () => clearTimeout(t);
    }, [search]);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
            if (query) params.set('q', query);
            const res = await fetch(`/api/do-not-call?${params}`);
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                setLoadError(typeof json.error === 'string' ? json.error : 'Failed to load the list');
                return;
            }
            setRows(json.data ?? []);
            setTotal(json.total ?? 0);
        } catch {
            setLoadError('Failed to load the list');
        } finally {
            setLoading(false);
        }
    }, [page, query]);

    useEffect(() => { void load(); }, [load]);

    const parsed = useMemo(() => (importText.trim() ? parseDncText(importText) : null), [importText]);

    const handleAdd = async () => {
        setAddError(null);
        if (!newPhone.trim()) return setAddError('Enter a phone number');
        setAdding(true);
        try {
            const res = await fetch('/api/do-not-call', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ phone: newPhone.trim(), ...(newReason.trim() ? { reason: newReason.trim() } : {}) }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                setAddError(typeof json.error === 'string' ? json.error : 'Failed to add the number');
                return;
            }
            if (json.data?.added > 0) toast.success('Number added to your do-not-call list');
            else toast.info('That number is already on your list');
            setNewPhone('');
            setNewReason('');
            setPage(1);
            await load();
        } catch {
            setAddError('Failed to add the number');
        } finally {
            setAdding(false);
        }
    };

    const handleFile = async (file: File | undefined) => {
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) {
            setImportError('The file is larger than 2 MB');
            return;
        }
        setImportError(null);
        setImportText(await file.text());
    };

    const handleImport = async () => {
        setImportError(null);
        if (!parsed || parsed.headerError) return setImportError(parsed?.headerError ?? 'Add a list of numbers');
        if (parsed.phones.length === 0) return setImportError('None of the rows is a valid phone number');
        setImporting(true);
        try {
            const res = await fetch('/api/do-not-call', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ phones: parsed.phones }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                setImportError(typeof json.error === 'string' ? json.error : 'Failed to import the list');
                return;
            }
            const { added = 0, already_listed = 0 } = json.data ?? {};
            toast.success(`${added} added`, { description: already_listed ? `${already_listed} were already on your list.` : undefined });
            setImportOpen(false);
            setImportText('');
            setPage(1);
            await load();
        } catch {
            setImportError('Failed to import the list');
        } finally {
            setImporting(false);
        }
    };

    const handleRemove = async () => {
        if (!removing) return;
        setRemoveBusy(true);
        try {
            const res = await fetch(`/api/do-not-call/${removing.id}`, { method: 'DELETE' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(typeof json.error === 'string' ? json.error : 'Failed to remove the number');
                return;
            }
            toast.success('Number removed from your do-not-call list');
            setRemoving(null);
            await load();
        } catch {
            toast.error('Failed to remove the number');
        } finally {
            setRemoveBusy(false);
        }
    };

    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

    return (
        <div className="space-y-4 sm:space-y-6">
            <div>
                <h2 className="text-lg font-semibold">Do-not-call list</h2>
                <p className="text-sm text-muted-foreground max-w-2xl">
                    Numbers here are never dialed for any of your clients or agents, whether the call comes from a
                    campaign, a scheduled call, a CRM or API trigger, or a test call. When someone clearly asks not to be
                    called during a call, we add their number automatically. This is your own list: it does not check
                    any national or state registry.
                </p>
            </div>

            <Card>
                <CardContent className="py-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div className="space-y-2">
                            <Label htmlFor="dnc-phone">Phone number</Label>
                            <Input
                                id="dnc-phone"
                                type="tel"
                                inputMode="tel"
                                autoComplete="off"
                                placeholder="+1 415 555 0100"
                                value={newPhone}
                                onChange={(e) => setNewPhone(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') void handleAdd(); }}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="dnc-reason">Note (optional)</Label>
                            <Input
                                id="dnc-reason"
                                maxLength={200}
                                placeholder="Asked by email"
                                value={newReason}
                                onChange={(e) => setNewReason(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') void handleAdd(); }}
                            />
                        </div>
                        <Button onClick={handleAdd} disabled={adding} className="w-full sm:w-auto">
                            {adding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                            Add number
                        </Button>
                    </div>
                    {addError && <p className="text-sm text-destructive" role="alert">{addError}</p>}
                    <div>
                        <Button variant="outline" size="sm" onClick={() => { setImportError(null); setImportOpen(true); }}>
                            <Upload className="mr-2 h-4 w-4" />
                            Paste or upload a list
                        </Button>
                    </div>
                </CardContent>
            </Card>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 sm:w-72">
                    <Label htmlFor="dnc-search" className="sr-only">Search numbers</Label>
                    <Input
                        id="dnc-search"
                        type="search"
                        inputMode="numeric"
                        placeholder="Search by digits"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>
                <p className="text-sm text-muted-foreground" aria-live="polite">
                    {loadError ? null : loading ? 'Loading…' : `${total.toLocaleString('en-US')} ${total === 1 ? 'number' : 'numbers'}`}
                </p>
            </div>

            {loadError ? (
                <Card>
                    <CardContent className="py-8 text-center space-y-3">
                        <p className="text-sm text-destructive" role="alert">{loadError}</p>
                        <Button variant="outline" size="sm" onClick={() => void load()}>Try again</Button>
                    </CardContent>
                </Card>
            ) : loading && rows.length === 0 ? (
                <div className="space-y-2" aria-busy="true" aria-label="Loading the do-not-call list">
                    {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
                </div>
            ) : rows.length === 0 ? (
                <Card>
                    <CardContent className="py-10 text-center text-sm text-muted-foreground space-y-2">
                        <ShieldBan className="mx-auto h-6 w-6" aria-hidden="true" />
                        <p>{query ? 'No numbers match that search.' : 'No numbers yet. Add one above or import a list.'}</p>
                    </CardContent>
                </Card>
            ) : (
                <Card>
                    <CardContent className="p-0">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Number</TableHead>
                                    <TableHead>How it was added</TableHead>
                                    <TableHead className="hidden sm:table-cell whitespace-nowrap">Date</TableHead>
                                    <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {rows.map((row) => {
                                    const src = describeSource(row);
                                    return (
                                        <TableRow key={row.id}>
                                            <TableCell className="font-mono text-sm whitespace-nowrap">{row.phone}</TableCell>
                                            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                                <span>{src.label}</span>
                                                {src.detail && <span className="block text-xs text-muted-foreground">{src.detail}</span>}
                                                {row.source === 'manual' && row.reason && (
                                                    <span className="block text-xs text-muted-foreground">{row.reason}</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="hidden sm:table-cell text-sm text-muted-foreground whitespace-nowrap">
                                                {new Date(row.created_at).toLocaleDateString()}
                                            </TableCell>
                                            <TableCell>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={`Remove ${row.phone} from the do-not-call list`}
                                                    onClick={() => setRemoving(row)}
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            )}

            {pageCount > 1 && (
                <div className="flex items-center justify-between">
                    <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                    <span className="text-sm text-muted-foreground">Page {page} of {pageCount}</span>
                    <Button variant="outline" size="sm" disabled={page >= pageCount || loading} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
            )}

            <Dialog open={importOpen} onOpenChange={(o: boolean) => { setImportOpen(o); if (!o) { setImportText(''); setImportError(null); } }}>
                <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Add a list of numbers</DialogTitle>
                        <DialogDescription>
                            One number per line, or a CSV with a phone column. Up to {MAX_DNC_IMPORT.toLocaleString('en-US')} numbers.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        <Button type="button" variant="outline" size="sm" asChild>
                            <label className="cursor-pointer">
                                <Upload className="mr-2 h-4 w-4" />
                                Upload file
                                <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" aria-label="Upload a CSV or text file of numbers" onChange={(e) => handleFile(e.target.files?.[0])} />
                            </label>
                        </Button>
                        <div className="space-y-2">
                            <Label htmlFor="dnc-import-text">Numbers</Label>
                            <Textarea
                                id="dnc-import-text"
                                rows={6}
                                value={importText}
                                onChange={(e) => setImportText(e.target.value)}
                                placeholder={'+14155550100\n(415) 555-0101'}
                                className="font-mono text-xs"
                            />
                        </div>
                        {parsed && (
                            <div className="rounded-md border p-2 text-xs space-y-1" data-testid="dnc-import-summary">
                                {parsed.headerError ? (
                                    <p className="text-destructive">{parsed.headerError}</p>
                                ) : (
                                    <>
                                        <p><strong>{parsed.phones.length.toLocaleString('en-US')}</strong> valid numbers.</p>
                                        {parsed.duplicates > 0 && <p>{parsed.duplicates} repeated numbers will be skipped.</p>}
                                        {parsed.invalid.length > 0 && (
                                            <p className="text-amber-600 dark:text-amber-400">
                                                {parsed.invalid.length} invalid: {parsed.invalid.slice(0, 3).map((i) => `row ${i.row} ("${i.value}")`).join(', ')}
                                                {parsed.invalid.length > 3 ? '…' : ''}
                                            </p>
                                        )}
                                        {parsed.truncated > 0 && (
                                            <p className="text-destructive">{parsed.truncated} numbers are over the {MAX_DNC_IMPORT.toLocaleString('en-US')} limit and will be left out.</p>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                        {importError && <p className="text-sm text-destructive" role="alert">{importError}</p>}
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setImportOpen(false)} disabled={importing}>Cancel</Button>
                        <Button onClick={handleImport} disabled={importing || !parsed || !!parsed.headerError || parsed.phones.length === 0}>
                            {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Add {parsed && !parsed.headerError ? parsed.phones.length.toLocaleString('en-US') : ''} numbers
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={!!removing} onOpenChange={(o: boolean) => { if (!o && !removeBusy) setRemoving(null); }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Remove this number?</DialogTitle>
                        <DialogDescription>
                            {removing?.source === 'call_request' ? (
                                <>
                                    <span className="font-mono">{removing.phone}</span> asked not to be called during a call.
                                    If you remove it, your agents can call this person again. Only do this if they have
                                    since told you it is fine to call.
                                </>
                            ) : (
                                <>
                                    If you remove <span className="font-mono">{removing?.phone}</span>, your agents will be able to call this number again.
                                </>
                            )}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setRemoving(null)} disabled={removeBusy}>Keep on list</Button>
                        <Button variant="destructive" onClick={handleRemove} disabled={removeBusy}>
                            {removeBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Remove number
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
