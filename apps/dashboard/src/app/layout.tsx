import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/Toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "Community Platform",
  description:
    "The all-in-one toolkit for paid communities and creator servers — memberships, engagement, and retention.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-full bg-surface text-content-secondary antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
