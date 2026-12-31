import type { NextConfig } from "next";
import { SAMPLE_DATA, SAMPLE_FILES, SAMPLE_PAGES } from "./src/config/sample-data";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  // With sample data off, pages that only show samples lead to the page that explains why.
  async redirects() {
    return SAMPLE_DATA
      ? []
      : [
          ...SAMPLE_PAGES.map((source) => ({ source, destination: "/data-sources", permanent: false })),
          ...SAMPLE_FILES.map((source) => ({ source, destination: "/", permanent: false })),
        ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // The home page frames its own dashboard, so same-origin framing stays allowed.
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
