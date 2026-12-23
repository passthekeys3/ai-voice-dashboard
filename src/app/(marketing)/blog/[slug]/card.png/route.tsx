import { ImageResponse } from 'next/og';
import { getAllSlugs, getPostBySlug } from '@/lib/blog';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
    return getAllSlugs().map((slug) => ({ slug }));
}

/** The picture shown when a post is shared: its title on our dark background. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
    const post = getPostBySlug((await params).slug);
    if (!post) return new Response('Not found', { status: 404 });

    return new ImageResponse(
        (
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    padding: '72px',
                    color: '#f8fafc',
                    background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '20px', fontSize: 34, fontWeight: 700 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', height: 48 }}>
                        {[18, 32, 46, 28, 38].map((height, i) => (
                            <div key={i} style={{ width: 7, height, borderRadius: 4, background: '#60a5fa' }} />
                        ))}
                    </div>
                    BuildVoiceAI
                </div>
                <div style={{ display: 'flex', fontSize: post.title.length > 60 ? 62 : 74, fontWeight: 700, lineHeight: 1.15 }}>
                    {post.title}
                </div>
                <div style={{ display: 'flex', fontSize: 28, color: '#94a3b8' }}>buildvoiceai.com/blog</div>
            </div>
        ),
        { width: 1200, height: 630 },
    );
}
