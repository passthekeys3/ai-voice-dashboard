import type { Metadata } from 'next';

import { Suspense } from 'react';
import { requireAgencyAdmin } from '@/lib/auth';
import { createAuthClient, createClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { BrandingForm } from '@/components/dashboard/BrandingForm';
import { ProviderKeysForm } from '@/components/dashboard/ProviderKeysForm';
import { PageTabs } from '@/components/ui/page-tabs';
import { ClientPermissionsEditor } from '@/components/dashboard/ClientPermissionsEditor';
import { CustomDomainSettings } from '@/components/dashboard/CustomDomainSettings';
import { ConnectedAssistants } from '@/components/dashboard/ConnectedAssistants';
import { LoginEmailSection } from '@/components/dashboard/LoginEmailSection';
import { DeleteAccountSection } from '@/components/dashboard/DeleteAccountSection';
import { DEFAULT_CLIENT_PERMISSIONS } from '@/types/database';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Brain, Plug } from 'lucide-react';
import type { Agency, AgencyIntegrations } from '@/types';
import { getAgencyTier } from '@/lib/billing/tiers';
import { TierGate } from '@/components/ui/tier-gate';
import { IntegrationsPage } from '@/components/dashboard/IntegrationsPage';
import { decrypt } from '@/lib/crypto';
import { unavailableIntegrations } from '@/lib/integrations/availability';
import { appName } from '@/lib/assistants/consent';
import { mcpUrl } from '@/lib/mcp/urls';

function BillingSkeleton() {
    return (
        <Card>
            <CardHeader>
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-72" />
            </CardHeader>
            <CardContent className="space-y-4">
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-4 w-64" />
                <Skeleton className="h-10 w-40" />
            </CardContent>
        </Card>
    );
}

async function AIUsageCard({ agencyId }: { agencyId: string }) {
    const supabase = await createClient();
    const { data: agency } = await supabase
        .from('agencies')
        .select('ai_analysis_count')
        .eq('id', agencyId)
        .single();

    const count = (agency as { ai_analysis_count?: number } | null)?.ai_analysis_count ?? 0;
    const costDollars = (count * 0.01).toFixed(2);

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Brain className="h-5 w-5 text-purple-500" />
                    AI Call Analysis Usage
                </CardTitle>
                <CardDescription>
                    Tracked usage for AI-powered call analysis across all clients
                </CardDescription>
            </CardHeader>
            <CardContent>
                <div className="flex items-baseline gap-4">
                    <div>
                        <p className="text-3xl font-bold">{count.toLocaleString()}</p>
                        <p className="text-sm text-muted-foreground">calls analyzed</p>
                    </div>
                    <div className="text-xl font-semibold text-muted-foreground">=</div>
                    <div>
                        <p className="text-3xl font-bold">${costDollars}</p>
                        <p className="text-sm text-muted-foreground">at $0.01/call</p>
                    </div>
                </div>
                <p className="text-xs text-muted-foreground mt-3">
                    Enable or disable AI analysis per-client in each client&apos;s billing settings.
                </p>
            </CardContent>
        </Card>
    );
}

/** Nothing shows until Supabase's OAuth server is on, because nothing can connect before then. */
async function AssistantsCard() {
    const supabase = await createAuthClient();
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error?.code === 'feature_disabled') return null;
    if (error) console.error('Assistant list failed:', error.code ?? error.status ?? 'no response');

    return (
        <ConnectedAssistants
            serverUrl={mcpUrl()}
            initial={data?.map(({ client, granted_at }) => ({
                id: client.id,
                name: appName(client.name),
                connectedAt: granted_at,
            })) ?? null}
        />
    );
}

export const metadata: Metadata = { title: 'Settings' };

/** Mask a secret string for safe display: "...last4" or undefined.
 *  Handles both encrypted ("enc:...") and legacy plaintext values. */
function mask(value: string | undefined): string | undefined {
    if (!value) return undefined;
    try {
        const plain = decrypt(value) || value;
        return '...' + plain.slice(-4);
    } catch {
        return '...****';
    }
}

/** Strip all raw secrets from the agency object before passing to client components */
function sanitizeAgencyForClient(agency: Agency): Agency {
    const safeIntegrations: AgencyIntegrations | undefined = agency.integrations ? {
        ghl: agency.integrations.ghl ? {
            // Safe fields
            enabled: agency.integrations.ghl.enabled,
            auth_method: agency.integrations.ghl.auth_method,
            location_id: agency.integrations.ghl.location_id,
            oauth_location_id: agency.integrations.ghl.oauth_location_id,
            calling_window: agency.integrations.ghl.calling_window,
            trigger_config: agency.integrations.ghl.trigger_config ? {
                ...agency.integrations.ghl.trigger_config,
                webhook_secret: mask(agency.integrations.ghl.trigger_config.webhook_secret) ?? '',
            } : undefined,
            // Masked secrets
            api_key: mask(agency.integrations.ghl.api_key),
            // Strip OAuth tokens entirely (not shown in form, server deep-merge preserves them)
            access_token: undefined,
            refresh_token: undefined,
            expires_at: undefined,
        } : undefined,
        hubspot: agency.integrations.hubspot ? {
            enabled: agency.integrations.hubspot.enabled,
            portal_id: agency.integrations.hubspot.portal_id,
            trigger_config: agency.integrations.hubspot.trigger_config ? {
                ...agency.integrations.hubspot.trigger_config,
                webhook_secret: mask(agency.integrations.hubspot.trigger_config.webhook_secret) ?? '',
            } : undefined,
            access_token: undefined,
            refresh_token: undefined,
            expires_at: undefined,
        } : undefined,
        google_calendar: agency.integrations.google_calendar ? {
            enabled: agency.integrations.google_calendar.enabled,
            default_calendar_id: agency.integrations.google_calendar.default_calendar_id,
            default_calendar_name: agency.integrations.google_calendar.default_calendar_name,
            access_token: undefined,
            refresh_token: undefined,
            expires_at: undefined,
        } : undefined,
        slack: agency.integrations.slack ? {
            enabled: agency.integrations.slack.enabled,
            channel_name: agency.integrations.slack.channel_name,
            webhook_url: mask(agency.integrations.slack.webhook_url),
        } : undefined,
        calendly: agency.integrations.calendly ? {
            enabled: agency.integrations.calendly.enabled,
            user_uri: agency.integrations.calendly.user_uri,
            default_event_type_uri: agency.integrations.calendly.default_event_type_uri,
            api_token: mask(agency.integrations.calendly.api_token),
        } : undefined,
        api: agency.integrations.api ? {
            enabled: agency.integrations.api.enabled,
            default_agent_id: agency.integrations.api.default_agent_id,
            api_key: mask(agency.integrations.api.api_key),
        } : undefined,
    } : undefined;

    return {
        ...agency,
        retell_api_key: mask(agency.retell_api_key),
        vapi_api_key: mask(agency.vapi_api_key),
        vapi_public_key: mask(agency.vapi_public_key),
        bland_api_key: mask(agency.bland_api_key),
        elevenlabs_api_key: mask(agency.elevenlabs_api_key),
        integrations: safeIntegrations,
    };
}

