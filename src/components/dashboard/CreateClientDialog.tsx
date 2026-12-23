'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Plus, Loader2, Building2, Calendar, Clock, DollarSign } from 'lucide-react';
import { toast } from '@/lib/toast';
import type { ClientAllowance } from '@/lib/billing/extra-clients';
import type { BillingType } from '@/types';

interface CreateClientDialogProps {
    /** Clients the agency has now */
    clientCount?: number;
    /** What the plan includes. Null when there is no limit. */
    allowance?: ClientAllowance | null;
}

export function CreateClientDialog({ clientCount = 0, allowance = null }: CreateClientDialogProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const atLimit = !!allowance && clientCount >= allowance.included;
    const extraPrice = atLimit ? allowance.extraPrice : null;
    const blocked = atLimit && extraPrice === null;

    // Form state
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [billingType, setBillingType] = useState<BillingType | ''>('');
    const [billingAmount, setBillingAmount] = useState('');

    const resetForm = () => {
        setName('');
        setEmail('');
        setBillingType('');
        setBillingAmount('');
        setError(null);
    };

    const getBillingAmountLabel = () => {
        switch (billingType) {
            case 'subscription':
                return 'Monthly Fee ($)';
            case 'per_minute':
                return 'Rate per Minute ($)';
            case 'one_time':
                return 'One-Time Amount ($)';
            default:
                return 'Amount ($)';
        }
    };

    const parseDollarsToCents = (dollars: string): number | null => {
        const value = parseFloat(dollars);
        if (isNaN(value)) return null;
        return Math.round(value * 100);
    };

    const handleCreate = async () => {
        if (!name.trim()) {
            setError('Please enter a business name');
            return;
        }
        if (!email.trim()) {
            setError('Please enter a contact email');
            return;
        }
        if (billingType && !billingAmount) {
            setError('Please enter a billing amount');
            return;
        }

        const billingAmountCents = billingType ? parseDollarsToCents(billingAmount) : null;
        if (billingType && (billingAmountCents === null || billingAmountCents < 0)) {
            setError('Please enter a valid billing amount');
            return;
        }

        setCreating(true);
        setError(null);

        try {
            const response = await fetch('/api/clients', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: name.trim(),
                    email: email.trim(),
                    billing_type: billingType || null,
                    billing_amount_cents: billingAmountCents,
                    extra_client_price: extraPrice,
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                // The plan or client count changed since this page loaded, so show the current price
                if (response.status === 409) router.refresh();
                throw new Error(data.error?.message || 'Failed to create client');
            }

            setOpen(false);
            resetForm();
            toast.success('Client created successfully');
            router.refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'An error occurred');
        } finally {
            setCreating(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(isOpen: boolean) => {
            setOpen(isOpen);
            if (!isOpen) {
                resetForm();
            }
        }}>
            <DialogTrigger asChild>
                <Button>
                    <Plus className="mr-2 h-4 w-4" />
                    Add Client
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Building2 className="h-5 w-5" />
                        Add New Client
                    </DialogTitle>
                    <DialogDescription>
                        Add a business client to manage their voice AI agents and calls.
                    </DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 py-4">
                    {blocked && (
                        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300">
                            You have {clientCount} clients, the most you can have without a paid plan.{' '}
                            <Link href="/billing/upgrade" className="font-medium underline underline-offset-4">Choose a plan</Link> to add more.
                        </p>
                    )}
                    {extraPrice !== null && allowance && (
                        <div className="rounded-md border p-3 text-sm">
                            <p className="font-medium">This client adds ${extraPrice} a month</p>
                            <p className="mt-1 text-muted-foreground">
                                Your plan includes {allowance.included} clients and you have {clientCount}. We count your clients on the 1st of each
                                month and {allowance.yearly ? 'charge your card for the extra ones that day' : 'add the extra ones to your next bill'}.
                            </p>
                        </div>
                    )}

                    {/* Business Name */}
                    <div className="space-y-2">
                        <Label htmlFor="client-name">Business Name *</Label>
                        <Input
                            id="client-name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g., Acme Plumbing"
                            maxLength={100}
                        />
                    </div>

                    {/* Contact Email */}
                    <div className="space-y-2">
                        <Label htmlFor="client-email">Contact Email *</Label>
                        <Input
                            id="client-email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="e.g., owner@acmeplumbing.com"
                        />
                        <p className="text-xs text-muted-foreground">
                            This email will be used for client portal access
                        </p>
                    </div>

                    {/* Billing Configuration */}
                    <div className="space-y-2">
                        <Label htmlFor="billing-type">Billing Model (Optional)</Label>
                        <Select
                            value={billingType || 'none'}
                            onValueChange={(value: string) => setBillingType(value === 'none' ? '' : value as BillingType)}
                        >
                            <SelectTrigger id="billing-type" className="w-full">
                                <SelectValue placeholder="Select billing model" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">Configure later</SelectItem>
                                <SelectItem value="subscription">
                                    <div className="flex items-center gap-2">
                                        <Calendar className="h-4 w-4" />
                                        Monthly Subscription
                                    </div>
                                </SelectItem>
                                <SelectItem value="per_minute">
                                    <div className="flex items-center gap-2">
                                        <Clock className="h-4 w-4" />
                                        Per-Minute Usage
                                    </div>
                                </SelectItem>
                                <SelectItem value="one_time">
                                    <div className="flex items-center gap-2">
                                        <DollarSign className="h-4 w-4" />
                                        One-Time Fee
                                    </div>
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {billingType && (
                        <div className="space-y-2">
                            <Label htmlFor="billing-amount">{getBillingAmountLabel()}</Label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                                    $
                                </span>
                                <Input
                                    id="billing-amount"
                                    type="text"
                                    inputMode="decimal"
                                    value={billingAmount}
                                    onChange={(e) => {
                                        const value = e.target.value;
                                        if (value === '' || /^\d*\.?\d{0,2}$/.test(value)) {
                                            setBillingAmount(value);
                                        }
                                    }}
                                    placeholder={billingType === 'per_minute' ? 'e.g., 0.15' : 'e.g., 299.00'}
                                    className="pl-7"
                                />
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className="text-sm text-destructive bg-destructive/10 p-2 rounded">
                            {error}
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => setOpen(false)}>
                        Cancel
                    </Button>
                    <Button onClick={handleCreate} disabled={creating || blocked}>
                        {creating ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Creating...
                            </>
                        ) : (
                            extraPrice !== null ? `Add for $${extraPrice}/month` : 'Add Client'
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
