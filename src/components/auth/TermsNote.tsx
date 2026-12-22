import Link from 'next/link';

export function TermsNote() {
    return (
        <p className="text-center text-xs text-muted-foreground">
            By signing up you agree to our{' '}
            <Link href="/terms" target="_blank" className="underline underline-offset-2 hover:text-foreground">Terms</Link>
            {' '}and{' '}
            <Link href="/privacy" target="_blank" className="underline underline-offset-2 hover:text-foreground">Privacy Policy</Link>.
        </p>
    );
}
