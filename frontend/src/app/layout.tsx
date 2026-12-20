import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@frontend/components/auth/AuthProvider";
import { CollectionModal } from "@frontend/components/collections/CollectionModal";
import { CollectionProvider } from "@frontend/components/collections/CollectionProvider";
import { AppShell } from "@frontend/components/layout/AppShell";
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

export const metadata: Metadata = {
  title: "PostLok — AI Social Media Studio & Autonomous Content Agent",
  description:
    "Mobile-first AI Social Media Studio and Autonomous Content Intelligence Platform for Facebook, Instagram, and YouTube Shorts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className={`${inter.variable} ${jakarta.variable} antialiased`}>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <CollectionProvider>
                <AppShell>{children}</AppShell>
                <CollectionModal />
              </CollectionProvider>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
