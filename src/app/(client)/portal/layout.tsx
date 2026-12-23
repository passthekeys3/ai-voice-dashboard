import { requireAuth, isClientUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { BackgroundSync } from '@/components/dashboard/BackgroundSync';
import { getUserPermissions } from '@/lib/permissions';
import { AccentColour } from '@/components/AccentColour';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { renderableCustomCss } from '@/lib/branding/custom-css';

export default async function ClientLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const user = await requireAuth();

    // Agency users should use the main dashboard
    if (!isClientUser(user)) {
        redirect('/');
    }

    const permissions = getUserPermissions(user);

    // Use client branding if set, fall back to agency branding
    const branding = user.client?.branding
        ? { ...user.agency.branding, ...user.client.branding }
        : user.agency.branding;

    // Agency-supplied portal CSS, re-checked at render time
    const customCss = renderableCustomCss(branding?.custom_css);

    const displayName = user.client?.branding?.company_name
        || user.client?.name
        || user.agency.name;

    return (
        <div className="flex h-screen bg-slate-50 dark:bg-slate-950" data-portal="client">
            <AccentColour colour={branding?.accent_color} />
            {customCss && (
                <style data-agency-css dangerouslySetInnerHTML={{ __html: customCss }} />
            )}
            <Sidebar
                isAgencyAdmin={false}
                agencyName={displayName}
                branding={branding}
                permissions={permissions}
                basePath="/portal"
            />
            <main className="flex-1 overflow-auto pt-14 md:pt-0">
                <BackgroundSync />
                <ErrorBoundary>
                    {children}
                </ErrorBoundary>
            </main>
        </div>
    );
}
