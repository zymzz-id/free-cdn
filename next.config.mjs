/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["sharp"],
  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
    ];
    return [
      // NOTE: tidak ada Access-Control-Allow-Origin di sini untuk /cdn/*.
      // CORS + hotlink guard diatur dinamis oleh route CDN itu sendiri
      // (allowedOrigins per project); header statis "*" di sini akan
      // melemahkan guard tersebut. Route CDN yang menyetel header CORS.
      {
        source: "/cdn/:path*",
        headers: securityHeaders,
      },
      {
        source: "/api/:path*",
        headers: [
          ...securityHeaders,
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, POST, PUT, PATCH, DELETE, OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "Content-Type, Authorization, X-API-Key" },
        ],
      },
      { source: "/:path*", headers: securityHeaders },
    ];
  },
};
export default nextConfig;
