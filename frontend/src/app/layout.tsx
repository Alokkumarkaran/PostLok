import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@frontend/components/auth/AuthProvider";
import { CollectionModal } from "@frontend/components/collections/CollectionModal";
import { CollectionProvider } from "@frontend/components/collections/CollectionProvider";
import { AppShell } from "@frontend/components/layout/AppShell";
import { ConfirmDeleteProvider } from "@frontend/components/layout/ConfirmDeleteProvider";
import { ConfirmPublishProvider } from "@frontend/components/layout/ConfirmPublishProvider";
import { ThemeProvider } from "@frontend/components/layout/ThemeProvider";
import { ToastProvider } from "@frontend/components/layout/ToastProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.SITE_URL ||
  "http://localhost:3000"
).replace(/\/+$/, "");

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#090b12" },
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
  ],
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "PostLok",
  title: {
    default: "PostLok — AI Social Media Studio & Autonomous Content Agent",
    template: "%s | PostLok",
  },
  description:
    "AI Social Media Studio and Autonomous Content Agent for Facebook Pages, Instagram Reels & YouTube Shorts. Craft human hooks, render 9:16 FFmpeg Reels in Hindi & English, and automate publishing with end-to-end encrypted account vaults.",
  keywords: [
    "PostLok",
    "AI Social Media Studio",
    "Autonomous Social Media Agent",
    "Facebook Page Automation",
    "Instagram Reels Generator",
    "YouTube Shorts Automation",
    "Hindi AI Reels Maker",
    "FFmpeg 9:16 Video Generator",
    "Multi-Account Social Publisher",
    "Encrypted Social Credentials Vault",
  ],
  authors: [{ name: "PostLok" }],
  creator: "PostLok",
  publisher: "PostLok",
  category: "Social Media & AI Content Automation",
  alternates: {
    canonical: "/",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico"],
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: siteUrl,
    siteName: "PostLok",
    title: "PostLok — AI Social Media Studio & Autonomous Content Agent",
    description:
      "Write human posts, render pro Hindi & English 9:16 FFmpeg Reels, and automate Facebook, Instagram & YouTube Shorts growth with encrypted credential vaults.",
    images: [
      {
        url: "/android-chrome-512x512.png",
        width: 512,
        height: 512,
        alt: "PostLok — AI Social Media Studio Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "PostLok — AI Social Media Studio & Autonomous Content Agent",
    description:
      "Autonomous content studio for Facebook, Instagram Reels & YouTube Shorts with dynamic 9:16 FFmpeg video rendering.",
    images: ["/android-chrome-512x512.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "PostLok",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: siteUrl,
  image: `${siteUrl}/postlok-logo.png`,
  description:
    "AI Social Media Studio and Autonomous Content Intelligence Platform for Facebook, Instagram, and YouTube Shorts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className={`${inter.variable} ${jakarta.variable} antialiased`}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <ThemeProvider>
          <ToastProvider>
            <ConfirmDeleteProvider>
              <AuthProvider>
                <CollectionProvider>
                  <ConfirmPublishProvider>
                    <AppShell>{children}</AppShell>
                    <CollectionModal />
                  </ConfirmPublishProvider>
                </CollectionProvider>
              </AuthProvider>
            </ConfirmDeleteProvider>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
