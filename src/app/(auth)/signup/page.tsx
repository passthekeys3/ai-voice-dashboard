'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Mail, Eye, EyeOff, ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { GoogleIcon } from '@/components/icons/GoogleIcon';
import { ResendVerificationButton } from '@/components/auth/ResendVerificationButton';
import { TermsNote } from '@/components/auth/TermsNote';
import { SignupIntentNote } from '@/components/auth/SignupIntentNote';
import { forgetIntent, planFromSearch, readIntent, rememberIntent, type SignupIntent } from '@/lib/onboarding/signup-intent';
import { errorText } from '@/lib/error-text';

export default function SignupPage() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [fullName, setFullName] = useState('');
    const [agencyName, setAgencyName] = useState('');
    const [promoCode, setPromoCode] = useState('');
    const [showPromo, setShowPromo] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [accountExists, setAccountExists] = useState(false);
    const [success, setSuccess] = useState(false);
    const [emailFailed, setEmailFailed] = useState(false);
    const [loading, setLoading] = useState(false);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [formLoadedAt] = useState(() => Date.now());
    const [intent, setIntent] = useState<SignupIntent>({});
    const router = useRouter();

    // Only the browser knows these, so read them after the first render. Storing the plan
    // keeps it through Google sign-up, which leaves this page.
    useEffect(() => {
        const plan = planFromSearch(window.location.search);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setIntent(plan ? rememberIntent({ plan_choice: plan }) : readIntent());
    }, []);

    const handleSignup = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setAccountExists(false);

        if (password.length < 8) {
            setError('Password must be at least 8 characters');
            return;
        }

        if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
            setError('Password must include uppercase, lowercase, and a number');
            return;
        }

        setLoading(true);

        try {
            // Read honeypot field — if filled, it's a bot
            const honeypot = (document.getElementById('company_website') as HTMLInputElement)?.value;
            // Time elapsed since form loaded (bots submit in < 3 seconds)
            const elapsed = Math.floor((Date.now() - formLoadedAt) / 1000);

            const response = await fetch('/api/auth/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email, password, fullName, agencyName, intent,
                    ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
                    ...(honeypot ? { _hp: honeypot } : {}),
                    _t: elapsed,
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                setError(errorText(data, 'Failed to create account'));
                setAccountExists(Boolean(data.accountExists));
                return;
            }

            forgetIntent(); // saved with the account now

            // If email verification was skipped, redirect to login immediately
            if (data.skipVerification) {
                router.push('/login?message=account_created');
                return;
            }

            // Otherwise show "check your email" screen
            setEmailFailed(Boolean(data.verificationEmailFailed));
            setSuccess(true);
        } catch {
            setError('An unexpected error occurred');
        } finally {
            setLoading(false);
        }
    };

    if (success) {
        return (
            <Card className="w-full max-w-md text-center">
                <CardContent className="pt-6">
                    <div className="mx-auto w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-6">
                        <Mail className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <h1 className="text-2xl font-bold tracking-tight">
                        {emailFailed ? 'Account created' : 'Check your email'}
                    </h1>
                    {emailFailed ? (
                        <p className="text-muted-foreground mt-2 text-base">
                            We couldn&apos;t send the verification email to <strong>{email}</strong>.
                            Use the button below to send it again.
                        </p>
                    ) : (
                        <>
                            <p className="text-muted-foreground mt-2 text-base">
                                We&apos;ve sent a verification link to <strong>{email}</strong>.
                                Click the link to activate your account.
                            </p>
                            <p className="text-sm text-muted-foreground mt-6">
                                Didn&apos;t receive the email? Check your spam folder.
                            </p>
                        </>
                    )}
                    <div className="mt-4">
                        <ResendVerificationButton email={email} />
                    </div>
                    <Button variant="outline" className="w-full mt-4" asChild>
                        <Link href="/login">Back to Login</Link>
                    </Button>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center pb-2">
                <h1 className="text-2xl font-bold tracking-tight">Start your free trial</h1>
                <p className="text-sm text-muted-foreground">7 days with every feature. No credit card.</p>
            </CardHeader>

            <CardContent>
                <SignupIntentNote intent={intent} />
                {/* Google OAuth */}
                <Button
                    variant="outline"
                    className="w-full mb-4"
                    disabled={loading || googleLoading}
                    onClick={async () => {
                        setGoogleLoading(true);
                        setError(null);
                        try {
                            const supabase = createClient();
                            const { error: oauthError } = await supabase.auth.signInWithOAuth({
                                provider: 'google',
                                options: {
                                    redirectTo: `${window.location.origin}/callback`,
                                },
                            });
                            if (oauthError) {
                                setError('Failed to sign up with Google. Please try again.');
                                setGoogleLoading(false);
                            }
                        } catch {
                            setError('Failed to sign up with Google. Please try again.');
                            setGoogleLoading(false);
                        }
                    }}
                >
                    {googleLoading ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                        <GoogleIcon className="h-4 w-4 mr-2" />
                    )}
                    Sign up with Google
                </Button>

                {/* Divider */}
                <div className="relative my-6">
                    <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-border" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                        <span className="bg-card px-2 text-muted-foreground">or</span>
                    </div>
                </div>

            <form onSubmit={handleSignup} className="space-y-5">
                {/* Honeypot — hidden from real users, bots auto-fill it */}
                <div aria-hidden="true" tabIndex={-1} style={{ position: 'absolute', left: '-9999px', top: '-9999px', height: 0, overflow: 'hidden' }}>
                    <label htmlFor="company_website">Website</label>
                    <input
                        type="text"
                        id="company_website"
                        name="company_website"
                        autoComplete="off"
                        tabIndex={-1}
                    />
                </div>
                {error && (
                    <div className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 rounded-md">
                        {error}
                        {accountExists && (
                            <p className="mt-1">
                                <Link href="/login" className="font-medium underline">Sign in</Link>
                                {' '}or{' '}
                                <Link href="/forgot-password" className="font-medium underline">reset your password</Link>.
                                {' '}Never confirmed your email? Send the link again below.
                            </p>
                        )}
                    </div>
                )}
                {accountExists && <ResendVerificationButton email={email} />}
                <div className="space-y-2">
                    <Label htmlFor="fullName">Full Name</Label>
                    <Input
                        id="fullName"
                        type="text"
                        placeholder="John Doe"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                        id="email"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <div className="relative">
                        <Input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            placeholder="••••••••"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            minLength={8}
                            required
                            className="pr-10"
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            tabIndex={-1}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            aria-pressed={showPassword}
                        >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                    </div>
                    {password.length > 0 ? (
                        <ul className="text-xs space-y-0.5 mt-1">
                            <li className={password.length >= 8 ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}>
                                {password.length >= 8 ? '✓' : '○'} 8+ characters
                            </li>
                            <li className={/[a-z]/.test(password) ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}>
                                {/[a-z]/.test(password) ? '✓' : '○'} Lowercase letter
                            </li>
                            <li className={/[A-Z]/.test(password) ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}>
                                {/[A-Z]/.test(password) ? '✓' : '○'} Uppercase letter
                            </li>
                            <li className={/[0-9]/.test(password) ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}>
                                {/[0-9]/.test(password) ? '✓' : '○'} Number
                            </li>
                        </ul>
                    ) : (
                        <p className="text-xs text-muted-foreground">
                            Min 8 characters with uppercase, lowercase, and a number
                        </p>
                    )}
                </div>
                <div className="space-y-2">
                    <Label htmlFor="agencyName">Agency name (optional)</Label>
                    <Input
                        id="agencyName"
                        type="text"
                        placeholder="Acme Voice AI"
                        value={agencyName}
                        onChange={(e) => setAgencyName(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">Your clients see this. You can add or change it later.</p>
                </div>
                <div>
                    <button
                        type="button"
                        onClick={() => setShowPromo(!showPromo)}
                        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
                        aria-expanded={showPromo}
                    >
                        {showPromo ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        Have a promo code?
                    </button>
                    {showPromo && (
                        <div className="mt-2">
                            <Input
                                id="promoCode"
                                type="text"
                                placeholder="Enter promo code"
                                value={promoCode}
                                onChange={(e) => setPromoCode(e.target.value)}
                                autoComplete="off"
                            />
                        </div>
                    )}
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? (
                        <>
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            Creating account...
                        </>
                    ) : (
                        'Start free trial'
                    )}
                </Button>
                <TermsNote />
            </form>

            <div className="mt-8 border-t border-border pt-6 text-center text-sm text-muted-foreground">
                Already have an account?{' '}
                <Link href="/login" className="text-primary hover:underline">
                    Sign in
                </Link>
            </div>
            </CardContent>
        </Card>
    );
}
