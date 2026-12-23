import Link from 'next/link';
import { ArrowLeft, Clock, Calendar } from 'lucide-react';
import type { PostMeta } from '@/lib/blog';

function formatDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

export function PostLayout({
    meta,
    children,
    relatedPosts,
}: {
    meta: PostMeta;
    children: React.ReactNode;
    relatedPosts?: PostMeta[];
}) {
    return (
        <article className="max-w-2xl mx-auto">
            <Link
                href="/blog"
                className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8"
            >
                <ArrowLeft className="h-4 w-4" />
                Back to blog
            </Link>

            <header className="mb-10">
                <div className="flex flex-wrap gap-2 mb-4">
                    {meta.tags.map((tag) => (
                        <span
                            key={tag}
                            className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
                        >
                            {tag}
                        </span>
                    ))}
                </div>

                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground mb-4">
                    {meta.title}
                </h1>

                <p className="text-lg text-muted-foreground mb-6">
                    {meta.description}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground border-t border-border pt-4">
                    <span className="font-medium text-foreground">{meta.author}</span>
                    <span className="hidden sm:inline text-border">|</span>
                    <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" />
                        <time dateTime={meta.date}>{formatDate(meta.date)}</time>
                    </span>
                    {meta.lastModified !== meta.date && (
                        <span>
                            Updated <time dateTime={meta.lastModified}>{formatDate(meta.lastModified)}</time>
                        </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        {meta.readingTime}
                    </span>
                </div>
            </header>

            <div className="prose prose-sm sm:prose-base prose-slate dark:prose-invert max-w-none prose-headings:scroll-mt-20 prose-headings:font-semibold prose-a:text-primary prose-a:no-underline hover:prose-a:underline prose-img:rounded-lg prose-img:max-w-full prose-img:h-auto prose-pre:bg-muted prose-pre:overflow-x-auto prose-pre:text-xs sm:prose-pre:text-sm">
                {children}
            </div>

            {relatedPosts && relatedPosts.length > 0 && (
                <aside className="mt-12 pt-8 border-t border-border">
                    <h2 className="text-lg font-semibold text-foreground mb-4">Related posts</h2>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {relatedPosts.map((post) => (
                            <Link
                                key={post.slug}
                                href={`/blog/${post.slug}`}
                                className="group block rounded-lg border border-border p-4 hover:border-primary/30 hover:shadow-sm transition-all"
                            >
                                <h3 className="text-sm font-medium text-foreground group-hover:text-primary transition-colors line-clamp-2">
                                    {post.title}
                                </h3>
                                <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                                    {post.description}
                                </p>
                            </Link>
                        ))}
                    </div>
                </aside>
            )}

            <footer className="mt-12 pt-8 border-t border-border">
                <div className="flex items-center justify-between">
                    <Link
                        href="/blog"
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        All posts
                    </Link>
                    <Link
                        href="/signup"
                        className="inline-flex items-center rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                    >
                        Try BuildVoiceAI free
                    </Link>
                </div>
            </footer>
        </article>
    );
}
