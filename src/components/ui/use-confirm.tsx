'use client';

import { useCallback, useRef, useState } from 'react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface ConfirmOptions {
    title: string;
    description: string;
    /** Names the action, e.g. "Release number" */
    actionLabel: string;
    cancelLabel?: string;
    /** Red button, for actions that remove something */
    destructive?: boolean;
}

/**
 * Asks before an action, like `window.confirm` but in the app's own dialog.
 * Render `confirmDialog` once, then: `if (!(await confirm({ ... }))) return;`
 */
export function useConfirm() {
    const [open, setOpen] = useState(false);
    // Kept after closing, so the text doesn't vanish while the dialog fades out
    const [options, setOptions] = useState<ConfirmOptions | null>(null);
    const answer = useRef<((confirmed: boolean) => void) | null>(null);

    const settle = useCallback((confirmed: boolean) => {
        answer.current?.(confirmed);
        answer.current = null;
        setOpen(false);
    }, []);

    const confirm = useCallback((next: ConfirmOptions) => {
        answer.current?.(false);
        setOptions(next);
        setOpen(true);
        return new Promise<boolean>((resolve) => { answer.current = resolve; });
    }, []);

    const confirmDialog = (
        <AlertDialog open={open} onOpenChange={(isOpen: boolean) => { if (!isOpen) settle(false); }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{options?.title}</AlertDialogTitle>
                    <AlertDialogDescription>{options?.description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{options?.cancelLabel ?? 'Cancel'}</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={() => settle(true)}
                        className={options?.destructive ? 'bg-destructive text-white hover:bg-destructive/90' : undefined}
                    >
                        {options?.actionLabel}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );

    return { confirm, confirmDialog };
}
