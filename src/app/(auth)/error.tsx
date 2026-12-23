'use client';

import { ErrorPage, type ErrorPageProps } from '@/components/ErrorPage';

export default function AuthError(props: ErrorPageProps) {
    return <ErrorPage {...props} where="Auth" home="/login" homeLabel="Back to Login" />;
}
