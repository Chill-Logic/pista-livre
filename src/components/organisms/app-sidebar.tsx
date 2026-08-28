"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_LINKS, isActiveLink } from "@/lib/nav";
import { Button } from "@/components/atoms/button";
import { ThemeToggle } from "@/components/molecules/theme-toggle";
import { logout } from "@/app/gestao/actions";

const STORAGE_KEY = "pl-sidebar-collapsed";
const EASE = "transition-all duration-300 ease-in-out";

/** Desktop sidebar (graphite). Mobile uses MobileNav instead. */
export function AppSidebar({
  userName,
  className,
}: {
  userName: string;
  className?: string;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // ignore unavailable storage
    }
  }, []);

  function toggle() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  const labelCls = cn(
    "min-w-0 truncate whitespace-nowrap",
    EASE,
    collapsed ? "w-0 opacity-0" : "w-auto opacity-100",
  );

  return (
    <aside
      className={cn(
        "sticky top-0 flex h-screen shrink-0 flex-col overflow-hidden border-r border-white/10 bg-inverse text-inverse-foreground",
        EASE,
        collapsed ? "w-16" : "w-56",
        className,
      )}
    >
      <div className="flex h-14 items-center gap-2 px-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggle}
          title={collapsed ? "Expandir menu" : "Recolher menu"}
          className="shrink-0 text-inverse-foreground/70 hover:bg-white/10 hover:text-white"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </Button>
        <Link
          href="/gestao"
          className={cn("text-lg font-bold text-primary", labelCls)}
        >
          Pista Livre
        </Link>
      </div>

      <nav className="flex-1 space-y-1 px-3">
        {NAV_LINKS.map((link) => {
          const active = isActiveLink(link.href, pathname);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              title={collapsed ? link.label : undefined}
              className={cn(
                "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium",
                EASE,
                active
                  ? "bg-white/10 text-white"
                  : "text-inverse-foreground/70 hover:bg-white/5 hover:text-white",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className={labelCls}>{link.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex h-14 items-center gap-1 border-t border-white/10 px-3">
        <form action={logout} className="shrink-0">
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            title="Sair"
            className="text-inverse-foreground/70 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </form>
        <ThemeToggle className="shrink-0 text-inverse-foreground/70 hover:bg-white/10 hover:text-white" />
        <span
          className={cn("pl-1 text-sm text-inverse-foreground/80", labelCls)}
        >
          {userName}
        </span>
      </div>
    </aside>
  );
}
