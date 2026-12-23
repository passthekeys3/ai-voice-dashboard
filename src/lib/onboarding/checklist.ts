export interface ChecklistInput {
    hasProviderKey: boolean;
    agentCount: number;
    clientCount: number;
    clientUserCount: number;
    callCount: number;
    /** Lets the invite step link straight to a client page, where invites happen. */
    firstClientId?: string | null;
}

export interface ChecklistStep {
    id: 'provider' | 'agent' | 'client' | 'invite' | 'call';
    title: string;
    description: string;
    href: string;
    done: boolean;
}

export interface Checklist {
    steps: ChecklistStep[];
    completedCount: number;
    allDone: boolean;
}

export function getSetupChecklist(input: ChecklistInput): Checklist {
    const steps: ChecklistStep[] = [
        {
            id: 'agent',
            title: 'Build your first agent',
            description: 'Describe what it should do and we write it. No voice account needed to start.',
            href: '/agent-builder',
            done: input.agentCount > 0,
        },
        {
            id: 'provider',
            title: 'Connect a voice account',
            description: 'Add your Retell, Vapi, Bland or ElevenLabs key. This also imports agents you already have.',
            href: '/onboarding?step=provider',
            // Agents had to come from a connected provider (client-level or platform keys)
            done: input.hasProviderKey || input.agentCount > 0,
        },
        {
            id: 'client',
            title: 'Add your first client',
            description: 'Set up a client account and assign agents.',
            href: '/clients',
            done: input.clientCount > 0,
        },
        {
            id: 'invite',
            title: 'Invite a client to their portal',
            description: 'Open a client and send an invite from their page.',
            // Invites are sent from a client's own page, not the clients list.
            href: input.firstClientId ? `/clients/${input.firstClientId}` : '/clients',
            done: input.clientUserCount > 0,
        },
        {
            id: 'call',
            title: 'Get your first call',
            description: 'Make a test call or wait for a live one. It will show up here.',
            href: '/agents',
            done: input.callCount > 0,
        },
    ];

    const completedCount = steps.filter((s) => s.done).length;
    return { steps, completedCount, allDone: completedCount === steps.length };
}
