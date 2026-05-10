import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/widget/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'none'; script-src 'self'; connect-src 'self' https:; frame-ancestors *",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
