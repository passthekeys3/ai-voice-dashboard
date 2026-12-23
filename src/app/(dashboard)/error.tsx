'use client';

import { ErrorPage, type ErrorPageProps } from '@/components/ErrorPage';

export default function DashboardError(props: ErrorPageProps) {
    return <ErrorPage {...props} where="Dashboard" home="/" />;
}
