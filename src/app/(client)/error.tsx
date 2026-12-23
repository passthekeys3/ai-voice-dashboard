'use client';

import { ErrorPage, type ErrorPageProps } from '@/components/ErrorPage';

export default function ClientPortalError(props: ErrorPageProps) {
    return <ErrorPage {...props} where="Client portal" home="/portal" showId={false} />;
}
