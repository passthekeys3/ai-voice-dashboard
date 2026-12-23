import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Toaster } from "@/components/ui/sonner";
import { getAgencyFromDomain } from "@/lib/getAgencyFromDomain";
import "./globals.css";

const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
});

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#ffffff' },
        { media: '(prefers-color-scheme: dark)', color: '#020617' },
    ],
};

// Default metadata for the platform
const DEFAULT_METADATA: Metadata = {
    metadataBase: new URL('https://buildvoiceai.com'),
    title: "Voice AI Dashboard",
    description: "White-label voice AI agency dashboard",
    // icons come from src/app/icon.svg and apple-icon.tsx. favicon.ico is in public/ because Next
    // lists src/app/favicon.ico first on every page, ahead of an agency's own.
};

// Generate dynamic metadata based on agency branding
export async function generateMetadata(): Promise<Metadata> {
    try {
        const headersList = await headers();
        const host = headersList.get("host") || "localhost";

        const agency = await getAgencyFromDomain(host);

        if (agency) {
            const branding = agency.branding ?? {};
            const title = branding.company_name || agency.name || DEFAULT_METADATA.title;
            // Clients see this when a link is shared, so it must not say the product is white-label
            const description = branding.tagline || `Sign in to ${title}`;

            return {
                metadataBase: new URL('https://buildvoiceai.com'),
                title: {
                    default: title as string,
                    template: `%s | ${title}`,
                },
                description,
                // Never our icon on an agency's domain: 'data:,' is a blank one
                icons: { icon: branding.favicon_url || branding.logo_url || 'data:,' },
                openGraph: {
                    title: title as string,
                    description,
                    siteName: title as string,
                    images: branding.logo_url ? [branding.logo_url] : undefined,
                },
            };
        }

        return DEFAULT_METADATA;
    } catch {
        // Fallback to default metadata on any error
        return DEFAULT_METADATA;
    }
}

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
            <body className={`${inter.variable} font-sans antialiased`}>
                <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
                    {children}
                    <Toaster position="bottom-right" richColors closeButton />
                    <Analytics />
                    <SpeedInsights />
                </ThemeProvider>
            </body>
        </html>
    );
}
