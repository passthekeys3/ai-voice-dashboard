'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, PhoneOutgoing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/components/ui/use-confirm';
import { errorText } from '@/lib/error-text';
import { toast } from '@/lib/toast';

export interface CrmTriggerSettings {
    enabled?: boolean;
    default_agent_id?: string;
    key_hint?: string;
}

interface CrmCallTriggerProps {
    provider: 'ghl' | 'hubspot';
    name: string;
    settings?: CrmTriggerSettings;
    agents: { id: string; name: string; provider: string }[];
    appUrl: string;
}

const GHL_BODY = `{
  "phone_number": "{{contact.phone}}",
  "contact_id": "{{contact.id}}",
  "contact_name": "{{contact.name}}"
}`;

function CopyField({ label, value }: { label: string; value: string }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error('Could not copy. Select the text and copy it yourself.');
        }
    };
    return (
        <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <div className="flex items-start gap-2">
                <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all rounded-md bg-muted px-3 py-2 text-xs">{value}</pre>
                <Button type="button" variant="outline" size="icon" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
            </div>
        </div>
    );
}

/** Lets a CRM workflow start calls: on/off, the agent that calls, and what to paste into the CRM. */
export function CrmCallTrigger({ provider, name, settings, agents, appUrl }: CrmCallTriggerProps) {
    const router = useRouter();
    const { confirm, confirmDialog } = useConfirm();
    const [saved, setSaved] = useState<CrmTriggerSettings>(settings ?? {});
    const [agentId, setAgentId] = useState(settings?.default_agent_id ?? '');
    const [newKey, setNewKey] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const callers = agents.filter((agent) => agent.provider !== 'elevenlabs');

    const save = async (change: { enabled?: boolean; default_agent_id?: string; new_key?: true }) => {
        setSaving(true);
        try {
            const response = await fetch('/api/integrations/call-trigger', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ provider, ...change }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(errorText(data, 'Could not save. Please try again.'));
            setSaved({ enabled: data.enabled, default_agent_id: data.default_agent_id, key_hint: data.key_hint });
            if (data.key) setNewKey(data.key);
            router.refresh();
            return true;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Could not save. Please try again.');
            return false;
        } finally {
            setSaving(false);
        }
    };

    const chooseAgent = async (id: string) => {
        const before = agentId;
        setAgentId(id);
        // Until it's switched on, the choice is saved together with the switch
        if (saved.enabled && !(await save({ default_agent_id: id }))) setAgentId(before);
    };

    const replaceKey = async () => {
        const ok = await confirm({
            title: 'Create a new key?',
            description: `The current key stops working right away. Calls from ${name} stop until you paste the new key into your workflows.`,
            actionLabel: 'Create new key',
        });
        if (ok) await save({ new_key: true });
    };

    return (
        <Dialog onOpenChange={(open: boolean) => { if (!open) setNewKey(null); }}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm" className="mt-2 w-full">
                    <PhoneOutgoing className="mr-2 h-4 w-4" />
                    {saved.enabled ? 'Calls from workflows: on' : 'Start calls from workflows'}
                </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Start calls from {name}</DialogTitle>
                    <DialogDescription>
                        A {name} workflow can have your agent call a contact, for example when a new lead comes in.
                        Calls wait for your calling hours and skip your do-not-call list.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-5">
                    <div className="space-y-2">
                        <Label htmlFor={`${provider}-agent`}>Agent that calls</Label>
                        <Select value={agentId} onValueChange={chooseAgent} disabled={saving || callers.length === 0}>
                            <SelectTrigger id={`${provider}-agent`} className="w-full">
                                <SelectValue placeholder={callers.length ? 'Choose an agent' : 'Create an agent first'} />
                            </SelectTrigger>
                            <SelectContent>
                                {callers.map((agent) => <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>)}
                            </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">It needs a phone number set for outbound calls.</p>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor={`${provider}-calls`}>Let {name} start calls</Label>
                        <Switch
                            id={`${provider}-calls`}
                            checked={!!saved.enabled}
                            disabled={saving || !agentId}
                            onCheckedChange={(enabled: boolean) => save({ enabled, ...(enabled && { default_agent_id: agentId }) })}
                        />
                    </div>

                    {saved.enabled && (
                        <div className="space-y-4 border-t pt-4">
                            <p className="text-sm">
                                {provider === 'ghl'
                                    ? 'In your GoHighLevel workflow, add a Custom Webhook action. Set the method to POST and paste these in:'
                                    : 'In your HubSpot workflow, add a Send a webhook action. Set the method to POST and paste these in:'}
                            </p>
                            <CopyField label="URL" value={`${appUrl}/api/${provider}/trigger-call`} />
                            {newKey ? (
                                <>
                                    <CopyField label="Authorization header" value={`Bearer ${newKey}`} />
                                    <p className="text-xs text-amber-700 dark:text-amber-400">Copy this now. You won&apos;t be able to see it again.</p>
                                </>
                            ) : (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                    <span>Authorization header: your key ending in {saved.key_hint}</span>
                                    <Button type="button" variant="outline" size="sm" onClick={replaceKey} disabled={saving}>Create new key</Button>
                                </div>
                            )}
                            {provider === 'ghl' ? (
                                <CopyField label="Body (JSON)" value={GHL_BODY} />
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    Customize the request body with <code>phone_number</code> (Phone number), <code>contact_id</code> (Record ID)
                                    and <code>contact_name</code> (First name).
                                </p>
                            )}
                        </div>
                    )}
                </div>
                {confirmDialog}
            </DialogContent>
        </Dialog>
    );
}
