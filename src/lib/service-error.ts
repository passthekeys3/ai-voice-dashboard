import { NextResponse } from 'next/server';

/**
 * A failure whose message is safe to show the user. Shared functions throw it so that both
 * an API route and an AI assistant tool can report it in their own format.
 */
export class ServiceError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        /** Extra fields for the API response body */
        public readonly details: Record<string, unknown> = {},
    ) {
        super(message);
        this.name = 'ServiceError';
    }

    toResponse(): NextResponse {
        return NextResponse.json({ error: this.message, ...this.details }, { status: this.status });
    }
}
