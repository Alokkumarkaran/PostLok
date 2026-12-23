import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PostLok — AI Social Media Studio & Autonomous Content Agent",
    short_name: "PostLok",
    description:
      "AI Social Media Studio & Autonomous Content Agent for Facebook Pages, Instagram Reels & YouTube Shorts with encrypted credential management and 9:16 FFmpeg Reel rendering.",
    start_url: "/",
    display: "standalone",
    background_color: "#090b12",
    theme_color: "#10b981",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/favicon-16x16.png",
        sizes: "16x16",
        type: "image/png",
      },
      {
        src: "/favicon-32x32.png",
        sizes: "32x32",
        type: "image/png",
      },
      {
        src: "/android-chrome-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/android-chrome-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
