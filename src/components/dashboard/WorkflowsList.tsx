'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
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
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Zap,
    Webhook,
    Trash2,
    Edit,
    MoreHorizontal,
    Bot,
    Globe,
    Copy,
    History,
} from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Workflow } from '@/types';
import { actionTypeLabel } from '@/lib/workflows/action-labels';

interface WorkflowsListProps {
    workflows: Workflow[];
}

const actionTypeIcons: Record<string, React.ReactNode> = {
    webhook: <Webhook className="h-4 w-4" />,
    // GHL
    ghl_log_call: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_create_contact: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_upsert_contact: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_add_tags: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_add_call_note: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_update_pipeline: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_lead_score: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_book_appointment: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_cancel_appointment: <span className="text-xs font-bold text-red-600 dark:text-red-400">GHL</span>,
    ghl_trigger_workflow: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    ghl_update_contact_field: <span className="text-xs font-bold text-green-700 dark:text-green-400">GHL</span>,
    // HubSpot
    hubspot_log_call: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_create_contact: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_update_contact: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_upsert_contact: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_add_tags: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_add_call_note: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_update_pipeline: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_lead_score: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_book_appointment: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_cancel_appointment: <span className="text-xs font-bold text-red-600 dark:text-red-400">HS</span>,
    hubspot_trigger_workflow: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    hubspot_update_contact_field: <span className="text-xs font-bold text-orange-700 dark:text-orange-400">HS</span>,
    // Google Calendar
    gcal_book_event: <span className="text-xs font-bold text-blue-600">GCal</span>,
    gcal_cancel_event: <span className="text-xs font-bold text-red-600 dark:text-red-400">GCal</span>,
    gcal_check_availability: <span className="text-xs font-bold text-blue-600">GCal</span>,
    // Calendly
    calendly_check_availability: <span className="text-xs font-bold text-blue-600">CAL</span>,
    calendly_create_booking_link: <span className="text-xs font-bold text-blue-600">CAL</span>,
    calendly_cancel_event: <span className="text-xs font-bold text-red-600 dark:text-red-400">CAL</span>,
    // Messaging
    send_sms: <span className="text-xs">📱</span>,
    send_email: <span className="text-xs">✉️</span>,
    send_slack: <span className="text-xs">💬</span>,
};

const triggerLabels: Record<string, string> = {
    call_ended: 'Call Ended',
    call_started: 'Call Started',
    inbound_call_started: 'Inbound Started',
    inbound_call_ended: 'Inbound Ended',
    call_analyzed: 'After call analysis',
};

