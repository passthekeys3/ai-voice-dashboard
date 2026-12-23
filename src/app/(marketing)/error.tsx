'use client';

import { ErrorPage, type ErrorPageProps } from '@/components/ErrorPage';

export default function MarketingError(props: ErrorPageProps) {
    return <ErrorPage {...props} where="Marketing page" home="/" />;
}
