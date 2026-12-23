'use client';

import { useState, useMemo, useRef, useCallback, Fragment, memo } from 'react';
import Link from 'next/link';
import { format, formatDistanceToNow } from 'date-fns';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
    Play,
    Pause,
    ExternalLink,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    CheckCircle2,
    Trophy,
    XCircle,
    Loader2,
    Clock,
    PhoneIncoming,
    PhoneOutgoing,
    ChevronDown,
    Phone,
    FileText,
} from 'lucide-react';
import { callOutcome, contactNumber, describeCall, formatPhoneNumber } from '@/lib/calls/display';
import { cn } from '@/lib/utils';
import type { Call } from '@/types';

interface CallsTableProps {
    calls: (Call & { agents?: { name: string; provider: string } })[];
    isLoading?: boolean;
    showCosts?: boolean;
    showTranscripts?: boolean;
    allowPlayback?: boolean;
    /** Agencies see calls from many clients; a client only ever sees their own */
    showClient?: boolean;
    /** Where a call's own page lives. Clients can only open pages under /portal. */
    basePath?: string;
}

type SortField = 'contact' | 'agent' | 'result' | 'score' | 'duration' | 'cost' | 'time';
type SortDirection = 'asc' | 'desc';

const statusConfig: Record<string, {
    icon: React.ElementType;
    className: string;
    label: string;
}> = {
    completed: {
        icon: CheckCircle2,
        className: 'bg-muted text-muted-foreground border-border',
        label: 'Completed',
    },
    failed: {
        icon: XCircle,
        className: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800 shadow-sm shadow-red-100 dark:shadow-red-900/20',
        label: 'Failed',
    },
    in_progress: {
        icon: Loader2,
        className: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800 shadow-sm shadow-blue-100 dark:shadow-blue-900/20',
        label: 'In Progress',
    },
    queued: {
        icon: Clock,
        className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-700 shadow-sm shadow-amber-100 dark:shadow-amber-900/20',
        label: 'Queued',
    },
};

const SortableHeader = memo(function SortableHeader({
    children,
    field,
    currentSort,
    currentDirection,
    onSort,
    className,
}: {
    children: React.ReactNode;
    field: SortField;
    currentSort: SortField | null;
    currentDirection: SortDirection;
    onSort: (field: SortField) => void;
    className?: string;
}) {
    const isActive = currentSort === field;
    const ariaSortValue = isActive
        ? currentDirection === 'asc' ? 'ascending' : 'descending'
        : 'none';

    return (
        <TableHead
            className={cn('cursor-pointer select-none group', className)}
            aria-sort={ariaSortValue}
        >
            <button
                onClick={() => onSort(field)}
                className="flex items-center gap-1.5 hover:text-foreground transition-colors"
                aria-label={`Sort by ${field}, currently ${ariaSortValue}`}
            >
                {children}
                <span className={cn(
                    'inline-flex items-center justify-center rounded-sm transition-all duration-200',
                    isActive
                        ? 'bg-primary/10 text-primary p-0.5'
                        : 'opacity-0 group-hover:opacity-50'
                )}>
                    {isActive ? (
                        currentDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5" />
                        ) : (
                            <ArrowDown className="h-3.5 w-3.5" />
                        )
                    ) : (
                        <ArrowUpDown className="h-3.5 w-3.5 transition-opacity" />
                    )}
                </span>
            </button>
        </TableHead>
    );
});

