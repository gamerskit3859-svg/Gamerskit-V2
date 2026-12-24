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
  // Finish the title and description before sending a page, so everything that
  // reads it finds them, and a product page does not start on the loading sign.
  htmlLimitedBots: /.*/,
  async redirects() {
    return [
      // One address for the shop, so Google does not see two copies of it.
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.gamerskitbd.com" }],
        destination: "https://gamerskitbd.com/:path*",
        permanent: true,
      },
      // The shop keeps its state in the query. Older links and search results
      // still point at /shop/rc-car.
      { source: "/shop/:category", destination: "/shop?category=:category", permanent: true },
      { source: "/admin/hero", destination: "/admin/media", permanent: false },
      { source: "/admin/users", destination: "/admin/staff", permanent: false },
      { source: "/admin/inventory", destination: "/admin/products", permanent: false },
    ];
  },
  // Nobody may show these inside their own page and trick an admin into a click.
  async headers() {
    const headers = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ];
    return [
      { source: "/connect", headers },
      { source: "/admin/:path*", headers },
    ];
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
};

export default nextConfig;
