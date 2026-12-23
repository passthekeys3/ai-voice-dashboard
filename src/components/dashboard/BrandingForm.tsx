'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { Eye, Palette, Mail, Phone, Globe, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { HEX_COLOR_PATTERN } from '@/lib/validation';
import { accentColours, STANDARD_BUTTON } from '@/lib/branding/accent';
import type { Agency } from '@/types';
import { errorText } from '@/lib/error-text';

export function BrandingForm({ agency }: { agency: Agency }) {
    const router = useRouter();
    const [showPreview, setShowPreview] = useState(false);
    const [savingBranding, setSavingBranding] = useState(false);
    const [brandingSaved, setBrandingSaved] = useState(false);
    const [brandingError, setBrandingError] = useState<string | null>(null);
    const [formData, setFormData] = useState({
        name: agency.name,
        companyName: agency.branding?.company_name || '',
        primaryColor: agency.branding?.primary_color || '#0f172a',
        accentColor: agency.branding?.accent_color || '',
        logoUrl: agency.branding?.logo_url || '',
        faviconUrl: agency.branding?.favicon_url || '',
        tagline: agency.branding?.tagline || '',
        loginMessage: agency.branding?.login_message || '',
        footerText: agency.branding?.footer_text || '',
        customCss: agency.branding?.custom_css || '',
        websiteUrl: agency.branding?.website_url || '',
        supportEmail: agency.branding?.support_email || '',
        supportPhone: agency.branding?.support_phone || '',
    });

    const previewButton = accentColours(formData.accentColor)?.light;

    const handleSaveBranding = async () => {
        setSavingBranding(true);
        setBrandingSaved(false);
        setBrandingError(null);

        const validationError = validateBranding();
        if (validationError) {
            setBrandingError(validationError);
            setSavingBranding(false);
            return;
        }

        try {
            const response = await fetch('/api/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: formData.name,
                    branding: {
                        ...agency.branding,
                        company_name: formData.companyName,
                        primary_color: formData.primaryColor,
                        accent_color: formData.accentColor,
                        logo_url: formData.logoUrl,
                        favicon_url: formData.faviconUrl,
                        tagline: formData.tagline,
                        login_message: formData.loginMessage,
                        footer_text: formData.footerText,
                        custom_css: formData.customCss,
                        website_url: formData.websiteUrl,
                        support_email: formData.supportEmail,
                        support_phone: formData.supportPhone,
                    },
                }),
            });

            if (!response.ok) {
                const data = await response.json();
                setBrandingError(errorText(data, 'Failed to save branding'));
                return;
            }

            setBrandingSaved(true);
            toast.success('Branding saved');
            // Refresh server data so the new theme/branding takes effect immediately
            router.refresh();
        } catch {
            setBrandingError('An unexpected error occurred');
        } finally {
            setSavingBranding(false);
        }
    };

    const validateBranding = (): string | null => {
        if (formData.primaryColor && !HEX_COLOR_PATTERN.test(formData.primaryColor)) {
            return 'Primary color must be a valid hex color (e.g. #0f172a)';
        }
        if (formData.accentColor && !HEX_COLOR_PATTERN.test(formData.accentColor)) {
            return 'Accent color must be a valid hex color (e.g. #3b82f6), or empty for the standard buttons';
        }

        const urlFields = [
            { value: formData.logoUrl, label: 'Logo URL' },
            { value: formData.faviconUrl, label: 'Favicon URL' },
            { value: formData.websiteUrl, label: 'Website URL' },
        ];
        for (const field of urlFields) {
            if (field.value) {
                try {
                    new URL(field.value);
                } catch {
                    return `${field.label} must be a valid URL (e.g. https://example.com)`;
                }
            }
        }

        if (formData.supportEmail) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(formData.supportEmail)) {
                return 'Support email must be a valid email address';
            }
        }

        return null;
    };

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            <Palette className="h-5 w-5" />
                            Branding
                        </CardTitle>
                        <CardDescription>
                            Customize how your platform appears to clients
                        </CardDescription>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowPreview(!showPreview)}
                    >
                        <Eye className="h-4 w-4 mr-2" />
                        {showPreview ? 'Hide Preview' : 'Show Preview'}
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="space-y-6">
                {/* Live Preview */}
                {showPreview && (
                    <div className="rounded-lg border overflow-hidden">
                        <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs text-muted-foreground flex items-center gap-2">
                            <Eye className="h-3 w-3" />
                            Live Preview - Login Page
                        </div>
                        <div
                            className="p-8 flex flex-col items-center justify-center min-h-[300px] bg-slate-50 dark:bg-slate-900"
                        >
                            {/* Header Preview */}
                            <div className="text-center mb-6">
                                {formData.logoUrl ? (
                                    <div className="h-12 mb-2">
                                        <Image
                                            src={formData.logoUrl}
                                            alt="Logo"
                                            width={200}
                                            height={50}
                                            className="h-12 w-auto object-contain mx-auto"
                                            unoptimized
                                        />
                                    </div>
                                ) : (
                                    <h2
                                        className="text-2xl font-bold mb-2"
                                        style={{ color: formData.primaryColor }}
                                    >
                                        {formData.companyName || formData.name || 'Your Company'}
                                    </h2>
                                )}
                                {formData.tagline && (
                                    <p className="text-sm text-slate-500">{formData.tagline}</p>
                                )}
                            </div>

                            {/* Login Message Preview */}
                            {formData.loginMessage && (
                                <div
                                    className="mb-4 p-3 rounded-lg text-center text-sm max-w-sm"
                                    style={{
                                        backgroundColor: `${formData.primaryColor}10`,
                                        borderColor: `${formData.primaryColor}30`,
                                        borderWidth: 1,
                                    }}
                                >
                                    {formData.loginMessage}
                                </div>
                            )}

                            {/* Card Preview */}
                            <div className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-lg shadow-md p-6 space-y-4">
                                <div className="space-y-2">
                                    <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-16" />
                                    <div className="h-10 bg-slate-100 dark:bg-slate-700/60 rounded" />
                                </div>
                                <div className="space-y-2">
                                    <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-20" />
                                    <div className="h-10 bg-slate-100 dark:bg-slate-700/60 rounded" />
                                </div>
                                <div
                                    className="h-10 rounded flex items-center justify-center text-sm font-medium"
                                    style={{ backgroundColor: previewButton?.button ?? STANDARD_BUTTON, color: previewButton?.buttonText ?? '#ffffff' }}
                                >
                                    Sign In
                                </div>
                            </div>

                            {/* Footer Preview */}
                            <p className="text-xs text-slate-400 dark:text-slate-500 mt-6">
                                {formData.footerText || `© ${new Date().getFullYear()} ${formData.companyName || formData.name || 'Your Company'}`}
                            </p>
                        </div>

                        {/* Sidebar Preview */}
                        <div className="border-t">
                            <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs text-muted-foreground flex items-center gap-2">
                                <Eye className="h-3 w-3" />
                                Sidebar Preview
                            </div>
                            <div className="flex">
                                <div
                                    className="w-64 p-4 text-white min-h-[120px]"
                                    style={{ backgroundColor: formData.primaryColor }}
                                >
                                    {formData.logoUrl ? (
                                        <div className="h-8 mb-4">
                                            <Image
                                                src={formData.logoUrl}
                                                alt="Logo"
                                                width={150}
                                                height={32}
                                                className="h-8 w-auto object-contain brightness-0 invert"
                                                unoptimized
                                            />
                                        </div>
                                    ) : (
                                        <div className="font-semibold mb-4">
                                            {formData.companyName || formData.name || 'Your Company'}
                                        </div>
                                    )}
                                    <div className="space-y-2 text-sm opacity-80">
                                        <div className="flex items-center gap-2">
                                            <div className="w-4 h-4 bg-white/20 rounded" />
                                            Dashboard
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className="w-4 h-4 bg-white/20 rounded" />
                                            Calls
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className="w-4 h-4 bg-white/20 rounded" />
                                            Agents
                                        </div>
                                    </div>
                                </div>
                                <div className="flex-1 bg-slate-50 dark:bg-slate-900 p-4 text-slate-400 dark:text-slate-500 text-sm">
                                    Main content area
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Identity */}
                <div className="space-y-4">
                    <h4 className="text-sm font-medium text-muted-foreground">Identity</h4>
                    <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="name">Agency Name</Label>
                            <Input
                                id="name"
                                value={formData.name}
                                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="companyName">Display Name</Label>
                            <Input
                                id="companyName"
                                value={formData.companyName}
                                onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                                placeholder="Shown to clients"
                            />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="tagline">Tagline</Label>
                        <Input
                            id="tagline"
                            value={formData.tagline}
                            onChange={(e) => setFormData({ ...formData, tagline: e.target.value })}
                            placeholder="Your company's tagline or slogan"
                        />
                    </div>
                </div>

                <Separator />

                {/* Colors */}
                <div className="space-y-4">
                    <h4 className="text-sm font-medium text-muted-foreground">Colors</h4>
                    <div className="grid gap-4 md:grid-cols-3">
                        <div className="space-y-2">
                            <Label htmlFor="primaryColor">Primary (Sidebar)</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="primaryColor"
                                    type="color"
                                    value={formData.primaryColor}
                                    onChange={(e) => setFormData({ ...formData, primaryColor: e.target.value })}
                                    className="w-12 h-10 p-1"
                                />
                                <Input
                                    value={formData.primaryColor}
                                    onChange={(e) => setFormData({ ...formData, primaryColor: e.target.value })}
                                    className="flex-1"
                                    aria-label="Primary color hex value"
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="accentColor">Accent (Buttons)</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="accentColor"
                                    type="color"
                                    value={formData.accentColor || STANDARD_BUTTON}
                                    onChange={(e) => setFormData({ ...formData, accentColor: e.target.value })}
                                    className="w-12 h-10 p-1"
                                />
                                <Input
                                    value={formData.accentColor}
                                    onChange={(e) => setFormData({ ...formData, accentColor: e.target.value })}
                                    className="flex-1"
                                    placeholder="Standard"
                                    aria-label="Accent color hex value"
                                />
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Buttons and links in your dashboard, client portal and login page. Leave empty for the standard black.
                            </p>
                        </div>
                    </div>
                </div>

                <Separator />

                {/* Logos */}
                <div className="space-y-4">
                    <h4 className="text-sm font-medium text-muted-foreground">Logos & Icons</h4>
                    <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="logoUrl">Logo URL</Label>
                            <div className="space-y-2">
                                <Input
                                    id="logoUrl"
                                    value={formData.logoUrl}
                                    onChange={(e) => setFormData({ ...formData, logoUrl: e.target.value })}
                                    placeholder="https://example.com/logo.png"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Recommended: 200x50px, PNG or SVG
                                </p>
                                {formData.logoUrl && (
                                    <div className="w-full h-12 rounded border bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                                        <Image
                                            src={formData.logoUrl}
                                            alt="Logo preview"
                                            width={128}
                                            height={48}
                                            className="max-w-full max-h-full object-contain"
                                            unoptimized
                                            onError={(e) => e.currentTarget.style.display = 'none'}
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="faviconUrl">Favicon URL</Label>
                            <div className="space-y-2">
                                <Input
                                    id="faviconUrl"
                                    value={formData.faviconUrl}
                                    onChange={(e) => setFormData({ ...formData, faviconUrl: e.target.value })}
                                    placeholder="https://example.com/favicon.ico"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Recommended: 32x32px, ICO or PNG
                                </p>
                                {formData.faviconUrl && (
                                    <div className="w-8 h-8 rounded border bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                                        <Image
                                            src={formData.faviconUrl}
                                            alt="Favicon preview"
                                            width={32}
                                            height={32}
                                            className="w-full h-full object-contain"
                                            unoptimized
                                            onError={(e) => e.currentTarget.style.display = 'none'}
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <Separator />

                {/* Custom Text */}
                <div className="space-y-4">
                    <h4 className="text-sm font-medium text-muted-foreground">Custom Text</h4>
                    <div className="space-y-2">
                        <Label htmlFor="loginMessage">Login Page Message</Label>
                        <Textarea
                            id="loginMessage"
                            value={formData.loginMessage}
                            onChange={(e) => setFormData({ ...formData, loginMessage: e.target.value })}
                            placeholder="Welcome message shown on the login page"
                            rows={2}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="footerText">Footer Text</Label>
                        <Input
                            id="footerText"
                            value={formData.footerText}
                            onChange={(e) => setFormData({ ...formData, footerText: e.target.value })}
                            placeholder={`© ${new Date().getFullYear()} Your Company Name`}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="customCss">Client Portal CSS (advanced)</Label>
                        <Textarea
                            id="customCss"
                            value={formData.customCss}
                            onChange={(e) => setFormData({ ...formData, customCss: e.target.value })}
                            placeholder={'/* Applies to your clients\' portal only */\n.rounded-xl { border-radius: 4px; }'}
                            rows={5}
                            className="font-mono text-xs"
                            maxLength={10000}
                        />
                        <p className="text-xs text-muted-foreground">
                            Fine-tune how the client portal looks beyond logo and colours. Up to 10,000 characters; @import,
                            HTML and non-https urls are not allowed.
                        </p>
                    </div>
                </div>

                <Separator />

                {/* Contact Info */}
                <div className="space-y-4">
                    <h4 className="text-sm font-medium text-muted-foreground">Contact Information</h4>
                    <div className="grid gap-4 md:grid-cols-3">
                        <div className="space-y-2">
                            <Label htmlFor="websiteUrl" className="flex items-center gap-1">
                                <Globe className="h-3 w-3" />
                                Website
                            </Label>
                            <Input
                                id="websiteUrl"
                                value={formData.websiteUrl}
                                onChange={(e) => setFormData({ ...formData, websiteUrl: e.target.value })}
                                placeholder="https://yourcompany.com"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="supportEmail" className="flex items-center gap-1">
                                <Mail className="h-3 w-3" />
                                Support Email
                            </Label>
                            <Input
                                id="supportEmail"
                                type="email"
                                value={formData.supportEmail}
                                onChange={(e) => setFormData({ ...formData, supportEmail: e.target.value })}
                                placeholder="support@yourcompany.com"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="supportPhone" className="flex items-center gap-1">
                                <Phone className="h-3 w-3" />
                                Support Phone
                            </Label>
                            <Input
                                id="supportPhone"
                                type="tel"
                                value={formData.supportPhone}
                                onChange={(e) => setFormData({ ...formData, supportPhone: e.target.value })}
                                placeholder="+1 (555) 123-4567"
                            />
                        </div>
                    </div>
                </div>

                <Separator />

                {brandingError && (
                    <div className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 rounded-md">
                        {brandingError}
                    </div>
                )}

                <div className="flex justify-end">
                    <Button
                        onClick={handleSaveBranding}
                        disabled={savingBranding}
                        variant={brandingSaved ? 'outline' : 'default'}
                    >
                        {savingBranding ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Saving...
                            </>
                        ) : brandingSaved ? (
                            <>
                                <CheckCircle2 className="h-4 w-4 mr-2 text-green-500" />
                                Saved
                            </>
                        ) : (
                            'Save branding'
                        )}
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
}
