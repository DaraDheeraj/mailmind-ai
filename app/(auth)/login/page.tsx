import type { Metadata } from "next";
import { signIn } from "@/auth";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  AccessDenied: "Sign-in was not completed. Your Google account could not be verified or the database is unreachable.",
  Configuration: "The server is not configured correctly. Check the environment variables.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;

  async function google() {
    "use server";
    await signIn("google", { redirectTo: "/dashboard" });
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl items-center gap-10 px-6 py-12 md:grid-cols-2">
      <section>
        <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Every inbox. One place. Nothing missed.</h1>
        <p className="mt-4 max-w-md text-base leading-relaxed text-muted">
          MailMind brings your email accounts together and surfaces deadlines, tasks and the messages that need you.
        </p>
      </section>
      <section aria-labelledby="signin-title" className="rounded-lg border border-line bg-surface p-6">
        <h2 id="signin-title" className="text-lg font-semibold">Sign in</h2>
        <p className="mt-1 text-sm text-muted">Use your Google account to create or open your workspace. Mailbox access is requested separately, later.</p>
        {error ? (
          <p role="alert" className="mt-4 rounded-md border border-signal/40 px-3 py-2 text-sm text-signal">
            {ERRORS[error] ?? "Sign-in failed. Please try again."}
          </p>
        ) : null}
        <form action={google} className="mt-5">
          <Button type="submit" className="w-full">Continue with Google</Button>
        </form>
      </section>
    </main>
  );
}
