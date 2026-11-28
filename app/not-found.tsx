import Link from "next/link";
import { buttonStyles } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-3 px-6">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-sm text-muted">That page does not exist or has moved.</p>
      <Link href="/dashboard" className={buttonStyles("primary")}>Back to overview</Link>
    </main>
  );
}
