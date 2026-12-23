import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  images: {
    // GamersKit currently hosts product images on ImageKit + ibb.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        port: "",
        pathname: "/**",
      },
      { protocol: "https", hostname: "ik.imagekit.io" },
      { protocol: "https", hostname: "i.ibb.co" },
      { protocol: "https", hostname: "i.ibb.co.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  // The shop keeps its state in the query. Older links and search results
  // still point at /shop/rc-car.
  async redirects() {
    return [
      { source: "/shop/:category", destination: "/shop?category=:category", permanent: false },
    ];
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
};

export default nextConfig;
