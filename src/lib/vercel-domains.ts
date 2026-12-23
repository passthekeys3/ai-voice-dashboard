/**
 * Vercel Domains API Client
 * Programmatically add, remove, and check custom domains on the Vercel project.
 *
 * Required env vars:
 *   VERCEL_TOKEN       – Vercel API token (Settings → Tokens)
 *   VERCEL_PROJECT_ID  – The project ID (Settings → General → Project ID)
 *   VERCEL_TEAM_ID     – (optional) Team/org ID if the project belongs to a team
 */

const VERCEL_API = 'https://api.vercel.com';
const VERCEL_API_TIMEOUT = 10_000; // 10s timeout for Vercel API calls

function getConfig() {
    const token = process.env.VERCEL_TOKEN;
    const projectId = process.env.VERCEL_PROJECT_ID;
    const teamId = process.env.VERCEL_TEAM_ID; // optional

    if (!token || !projectId) {
        return null;
    }

    return { token, projectId, teamId };
}

interface VercelDomain {
    name: string;
    verified: boolean;
    configured?: boolean;
    gitBranch?: string | null;
    verification?: { type: string; domain: string; value: string; reason: string }[];
}

type Failure = { success: false; error: string };
type DomainResult = { success: true; domain: VercelDomain } | Failure;

/**
 * Check whether the Vercel Domains API is configured.
 * Returns false when VERCEL_TOKEN or VERCEL_PROJECT_ID is missing — callers
 * should treat domain operations as no-ops rather than hard errors.
 */
export function isVercelConfigured(): boolean {
    return getConfig() !== null;
}

/** One call about a domain. `answer` gets the reply; anything it doesn't handle becomes an error. */
async function askVercel<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    answer: (reply: { ok: boolean; status: number; code?: string; data: VercelDomain }) => T | undefined,
    body?: object,
): Promise<T | Failure> {
    const config = getConfig();
    if (!config) {
        return { success: false, error: 'Vercel API not configured (missing VERCEL_TOKEN or VERCEL_PROJECT_ID)' };
    }

    try {
        const url = new URL(path.replace(':project', config.projectId), VERCEL_API);
        if (config.teamId) url.searchParams.set('teamId', config.teamId);
        const res = await fetch(url.toString(), {
            method,
            headers: {
                Authorization: `Bearer ${config.token}`,
                ...(body && { 'Content-Type': 'application/json' }),
            },
            ...(body && { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(VERCEL_API_TIMEOUT),
        });
        // A removal answers with nothing useful
        const data = await res.json().catch((err) => { if (method === 'DELETE') return {}; throw err; });
        return answer({ ok: res.ok, status: res.status, code: data.error?.code, data })
            ?? { success: false, error: data.error?.message || `Vercel API error (${res.status})` };
    } catch (err) {
        console.error(`[vercel-domains] ${method} error:`, err instanceof Error ? err.message : 'Unknown error');
        return { success: false, error: 'Failed to communicate with Vercel API' };
    }
}

export async function addDomainToVercel(domain: string): Promise<DomainResult> {
    const name = domain.toLowerCase();
    return askVercel('POST', '/v10/projects/:project/domains', ({ ok, code, data }) => {
        if (ok) return { success: true, domain: data };
        // Already on this project is as good as added
        if (code === 'domain_already_exists') return { success: true, domain: { name, verified: true } };
    }, { name });
}

export async function removeDomainFromVercel(domain: string): Promise<{ success: true } | Failure> {
    return askVercel('DELETE', `/v9/projects/:project/domains/${domain.toLowerCase()}`, ({ ok, status }) =>
        // Not there means it is already removed
        (ok || status === 404 ? { success: true } : undefined));
}

export async function getDomainFromVercel(domain: string): Promise<DomainResult> {
    return askVercel('GET', `/v9/projects/:project/domains/${domain.toLowerCase()}`, ({ ok, data }) =>
        (ok ? { success: true, domain: data } : undefined));
}

/** Asks Vercel to run its own check that the domain points here */
export async function verifyDomainOnVercel(domain: string): Promise<DomainResult> {
    return askVercel('POST', `/v9/projects/:project/domains/${domain.toLowerCase()}/verify`, ({ ok, data }) =>
        (ok ? { success: true, domain: data } : undefined));
}
