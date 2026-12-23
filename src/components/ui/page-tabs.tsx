'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface PageTab {
    value: string;
    label: string;
    content: React.ReactNode;
}

/**
 * Splits a long page into tabs. The open tab lives in `?tab=` so it survives a reload and
 * can be linked to. Every tab stays mounted, so switching never loses unsaved typing.
 */
export function PageTabs({ tabs, label }: { tabs: PageTab[]; label: string }) {
    const pathname = usePathname();
    const requested = useSearchParams().get('tab');
    const active = tabs.some((tab) => tab.value === requested) ? requested! : tabs[0].value;

    // On a phone the open tab can be outside the visible part of the row
    const row = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const tab = row.current?.querySelector<HTMLElement>('[role=tab][data-state=active]');
        if (!row.current || !tab) return;
        const offset = tab.getBoundingClientRect().left - row.current.getBoundingClientRect().left;
        row.current.scrollLeft += offset - (row.current.clientWidth - tab.offsetWidth) / 2;
    }, [active]);

    const open = (value: string) => {
        const params = new URLSearchParams(window.location.search);
        params.set('tab', value);
        window.history.replaceState(null, '', `${pathname}?${params}`);
    };

    return (
        <Tabs value={active} onValueChange={open} className="gap-4 sm:gap-6">
            {/* Scrolls sideways when the tabs don't fit a phone */}
            <div ref={row} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <TabsList aria-label={label}>
                    {tabs.map((tab) => (
                        <TabsTrigger key={tab.value} value={tab.value} className="px-3">{tab.label}</TabsTrigger>
                    ))}
                </TabsList>
            </div>
            {tabs.map((tab) => (
                <TabsContent
                    key={tab.value}
                    value={tab.value}
                    forceMount
                    className="space-y-4 sm:space-y-6 data-[state=inactive]:hidden"
                >
                    {tab.content}
                </TabsContent>
            ))}
        </Tabs>
    );
}
