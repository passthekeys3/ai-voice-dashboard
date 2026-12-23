import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let kept: Record<string, string>;
const signOutOnServer = vi.fn();
let missing = false;
vi.mock('./client', () => ({
    createClient: () => {
        if (missing) throw new Error('Failed to load chunk');
        return { auth: { signOut: signOutOnServer } };
    },
}));
const { signOut } = await import('./on-demand');

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    kept = { 'sb-abc-auth-token.0': 'x', 'sb-abc-auth-token.1': 'y', theme: 'dark' };
    vi.stubGlobal('document', {
        get cookie() { return Object.entries(kept).map(([name, value]) => `${name}=${value}`).join('; '); },
        set cookie(text: string) { if (text.includes('max-age=0')) delete kept[text.split('=')[0]]; },
    });
});
afterEach(() => vi.unstubAllGlobals());

it.each([
    ['works', () => { missing = false; signOutOnServer.mockResolvedValue({ error: null }); }],
    ['is refused', () => { missing = false; signOutOnServer.mockResolvedValue({ error: new Error('offline') }); }],
    ['cannot be downloaded', () => { missing = true; }],
])('leaves nobody signed in when the server sign-out %s', async (_when, set) => {
    set();
    await signOut();
    expect(kept).toEqual({ theme: 'dark' });
});
