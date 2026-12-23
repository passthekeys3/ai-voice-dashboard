'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { TermsNote } from '@/components/auth/TermsNote';
import { SignupIntentNote } from '@/components/auth/SignupIntentNote';
import { forgetIntent, readIntent, type SignupIntent } from '@/lib/onboarding/signup-intent';
import { errorText } from '@/lib/error-text';

export default function CompleteSignupPage() {
    const [agencyName, setAgencyName] = useState('');
    const [promoCode, setPromoCode] = useState('');
    const [showPromo, setShowPromo] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [intent, setIntent] = useState<SignupIntent>({});
    const router = useRouter();

    useEffect(() => {
        // Only the browser has it, so read it after the first render
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setIntent(readIntent());
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setLoading(true);

        try {
            const response = await fetch('/api/auth/complete-signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    agencyName,
                    intent,
                    ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                setError(errorText(data, 'Failed to complete signup'));
                return;
            }

            forgetIntent(); // saved with the account now
            router.push('/');
        } catch {
            setError('An unexpected error occurred');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center pb-2">
                <h1 className="text-2xl font-bold tracking-tight">Start your free trial</h1>
                <p className="text-sm text-muted-foreground">7 days with every feature. No credit card.</p>
            </CardHeader>

            <CardContent>
                <SignupIntentNote intent={intent} />
                <form onSubmit={handleSubmit} className="space-y-5">
                    {error && (
                        <div className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 rounded-md">
                            {error}
                        </div>
                    )}
                    <div className="space-y-2">
                        <Label htmlFor="agencyName">Agency name (optional)</Label>
                        <Input
                            id="agencyName"
                            type="text"
                            placeholder="Acme Voice AI"
                            value={agencyName}
                            onChange={(e) => setAgencyName(e.target.value)}
                            autoFocus
                        />
                        <p className="text-xs text-muted-foreground">
                            Your clients see this. You can add or change it later.
                        </p>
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
                    <Button
                        type="submit"
                        className="w-full"
                        disabled={loading}
                    >
                        {loading ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Setting up...
                            </>
                        ) : (
                            'Start free trial'
                        )}
                    </Button>
                    <TermsNote />
                </form>
            </CardContent>
        </Card>
    );
}
