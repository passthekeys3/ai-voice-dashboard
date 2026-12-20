'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ArrowRight, X } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ChecklistStep } from '@/lib/onboarding/checklist';
import {
    SETUP_CHECKLIST_DISMISSED_COOKIE,
    SETUP_CHECKLIST_DISMISSED_MAX_AGE,
    buildPreferenceCookie,
} from '@/lib/onboarding/cookies';

interface SetupChecklistProps {
    steps: ChecklistStep[];
    completedCount: number;
}

export function SetupChecklist({ steps, completedCount }: SetupChecklistProps) {
    const [dismissed, setDismissed] = useState(false);

    if (dismissed) return null;

    const firstOpenId = steps.find((s) => !s.done)?.id;

    const handleDismiss = () => {
        document.cookie = buildPreferenceCookie(
            SETUP_CHECKLIST_DISMISSED_COOKIE,
            SETUP_CHECKLIST_DISMISSED_MAX_AGE,
            window.location.protocol === 'https:',
        );
        setDismissed(true);
    };

    return (
        <Card className="gap-4">
            <CardHeader className="flex flex-row items-start justify-between gap-2 pb-0">
                <div className="space-y-1">
                    <CardTitle className="text-base">Finish setting up</CardTitle>
                    <CardDescription>
                        {completedCount} of {steps.length} done
                    </CardDescription>
                </div>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 -mt-1 -mr-2"
                    onClick={handleDismiss}
                    aria-label="Dismiss setup checklist"
                >
                    <X className="h-4 w-4" />
                </Button>
            </CardHeader>
            <CardContent>
                <ul className="space-y-2">
                    {steps.map((step) => {
                        const isNext = step.id === firstOpenId;
                        return (
                            <li key={step.id}>
                                <Link
                                    href={step.href}
                                    className={cn(
                                        'flex items-center gap-3 p-3 rounded-lg border hover:bg-muted/50 transition-colors',
                                        isNext && 'border-foreground/30 bg-muted/50',
                                    )}
                                >
                                    {step.done ? (
                                        <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" aria-hidden="true" />
                                    ) : (
                                        <div
                                            className="h-5 w-5 rounded-full border-2 border-dashed border-muted-foreground/30 shrink-0"
                                            aria-hidden="true"
                                        />
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <p
                                            className={cn(
                                                'text-sm',
                                                step.done ? 'text-muted-foreground line-through' : 'font-medium',
                                            )}
                                        >
                                            {step.title}
                                            <span className="sr-only">{step.done ? ' (done)' : ''}</span>
                                        </p>
                                        {!step.done && (
                                            <p className="text-xs text-muted-foreground">{step.description}</p>
                                        )}
                                    </div>
                                    {isNext && <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />}
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            </CardContent>
        </Card>
    );
}
