import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Hide the Next.js "N" badge shown in development.
  devIndicators: false,
  // Die Desktop-Anwendung (apps/desktop) braucht einen Server ohne den ganzen node_modules-Ordner.
  // sharp verkleinert Bilder und gilt nur für ein System; die Oberfläche nutzt es nicht.
  ...(process.env.DESKTOP_BUILD && {
    output: "standalone",
    outputFileTracingRoot: __dirname,
    outputFileTracingExcludes: { "*": ["node_modules/sharp/**", "node_modules/@img/**"] },
  }),
};

export default nextConfig;
