/** Calls started by a workflow in GoHighLevel or HubSpot. */

import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { AgencyIntegrations, CallingWindowConfig } from '@/types';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { createServiceClient } from '@/lib/supabase/server';
import { normalizePhoneToE164 } from '@/lib/validation/phone';
import { agencyIdFromCrmKey, isCrmKey } from './crm-key';
import { handleTriggerCall } from './handler';

export type CrmProvider = 'ghl' | 'hubspot';

const CRMS = {
    ghl: { name: 'GoHighLevel', source: 'ghl_trigger', contactField: 'ghl_contact_id', logTable: 'ghl_trigger_log' },
    hubspot: { name: 'HubSpot', source: 'hubspot_trigger', contactField: 'hubspot_contact_id', logTable: 'hubspot_trigger_log' },
} as const;

/** CRMs repeat a request when the answer is slow. Without this the person gets a second call. */
const REPEAT_MINUTES = 10;

/** An empty CRM field arrives as "" and a HubSpot record ID as a number */
const text = z.union([z.string(), z.number()]).nullish().transform((value) => String(value ?? '').trim() || undefined);

const payloadSchema = z.object({
    phone_number: text,
    contact_id: text,
    contact_name: text,
    agent_id: text,
    from_number: text,
});

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function handleCrmTrigger(request: NextRequest, provider: CrmProvider): Promise<NextResponse> {
    const crm = CRMS[provider];
    try {
        const key = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? '';
        const agencyId = agencyIdFromCrmKey(key);
        if (!agencyId) return refuse(401, `Missing or invalid key. Send it in an Authorization header: Bearer <your ${crm.name} call key>`);

        const supabase = createServiceClient();
        const { data: agency, error } = await supabase
            .from('agencies')
            .select('id, integrations, calling_window, subscription_price_id, subscription_status, beta_ends_at')
            .eq('id', agencyId)
            .maybeSingle<{
                id: string; integrations: AgencyIntegrations | null; calling_window: CallingWindowConfig | null;
                subscription_price_id: string | null; subscription_status: string | null; beta_ends_at: string | null;
            }>();
        if (error) throw new Error(`Could not load agency: ${error.code}`);

        const config = agency?.integrations?.[provider]?.trigger_config;
        if (!agency || !isCrmKey(key, config?.key_hash)) return refuse(401, 'This key is not valid. Create a new one in Settings → Integrations.');
        if (!config?.enabled) return refuse(403, `Calls from ${crm.name} are turned off in Settings → Integrations.`);

        const tierError = checkFeatureAccess(agency.subscription_price_id, agency.subscription_status, 'crm_integrations', agency.beta_ends_at);
        if (tierError) return refuse(403, tierError);

        const body: unknown = await request.json().catch(() => null);
        const parsed = payloadSchema.safeParse(body);
        if (!parsed.success) return refuse(400, 'Send a JSON body with phone_number, and optionally contact_id, contact_name and agent_id.');
        const { phone_number, contact_id, contact_name, agent_id, from_number } = parsed.data;
        if (!phone_number) return refuse(400, 'This contact has no phone number.');
        const phone = normalizePhoneToE164(phone_number);
        if ('error' in phone) return refuse(400, phone.error);

        const { data: repeats, error: repeatError } = await supabase
            .from(crm.logTable)
            .select('id')
            .eq('agency_id', agency.id)
            .eq('phone_number', phone.phone)
            .in('status', ['initiated', 'scheduled'])
            .gte('created_at', new Date(Date.now() - REPEAT_MINUTES * 60_000).toISOString())
            .limit(1);
        if (repeatError) throw new Error(`Could not check for repeats: ${repeatError.code}`);
        if (repeats?.length) return NextResponse.json({ success: true, status: 'duplicate', message: `Already called or scheduled in the last ${REPEAT_MINUTES} minutes` });

        const response = await handleTriggerCall({
            supabase,
            agencyId: agency.id,
            triggerSource: crm.source,
            triggerConfig: config,
            callingWindow: agency.calling_window,
            phoneNumber: phone.phone,
            contactName: contact_name,
            agentId: agent_id,
            fromNumber: from_number,
            crmContactId: contact_id,
            crmContactIdField: crm.contactField,
            logTable: crm.logTable,
            requestPayload: { ...parsed.data },
        });
        // HubSpot repeats 5xx answers for up to three days, and nobody wants that call by then
        return response.status >= 500 ? NextResponse.json(await response.json(), { status: 422 }) : response;
    } catch (err) {
        console.error(`${crm.name} trigger-call error:`, err instanceof Error ? err.message : 'Unknown error');
        return refuse(422, 'The call could not be started.');
    }
}
