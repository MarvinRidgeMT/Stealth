import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MotorPrint",
    short_name: "MotorPrint",
    description: "A camera and voice movement check you can repeat at home. Video and sound stay on your device.",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f7f6",
    theme_color: "#10323a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
