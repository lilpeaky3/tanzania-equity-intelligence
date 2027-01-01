import type { NextConfig } from "next";
import { SAMPLE_DATA, SAMPLE_FILES, SAMPLE_PAGES } from "./src/config/sample-data";
import { SECURITY_HEADERS } from "./src/config/security-headers";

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
    return SECURITY_HEADERS;
  },
};

export default nextConfig;
