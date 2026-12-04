import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Telefoni dei giocatori in LAN (in dev): tutte le reti private, non solo 192.168.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*"],
  experimental: {
    // Il proxy bufferizza il body: senza questo le mappe > 10 MB arriverebbero troncate.
    proxyClientMaxBodySize: "60mb",
    // Le mappe con molti muri vengono salvate via server action.
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
