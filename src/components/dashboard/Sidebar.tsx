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
    FlaskConical,
    TestTube2,
    Lightbulb,
    CalendarClock,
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
    Sparkles,
    Workflow,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { isNavActive } from '@/lib/nav';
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

const navigation = [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard },
    { name: 'Agents', href: '/agents', icon: Bot },
    { name: 'Calls', href: '/calls', icon: Phone },
    { name: 'Live', href: '/live', icon: Radio },
    { name: 'Analytics', href: '/analytics', icon: BarChart3 },
    { name: 'Billing', href: '/billing', icon: CreditCard },
];

// Shown right after Agents, for agency admins only
const agentBuilderLink = { name: 'Agent Builder', href: '/agent-builder', icon: Sparkles };

const adminNavigation = [
    { name: 'Clients', href: '/clients', icon: Users },
    { name: 'Numbers', href: '/phone-numbers', icon: PhoneForwarded },
    { name: 'Scheduled', href: '/scheduled-calls', icon: CalendarClock },
    { name: 'Campaigns', href: '/campaigns', icon: Megaphone },
    { name: 'Workflows', href: '/workflows', icon: Workflow },
    { name: 'Insights', href: '/insights', icon: Lightbulb },
    { name: 'Experiments', href: '/experiments', icon: FlaskConical },
    { name: 'Testing', href: '/testing', icon: TestTube2 },
    { name: 'Settings', href: '/settings', icon: Settings },
];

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

    // Filter navigation based on permissions for non-admin users
    const filteredNavigation = isAgencyAdmin
        ? navigation
        : navigation.filter((item) => {
            // Hide Analytics if permission is disabled
            if (item.href === '/analytics' && permissions?.show_analytics === false) {
                return false;
            }
            // Hide Billing/costs if permission is disabled
            if (item.href === '/billing' && permissions?.show_costs === false) {
                return false;
            }
            return true;
        });

    // Add Integrations to portal navigation when client has permission
    if (!isAgencyAdmin && permissions?.can_manage_integrations) {
        filteredNavigation.push({ name: 'Integrations', href: '/integrations', icon: Plug });
    }

    if (basePath === '/portal') {
        filteredNavigation.push({ name: 'Account', href: '/account', icon: UserRound });
    }

    const combinedNavigation = isAgencyAdmin
        ? [...filteredNavigation.flatMap((item) => (item.href === '/agents' ? [item, agentBuilderLink] : [item])), ...adminNavigation]
        : filteredNavigation;

    // Add admin links for platform admins who are also agency admins
    if (isPlatformAdminProp && isAgencyAdmin) {
        combinedNavigation.push({ name: 'Managed', href: '/admin/accounts', icon: Building2 });
        // Platform Agents (/admin/agents) is intentionally hidden from sidebar —
        // accessible by direct URL only. Still gated by isPlatformAdmin on the route.
    }

    // Apply basePath prefix for client portal navigation
    const allNavigation = basePath
        ? combinedNavigation.map(item => ({
            ...item,
            href: item.href === '/' ? basePath : `${basePath}${item.href}`,
        }))
        : combinedNavigation;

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
            <nav aria-label="Main navigation" className="relative z-10 flex-1 space-y-1 px-3 py-4 overflow-y-auto">
                {allNavigation.map((item) => {
                    const isActive = isNavActive(pathname, item.href, basePath || '/');

                    return (
                        <Link
                            key={item.name}
                            href={item.href}
                            onClick={onNavigate}
                            aria-current={isActive ? 'page' : undefined}
                            className={cn(
                                'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200',
                                isActive
                                    ? 'bg-white/15 text-white shadow-sm'
                                    : 'text-white/70 hover:bg-white/10 hover:text-white hover:translate-x-0.5'
                            )}
                        >
                            {/* Active indicator */}
                            <span
                                className={cn(
                                    'absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full transition-all duration-200',
                                    isActive
                                        ? 'h-6 bg-white shadow-[0_0_8px_rgba(255,255,255,0.4)]'
                                        : 'h-0 bg-white/50 group-hover:h-4'
                                )}
                            />
                            <item.icon className={cn(
                                'h-5 w-5 transition-all duration-200',
                                isActive
                                    ? 'text-white'
                                    : 'text-white/60 group-hover:text-white group-hover:scale-110'
                            )} />
                            <span className="transition-colors duration-200">{item.name}</span>
                        </Link>
                    );
                })}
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
