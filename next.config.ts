import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Product photos live in Supabase Storage (public bucket URLs).
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
