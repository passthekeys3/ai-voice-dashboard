import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAgencyAdmin, isClientUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { uninstallConnectionFromGhl, type StoredGhlConfig } from '@/lib/integrations/ghl/uninstall';
import { getUserPermissions } from '@/lib/permissions';
import { resolveIntegrations } from '@/lib/integrations/resolve';
import {
    deepMerge,
    sanitizeIntegrations,
    validateIntegrationUpdates,
    maskIntegrationSecrets,
} from '@/lib/integrations/validate-integrations';
import { safeParseJson, isValidUuid } from '@/lib/validation';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { encryptIntegrationTokens, decryptIntegrationTokens } from '@/lib/integrations/token-crypto';

/**
 * GET /api/clients/[id]/integrations
 * Returns resolved integrations with source tracking and masked secrets.
 * Accessible by: agency admins (always) + client users for their own client (when can_manage_integrations).
 */
export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id: clientId } = await params;

        if (!isValidUuid(clientId)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }

        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Permission check first — so users know they lack access before hitting tier gate
        const isAdmin = isAgencyAdmin(user);
        const isOwnClient = isClientUser(user) && user.client?.id === clientId;
        const permissions = getUserPermissions(user);

        if (!isAdmin && !(isOwnClient && permissions.can_manage_integrations)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        // Tier gate: CRM integrations require Growth+
        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'crm_integrations', user.agency.beta_ends_at);
        if (tierError) {
            return NextResponse.json({ error: tierError }, { status: 403 });
        }

        // Service client: client logins can't read or write this row directly; access was checked above
        const supabase = createServiceClient();
        const { integrations, source } = await resolveIntegrations(supabase, user.agency.id, clientId);

        // Also fetch the raw client integrations to show what's overridden
        const { data: client } = await supabase
            .from('clients')
            .select('integrations')
            .eq('id', clientId)
            .eq('agency_id', user.agency.id)
            .single();

        return NextResponse.json({
            resolved: maskIntegrationSecrets(decryptIntegrationTokens(integrations as unknown as Record<string, unknown>)),
            clientOverrides: client?.integrations
                ? maskIntegrationSecrets(decryptIntegrationTokens(client.integrations as Record<string, unknown>))
                : null,
            source,
        });
    } catch (error) {
        console.error('Client integrations GET error:', error instanceof Error ? error.message : 'Unknown');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/**
 * PATCH /api/clients/[id]/integrations
 * Updates client-level integration overrides using deep merge.
 * Accessible by: agency admins (always) + client users for their own client (when can_manage_integrations).
 */
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id: clientId } = await params;

        if (!isValidUuid(clientId)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }

        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Permission check first — so users know they lack access before hitting tier gate
        const isAdmin = isAgencyAdmin(user);
        const isOwnClient = isClientUser(user) && user.client?.id === clientId;
        const permissions = getUserPermissions(user);

        if (!isAdmin && !(isOwnClient && permissions.can_manage_integrations)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        // Tier gate: CRM integrations require Growth+
        const patchTierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'crm_integrations', user.agency.beta_ends_at);
        if (patchTierError) {
            return NextResponse.json({ error: patchTierError }, { status: 403 });
        }

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const { integrations } = bodyOrError;

        if (!integrations || typeof integrations !== 'object' || Array.isArray(integrations)) {
            return NextResponse.json({ error: 'integrations must be an object' }, { status: 400 });
        }

        // Validate
        const validationError = validateIntegrationUpdates(integrations as Record<string, unknown>);
        if (validationError) {
            return NextResponse.json({ error: validationError }, { status: 400 });
        }

        // Sanitize
        const sanitized = sanitizeIntegrations(integrations as Record<string, unknown>);

        // Service client: client logins can't read or write this row directly; access was checked above
        const supabase = createServiceClient();

        // Deep merge with existing client integrations
        const { data: current } = await supabase
            .from('clients')
            .select('integrations')
            .eq('id', clientId)
            .eq('agency_id', user.agency.id)
            .single();

        if (!current) {
            return NextResponse.json({ error: 'Client not found' }, { status: 404 });
        }

        const existingIntegrations = (current.integrations as Record<string, unknown>) || {};

        // When creating a NEW client override for a key that currently uses agency defaults,
        // seed from the agency's full config to prevent partial overrides.
        // Without this, per-key resolution (entire block from client OR agency) would lose
        // the agency's other fields (e.g. webhook_url) when only "enabled" is saved.
        const { data: agency } = await supabase
            .from('agencies')
            .select('integrations')
            .eq('id', user.agency.id)
            .single();
        const agencyIntegrations = (agency?.integrations as Record<string, unknown>) || {};

        for (const key of Object.keys(sanitized)) {
            if (!existingIntegrations[key] && agencyIntegrations[key]) {
                existingIntegrations[key] = agencyIntegrations[key];
            }
        }

        const merged = deepMerge(existingIntegrations, sanitized);

        const { error } = await supabase
            .from('clients')
            .update({
                integrations: encryptIntegrationTokens(merged as Record<string, unknown>),
                updated_at: new Date().toISOString(),
            })
            .eq('id', clientId)
            .eq('agency_id', user.agency.id);

        if (error) {
            console.error('Client integrations update error:', error.code);
            return NextResponse.json({ error: 'Failed to update integrations' }, { status: 500 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Client integrations PATCH error:', error instanceof Error ? error.message : 'Unknown');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/**
 * DELETE /api/clients/[id]/integrations?key=ghl
 * Removes a specific integration override (falls back to agency default).
 * Accessible by: agency admins (always) + client users for their own client (when can_manage_integrations).
 */
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id: clientId } = await params;

        if (!isValidUuid(clientId)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }

        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Permission check first — so users know they lack access before hitting tier gate
        const isAdmin = isAgencyAdmin(user);
        const isOwnClient = isClientUser(user) && user.client?.id === clientId;
        const permissions = getUserPermissions(user);

        if (!isAdmin && !(isOwnClient && permissions.can_manage_integrations)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        // Tier gate: CRM integrations require Growth+
        const deleteTierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'crm_integrations', user.agency.beta_ends_at);
        if (deleteTierError) {
            return NextResponse.json({ error: deleteTierError }, { status: 403 });
        }

        const integrationKey = request.nextUrl.searchParams.get('key');
        if (!integrationKey) {
            return NextResponse.json({ error: 'Missing ?key= parameter (e.g., ?key=ghl)' }, { status: 400 });
        }

        const ALLOWED_KEYS = ['ghl', 'hubspot', 'google_calendar', 'slack', 'calendly', 'api'];
        if (!ALLOWED_KEYS.includes(integrationKey)) {
            return NextResponse.json({ error: `Invalid integration key: ${integrationKey}` }, { status: 400 });
        }

        // Service client: client logins can't read or write this row directly; access was checked above
        const supabase = createServiceClient();

        const { data: current } = await supabase
            .from('clients')
            .select('integrations')
            .eq('id', clientId)
            .eq('agency_id', user.agency.id)
            .single();

        if (!current) {
            return NextResponse.json({ error: 'Client not found' }, { status: 404 });
        }

        const integrations = { ...(current.integrations as Record<string, unknown> || {}) };

        // Disconnecting HighLevel also uninstalls the app on their side (marketplace requirement); best effort
        if (integrationKey === 'ghl') {
            await uninstallConnectionFromGhl(
                createServiceClient(),
                integrations.ghl as StoredGhlConfig | undefined,
                { clientId },
            );
        }

        delete integrations[integrationKey];

        // If no integrations left, set to null
        const updatedIntegrations = Object.keys(integrations).length > 0 ? integrations : null;

        const { error } = await supabase
            .from('clients')
            .update({
                integrations: updatedIntegrations,
                updated_at: new Date().toISOString(),
            })
            .eq('id', clientId)
            .eq('agency_id', user.agency.id);

        if (error) {
            console.error('Client integrations delete error:', error.code);
            return NextResponse.json({ error: 'Failed to remove integration override' }, { status: 500 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Client integrations DELETE error:', error instanceof Error ? error.message : 'Unknown');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
