import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { siteUrl } from "@/server/mail";

export const metadata: Metadata = { metadataBase: new URL(siteUrl), title: { default: "InvoiceFlow – every number checked before you pay", template: "%s – InvoiceFlow" }, description: "Reads invoices from PDFs, photos and Excel, shows where every number stands on the paper, and catches wrong totals, duplicates and changed bank accounts.", openGraph: { type: "website", siteName: "InvoiceFlow" } };
export const viewport: Viewport = { themeColor: "#12203a", width: "device-width", initialScale: 1 };
export default function Layout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
