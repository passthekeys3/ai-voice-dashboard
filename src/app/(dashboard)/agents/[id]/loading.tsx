import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader } from '@/components/ui/card';

export default function AgentDetailLoading() {
    return (
        <div className="flex flex-col h-full">
            {/* Header bar */}
            <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6">
                <Skeleton className="h-5 w-28" />
                <div className="flex items-center gap-2">
                    <Skeleton className="h-9 w-9 rounded-md" />
                    <Skeleton className="h-10 w-10 rounded-full" />
                </div>
            </header>

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                {/* Back button + icon + name + badge row */}
                <div className="flex items-center gap-4">
                    <Skeleton className="h-10 w-10 rounded-md" />
                    <div className="flex items-center gap-3">
                        <Skeleton className="h-12 w-12 rounded-lg" />
                        <div>
                            <Skeleton className="h-8 w-44" />
                            <Skeleton className="h-4 w-24 mt-1" />
                        </div>
                    </div>
                    <Skeleton className="h-6 w-16 rounded-full" />
                </div>

                {/* Latest Test Run Card */}
                <Card>
                    <CardHeader className="pb-3">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-4 w-48" />
                    </CardHeader>
                    <CardContent>
                        <div className="flex items-center gap-4">
                            <Skeleton className="h-5 w-40" />
                            <Skeleton className="h-6 w-20 rounded-full" />
                            <Skeleton className="h-9 w-28 rounded-md ml-auto" />
                        </div>
                    </CardContent>
                </Card>

                <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
                    {/* Test call */}
                    <Card className="xl:order-last">
                        <CardHeader>
                            <Skeleton className="h-6 w-24" />
                            <Skeleton className="h-4 w-48" />
                        </CardHeader>
                        <CardContent>
                            <Skeleton className="h-10 w-28" />
                        </CardContent>
                    </Card>

                    {/* Tabs and the open one */}
                    <div className="space-y-6">
                        <Skeleton className="h-9 w-full rounded-lg" />
                        <Card>
                            <CardHeader>
                                <Skeleton className="h-6 w-36" />
                                <Skeleton className="h-4 w-56" />
                            </CardHeader>
                            <CardContent className="space-y-4">
                                {[1, 2, 3].map((i) => (
                                    <div key={i} className="space-y-2">
                                        <Skeleton className="h-4 w-24" />
                                        <Skeleton className="h-10 w-full" />
                                    </div>
                                ))}
                            </CardContent>
                        </Card>
                        <Skeleton className="h-11 w-40" />
                    </div>
                </div>
            </div>
        </div>
    );
}
