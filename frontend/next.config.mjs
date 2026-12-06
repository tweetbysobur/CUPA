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
  // Local development only: forward /api to the Express server.
  // On Vercel, vercel.json routes /api to the api service before Next.js sees it.
  async rewrites() {
    const backend = process.env.BACKEND_DEV_URL;
    if (process.env.NODE_ENV !== "development" || !backend) return [];
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
