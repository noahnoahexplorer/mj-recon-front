import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server build for the Docker image (see Dockerfile and deploy/).
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // exceljs is a Node library with dynamic requires: load it from node_modules at runtime
  // instead of bundling it into the server build.
  serverExternalPackages: ["exceljs"],
  experimental: {
    serverActions: {
      // Appointment sheets and DO listings are uploaded through Server Functions.
      bodySizeLimit: "20mb",
    },
  },
  // The floating dev badge sits on top of the drawer's buttons; errors still show in the overlay.
  devIndicators: false,
  // The dev server prints every Server Function call with its arguments. Here those arguments are
  // typed bookings (names, NRIC numbers), which must not end up in a terminal or a log file.
  logging: { serverFunctions: false },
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
