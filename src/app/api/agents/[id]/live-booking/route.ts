/**
 * Live booking settings for one agent.
 *
 * GET: current settings (without the secret), which calendars are connected,
 *      and the calendars / Calendly event types to choose from.
 * PUT: save settings and add or remove the booking tools on the provider agent.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { VoiceProvider } from '@/types';
import { createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { isValidUuid } from '@/lib/validation';
import { resolveProviderApiKeys, getProviderKey } from '@/lib/providers/resolve-keys';
import { resolveIntegrations, createTokenRefreshCallback } from '@/lib/integrations/resolve';
import { getValidAccessToken, listCalendars } from '@/lib/integrations/gcal';
import { getValidCalendlyToken, buildCalendlyConfig, getEventTypes, getCurrentUser as getCalendlyUser } from '@/lib/integrations/calendly';
import { ghlConfigFor, getCalendars, calendarDurationMinutes } from '@/lib/integrations/ghl';
import { setRetellBookingTools } from '@/lib/providers/retell';
import { setVapiBookingTools } from '@/lib/providers/vapi';
import {
    BOOKING_CALENDAR_NAMES, BOOKING_TOOL_NAMES, bookingToolUrl, retellBookingTools, validateBookingSettings, vapiBookingTools,
    type LiveBookingSettings,
} from '@/lib/booking/live-booking';
import { bookingBackendFor } from '@/lib/booking/server';

interface RouteParams { params: Promise<{ id: string }> }

const SUPPORTED: VoiceProvider[] = ['retell', 'vapi'];

async function loadAgent(id: string, agencyId: string) {
    const supabase = createServiceClient();
    const { data: agent } = await supabase
        .from('agents')
        .select('id, name, agency_id, client_id, provider, external_id, config')
        .eq('id', id)
        .eq('agency_id', agencyId)
        .single();
    return { supabase, agent };
}

function publicSettings(s: LiveBookingSettings | undefined) {
    if (!s) return null;
    const { secret: _secret, ...rest } = s;
    void _secret;
    return rest;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    if (!isValidUuid(id)) return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });

    const { supabase, agent } = await loadAgent(id, user.agency.id);
    if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });

    const resolved = await resolveIntegrations(supabase, agent.agency_id, agent.client_id);
    const { integrations, source } = resolved;
    const options: {
        calendars: { id: string; name: string; primary?: boolean; time_zone?: string }[];
        event_types: { uri: string; name: string; duration: number }[];
        ghl_calendars: { id: string; name: string; duration: number }[];
    } = { calendars: [], event_types: [], ghl_calendars: [] };

    if (integrations.google_calendar?.access_token) {
        const token = await getValidAccessToken(integrations.google_calendar, createTokenRefreshCallback(
            supabase, agent.agency_id, agent.client_id, 'google_calendar', source.google_calendar ?? null,
        ));
        if (token) {
            options.calendars = (await listCalendars({ accessToken: token }))
                .map(c => ({ id: c.id, name: c.summary, primary: c.primary, time_zone: c.timeZone }));
        }
    }
    if (integrations.calendly) {
        const token = await getValidCalendlyToken(integrations.calendly, createTokenRefreshCallback(
            supabase, agent.agency_id, agent.client_id, 'calendly', source.calendly ?? null,
        ));
        const config = token ? buildCalendlyConfig({ ...integrations.calendly, access_token: token }) : null;
        if (config) {
            let userUri = integrations.calendly.user_uri;
            if (!userUri) userUri = (await getCalendlyUser(config)).data?.uri;
            if (userUri) {
                options.event_types = (await getEventTypes(config, userUri)).data
                    .filter(t => t.active)
                    .map(t => ({ uri: t.uri, name: t.name, duration: t.duration }));
            }
        }
    }

    if (integrations.ghl?.enabled) {
        const config = await ghlConfigFor(supabase, { agencyId: agent.agency_id, clientId: agent.client_id }, resolved);
        if (config) {
            options.ghl_calendars = (await getCalendars(config))
                .filter(c => c.isActive !== false)
                .map(c => ({ id: c.id, name: c.name, duration: calendarDurationMinutes(c) }));
        }
    }

    return NextResponse.json({
        data: {
            supported: SUPPORTED.includes(agent.provider as VoiceProvider),
            settings: publicSettings((agent.config as { live_booking?: LiveBookingSettings } | null)?.live_booking),
            connected: {
                google: !!integrations.google_calendar?.access_token,
                ghl: !!integrations.ghl?.enabled && !!(integrations.ghl.access_token || integrations.ghl.api_key),
                calendly: !!integrations.calendly && !!(integrations.calendly.access_token || integrations.calendly.api_token),
            },
            options,
        },
    });
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    if (!isValidUuid(id)) return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });

    let body: Record<string, unknown>;
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    const { supabase, agent } = await loadAgent(id, user.agency.id);
    if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
    if (!SUPPORTED.includes(agent.provider as VoiceProvider) || !agent.external_id) {
        return NextResponse.json({ error: 'Live booking works with Retell and Vapi agents' }, { status: 400 });
    }

    const config = (agent.config as Record<string, unknown> | null) || {};
    const existing = config.live_booking as LiveBookingSettings | undefined;
    const { settings, error } = validateBookingSettings(body, existing?.secret);
    if (!settings) return NextResponse.json({ error }, { status: 400 });

    if (settings.enabled && !(await bookingBackendFor(supabase, agent, settings))) {
        return NextResponse.json({ error: `Connect ${BOOKING_CALENDAR_NAMES[settings.calendar]} in Integrations first` }, { status: 400 });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (settings.enabled && !appUrl) {
        return NextResponse.json({ error: 'Server URL not configured' }, { status: 500 });
    }

    const resolvedKeys = await resolveProviderApiKeys(supabase, user.agency.id, agent.client_id);
    const apiKey = getProviderKey(resolvedKeys, agent.provider as VoiceProvider);
    if (!apiKey) return NextResponse.json({ error: `No ${agent.provider} API key configured` }, { status: 400 });

    const requiresEmail = settings.calendar === 'calendly';
    try {
        if (agent.provider === 'retell') {
            const tools = settings.enabled
                ? retellBookingTools(bookingToolUrl(appUrl!, agent.id, settings.secret), requiresEmail)
                : [];
            const ok = await setRetellBookingTools(apiKey, agent.external_id, tools, BOOKING_TOOL_NAMES);
            if (!ok && settings.enabled) {
                return NextResponse.json({ error: 'This Retell agent has no single-prompt LLM to add booking tools to' }, { status: 400 });
            }
        } else {
            const tools = settings.enabled
                ? vapiBookingTools(bookingToolUrl(appUrl!, agent.id, settings.secret), requiresEmail)
                : [];
            await setVapiBookingTools(apiKey, agent.external_id, tools, BOOKING_TOOL_NAMES);
        }
    } catch (err) {
        console.error('[BOOKING] failed to update provider tools:', err instanceof Error ? err.message : 'Unknown error');
        return NextResponse.json({ error: `Couldn't update the agent on ${agent.provider}` }, { status: 502 });
    }

    const { error: saveError } = await supabase
        .from('agents')
        .update({ config: { ...config, live_booking: settings }, updated_at: new Date().toISOString() })
        .eq('id', agent.id)
        .eq('agency_id', user.agency.id);
    if (saveError) {
        console.error('[BOOKING] failed to save settings:', saveError.code);
        return NextResponse.json({ error: 'Failed to save live booking settings' }, { status: 500 });
    }

    return NextResponse.json({ data: { settings: publicSettings(settings) } });
}
