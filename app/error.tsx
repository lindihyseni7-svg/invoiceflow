"use client";

import { Button, ButtonLink } from "@/components/ui";

export default function Problem({ reset }: { error: Error; reset: () => void }) { return <main className="grid min-h-dvh place-items-center p-6 text-center"><div className="grid justify-items-center gap-4"><h1 className="text-2xl font-bold">Something went wrong</h1><p className="text-soft">Nothing that was saved is lost.</p><div className="flex gap-3"><Button look="main" onClick={reset}>Try again</Button><ButtonLink href="/">To the start</ButtonLink></div></div></main>; }
