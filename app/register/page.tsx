import type { Metadata } from "next";
import { Register } from "@/components/account";

export const metadata: Metadata = { title: "Create a workspace" };
export default function Page() { return <Register />; }
