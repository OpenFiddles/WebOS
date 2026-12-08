import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SparkOS", template: "%s · SparkOS" },
  description: "SparkOS — a web-based desktop environment and platform.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
