import type { Metadata } from 'next';

import { requireAgencyAdmin } from '@/lib/auth';
import { Header } from '@/components/dashboard/Header';
import { SectionTabs } from '@/components/dashboard/SectionTabs';
import { CallingHoursForm } from '@/components/dashboard/CallingHoursForm';
import { DEFAULT_CALLING_WINDOW } from '@/types/database';

export const metadata: Metadata = { title: 'Calling hours' };

export default async function CallingHoursPage() {
    const user = await requireAgencyAdmin();

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Calling hours"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />
            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <SectionTabs section="outbound" label="Outbound pages" />
                <CallingHoursForm initial={user.agency.calling_window ?? DEFAULT_CALLING_WINDOW} />
            </div>
        </div>
    );
}
