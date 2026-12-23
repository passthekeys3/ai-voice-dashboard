'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
    LayoutDashboard,
    Bot,
    Phone,
    BarChart3,
    Users,
    Settings,
    LogOut,
    CreditCard,
    TestTube2,
    Megaphone,
    Radio,
    PhoneForwarded,
    Plug,
    Menu,
    X,
    Building2,
    BookOpen,
    Mail,
    UserRound,
    Workflow,
    type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { isNavActive, SECTIONS } from '@/lib/nav';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { useState } from 'react';
import {
    Sheet,
    SheetContent,
    SheetTitle,
    SheetClose,
} from '@/components/ui/sheet';
import * as VisuallyHidden from '@radix-ui/react-visually-hidden';

interface Branding {
    logo_url?: string;
    primary_color?: string;
    accent_color?: string;
    company_name?: string;
    support_email?: string;
    support_phone?: string;
    website_url?: string;
}

interface ClientPermissions {
    show_costs?: boolean;
    show_transcripts?: boolean;
    show_analytics?: boolean;
    allow_playback?: boolean;
    can_manage_integrations?: boolean;
}

interface SidebarProps {
    isAgencyAdmin: boolean;
    agencyName: string;
    branding?: Branding;
    permissions?: ClientPermissions;
    basePath?: string; // '/portal' for client users, undefined for agency
    isPlatformAdmin?: boolean;
    isImpersonating?: boolean;
}

interface NavItem {
    name: string;
    href: string;
    icon: LucideIcon;
    /** Other pages that belong to this entry */
    also?: string[];
}

interface NavGroup {
    label?: string;
    items: NavItem[];
}

const pagesIn = (section: keyof typeof SECTIONS) => SECTIONS[section].map((tab) => tab.href);

const agencyNavigation: NavGroup[] = [
    {
        items: [
            { name: 'Dashboard', href: '/', icon: LayoutDashboard },
            { name: 'Clients', href: '/clients', icon: Users },
        ],
    },
    {
        label: 'Build',
        items: [
            { name: 'Agents', href: '/agents', icon: Bot, also: ['/agent-builder'] },
            { name: 'Phone numbers', href: '/phone-numbers', icon: PhoneForwarded },
            { name: 'Workflows', href: '/workflows', icon: Workflow },
            { name: 'Testing', href: '/testing', icon: TestTube2, also: pagesIn('testing') },
        ],
    },
    {
        label: 'Calls',
        items: [
            { name: 'Call history', href: '/calls', icon: Phone },
            { name: 'Live calls', href: '/live', icon: Radio },
            { name: 'Outbound', href: '/campaigns', icon: Megaphone, also: pagesIn('outbound') },
        ],
    },
    {
        label: 'Results',
        items: [{ name: 'Analytics', href: '/analytics', icon: BarChart3, also: pagesIn('analytics') }],
    },
    {
        label: 'Account',
        items: [
            { name: 'Billing', href: '/billing', icon: CreditCard },
            { name: 'Settings', href: '/settings', icon: Settings },
        ],
    },
];

// Platform Agents (/admin/agents) is intentionally left out: direct URL only, still gated on the route
const platformAdminGroup: NavGroup = {
    label: 'Platform',
    items: [{ name: 'Managed accounts', href: '/admin/accounts', icon: Building2 }],
};

/** Few enough entries that a client needs no groups */
function portalNavigation(basePath: string, permissions?: ClientPermissions): NavGroup[] {
    const items: NavItem[] = [
        { name: 'Dashboard', href: '', icon: LayoutDashboard },
        { name: 'Agents', href: '/agents', icon: Bot },
        { name: 'Call history', href: '/calls', icon: Phone },
        { name: 'Live calls', href: '/live', icon: Radio },
        ...(permissions?.show_analytics === false ? [] : [{ name: 'Analytics', href: '/analytics', icon: BarChart3 }]),
        ...(permissions?.show_costs === false ? [] : [{ name: 'Billing', href: '/billing', icon: CreditCard }]),
        ...(permissions?.can_manage_integrations ? [{ name: 'Integrations', href: '/integrations', icon: Plug }] : []),
        { name: 'Account', href: '/account', icon: UserRound },
    ];
    return [{ items: items.map((item) => ({ ...item, href: `${basePath}${item.href}` })) }];
}

interface SidebarContentProps {
    isAgencyAdmin: boolean;
    displayName: string;
    branding?: Branding;
    sidebarColor: string;
    onNavigate?: () => void;
    permissions?: ClientPermissions;
    basePath?: string;
    isPlatformAdmin?: boolean;
}

