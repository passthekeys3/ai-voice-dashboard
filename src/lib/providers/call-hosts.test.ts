import { expect, it } from 'vitest';
import nextConfig from '../../../next.config';

it('lets the browser reach the network Vapi test calls run on', async () => {
    const config = nextConfig as { headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> };
    const all = (await config.headers()).find((h) => h.source === '/(.*)')!;
    const policy = all.headers.find((h) => h.key === 'Content-Security-Policy')!.value;
    const connect = policy.split('; ').find((d) => d.startsWith('connect-src'))!.split(' ');
    for (const domain of ['daily.co', 'dailywebrtc.com', 'dailywebrtc.net']) {
        expect(connect).toContain(`https://*.${domain}`);
        expect(connect).toContain(`wss://*.${domain}`);
    }
    // Everything else it needs is still there, and nothing is open to any address
    expect(connect).toEqual(expect.arrayContaining(["'self'", 'https://api.vapi.ai', 'https://*.supabase.co', 'wss://*.supabase.co', 'https://api.retellai.com']));
    expect(connect).not.toContain('wss:');
    expect(connect).not.toContain('*');
});
