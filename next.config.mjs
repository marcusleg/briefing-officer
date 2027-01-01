/** @type {import('next').NextConfig} */
const nextConfig = {
  // Emit .next/standalone with only the server files and node_modules the app
  // loads, which the container image ships instead of the full dependency tree.
  output: "standalone",
  // Pino pulls in thread-stream (and its test assets), which confuses
  // Turbopack, so both stay Node externals.
  serverExternalPackages: ["pino", "thread-stream"],
};

export default nextConfig;
