import type { Metadata } from 'next';

// The page itself is a client component, which can't set a title
export const metadata: Metadata = { title: 'New test suite' };

export default function NewTestSuiteLayout({ children }: { children: React.ReactNode }) {
    return children;
}
