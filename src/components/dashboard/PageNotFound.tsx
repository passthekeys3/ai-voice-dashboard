import Link from 'next/link';
import { FileQuestion } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Shown inside the dashboard or portal, so the menu stays on screen */
export function PageNotFound({ homeHref }: { homeHref: string }) {
    return (
        <div className="flex items-center justify-center min-h-[400px] p-6">
            <div className="max-w-md w-full text-center space-y-6">
                <div className="mx-auto p-4 rounded-full bg-slate-100 dark:bg-slate-800 w-fit">
                    <FileQuestion className="h-10 w-10 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                </div>
                <div className="space-y-2">
                    <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
                    <p className="text-muted-foreground">
                        This page doesn&apos;t exist, or you don&apos;t have access to it.
                    </p>
                </div>
                <Button asChild>
                    <Link href={homeHref}>Go to Dashboard</Link>
                </Button>
            </div>
        </div>
    );
}
