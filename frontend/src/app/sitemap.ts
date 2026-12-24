import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  const now = new Date();
  const routes = [
    { path: "/", priority: 1.0, changeFrequency: "daily" as const },
    { path: "/studio", priority: 0.9, changeFrequency: "daily" as const },
    { path: "/upload", priority: 0.85, changeFrequency: "weekly" as const },
    { path: "/agent", priority: 0.9, changeFrequency: "daily" as const },
    { path: "/trends", priority: 0.85, changeFrequency: "daily" as const },
    { path: "/collections", priority: 0.8, changeFrequency: "weekly" as const },
    { path: "/voices", priority: 0.8, changeFrequency: "weekly" as const },
    { path: "/vault", priority: 0.75, changeFrequency: "daily" as const },
    { path: "/analytics", priority: 0.75, changeFrequency: "daily" as const },
    { path: "/settings", priority: 0.5, changeFrequency: "monthly" as const },
    { path: "/login", priority: 0.6, changeFrequency: "monthly" as const },
  ];

  return routes.map((r) => ({
    url: `${baseUrl}${r.path}`,
    lastModified: now,
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));
}
