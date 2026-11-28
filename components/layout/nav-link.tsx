"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Inbox, Layers, LayoutDashboard, ListChecks, MessageSquare, Search, Settings, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";

const ICONS: Record<string, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  inbox: Inbox,
  layers: Layers,
  search: Search,
  "message-square": MessageSquare,
  "list-checks": ListChecks,
  settings: Settings,
};

export function NavLink({ href, label, icon, onNavigate }: { href: string; label: string; icon: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  const Icon = ICONS[icon] ?? LayoutDashboard;
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm transition-colors",
        active ? "border-accent bg-accent/10 font-medium text-ink" : "border-transparent text-muted hover:bg-ink/5 hover:text-ink",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
    </Link>
  );
}
