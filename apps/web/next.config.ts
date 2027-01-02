import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/config/security-headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  // The market data page had another address in earlier versions.
  async redirects() {
    return [{ source: "/market-data-sandbox", destination: "/market-data", permanent: true }];
  },
  async headers() {
    return SECURITY_HEADERS;
  },
};

export default nextConfig;
