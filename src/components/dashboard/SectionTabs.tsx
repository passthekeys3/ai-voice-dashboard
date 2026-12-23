'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { SECTIONS } from '@/lib/nav';
import { cn } from '@/lib/utils';

interface SectionTabsProps {
    section: keyof typeof SECTIONS;
    label: string;
    /** Query parameters the pages share, so a chosen period or client survives switching */
    keep?: string[];
}

/** Tabs between the pages that share a menu entry. Looks like `PageTabs`, but each tab is a page. */
export function SectionTabs({ section, label, keep = [] }: SectionTabsProps) {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const activeTab = useRef<HTMLAnchorElement>(null);

    // On a narrow phone the tabs scroll sideways, so start with the current one in view
    useEffect(() => {
        const tab = activeTab.current;
        const nav = tab?.closest('nav');
        if (!tab || !nav) return;
        const overhang = tab.getBoundingClientRect().right - nav.getBoundingClientRect().right;
        if (overhang > 0) nav.scrollLeft += overhang + 16;
    }, [pathname]);

    const shared = new URLSearchParams();
    for (const key of keep) {
        const value = searchParams.get(key);
        if (value) shared.set(key, value);
    }
    const query = shared.size > 0 ? `?${shared}` : '';

    return (
        <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
            <div className="inline-flex h-9 items-center rounded-lg bg-muted p-[3px] text-muted-foreground">
                {SECTIONS[section].map((tab) => {
                    const active = pathname === tab.href;
                    return (
                        <Link
                            key={tab.href}
                            ref={active ? activeTab : undefined}
                            href={`${tab.href}${query}`}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                                'inline-flex h-full items-center whitespace-nowrap rounded-md border border-transparent px-2 text-sm font-medium transition-colors sm:px-3',
                                active
                                    ? 'bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30'
                                    : 'hover:text-foreground',
                            )}
                        >
                            {tab.label}
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
}