export function WorkflowsList({ workflows }: WorkflowsListProps) {
    const router = useRouter();
    const [updatingId, setUpdatingId] = useState<string | null>(null);
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

    const handleToggleActive = async (workflowId: string, isActive: boolean) => {
        setUpdatingId(workflowId);
        try {
            const response = await fetch(`/api/workflows/${workflowId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ is_active: isActive }),
            });
            if (!response.ok) throw new Error('Failed to update');
            toast.success(isActive ? 'Workflow activated' : 'Workflow deactivated');
            router.refresh();
        } catch (err) {
            console.error('Failed to update workflow:', err);
            toast.error('Failed to update workflow');
        } finally {
            setUpdatingId(null);
        }
    };

    const handleDelete = async (workflowId: string) => {
        try {
            const response = await fetch(`/api/workflows/${workflowId}`, { method: 'DELETE' });
            if (!response.ok) throw new Error('Failed to delete');
            toast.success('Workflow deleted');
            router.refresh();
        } catch (err) {
            console.error('Failed to delete workflow:', err);
            toast.error('Failed to delete workflow');
        }
    };

    const handleDuplicate = async (workflow: Workflow) => {
        try {
            const response = await fetch('/api/workflows', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: `${workflow.name} (copy)`,
                    description: workflow.description,
                    trigger: workflow.trigger,
                    agent_id: workflow.agent_id,
                    conditions: workflow.conditions,
                    actions: workflow.actions,
                    is_active: false,
                }),
            });
            if (response.ok) {
                toast.success('Workflow duplicated');
                router.refresh();
            }
        } catch (err) {
            console.error('Failed to duplicate workflow:', err);
            toast.error('Failed to duplicate workflow');
        }
    };

    if (workflows.length === 0) {
        return (
            <Card className="border-dashed">
                <CardContent className="flex flex-col items-center justify-center py-12">
                    <Zap className="h-8 w-8 text-muted-foreground/40 mb-3" />
                    <h3 className="text-lg font-medium mb-2">No workflows yet</h3>
                    <p className="text-muted-foreground text-center mb-4 max-w-md">
                        Create automated workflows to send webhooks, log calls to your CRM,
                        or trigger other actions after each call.
                    </p>
                    <Button asChild>
                        <Link href="/workflows/new">Create Your First Workflow</Link>
                    </Button>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Active Workflows</CardTitle>
                <CardDescription>
                    {workflows.length} workflow{workflows.length !== 1 ? 's' : ''} configured
                </CardDescription>
            </CardHeader>
            <CardContent>
                {/* Mobile card view */}
                <div className="md:hidden space-y-3">
                    {workflows.map((workflow) => (
                        <div key={workflow.id} className="border rounded-lg p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="font-medium truncate">{workflow.name}</div>
                                    {workflow.description && (
                                        <div className="text-sm text-muted-foreground truncate">
                                            {workflow.description}
                                        </div>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <Switch
                                        checked={workflow.is_active}
                                        disabled={updatingId === workflow.id}
                                        onCheckedChange={(checked: boolean) => handleToggleActive(workflow.id, checked)}
                                        aria-label={`Toggle ${workflow.name} active`}
                                    />
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button variant="ghost" size="icon-sm">
                                                <MoreHorizontal className="h-4 w-4" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem asChild>
                                                <Link href={`/workflows/${workflow.id}`}>
                                                    <Edit className="h-4 w-4 mr-2" />
                                                    Edit
                                                </Link>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => handleDuplicate(workflow)}>
                                                <Copy className="h-4 w-4 mr-2" />
                                                Duplicate
                                            </DropdownMenuItem>
                                            <DropdownMenuItem asChild>
                                                <Link href={`/workflows/history?workflow_id=${workflow.id}`}>
                                                    <History className="h-4 w-4 mr-2" />
                                                    History
                                                </Link>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => setDeleteConfirmId(workflow.id)} className="text-red-600 dark:text-red-400">
                                                <Trash2 className="h-4 w-4 mr-2" />
                                                Delete
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline">
                                    {triggerLabels[workflow.trigger] || workflow.trigger}
                                </Badge>
                                {workflow.agent ? (
                                    <div className="flex items-center gap-1 text-sm text-muted-foreground">
                                        <Bot className="h-3.5 w-3.5" />
                                        {workflow.agent.name}
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-1 text-sm text-muted-foreground">
                                        <Globe className="h-3.5 w-3.5" />
                                        All Agents
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                                {workflow.actions.map((action, i) => (
                                    <Badge key={i} variant="secondary" className="flex items-center gap-1 text-xs">
                                        {actionTypeIcons[action.type]}
                                        {actionTypeLabel(action.type)}
                                    </Badge>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Desktop table view */}
                <div className="hidden md:block">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Name</TableHead>
                                <TableHead>Trigger</TableHead>
                                <TableHead>Agent</TableHead>
                                <TableHead>Actions</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Options</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {workflows.map((workflow) => (
                                <TableRow key={workflow.id}>
                                    <TableCell>
                                        <div>
                                            <div className="font-medium">{workflow.name}</div>
                                            {workflow.description && (
                                                <div className="text-sm text-muted-foreground truncate max-w-[200px]">
                                                    {workflow.description}
                                                </div>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="outline">
                                            {triggerLabels[workflow.trigger] || workflow.trigger}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>
                                        {workflow.agent ? (
                                            <div className="flex items-center gap-2">
                                                <Bot className="h-4 w-4 text-muted-foreground" />
                                                <span>{workflow.agent.name}</span>
                                            </div>
                                        ) : (
                                            <div className="flex items-center gap-2 text-muted-foreground">
                                                <Globe className="h-4 w-4" />
                                                <span>All Agents</span>
                                            </div>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex items-center gap-1">
                                            {workflow.actions.map((action, i) => (
                                                <Badge
                                                    key={i}
                                                    variant="secondary"
                                                    className="flex items-center gap-1"
                                                >
                                                    {actionTypeIcons[action.type]}
                                                    {actionTypeLabel(action.type)}
                                                </Badge>
                                            ))}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <Switch
                                            checked={workflow.is_active}
                                            disabled={updatingId === workflow.id}
                                            onCheckedChange={(checked: boolean) => handleToggleActive(workflow.id, checked)}
                                            aria-label={`Toggle ${workflow.name} active`}
                                        />
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button variant="ghost" size="icon" aria-label="Workflow actions">
                                                    <MoreHorizontal className="h-4 w-4" />
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end">
                                                <DropdownMenuItem asChild>
                                                    <Link href={`/workflows/${workflow.id}`}>
                                                        <Edit className="h-4 w-4 mr-2" />
                                                        Edit
                                                    </Link>
                                                </DropdownMenuItem>
                                                <DropdownMenuItem
                                                    onClick={() => handleDuplicate(workflow)}
                                                >
                                                    <Copy className="h-4 w-4 mr-2" />
                                                    Duplicate
                                                </DropdownMenuItem>
                                                <DropdownMenuItem asChild>
                                                    <Link href={`/workflows/history?workflow_id=${workflow.id}`}>
                                                        <History className="h-4 w-4 mr-2" />
                                                        History
                                                    </Link>
                                                </DropdownMenuItem>
                                                <DropdownMenuItem
                                                    onClick={() => handleDelete(workflow.id)}
                                                    className="text-red-600 dark:text-red-400"
                                                >
                                                    <Trash2 className="h-4 w-4 mr-2" />
                                                    Delete
                                                </DropdownMenuItem>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>

            <AlertDialog open={!!deleteConfirmId} onOpenChange={(open: boolean) => !open && setDeleteConfirmId(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete workflow?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently delete this workflow and all its execution history. This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => {
                                if (deleteConfirmId) {
                                    handleDelete(deleteConfirmId);
                                    setDeleteConfirmId(null);
                                }
                            }}
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
