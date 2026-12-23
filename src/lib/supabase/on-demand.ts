/**
 * The Supabase browser client, downloaded only when something needs it. It is about 60 KB, and most
 * signed-in pages only use it to sign out or search. Pages that need it straight away import
 * './client' instead.
 */
export async function loadClient() {
    const { createClient } = await import('./client');
    return createClient();
}

export async function signOut() {
    const supabase = await loadClient();
    await supabase.auth.signOut();
}
