import type { Metadata, Viewport } from "next";
import "@fontsource-variable/anek-latin/wdth.css";
import "@fontsource-variable/anek-devanagari/wdth.css";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/newsreader/opsz-italic.css";
import "@fontsource/tiro-devanagari-hindi/devanagari-400.css";
import "@fontsource/tiro-devanagari-hindi/devanagari-400-italic.css";
import "./globals.css";
import { OfflineSync } from "@/components/OfflineSync";
import { SiteHeader } from "@/components/SiteHeader";
import { LanguageProvider } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "MotorPrint: a camera movement check you can repeat at home",
  description:
    "MotorPrint measures finger tapping with your device's camera. Video stays on your device. It does not diagnose or give medication advice.",
  applicationName: "MotorPrint",
  appleWebApp: { capable: true, title: "MotorPrint", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#faf4e9", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <LanguageProvider>
          <SiteHeader />
          <OfflineSync />
          <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
            {children}
          </main>
        </LanguageProvider>
      </body>
    </html>
  );
}
