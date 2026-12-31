import type { Metadata } from "next";
import { Supplier } from "@/components/suppliers";

export const metadata: Metadata = { title: "Supplier" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Supplier id={(await params).id} />; }
