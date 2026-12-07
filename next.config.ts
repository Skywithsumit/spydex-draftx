import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components is disabled: SPYDEX DRAFTX pages are inherently dynamic
  // (localStorage-backed local mode + useParams/useSearchParams client pages),
  // and `export const dynamic = "force-dynamic"` is incompatible with it.
  cacheComponents: false,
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