export default async function SettingsPage() {
    const user = await requireAgencyAdmin();
    const safeAgency = sanitizeAgencyForClient(user.agency);
    const supabase = await createClient();

    // Resolve current tier for feature gating
    const currentTier = getAgencyTier(user.agency);

    // Fetch agents for integration defaults (API default agent selector)
    const { data: agents } = await supabase
        .from('agents')
        .select('id, name, provider')
        .eq('agency_id', user.agency.id)
        .order('name');

    // Prepare integration defaults data
    const rawApiConfig = user.agency.integrations?.api;
    const apiConfig = rawApiConfig ? {
        api_key: mask(rawApiConfig.api_key),
        enabled: rawApiConfig.enabled,
        default_agent_id: rawApiConfig.default_agent_id,
        webhook_url: rawApiConfig.webhook_url,
        webhook_signing_secret: rawApiConfig.webhook_signing_secret,
    } : undefined;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || '';
    const { ghl, hubspot, google_calendar, calendly, slack } = user.agency.integrations ?? {};
    const connectedIntegrations: Record<string, boolean> = {
        ghl: !!(ghl?.enabled && (ghl.access_token || ghl.api_key)),
        hubspot: !!(hubspot?.enabled && hubspot.access_token),
        google_calendar: !!(google_calendar?.enabled && google_calendar.access_token),
        calendly: !!(calendly?.enabled && (calendly.access_token || calendly.api_token)),
        slack: !!(slack?.enabled && (slack.access_token || slack.webhook_url)),
    };

    return (
        <div className="flex flex-col h-full">
            <Header
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <h1 className="text-lg font-semibold">Settings</h1>
                <PageTabs
                    label="Settings"
                    tabs={[
                        {
                            value: 'providers',
                            label: 'Voice providers',
                            content: (
                                <>
                                    <ProviderKeysForm agency={safeAgency} />
                                    <Suspense fallback={<BillingSkeleton />}>
                                        <AIUsageCard agencyId={user.agency.id} />
                                    </Suspense>
                                </>
                            ),
                        },
                        {
                            value: 'branding',
                            label: 'Branding',
                            content: (
                                <>
                                    <BrandingForm agency={safeAgency} />
                                    <CustomDomainSettings currentTier={currentTier} />
                                </>
                            ),
                        },
                        {
                            value: 'integrations',
                            label: 'Integrations',
                            content: (
                                <TierGate currentTier={currentTier} requiredFeature="crm_integrations" label="Integration Defaults">
                                    <Card>
                                        <CardHeader>
                                            <CardTitle className="flex items-center gap-2">
                                                <Plug className="h-5 w-5" />
                                                Integration Defaults
                                            </CardTitle>
                                            <CardDescription>
                                                Default CRM and tool connections inherited by all clients unless overridden
                                            </CardDescription>
                                        </CardHeader>
                                        <CardContent>
                                            <IntegrationsPage
                                                apiConfig={apiConfig}
                                                agents={agents || []}
                                                appUrl={appUrl}
                                                currentTier={currentTier}
                                                connectedIntegrations={connectedIntegrations}
                                                unavailable={unavailableIntegrations()}
                                            />
                                        </CardContent>
                                    </Card>
                                </TierGate>
                            ),
                        },
                        {
                            value: 'access',
                            label: 'Client access',
                            content: (
                                <ClientPermissionsEditor
                                    permissions={user.agency.default_client_permissions || DEFAULT_CLIENT_PERMISSIONS}
                                    agencyId={user.agency.id}
                                    isAgencyDefault={true}
                                />
                            ),
                        },
                        {
                            value: 'account',
                            label: 'Account',
                            content: (
                                <>
                                    {/* These belong to the person's own login, so hide them while impersonating */}
                                    {!user.isImpersonating && (
                                        <>
                                            <Suspense fallback={null}>
                                                <LoginEmailSection />
                                            </Suspense>
                                            <Suspense fallback={null}>
                                                <AssistantsCard />
                                            </Suspense>
                                        </>
                                    )}
                                    <DeleteAccountSection />
                                </>
                            ),
                        },
                    ]}
                />
            </div>
        </div>
    );
}
