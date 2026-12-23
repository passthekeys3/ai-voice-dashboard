'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/use-confirm';
import { Badge } from '@/components/ui/badge';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    PhoneIcon,
    Bot,
    Trash2,
    Loader2,
    PhoneIncoming,
    PhoneOutgoing,
} from 'lucide-react';
import { formatPhoneNumber } from '@/lib/calls/display';
import { toast } from '@/lib/toast';
import type { PhoneNumber } from '@/types';
import { errorText } from '@/lib/error-text';

interface PhoneNumbersListProps {
    phoneNumbers: PhoneNumber[];
    agents: { id: string; name: string }[];
    onDataChange?: () => void;
}

type AssignmentType = 'inbound' | 'outbound';

/** 0 means we don't know the price, so don't claim the number is free */
function MonthlyCost({ cents }: { cents: number }) {
    return cents > 0
        ? <Badge variant="outline">${(cents / 100).toFixed(2)}/mo</Badge>
        : <span className="text-sm text-muted-foreground">Check with your provider</span>;
}

export function PhoneNumbersList({ phoneNumbers, agents, onDataChange }: PhoneNumbersListProps) {
    const [assigning, setAssigning] = useState<{ phoneId: string; type: AssignmentType } | null>(null);
    const [deleting, setDeleting] = useState<string | null>(null);
    const { confirm, confirmDialog } = useConfirm();

    const handleAssign = async (phoneId: string, agentId: string | null, type: AssignmentType) => {
        setAssigning({ phoneId, type });
        try {
            const response = await fetch(`/api/phone-numbers/${phoneId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    [type === 'inbound' ? 'inbound_agent_id' : 'outbound_agent_id']: agentId,
                }),
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(errorText(data, 'Failed to assign agent'));
            }
            toast.success('Agent assigned successfully');
            onDataChange?.();
        } catch (err) {
            console.error('Failed to assign number:', err);
            toast.error('Failed to assign agent', {
                description: err instanceof Error ? err.message : 'Please try again',
            });
        } finally {
            setAssigning(null);
        }
    };

    const handleDelete = async ({ id: phoneId, phone_number }: PhoneNumber) => {
        const confirmed = await confirm({
            title: `Release ${formatPhoneNumber(phone_number)}?`,
            description: 'Calls to this number will stop working, and you may not be able to get it back.',
            actionLabel: 'Release number',
            destructive: true,
        });
        if (!confirmed) return;

        setDeleting(phoneId);
        try {
            const response = await fetch(`/api/phone-numbers/${phoneId}`, { method: 'DELETE' });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(errorText(data, 'Failed to release number'));
            }
            const { outcome } = await response.json().catch(() => ({ outcome: 'released' }));
            if (outcome === 'no_key') {
                toast.success('Removed from this list', {
                    description: 'We have no key for its provider, so release it there too or it will keep being billed.',
                });
            } else {
                toast.success(outcome === 'gone' ? 'Removed. It was already deleted at the provider.' : 'Phone number released');
            }
            onDataChange?.();
        } catch (err) {
            console.error('Failed to release number:', err);
            toast.error('Failed to release phone number', {
                description: err instanceof Error ? err.message : 'Please try again',
            });
        } finally {
            setDeleting(null);
        }
    };

    if (phoneNumbers.length === 0) {
        return (
            <Card className="border-dashed">
                <CardContent className="flex flex-col items-center justify-center py-16">
                    <PhoneIcon className="h-8 w-8 text-muted-foreground/40 mb-3" />
                    <h3 className="text-lg font-medium mb-1">No phone numbers yet</h3>
                    <p className="text-sm text-muted-foreground text-center max-w-sm">
                        Purchase a number to receive inbound calls. Each number is assigned to an agent and costs ~$2/month.
                    </p>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Your numbers</CardTitle>
                <CardDescription>
                    {phoneNumbers.length} number{phoneNumbers.length !== 1 ? 's' : ''} active
                </CardDescription>
            </CardHeader>
            <CardContent>
                {/* Mobile card view */}
                <div className="md:hidden space-y-3">
                    {phoneNumbers.map((phone) => (
                        <div key={phone.id} className="border rounded-lg p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <PhoneIcon className="h-4 w-4 text-muted-foreground" />
                                        <span className="font-mono font-medium">
                                            {formatPhoneNumber(phone.phone_number)}
                                        </span>
                                    </div>
                                    {phone.nickname && (
                                        <div className="text-sm text-muted-foreground mt-0.5">{phone.nickname}</div>
                                    )}
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    onClick={() => handleDelete(phone)}
                                    disabled={deleting === phone.id}
                                    className="text-red-700 dark:text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 shrink-0"
                                    aria-label={`Release ${formatPhoneNumber(phone.phone_number)}`}
                                >
                                    {deleting === phone.id ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <Trash2 className="h-4 w-4" />
                                    )}
                                </Button>
                            </div>
                            <div className="space-y-2">
                                <div>
                                    <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                                        <PhoneIncoming className="h-3 w-3 text-blue-500" />
                                        Inbound Agent
                                    </label>
                                    <Select
                                        value={phone.inbound_agent_id || 'unassigned'}
                                        onValueChange={(value: string) =>
                                            handleAssign(phone.id, value === 'unassigned' ? null : value, 'inbound')
                                        }
                                        disabled={assigning?.phoneId === phone.id && assigning?.type === 'inbound'}
                                    >
                                        <SelectTrigger className="w-full">
                                            {assigning?.phoneId === phone.id && assigning?.type === 'inbound' ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <SelectValue placeholder="Select agent" />
                                            )}
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="unassigned">
                                                <span className="text-muted-foreground">Unassigned</span>
                                            </SelectItem>
                                            {agents.map((agent) => (
                                                <SelectItem key={agent.id} value={agent.id}>
                                                    <div className="flex items-center gap-2">
                                                        <Bot className="h-3 w-3" />
                                                        {agent.name}
                                                    </div>
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                                        <PhoneOutgoing className="h-3 w-3 text-violet-500" />
                                        Outbound Agent
                                    </label>
                                    <Select
                                        value={phone.outbound_agent_id || 'unassigned'}
                                        onValueChange={(value: string) =>
                                            handleAssign(phone.id, value === 'unassigned' ? null : value, 'outbound')
                                        }
                                        disabled={assigning?.phoneId === phone.id && assigning?.type === 'outbound'}
                                    >
                                        <SelectTrigger className="w-full">
                                            {assigning?.phoneId === phone.id && assigning?.type === 'outbound' ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <SelectValue placeholder="Select agent" />
                                            )}
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="unassigned">
                                                <span className="text-muted-foreground">Unassigned</span>
                                            </SelectItem>
                                            {agents.map((agent) => (
                                                <SelectItem key={agent.id} value={agent.id}>
                                                    <div className="flex items-center gap-2">
                                                        <Bot className="h-3 w-3" />
                                                        {agent.name}
                                                    </div>
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            <div className="flex items-center justify-between text-sm text-muted-foreground">
                                <MonthlyCost cents={phone.monthly_cost_cents} />
                                <span>{new Date(phone.purchased_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Desktop table view */}
                <div className="hidden md:block">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Phone Number</TableHead>
                                <TableHead>Inbound Agent</TableHead>
                                <TableHead>Outbound Agent</TableHead>
                                <TableHead>Monthly Cost</TableHead>
                                <TableHead>Purchased</TableHead>
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {phoneNumbers.map((phone) => (
                                <TableRow key={phone.id}>
                                    <TableCell>
                                        <div className="flex items-center gap-2">
                                            <PhoneIcon className="h-4 w-4 text-muted-foreground" />
                                            <span className="font-mono font-medium">
                                                {formatPhoneNumber(phone.phone_number)}
                                            </span>
                                        </div>
                                        {phone.nickname && (
                                            <div className="text-sm text-muted-foreground">
                                                {phone.nickname}
                                            </div>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex items-center gap-1">
                                            <PhoneIncoming className="h-3.5 w-3.5 text-blue-500" />
                                            <Select
                                                value={phone.inbound_agent_id || 'unassigned'}
                                                onValueChange={(value: string) =>
                                                    handleAssign(phone.id, value === 'unassigned' ? null : value, 'inbound')
                                                }
                                                disabled={assigning?.phoneId === phone.id && assigning?.type === 'inbound'}
                                            >
                                                <SelectTrigger className="w-[160px]">
                                                    {assigning?.phoneId === phone.id && assigning?.type === 'inbound' ? (
                                                        <Loader2 className="h-4 w-4 animate-spin" />
                                                    ) : (
                                                        <SelectValue placeholder="Select agent" />
                                                    )}
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="unassigned">
                                                        <span className="text-muted-foreground">Unassigned</span>
                                                    </SelectItem>
                                                    {agents.map((agent) => (
                                                        <SelectItem key={agent.id} value={agent.id}>
                                                            <div className="flex items-center gap-2">
                                                                <Bot className="h-3 w-3" />
                                                                {agent.name}
                                                            </div>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex items-center gap-1">
                                            <PhoneOutgoing className="h-3.5 w-3.5 text-violet-500" />
                                            <Select
                                                value={phone.outbound_agent_id || 'unassigned'}
                                                onValueChange={(value: string) =>
                                                    handleAssign(phone.id, value === 'unassigned' ? null : value, 'outbound')
                                                }
                                                disabled={assigning?.phoneId === phone.id && assigning?.type === 'outbound'}
                                            >
                                                <SelectTrigger className="w-[160px]">
                                                    {assigning?.phoneId === phone.id && assigning?.type === 'outbound' ? (
                                                        <Loader2 className="h-4 w-4 animate-spin" />
                                                    ) : (
                                                        <SelectValue placeholder="Select agent" />
                                                    )}
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="unassigned">
                                                        <span className="text-muted-foreground">Unassigned</span>
                                                    </SelectItem>
                                                    {agents.map((agent) => (
                                                        <SelectItem key={agent.id} value={agent.id}>
                                                            <div className="flex items-center gap-2">
                                                                <Bot className="h-3 w-3" />
                                                                {agent.name}
                                                            </div>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <MonthlyCost cents={phone.monthly_cost_cents} />
                                    </TableCell>
                                    <TableCell>
                                        {new Date(phone.purchased_at).toLocaleDateString()}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => handleDelete(phone)}
                                            disabled={deleting === phone.id}
                                            className="text-red-700 dark:text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                                            aria-label={`Release ${formatPhoneNumber(phone.phone_number)}`}
                                        >
                                            {deleting === phone.id ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-4 w-4" />
                                            )}
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>
            {confirmDialog}
        </Card>
    );
}