function SidebarContent({
    isAgencyAdmin,
    displayName,
    branding,
    sidebarColor,
    onNavigate,
    permissions,
    basePath,
    isPlatformAdmin: isPlatformAdminProp,
}: SidebarContentProps) {
    const pathname = usePathname();

    const handleLogout = async () => {
        const supabase = createClient();
        await supabase.auth.signOut();
        window.location.href = '/login';
    };

    const groups = isAgencyAdmin
        ? [...agencyNavigation, ...(isPlatformAdminProp ? [platformAdminGroup] : [])]
        : portalNavigation(basePath || '/portal', permissions);

    return (
        <div
            className="flex h-full w-full flex-col text-white relative overflow-hidden"
            style={{ backgroundColor: sidebarColor }}
        >
            {/* Logo */}
            <div className="relative z-10 flex h-16 items-center px-6 border-b border-white/10">
                {branding?.logo_url ? (
                    <Image
                        src={branding.logo_url}
                        alt={displayName}
                        width={180}
                        height={32}
                        className="max-w-[180px] object-contain"
                        unoptimized
                    />
                ) : (
                    <span className="text-xl font-bold truncate text-white">{displayName}</span>
                )}
            </div>

            {/* Navigation */}
            <nav aria-label="Main navigation" className="relative z-10 flex-1 space-y-3 px-3 py-3 overflow-y-auto">
                {groups.map((group, index) => (
                    <div key={group.label ?? index} role={group.label ? 'group' : undefined} aria-label={group.label} className="space-y-0.5">
                        {group.label && (
                            <p aria-hidden="true" className="px-3 pb-0.5 text-xs font-medium text-white/60">{group.label}</p>
                        )}
                        {group.items.map((item) => {
                            const isActive = [item.href, ...(item.also ?? [])]
                                .some((href) => isNavActive(pathname, href, basePath || '/'));

                            return (
                                <Link
                                    key={item.name}
                                    href={item.href}
                                    onClick={onNavigate}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={cn(
                                        'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                                        isActive ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'
                                    )}
                                >
                                    <item.icon
                                        aria-hidden="true"
                                        className={cn('h-5 w-5 transition-colors', isActive ? 'text-white' : 'text-white/60 group-hover:text-white')}
                                    />
                                    {item.name}
                                </Link>
                            );
                        })}
                    </div>
                ))}
            </nav>

            {/* Contact & Logout */}
            <div className="relative z-10 border-t border-white/10 p-3 space-y-1">
                {basePath === '/portal' && (branding?.support_email || branding?.support_phone) && (
                    <div className="px-3 py-2 space-y-1 mb-1">
                        {branding.support_email && (
                            <a href={`mailto:${branding.support_email}`} className="flex items-center gap-2 text-xs text-white/50 hover:text-white/80 transition-colors truncate">
                                <Mail className="h-3.5 w-3.5 shrink-0" />
                                {branding.support_email}
                            </a>
                        )}
                        {branding.support_phone && (
                            <a href={`tel:${branding.support_phone}`} className="flex items-center gap-2 text-xs text-white/50 hover:text-white/80 transition-colors">
                                <Phone className="h-3.5 w-3.5 shrink-0" />
                                {branding.support_phone}
                            </a>
                        )}
                    </div>
                )}
                {basePath !== '/portal' && (
                <a
                    href="https://docs.buildvoiceai.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/70 hover:bg-white/10 hover:text-white transition-all duration-200"
                >
                    <BookOpen className="h-5 w-5 text-white/60 group-hover:text-white transition-colors duration-200" />
                    Documentation
                </a>
                )}
                <Button
                    variant="ghost"
                    className="group w-full justify-start text-white/70 hover:text-white hover:bg-white/10 transition-all duration-200"
                    onClick={handleLogout}
                >
                    <LogOut className="mr-3 h-5 w-5 transition-transform duration-200 group-hover:-translate-x-0.5" />
                    Log out
                </Button>
            </div>
        </div>
    );
}

export function Sidebar({ isAgencyAdmin, agencyName, branding, permissions, basePath, isPlatformAdmin: isPlatformAdminProp, isImpersonating }: SidebarProps) {
    const [mobileOpen, setMobileOpen] = useState(false);

    const displayName = branding?.company_name || agencyName;
    const sidebarColor = branding?.primary_color || '#0f172a';

    return (
        <>
            {/* Mobile Header */}
            <div
                className={cn(
                    'md:hidden fixed left-0 right-0 z-40 flex h-14 items-center gap-4 px-4 border-b',
                    isImpersonating ? 'top-10' : 'top-0',
                )}
                style={{ backgroundColor: sidebarColor }}
            >
                <Button
                    variant="ghost"
                    size="icon"
                    className="text-white hover:bg-white/10"
                    onClick={() => setMobileOpen(true)}
                    aria-label="Open menu"
                >
                    <Menu className="h-6 w-6" />
                </Button>
                <div className="flex items-center">
                    {branding?.logo_url ? (
                        <Image
                            src={branding.logo_url}
                            alt={displayName}
                            width={140}
                            height={28}
                            className="max-w-[140px] object-contain"
                            unoptimized
                        />
                    ) : (
                        <span className="text-lg font-bold text-white truncate">
                            {displayName}
                        </span>
                    )}
                </div>
            </div>

            {/* Mobile Sheet Sidebar */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetContent
                    side="left"
                    className="p-0 w-64 border-0 [&>button]:hidden"
                    style={{ backgroundColor: sidebarColor }}
                >
                    <VisuallyHidden.Root>
                        <SheetTitle>Navigation Menu</SheetTitle>
                    </VisuallyHidden.Root>
                    {/* Custom close button for dark background */}
                    <SheetClose className="absolute top-4 right-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-white/20 z-10">
                        <X className="h-5 w-5 text-white" />
                        <span className="sr-only">Close</span>
                    </SheetClose>
                    <SidebarContent
                        isAgencyAdmin={isAgencyAdmin}
                        displayName={displayName}
                        branding={branding}
                        sidebarColor={sidebarColor}
                        onNavigate={() => setMobileOpen(false)}
                        permissions={permissions}
                        basePath={basePath}
                        isPlatformAdmin={isPlatformAdminProp}
                    />
                </SheetContent>
            </Sheet>

            {/* Desktop Sidebar */}
            <div className="hidden md:block w-64 flex-shrink-0">
                <SidebarContent
                    isAgencyAdmin={isAgencyAdmin}
                    displayName={displayName}
                    branding={branding}
                    sidebarColor={sidebarColor}
                    permissions={permissions}
                    basePath={basePath}
                    isPlatformAdmin={isPlatformAdminProp}
                />
            </div>
        </>
    );
}
