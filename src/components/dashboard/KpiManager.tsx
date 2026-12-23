'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/use-confirm';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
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
import { Gauge, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
    FIELD_LABELS,
    KPI_DIRECTIONS,
    KPI_FIELDS,
    KPI_METRICS,
    KPI_OUTCOMES,
    KPI_SENTIMENTS,
    KPI_STATUSES,
    MAX_KPIS_PER_AGENCY,
    METRIC_LABELS,
    OUTCOME_LABELS,
    type CustomKpi,
    type KpiField,
    type KpiFilters,
    type KpiMetric,
} from '@/lib/kpis/definition';
import { describeKpi } from '@/lib/kpis/describe';
import { errorText } from '@/lib/error-text';

interface KpiManagerProps {
    kpis: CustomKpi[];
    clients: { id: string; name: string }[];
    agents: { id: string; name: string }[];
}

interface FormState {
    name: string;
    description: string;
    clientId: string; // 'all' or a client uuid
    metric: KpiMetric;
    field: KpiField;
    statuses: string[];
    direction: string; // 'any' | 'inbound' | 'outbound'
    sentiments: string[];
    outcomes: string[];
    agentIds: string[];
    minDuration: string;
    maxDuration: string;
    minScore: string;
    summaryContains: string;
}

const EMPTY_FORM: FormState = {
    name: '',
    description: '',
    clientId: 'all',
    metric: 'count',
    field: 'call_score',
    statuses: [],
    direction: 'any',
    sentiments: [],
    outcomes: [],
    agentIds: [],
    minDuration: '',
    maxDuration: '',
    minScore: '',
    summaryContains: '',
};

function formFromKpi(kpi: CustomKpi): FormState {
    const f = kpi.filters;
    return {
        name: kpi.name,
        description: kpi.description ?? '',
        clientId: kpi.client_id ?? 'all',
        metric: kpi.metric,
        field: kpi.field ?? 'call_score',
        statuses: f.statuses ?? [],
        direction: f.direction ?? 'any',
        sentiments: f.sentiments ?? [],
        outcomes: f.outcomes ?? [],
        agentIds: f.agent_ids ?? [],
        minDuration: f.min_duration_seconds?.toString() ?? '',
        maxDuration: f.max_duration_seconds?.toString() ?? '',
        minScore: f.min_call_score?.toString() ?? '',
        summaryContains: f.summary_contains ?? '',
    };
}

/** Parse an optional number input; returns undefined when blank, NaN when invalid. */
function optionalNumber(value: string): number | undefined {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    return Number(trimmed);
}

function buildFilters(form: FormState): { filters?: KpiFilters; error?: string } {
    const filters: Record<string, unknown> = {};
    if (form.statuses.length) filters.statuses = form.statuses;
    if (form.direction !== 'any') filters.direction = form.direction;
    if (form.sentiments.length) filters.sentiments = form.sentiments;
    if (form.outcomes.length) filters.outcomes = form.outcomes;
    if (form.agentIds.length) filters.agent_ids = form.agentIds;
    if (form.summaryContains.trim()) filters.summary_contains = form.summaryContains.trim();

    const numeric: [string, string, string, boolean][] = [
        ['min_duration_seconds', form.minDuration, 'Minimum duration', true],
        ['max_duration_seconds', form.maxDuration, 'Maximum duration', true],
        ['min_call_score', form.minScore, 'Minimum call score', false],
    ];
    for (const [key, raw, label, integer] of numeric) {
        const n = optionalNumber(raw);
        if (n === undefined) continue;
        if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) {
            return { error: `${label} must be ${integer ? 'a whole number' : 'a number'} of 0 or more` };
        }
        filters[key] = n;
    }
    return { filters: filters as KpiFilters };
}

function toggle(list: string[], value: string): string[] {
    return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function CheckGroup({
    legend,
    options,
    selected,
    onToggle,
    hint,
}: {
    legend: string;
    options: { value: string; label: string }[];
    selected: string[];
    onToggle: (value: string) => void;
    hint?: string;
}) {
    return (
        <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">{legend}</legend>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {options.map((o) => {
                    const id = `${legend}-${o.value}`.replace(/\s+/g, '-');
                    return (
                        <label key={o.value} htmlFor={id} className="flex items-center gap-2 text-sm cursor-pointer">
                            <Checkbox
                                id={id}
                                checked={selected.includes(o.value)}
                                onCheckedChange={() => onToggle(o.value)}
                            />
                            {o.label}
                        </label>
                    );
                })}
            </div>
        </fieldset>
    );
}

