/** @type {import('next').NextConfig} */
const nextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The separate Features page was folded into Docs, where each feature has its own page.
  async redirects() {
    return [{ source: "/features", destination: "/docs", permanent: true }];
  },
  // Local development only: forward /api to the Express server.
  // On Vercel, vercel.json routes /api to the api service before Next.js sees it.
  async rewrites() {
    const backend = process.env.BACKEND_DEV_URL;
    if (process.env.NODE_ENV !== "development" || !backend) return [];
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
