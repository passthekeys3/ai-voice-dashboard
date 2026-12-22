/** Where users sign in and approve an assistant */
export function authServerUrl(): string {
    return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '')}/auth/v1`;
}

function appUrl(): string {
    return (process.env.NEXT_PUBLIC_APP_URL || 'https://buildvoiceai.com').trim().replace(/\/$/, '');
}

export const mcpUrl = () => `${appUrl()}/api/mcp`;
export const resourceMetadataUrl = () => `${appUrl()}/.well-known/oauth-protected-resource/api/mcp`;
