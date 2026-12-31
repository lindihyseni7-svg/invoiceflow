import type { Metadata } from "next";
import { ReviewPage } from "@/components/documents";

export const metadata: Metadata = { title: "Invoice" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <ReviewPage key={id} id={id} />; }
