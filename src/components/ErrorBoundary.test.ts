import { describe, expect, it } from 'vitest';
import { notFound, redirect } from 'next/navigation';
import { ErrorBoundary } from './ErrorBoundary';

function thrownBy(fn: () => never): Error {
    try {
        fn();
    } catch (error) {
        return error as Error;
    }
}

describe('ErrorBoundary', () => {
    it('leaves "not found" pages to Next.js', () => {
        const error = thrownBy(() => notFound());
        expect(() => ErrorBoundary.getDerivedStateFromError(error)).toThrow(error);
    });

    it('leaves redirects to Next.js', () => {
        const error = thrownBy(() => redirect('/portal'));
        expect(() => ErrorBoundary.getDerivedStateFromError(error)).toThrow(error);
    });

    it('still catches real errors', () => {
        const error = new Error('boom');
        expect(ErrorBoundary.getDerivedStateFromError(error)).toEqual({ hasError: true, error });
    });
});
