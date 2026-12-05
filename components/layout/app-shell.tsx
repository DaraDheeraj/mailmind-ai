import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { MobileNav } from "@/components/layout/mobile-nav";

export function AppShell({ user, children }: { user: { name?: string | null; email?: string | null }; children: ReactNode }) {
  async function logout() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="hidden border-r border-line bg-surface p-4 md:flex md:flex-col md:justify-between">
        <div>
          <p className="mb-6 px-3 text-lg font-semibold tracking-tight">MailMind</p>
          <SidebarNav />
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4">
          <MobileNav />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden max-w-56 truncate text-sm text-muted sm:inline" title={user.email ?? undefined}>
              {user.name ?? user.email}
            </span>
            <form action={logout}>
              <Button variant="secondary" size="sm" type="submit">
                <LogOut className="size-4" aria-hidden /> Sign out
              </Button>
            </form>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-8 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
