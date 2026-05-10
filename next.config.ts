import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    devIndicators: false,
    async headers() {
        const noStoreHeaders = [
            {
                key: 'Cache-Control',
                value: 'no-store, no-cache, max-age=0, must-revalidate'
            }
        ];

        return [
            {
                source: '/',
                headers: noStoreHeaders
            },
            {
                source: '/api/:path*',
                headers: noStoreHeaders
            }
        ];
    }
};

export default nextConfig;
