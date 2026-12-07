/** @type {import('next').NextConfig} */
const apiProxyTarget = process.env.API_PROXY_TARGET?.trim().replace(/\/+$/, '');

const nextConfig = {
  transpilePackages: ['@synaprule/shared'],
  /**
   * Optional same-origin proxy for local development (off by default).
   * Set `API_PROXY_TARGET=http://localhost:4000` and `NEXT_PUBLIC_API_URL=http://localhost:<web-port>`
   * to run the web app on any port without changing the API's CORS `WEB_ORIGIN`.
   */
  async rewrites() {
    if (!apiProxyTarget) return [];
    return [{ source: '/api/v1/:path*', destination: `${apiProxyTarget}/api/v1/:path*` }];
  },
};

export default nextConfig;