export function KpiManager({ kpis, clients, agents }: KpiManagerProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [editing, setEditing] = useState<CustomKpi | 'new' | null>(null);
    const [form, setForm] = useState<FormState>(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const { confirm, confirmDialog } = useConfirm();
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const clientName = (id: string | null) =>
        id === null ? 'All clients' : clients.find((c) => c.id === id)?.name ?? 'Unknown client';

    const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
        setForm((prev) => ({ ...prev, [key]: value }));

    const startNew = () => {
        setForm(EMPTY_FORM);
        setError(null);
        setEditing('new');
    };

    const startEdit = (kpi: CustomKpi) => {
        setForm(formFromKpi(kpi));
        setError(null);
        setEditing(kpi);
    };

    const closeForm = () => {
        setEditing(null);
        setError(null);
    };

    const handleSave = async () => {
        if (!form.name.trim()) {
            setError('Give the KPI a name');
            return;
        }
        const { filters, error: filterError } = buildFilters(form);
        if (filterError || !filters) {
            setError(filterError ?? 'Invalid filters');
            return;
        }
        if (
            filters.min_duration_seconds !== undefined &&
            filters.max_duration_seconds !== undefined &&
            filters.min_duration_seconds > filters.max_duration_seconds
        ) {
            setError('Minimum duration cannot be greater than maximum duration');
            return;
        }

        const needsField = form.metric === 'average' || form.metric === 'sum';
        const payload = {
            name: form.name.trim(),
            description: form.description.trim() || null,
            client_id: form.clientId === 'all' ? null : form.clientId,
            metric: form.metric,
            field: needsField ? form.field : null,
            filters,
        };

        setSaving(true);
        setError(null);
        try {
            const isNew = editing === 'new';
            const response = await fetch(isNew ? '/api/kpis' : `/api/kpis/${(editing as CustomKpi).id}`, {
                method: isNew ? 'POST' : 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(errorText(data, 'Failed to save KPI'));

            toast.success(isNew ? 'KPI created' : 'KPI updated');
            setEditing(null);
            router.refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (kpi: CustomKpi) => {
        const confirmed = await confirm({
            title: `Delete "${kpi.name}"?`,
            description: 'This removes the KPI from every page that shows it. This can\'t be undone.',
            actionLabel: 'Delete KPI',
            destructive: true,
        });
        if (!confirmed) return;
        setDeletingId(kpi.id);
        try {
            const response = await fetch(`/api/kpis/${kpi.id}`, { method: 'DELETE' });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(errorText(data, 'Failed to delete KPI'));
            toast.success('KPI deleted');
            router.refresh();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to delete KPI');
        } finally {
            setDeletingId(null);
        }
    };

    const needsField = form.metric === 'average' || form.metric === 'sum';
    const atLimit = kpis.length >= MAX_KPIS_PER_AGENCY;

    return (
        <Dialog
            open={open}
            onOpenChange={(isOpen: boolean) => {
                setOpen(isOpen);
                if (!isOpen) closeForm();
            }}
        >
            <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                    <Gauge className="mr-2 h-4 w-4" />
                    Manage KPIs
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Gauge className="h-5 w-5" />
                        {editing === null ? 'Custom KPIs' : editing === 'new' ? 'New KPI' : 'Edit KPI'}
                    </DialogTitle>
                    <DialogDescription>
                        {editing === null
                            ? 'Track the numbers that matter to each client. A KPI counts, averages or totals the calls that match your rules.'
                            : 'Choose what to measure, then narrow it to the calls you care about.'}
                    </DialogDescription>
                </DialogHeader>

                {editing === null ? (
                    <div className="space-y-3">
                        {kpis.length === 0 ? (
                            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                                No custom KPIs yet. Try &ldquo;Appointments booked&rdquo; (count, outcome is appointment
                                booked) or &ldquo;Qualified-lead rate&rdquo; (percentage of calls with a lead score filter).
                            </p>
                        ) : (
                            <ul className="space-y-2">
                                {kpis.map((kpi) => (
                                    <li key={kpi.id} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-medium truncate">{kpi.name}</span>
                                                <Badge variant="secondary">{clientName(kpi.client_id)}</Badge>
                                            </div>
                                            <p className="mt-1 text-xs text-muted-foreground">{describeKpi(kpi)}</p>
                                        </div>
                                        <div className="flex shrink-0 gap-1">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={`Edit ${kpi.name}`}
                                                onClick={() => startEdit(kpi)}
                                            >
                                                <Pencil className="h-4 w-4" />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={`Delete ${kpi.name}`}
                                                disabled={deletingId === kpi.id}
                                                onClick={() => handleDelete(kpi)}
                                            >
                                                {deletingId === kpi.id ? (
                                                    <Loader2 className="h-4 w-4 animate-spin" />
                                                ) : (
                                                    <Trash2 className="h-4 w-4" />
                                                )}
                                            </Button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <div className="flex items-center justify-between">
                            <p className="text-xs text-muted-foreground">
                                {kpis.length} of {MAX_KPIS_PER_AGENCY} used
                            </p>
                            <Button onClick={startNew} disabled={atLimit}>
                                <Plus className="mr-2 h-4 w-4" />
                                New KPI
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="kpi-name">Name</Label>
                                <Input
                                    id="kpi-name"
                                    value={form.name}
                                    maxLength={60}
                                    placeholder="Appointments booked"
                                    onChange={(e) => set('name', e.target.value)}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="kpi-client">Show for</Label>
                                <Select value={form.clientId} onValueChange={(v: string) => set('clientId', v)}>
                                    <SelectTrigger id="kpi-client">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">All clients</SelectItem>
                                        {clients.map((c) => (
                                            <SelectItem key={c.id} value={c.id}>
                                                {c.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="kpi-description">Description (optional)</Label>
                            <Input
                                id="kpi-description"
                                value={form.description}
                                maxLength={200}
                                placeholder="Shown under the number. Leave blank for an automatic description."
                                onChange={(e) => set('description', e.target.value)}
                            />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="kpi-metric">Measure</Label>
                                <Select value={form.metric} onValueChange={(v: string) => set('metric', v as KpiMetric)}>
                                    <SelectTrigger id="kpi-metric">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {KPI_METRICS.map((m) => (
                                            <SelectItem key={m} value={m}>
                                                {METRIC_LABELS[m]}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            {needsField && (
                                <div className="space-y-2">
                                    <Label htmlFor="kpi-field">Of</Label>
                                    <Select value={form.field} onValueChange={(v: string) => set('field', v as KpiField)}>
                                        <SelectTrigger id="kpi-field">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {KPI_FIELDS.map((f) => (
                                                <SelectItem key={f} value={f}>
                                                    {FIELD_LABELS[f]}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                        </div>

                        <div className="space-y-4 rounded-lg border p-4">
                            <div>
                                <p className="text-sm font-semibold">Only count calls where&hellip;</p>
                                <p className="text-xs text-muted-foreground">
                                    All rules you set must match. Leave everything blank to include every call.
                                </p>
                            </div>

                            <CheckGroup
                                legend="Outcome is"
                                hint="Needs AI call analysis turned on for the client."
                                options={KPI_OUTCOMES.map((o) => ({ value: o, label: OUTCOME_LABELS[o] }))}
                                selected={form.outcomes}
                                onToggle={(v) => set('outcomes', toggle(form.outcomes, v))}
                            />
                            <CheckGroup
                                legend="Status is"
                                options={KPI_STATUSES.map((s) => ({ value: s, label: s.replace('_', ' ') }))}
                                selected={form.statuses}
                                onToggle={(v) => set('statuses', toggle(form.statuses, v))}
                            />
                            <CheckGroup
                                legend="Sentiment is"
                                options={KPI_SENTIMENTS.map((s) => ({ value: s, label: s }))}
                                selected={form.sentiments}
                                onToggle={(v) => set('sentiments', toggle(form.sentiments, v))}
                            />

                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="kpi-direction">Direction</Label>
                                    <Select value={form.direction} onValueChange={(v: string) => set('direction', v)}>
                                        <SelectTrigger id="kpi-direction">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="any">Inbound or outbound</SelectItem>
                                            {KPI_DIRECTIONS.map((d) => (
                                                <SelectItem key={d} value={d}>
                                                    {d === 'inbound' ? 'Inbound only' : 'Outbound only'}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="kpi-min-score">Call score at least</Label>
                                    <Input
                                        id="kpi-min-score"
                                        inputMode="numeric"
                                        value={form.minScore}
                                        placeholder="e.g. 70"
                                        onChange={(e) => set('minScore', e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="kpi-min-duration">Lasts at least (seconds)</Label>
                                    <Input
                                        id="kpi-min-duration"
                                        inputMode="numeric"
                                        value={form.minDuration}
                                        placeholder="e.g. 60"
                                        onChange={(e) => set('minDuration', e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="kpi-max-duration">Lasts at most (seconds)</Label>
                                    <Input
                                        id="kpi-max-duration"
                                        inputMode="numeric"
                                        value={form.maxDuration}
                                        placeholder="e.g. 600"
                                        onChange={(e) => set('maxDuration', e.target.value)}
                                    />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="kpi-summary">Call summary mentions</Label>
                                <Input
                                    id="kpi-summary"
                                    value={form.summaryContains}
                                    maxLength={80}
                                    placeholder="e.g. reschedule"
                                    onChange={(e) => set('summaryContains', e.target.value)}
                                />
                            </div>

                            {agents.length > 0 && (
                                <CheckGroup
                                    legend="Handled by"
                                    hint="Leave blank for all agents."
                                    options={agents.map((a) => ({ value: a.id, label: a.name }))}
                                    selected={form.agentIds}
                                    onToggle={(v) => set('agentIds', toggle(form.agentIds, v))}
                                />
                            )}
                        </div>

                        {error && (
                            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                                {error}
                            </p>
                        )}

                        <DialogFooter>
                            <Button variant="outline" onClick={closeForm} disabled={saving}>
                                Back
                            </Button>
                            <Button onClick={handleSave} disabled={saving}>
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {editing === 'new' ? 'Create KPI' : 'Save changes'}
                            </Button>
                        </DialogFooter>
                    </div>
                )}
                {confirmDialog}
            </DialogContent>
        </Dialog>
    );
}