function TableSkeleton({ rows = 5, showCosts }: { rows?: number; showCosts: boolean }) {
    return (
        <div className="rounded-md border">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-[30px]"></TableHead>
                        <TableHead>Phone number</TableHead>
                        <TableHead>Agent</TableHead>
                        <TableHead>Result</TableHead>
                        <TableHead>Duration</TableHead>
                        {showCosts && <TableHead>Cost</TableHead>}
                        <TableHead>Time</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {Array.from({ length: rows }).map((_, i) => (
                        <TableRow key={i}>
                            <TableCell>
                                <Skeleton className="h-4 w-4" />
                            </TableCell>
                            <TableCell>
                                <Skeleton className="h-4 w-28" />
                            </TableCell>
                            <TableCell>
                                <Skeleton className="h-4 w-24" />
                            </TableCell>
                            <TableCell>
                                <Skeleton className="h-6 w-20 rounded-full" />
                            </TableCell>
                            <TableCell>
                                <Skeleton className="h-4 w-12" />
                            </TableCell>
                            {showCosts && (
                                <TableCell>
                                    <Skeleton className="h-4 w-14" />
                                </TableCell>
                            )}
                            <TableCell>
                                <Skeleton className="h-4 w-20" />
                            </TableCell>
                            <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-2">
                                    <Skeleton className="h-8 w-8 rounded-md" />
                                    <Skeleton className="h-8 w-8 rounded-md" />
                                </div>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
}

function EmptyState() {
    return (
        <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-16">
                <Phone className="h-8 w-8 text-muted-foreground/40 mb-3" />
                <h3 className="text-lg font-medium mb-1">No calls yet</h3>
                <p className="text-sm text-muted-foreground text-center max-w-sm">
                    Call logs, transcripts, and recordings appear here once your agents handle their first call.
                </p>
            </CardContent>
        </Card>
    );
}

const StatusBadge = memo(function StatusBadge({ status }: { status: string }) {
    const config = statusConfig[status] || statusConfig.queued;
    const Icon = config.icon;

    return (
        <Badge
            variant="outline"
            className={cn(
                'gap-1.5 font-medium',
                config.className
            )}
        >
            <Icon className={cn(
                'h-3 w-3',
                status === 'in_progress' && 'animate-spin'
            )} />
            {config.label}
        </Badge>
    );
});

/** What came of the call when we know, otherwise how it ended. */
const ResultBadge = memo(function ResultBadge({ call }: { call: Call }) {
    const outcome = callOutcome(call);
    if (!outcome) return <StatusBadge status={call.status} />;
    return (
        <Badge
            variant="outline"
            className={cn('gap-1.5 font-medium', outcome.win
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                : statusConfig.completed.className)}
        >
            {outcome.win && <Trophy className="h-3 w-3" aria-hidden="true" />}
            {outcome.label}
        </Badge>
    );
});

const resultLabel = (call: Call) => callOutcome(call)?.label ?? statusConfig[call.status]?.label ?? call.status;

function Score({ value }: { value: number }) {
    return (
        <span className={cn('font-medium tabular-nums', value >= 70
            ? 'text-emerald-700 dark:text-emerald-400'
            : value >= 40 ? 'text-amber-700 dark:text-amber-400' : 'text-red-700 dark:text-red-400')}
        >
            {value}
        </span>
    );
}

/** Who the call was with. The arrow says who called whom. */
const Contact = memo(function Contact({ call }: { call: Call }) {
    const Icon = call.direction === 'outbound' ? PhoneOutgoing : PhoneIncoming;

    return (
        <div className="flex items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="flex flex-col">
                <span className="whitespace-nowrap font-medium">{contactNumber(call) ?? 'No number'}</span>
                <span className="text-xs text-muted-foreground capitalize">{call.direction}</span>
            </div>
        </div>
    );
});

function TranscriptPreview({ transcript }: { transcript?: string }) {
    if (!transcript) {
        return (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
                <FileText className="h-4 w-4" />
                No transcript available
            </div>
        );
    }

    const preview = transcript.length > 300
        ? transcript.slice(0, 300) + '...'
        : transcript;

    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
                <FileText className="h-4 w-4" />
                Transcript Preview
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                {preview}
            </p>
        </div>
    );
}

// Mobile card view for smaller screens
const MobileCallCard = memo(function MobileCallCard({
    call,
    showCosts,
    allowPlayback,
    showClient,
    basePath,
    isPlaying,
    onTogglePlayback,
    formatDuration,
    formatDateTime,
}: {
    call: Call & { agents?: { name: string; provider: string } };
    showCosts: boolean;
    allowPlayback: boolean;
    showClient: boolean;
    basePath: string;
    isPlaying: boolean;
    onTogglePlayback: (callId: string, audioUrl: string) => void;
    formatDuration: (seconds: number) => string;
    formatDateTime: (date: string) => { relative: string; absolute: string };
}) {
    const dateTime = formatDateTime(call.started_at);

    return (
        <div className="p-4 border-b last:border-b-0 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                <Contact call={call} />
                <ResultBadge call={call} />
            </div>

            <div className="text-sm">
                {call.agents?.name || 'Unknown Agent'}
                {showClient && call.clients?.name && (
                    <span className="text-muted-foreground"> · {call.clients.name}</span>
                )}
            </div>

            <div className="flex flex-wrap gap-3 text-sm">
                <span className="text-muted-foreground">{dateTime.relative}</span>
                <span className="font-mono">{formatDuration(call.duration_seconds)}</span>
                {call.call_score != null && <span>Score <Score value={call.call_score} /></span>}
                {showCosts && (
                    <span className="font-mono">${(call.cost_cents / 100).toFixed(2)}</span>
                )}
            </div>

            <div className="flex gap-2">
                {allowPlayback && call.audio_url && (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onTogglePlayback(call.id, call.audio_url!)}
                        aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
                    >
                        {isPlaying ? (
                            <><Pause className="h-4 w-4 mr-1" /> Pause</>
                        ) : (
                            <><Play className="h-4 w-4 mr-1" /> Play</>
                        )}
                    </Button>
                )}
                <Button variant="outline" size="sm" asChild>
                    <Link href={`${basePath}/${call.id}`} aria-label="View call details">
                        <ExternalLink className="h-4 w-4 mr-1" />
                        Details
                    </Link>
                </Button>
            </div>
        </div>
    );
});

export function CallsTable({
    calls,
    isLoading = false,
    showCosts = true,
    showTranscripts = true,
    allowPlayback = true,
    showClient = false,
    basePath = '/calls',
}: CallsTableProps) {
    const [sortField, setSortField] = useState<SortField | null>('time');
    const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
    const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
    const [playingCallId, setPlayingCallId] = useState<string | null>(null);
    const playingCallIdRef = useRef<string | null>(null);
    const audioRef = useRef<HTMLAudioElement>(null);

    const handleSort = (field: SortField) => {
        if (sortField === field) {
            setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortDirection('desc');
        }
    };

    const toggleRow = useCallback((callId: string) => {
        setExpandedRows(prev => {
            const next = new Set(prev);
            if (next.has(callId)) {
                next.delete(callId);
            } else {
                next.add(callId);
            }
            return next;
        });
    }, []);

    const handleRowKeyDown = useCallback((e: React.KeyboardEvent, callId: string) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleRow(callId);
        }
    }, [toggleRow]);

    const togglePlayback = useCallback((callId: string, audioUrl: string) => {
        if (playingCallIdRef.current === callId) {
            audioRef.current?.pause();
            playingCallIdRef.current = null;
            setPlayingCallId(null);
        } else {
            audioRef.current?.pause();
            if (audioRef.current) {
                audioRef.current.src = audioUrl;
                audioRef.current.play().then(
                    () => {
                        playingCallIdRef.current = callId;
                        setPlayingCallId(callId);
                    },
                    () => {
                        playingCallIdRef.current = null;
                        setPlayingCallId(null);
                    }
                );
            }
        }
    }, []);

    const sortedCalls = useMemo(() => {
        if (!sortField) return calls;

        return [...calls].sort((a, b) => {
            let comparison = 0;

            switch (sortField) {
                case 'agent':
                    comparison = (a.agents?.name || '').localeCompare(b.agents?.name || '');
                    break;
                case 'result':
                    comparison = resultLabel(a).localeCompare(resultLabel(b));
                    break;
                case 'score':
                    comparison = (a.call_score ?? -1) - (b.call_score ?? -1);
                    break;
                case 'contact':
                    comparison = (contactNumber(a) || '').localeCompare(contactNumber(b) || '');
                    break;
                case 'duration':
                    comparison = a.duration_seconds - b.duration_seconds;
                    break;
                case 'cost':
                    comparison = a.cost_cents - b.cost_cents;
                    break;
                case 'time':
                    comparison = new Date(a.started_at).getTime() - new Date(b.started_at).getTime();
                    break;
            }

            return sortDirection === 'asc' ? comparison : -comparison;
        });
    }, [calls, sortField, sortDirection]);

    // Older calls and some providers have no score: no point in a column of dashes
    const hasScores = calls.some((call) => call.call_score != null);

    const formatDuration = (seconds: number) => {
        const hours = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        const secs = Math.round(seconds % 60);
        if (hours > 0) return `${hours}h ${mins}m`;
        if (mins > 0) return `${mins}m ${secs}s`;
        return `${secs}s`;
    };

    const formatDateTime = (dateString: string) => {
        const date = new Date(dateString);
        return {
            relative: formatDistanceToNow(date, { addSuffix: true }),
            absolute: format(date, 'MMM d, yyyy h:mm a'),
        };
    };

    if (isLoading) {
        return <TableSkeleton showCosts={showCosts} />;
    }

    if (calls.length === 0) {
        return <EmptyState />;
    }

    return (
        <div className="@container/calls rounded-md border overflow-hidden">
            {/* Card view, for when the table has less than 900px to fit in */}
            <div className="@min-[900px]/calls:hidden">
                {sortedCalls.map((call) => (
                    <MobileCallCard
                        key={call.id}
                        call={call}
                        showCosts={showCosts}
                        allowPlayback={allowPlayback}
                        showClient={showClient}
                        basePath={basePath}
                        isPlaying={playingCallId === call.id}
                        onTogglePlayback={togglePlayback}
                        formatDuration={formatDuration}
                        formatDateTime={formatDateTime}
                    />
                ))}
            </div>

            {/* Table view. Between 900px and 1000px it leaves out the score, which the opened row still shows. */}
            <Table className="hidden @min-[900px]/calls:table">
                <TableHeader>
                    <TableRow className="bg-muted/30">
                        <TableHead className="w-[30px]"></TableHead>
                        <SortableHeader
                            field="contact"
                            currentSort={sortField}
                            currentDirection={sortDirection}
                            onSort={handleSort}
                        >
                            Phone number
                        </SortableHeader>
                        <SortableHeader
                            field="agent"
                            currentSort={sortField}
                            currentDirection={sortDirection}
                            onSort={handleSort}
                        >
                            {showClient ? 'Agent and client' : 'Agent'}
                        </SortableHeader>
                        <SortableHeader
                            field="result"
                            currentSort={sortField}
                            currentDirection={sortDirection}
                            onSort={handleSort}
                        >
                            Result
                        </SortableHeader>
                        {hasScores && (
                            <SortableHeader
                                field="score"
                                className="hidden @min-[1000px]/calls:table-cell"
                                currentSort={sortField}
                                currentDirection={sortDirection}
                                onSort={handleSort}
                            >
                                Score
                            </SortableHeader>
                        )}
                        <SortableHeader
                            field="duration"
                            currentSort={sortField}
                            currentDirection={sortDirection}
                            onSort={handleSort}
                        >
                            Duration
                        </SortableHeader>
                        {showCosts && (
                            <SortableHeader
                                field="cost"
                                currentSort={sortField}
                                currentDirection={sortDirection}
                                onSort={handleSort}
                            >
                                Cost
                            </SortableHeader>
                        )}
                        <SortableHeader
                            field="time"
                            currentSort={sortField}
                            currentDirection={sortDirection}
                            onSort={handleSort}
                        >
                            Time
                        </SortableHeader>
                        <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {sortedCalls.map((call, index) => {
                        const isExpanded = expandedRows.has(call.id);
                        const dateTime = formatDateTime(call.started_at);

                        return (
                            <Fragment key={call.id}>
                                <TableRow
                                    className={cn(
                                        'group cursor-pointer transition-all duration-300',
                                        'hover:bg-slate-50 dark:hover:bg-slate-800/50',
                                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                                        isExpanded && 'bg-slate-50/80 dark:bg-slate-800/30',
                                        // Animate new rows (first 3 rows if sorted by time desc)
                                        sortField === 'time' &&
                                        sortDirection === 'desc' &&
                                        index < 3 &&
                                        'animate-in fade-in slide-in-from-top-2 duration-300'
                                    )}
                                    style={{
                                        animationDelay: sortField === 'time' && sortDirection === 'desc' && index < 3
                                            ? `${index * 50}ms`
                                            : undefined,
                                    }}
                                    tabIndex={0}
                                    role="button"
                                    aria-expanded={isExpanded}
                                    aria-label={`${describeCall(call)}, ${call.agents?.name || 'Unknown Agent'}, ${resultLabel(call)}, ${formatDuration(call.duration_seconds)}`}
                                    onClick={() => toggleRow(call.id)}
                                    onKeyDown={(e) => handleRowKeyDown(e, call.id)}
                                >
                                    <TableCell className="w-[30px] pr-0">
                                        <span
                                            className="p-1 rounded"
                                            aria-hidden="true"
                                        >
                                            <ChevronDown className={cn(
                                                'h-4 w-4 text-muted-foreground transition-transform duration-300',
                                                isExpanded ? 'rotate-0' : '-rotate-90'
                                            )} />
                                        </span>
                                    </TableCell>
                                    <TableCell>
                                        <Contact call={call} />
                                    </TableCell>
                                    <TableCell className="whitespace-normal">
                                        <div className="flex min-w-32 flex-col wrap-anywhere">
                                            <span>{call.agents?.name || 'Unknown Agent'}</span>
                                            {showClient && call.clients?.name && (
                                                <span className="text-xs text-muted-foreground">{call.clients.name}</span>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <ResultBadge call={call} />
                                    </TableCell>
                                    {hasScores && (
                                        <TableCell className="hidden text-sm @min-[1000px]/calls:table-cell">
                                            {call.call_score != null
                                                ? <Score value={call.call_score} />
                                                : <span className="text-muted-foreground">–</span>}
                                        </TableCell>
                                    )}
                                    <TableCell className="font-mono text-sm">
                                        {formatDuration(call.duration_seconds)}
                                    </TableCell>
                                    {showCosts && (
                                        <TableCell className="font-mono text-sm">
                                            ${(call.cost_cents / 100).toFixed(2)}
                                        </TableCell>
                                    )}
                                    <TableCell>
                                        <div className="flex flex-col">
                                            <span className="text-sm">{dateTime.relative}</span>
                                            <span className="text-xs text-muted-foreground">
                                                {dateTime.absolute}
                                            </span>
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div
                                            className="flex items-center justify-end gap-1"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {allowPlayback && call.audio_url && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="opacity-70 hover:opacity-100 transition-opacity"
                                                    onClick={() => togglePlayback(call.id, call.audio_url!)}
                                                    aria-label={playingCallId === call.id ? 'Pause audio' : 'Play audio'}
                                                >
                                                    {playingCallId === call.id ? (
                                                        <Pause className="h-4 w-4" />
                                                    ) : (
                                                        <Play className="h-4 w-4" />
                                                    )}
                                                </Button>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                asChild
                                                className="opacity-70 hover:opacity-100 transition-opacity"
                                            >
                                                <Link
                                                    href={`${basePath}/${call.id}`}
                                                    aria-label="View call details"
                                                >
                                                    <ExternalLink className="h-4 w-4" />
                                                </Link>
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                                {isExpanded && (
                                    <TableRow className="bg-slate-50/50 dark:bg-slate-800/20 hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                                        <TableCell colSpan={7 + Number(showCosts) + Number(hasScores)} className="whitespace-normal p-0">
                                            <div className="px-6 py-4 border-l-2 border-primary/30 ml-4 animate-in fade-in slide-in-from-top-1 duration-300 ease-out">
                                                <div className={`grid grid-cols-1 ${showTranscripts ? 'md:grid-cols-2' : ''} gap-6`}>
                                                    {showTranscripts && (
                                                        <div className="space-y-4">
                                                            <TranscriptPreview transcript={call.transcript} />
                                                        </div>
                                                    )}
                                                    <div className="space-y-3">
                                                        {call.summary && (
                                                            <div>
                                                                <span className="text-sm font-medium">Summary</span>
                                                                <p className="text-sm text-muted-foreground mt-1">
                                                                    {call.summary}
                                                                </p>
                                                            </div>
                                                        )}
                                                        {call.from_number && (
                                                            <div className="flex items-center gap-2 text-sm">
                                                                <span className="text-muted-foreground">From:</span>
                                                                <span className="font-mono">{formatPhoneNumber(call.from_number)}</span>
                                                            </div>
                                                        )}
                                                        {call.to_number && (
                                                            <div className="flex items-center gap-2 text-sm">
                                                                <span className="text-muted-foreground">To:</span>
                                                                <span className="font-mono">{formatPhoneNumber(call.to_number)}</span>
                                                            </div>
                                                        )}
                                                        {call.sentiment && (
                                                            <div className="flex items-center gap-2 text-sm">
                                                                <span className="text-muted-foreground">Sentiment:</span>
                                                                <Badge variant="outline" className="capitalize">
                                                                    {call.sentiment}
                                                                </Badge>
                                                            </div>
                                                        )}
                                                        {call.call_score != null && (
                                                            <div className="flex items-center gap-2 text-sm">
                                                                <span className="text-muted-foreground">Call Score:</span>
                                                                <Badge
                                                                    variant="outline"
                                                                    className={
                                                                        call.call_score >= 70 ? 'border-green-500 text-green-700 dark:text-green-400'
                                                                        : call.call_score >= 40 ? 'border-amber-500 text-amber-700 dark:text-amber-400'
                                                                        : 'border-red-500 text-red-700 dark:text-red-400'
                                                                    }
                                                                >
                                                                    {call.call_score}/100
                                                                </Badge>
                                                            </div>
                                                        )}
                                                        <div className="pt-2">
                                                            <Button size="sm" asChild>
                                                                <Link href={`${basePath}/${call.id}`}>
                                                                    View Full Details
                                                                </Link>
                                                            </Button>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                )}
                            </Fragment>
                        );
                    })}
                </TableBody>
            </Table>

            {/* Shared audio element for inline playback */}
            <audio
                ref={audioRef}
                onEnded={() => { playingCallIdRef.current = null; setPlayingCallId(null); }}
                onError={() => { playingCallIdRef.current = null; setPlayingCallId(null); }}
                preload="none"
                className="hidden"
            />
        </div>
    );
}
