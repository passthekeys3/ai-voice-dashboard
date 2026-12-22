import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
    test: {
        include: ['src/**/*.test.ts'],
        environment: 'node',
        testTimeout: 10000,
    },
    resolve: {
        alias: {
            '@': path.resolve(import.meta.dirname, './src'),
            // Next.js resolves this itself; tests need the same no-op
            'server-only': path.resolve(import.meta.dirname, './node_modules/next/dist/compiled/server-only/empty.js'),
        },
    },
});
