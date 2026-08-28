"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Car,
  FileText,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/atoms/button";
import { ThemeToggle } from "@/components/molecules/theme-toggle";
import { logout } from "@/app/gestao/actions";

const LINKS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/gestao", label: "Painel", icon: LayoutDashboard },
  { href: "/gestao/veiculos", label: "Veículos", icon: Car },
  { href: "/gestao/documentos", label: "Documentos", icon: FileText },
  { href: "/gestao/usuarios", label: "Usuários", icon: Users },
];

const STORAGE_KEY = "pl-sidebar-collapsed";
const EASE = "transition-all duration-300 ease-in-out";

export function AppSidebar({
  userName,
  className,
  mobile = false,
  onNavigate,
}: {
  userName: string;
  className?: string;
  /** Mobile drawer: always expanded, no collapse toggle. */
  mobile?: boolean;
  /** Called when a link is followed (to close the mobile drawer). */
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const [collapsedPref, setCollapsedPref] = useState(false);

  useEffect(() => {
    try {
      setCollapsedPref(localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // ignore unavailable storage
    }
  }, []);

  const collapsed = !mobile && collapsedPref;

  function toggle() {
    setCollapsedPref((c) => {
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
        "flex flex-col overflow-hidden border-r border-white/10 bg-inverse text-inverse-foreground",
        mobile
          ? "h-full w-64"
          : cn("sticky top-0 h-screen shrink-0", EASE, collapsed ? "w-16" : "w-56"),
        className,
      )}
    >
      <div className="flex h-14 items-center gap-2 px-3">
        {!mobile ? (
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
        ) : null}
        <Link
          href="/gestao"
          onClick={onNavigate}
          className={cn("text-lg font-bold text-primary", labelCls)}
        >
          Pista Livre
        </Link>
      </div>

      <nav className="flex-1 space-y-1 px-3">
        {LINKS.map((link) => {
          const active =
            link.href === "/gestao"
              ? pathname === "/gestao"
              : pathname === link.href || pathname.startsWith(`${link.href}/`);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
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
