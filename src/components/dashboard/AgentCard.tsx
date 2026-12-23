'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { Bot, MoreHorizontal, Settings, Phone, Trash2, Loader2 } from 'lucide-react';
import { formatPhoneNumber } from '@/lib/calls/display';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import type { Agent } from '@/types';
import { errorText } from '@/lib/error-text';

interface AgentCardProps {
    agent: Agent & { clients?: { name: string } | null };
    phoneNumber?: string;
    showDelete?: boolean;
    /** Base path for configure link (default: "/agents") — use "/portal/agents" in client portal */
    configBasePath?: string;
}

const providerIconStyles: Record<string, string> = {
    retell: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
    vapi: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
    bland: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
    elevenlabs: 'bg-purple-100 dark:bg-purple-900 text-purple-600 dark:text-purple-400',
};

export function AgentCard({ agent, phoneNumber, showDelete = true, configBasePath = '/agents' }: AgentCardProps) {
    const router = useRouter();
    const [deleting, setDeleting] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [deleteFromProvider, setDeleteFromProvider] = useState(false);

    const providerStyles: Record<string, string> = {
        retell: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
        vapi: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
        bland: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
        elevenlabs: 'bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900 dark:text-purple-200 dark:border-purple-800',
    };

    const providerDisplayName = agent.provider === 'bland' ? 'Bland.ai' : agent.provider === 'elevenlabs' ? 'ElevenLabs' : agent.provider.charAt(0).toUpperCase() + agent.provider.slice(1);
    const deletedAtProvider = !!agent.config?.deleted_at_provider;

    const handleDelete = async () => {
        setDeleting(true);
        try {
            const url = deleteFromProvider
                ? `/api/agents/${agent.id}?deleteFromProvider=true`
                : `/api/agents/${agent.id}`;
            const response = await fetch(url, {
                method: 'DELETE',
            });
            if (response.ok) {
                toast.success('Agent deleted', {
                    description: deleteFromProvider
                        ? `"${agent.name}" has been removed from your dashboard and ${providerDisplayName}`
                        : `"${agent.name}" has been removed from your dashboard. It still exists in ${providerDisplayName}.`,
                });
                router.refresh();
            } else {
                const data = await response.json().catch(() => ({}));
                toast.error('Failed to delete agent', {
                    description: errorText(data, 'An unexpected error occurred'),
                });
            }
        } catch (error) {
            console.error('Error deleting agent:', error);
            toast.error('Failed to delete agent', {
                description: 'Please check your connection and try again',
            });
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Card className={cn(
            'relative overflow-hidden transition-all duration-200',
            'hover:shadow-md',
        )}>
            <CardHeader className="pb-2">
                <div className="flex min-w-0 items-start gap-3">
                    <div className={cn(
                        'p-2 rounded-lg transition-colors duration-200',
                        providerIconStyles[agent.provider]
                    )}>
                        <Bot className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                        <CardTitle className="text-lg break-words">{agent.name}</CardTitle>
                        <p className="text-sm text-muted-foreground">
                            {agent.clients?.name || 'Unassigned'}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {deletedAtProvider && (
                                <Badge variant="outline" className="text-amber-700 border-amber-300 dark:text-amber-400 dark:border-amber-700">
                                    Deleted in {providerDisplayName}
                                </Badge>
                            )}
                            {agent.config?.key_source === 'platform' && (
                                <Badge variant="outline" className="text-blue-700 border-blue-300 dark:text-blue-400 dark:border-blue-700">
                                    Platform
                                </Badge>
                            )}
                            <Badge className={providerStyles[agent.provider] || providerStyles.retell}>
                                {providerDisplayName}
                            </Badge>
                        </div>
                    </div>
                </div>
            </CardHeader>
            <CardContent>
                {phoneNumber && (
                    <div className="flex items-center gap-2 mb-3 text-sm">
                        <Phone className="h-4 w-4 text-green-600" />
                        <span className="font-mono">{formatPhoneNumber(phoneNumber)}</span>
                    </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className={cn(
                        'flex items-center gap-2 px-2 py-1 rounded-full text-sm transition-colors',
                        agent.is_active
                            ? 'bg-green-50 dark:bg-green-900/20'
                            : 'bg-slate-100 dark:bg-slate-800'
                    )}>
                        <span
                            className={cn(
                                'h-2 w-2 rounded-full',
                                agent.is_active
                                    ? 'bg-green-500 animate-pulse'
                                    : 'bg-gray-400 dark:bg-gray-500'
                            )}
                        />
                        <span className={cn(
                            'text-sm font-medium',
                            agent.is_active
                                ? 'text-green-700 dark:text-green-400'
                                : 'text-muted-foreground'
                        )}>
                            {agent.is_active ? 'Active' : 'Inactive'}
                        </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        {showDelete && (
                            <>
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="sm" disabled={deleting} aria-label={`More actions for ${agent.name}`}>
                                            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuItem variant="destructive" onSelect={() => setConfirmingDelete(true)}>
                                            <Trash2 className="h-4 w-4" />
                                            Delete agent
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                                <AlertDialog
                                    open={confirmingDelete}
                                    onOpenChange={(open: boolean) => {
                                        setConfirmingDelete(open);
                                        if (!open) setDeleteFromProvider(false);
                                    }}
                                >
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Delete Agent</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                Are you sure you want to delete &quot;{agent.name}&quot;? This removes it from your dashboard along with its calls, transcripts, workflows and campaigns. This can&apos;t be undone.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        {!deletedAtProvider && (
                                            <div className="flex items-center gap-3 py-2">
                                                <Checkbox
                                                    id={`delete-provider-${agent.id}`}
                                                    checked={deleteFromProvider}
                                                    onCheckedChange={(checked) => setDeleteFromProvider(checked === true)}
                                                />
                                                <label
                                                    htmlFor={`delete-provider-${agent.id}`}
                                                    className="text-sm text-muted-foreground cursor-pointer select-none"
                                                >
                                                    Also delete from {providerDisplayName}
                                                </label>
                                            </div>
                                        )}
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction
                                                onClick={handleDelete}
                                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                            >
                                                Delete
                                            </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            asChild
                            className={cn(
                                'transition-colors',
                                agent.provider === 'retell'
                                    ? 'hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/20'
                                    : agent.provider === 'bland'
                                        ? 'hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-900/20'
                                        : 'hover:bg-purple-50 hover:text-purple-600 dark:hover:bg-purple-900/20'
                            )}
                        >
                            <Link href={`${configBasePath}/${agent.id}`}>
                                <Settings className="h-4 w-4 mr-2" />
                                Configure
                            </Link>
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
