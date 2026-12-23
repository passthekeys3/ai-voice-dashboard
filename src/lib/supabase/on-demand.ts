/**
 * The Supabase browser client, downloaded only when something needs it. It is about 60 KB, and most
 * signed-in pages only use it to sign out or search. Pages that need it straight away import
 * './client' instead.
 */
export async function loadClient() {
    const { createClient } = await import('./client');
    return createClient();
}

/**
 * Signs out here even if Supabase can't be reached, or if the site was updated since this tab
 * opened and the client can no longer be downloaded.
 */
export async function signOut() {
    try {
        const supabase = await loadClient();
        await supabase.auth.signOut();
    } catch (error) {
        console.error('Sign-out could not reach the server:', error instanceof Error ? error.message : 'Unknown error');
    }
    for (const cookie of document.cookie.split('; ')) {
        const name = cookie.split('=')[0];
        if (/^sb-.+-auth-token/.test(name)) document.cookie = `${name}=; path=/; max-age=0`;
    }
}
