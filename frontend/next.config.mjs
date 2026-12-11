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
  // Security headers for every page. frame-ancestors and X-Frame-Options stop other sites from
  // framing CUPA over sign-in or revoke screens (clickjacking). This is not a full content policy:
  // the wallet libraries load scripts and frames that a strict policy would need to list first.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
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
