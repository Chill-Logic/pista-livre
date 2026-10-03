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

/** Desktop sidebar (theme-aware surface). Mobile uses MobileNav instead. */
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
        "sticky top-0 flex h-screen shrink-0 flex-col overflow-hidden border-r bg-card text-card-foreground",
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
          className="shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground"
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

      {/* `min-h-0` é o que faz o scroll funcionar: sem ele o item flex não
          encolhe abaixo do conteúdo e o `overflow-hidden` do <aside> corta os
          últimos links em telas baixas, em vez de rolar. */}
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-3 pb-2">
        {NAV_LINKS.map((link) => {
          const active = isActiveLink(link, pathname);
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
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className={labelCls}>{link.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex h-14 items-center gap-1 border-t px-3">
        <form action={logout} className="shrink-0">
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            title="Sair"
            className="text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </form>
        <ThemeToggle className="shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground" />
        <span
          className={cn("pl-1 text-sm text-muted-foreground", labelCls)}
        >
          {userName}
        </span>
      </div>
    </aside>
  );
}
