import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "firebase-admin",
    "@google-cloud/firestore",
    "google-auth-library",
    "@grpc/grpc-js",
  ],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
