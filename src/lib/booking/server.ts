/**
 * Server-side wiring for live booking: which calendar an agent books on,
 * with fresh OAuth tokens, resolved per client then agency.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveIntegrations, createTokenRefreshCallback } from '@/lib/integrations/resolve';
import { getValidAccessToken } from '@/lib/integrations/gcal';
import { getValidCalendlyToken, buildCalendlyConfig } from '@/lib/integrations/calendly';
import { ghlConfigFor } from '@/lib/integrations/ghl';
import { googleBackend, calendlyBackend, ghlBackend } from './backends';
import type { BookingBackend, LiveBookingSettings } from './live-booking';

export interface BookingAgent {
    id: string;
    name: string;
    agency_id: string;
    client_id: string | null;
}

/** The calendar backend for an agent, or null when that calendar isn't connected */
export async function bookingBackendFor(
    supabase: SupabaseClient,
    agent: BookingAgent,
    settings: LiveBookingSettings,
): Promise<BookingBackend | null> {
    const resolved = await resolveIntegrations(supabase, agent.agency_id, agent.client_id);
    const { integrations, source } = resolved;

    if (settings.calendar === 'google') {
        const gcal = integrations.google_calendar;
        if (!gcal?.access_token) return null;
        const token = await getValidAccessToken(gcal, createTokenRefreshCallback(
            supabase, agent.agency_id, agent.client_id, 'google_calendar', source.google_calendar ?? null,
        ));
        if (!token) return null;
        return googleBackend(token, settings, { agentName: agent.name });
    }

    if (settings.calendar === 'ghl') {
        const config = await ghlConfigFor(supabase, { agencyId: agent.agency_id, clientId: agent.client_id }, resolved);
        return config && ghlBackend(config, settings, { agentName: agent.name });
    }

    const cal = integrations.calendly;
    if (!cal) return null;
    const token = await getValidCalendlyToken(cal, createTokenRefreshCallback(
        supabase, agent.agency_id, agent.client_id, 'calendly', source.calendly ?? null,
    ));
    if (!token) return null;
    const config = buildCalendlyConfig({ ...cal, access_token: token });
    return config ? calendlyBackend(config, settings) : null;
}
