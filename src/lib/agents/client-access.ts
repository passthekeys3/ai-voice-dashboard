/**
 * What client logins may do to agents. Staff can change every agent in their agency; client
 * logins only their own, and only with the permission. The database refuses client writes, so
 * routes use the service client for them and these checks are what protects the data.
 */

import { z } from 'zod';
import type { AuthUser } from '@/types';
import { isAgencyAdmin } from '@/lib/auth';
import { getUserPermissions } from '@/lib/permissions';
import { MAX_PROMPT_LENGTH } from '@/lib/constants/config';

/** The caller has already checked that the agent belongs to the user's agency. */
export function canEditAgent(user: AuthUser, agent: { client_id: string | null }): boolean {
    if (isAgencyAdmin(user)) return true;
    return !!user.client && agent.client_id === user.client.id && getUserPermissions(user).can_edit_agents;
}

export function canCreateAgent(user: AuthUser): boolean {
    if (isAgencyAdmin(user)) return true;
    return !!user.client && getUserPermissions(user).can_create_agents;
}

/**
 * The settings a client login may change. Anything else in the request is dropped: the model
 * (the agency pays for it), safety settings, and which client's key is used.
 */
export const clientAgentChanges = z.object({
    agent_name: z.string().trim().min(1, 'Agent name cannot be empty').max(200, 'Agent name is too long'),
    prompt: z.string().max(MAX_PROMPT_LENGTH, 'Prompt is too long'),
    first_message: z.string().max(1000, 'First message is too long'),
    voice_id: z.string().max(200).regex(/^[a-zA-Z0-9_\-.:]*$/, 'Invalid voice'),
    voice_provider: z.string().max(50),
    language: z.string().max(20),
    responsiveness: z.number().min(0).max(1),
}).partial();
