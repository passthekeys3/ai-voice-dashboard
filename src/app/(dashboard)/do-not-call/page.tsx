import type { Metadata } from 'next';

import { requireAgencyAdmin } from '@/lib/auth';
import { Header } from '@/components/dashboard/Header';
import { DoNotCallManager } from '@/components/dashboard/DoNotCallManager';

export const metadata: Metadata = { title: 'Do-not-call list' };

export default async function DoNotCallPage() {
    const user = await requireAgencyAdmin();

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Do-not-call list"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />
            <div className="flex-1 p-4 sm:p-6 overflow-auto">
                <DoNotCallManager />
            </div>
        </div>
    );
}
