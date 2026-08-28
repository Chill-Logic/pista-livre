"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_LINKS, isActiveLink } from "@/lib/nav";
import { Button } from "@/components/atoms/button";
import { ThemeToggle } from "@/components/molecules/theme-toggle";
import { logout } from "@/app/gestao/actions";

/** Dedicated mobile menu — a purpose-built drawer, not the desktop sidebar. */
export function MobileNav({ userName }: { userName: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setOpen(true)}
        title="Menu"
        aria-label="Abrir menu"
      >
        <Menu className="h-5 w-5" />
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={close}
            aria-hidden
          />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-background shadow-xl">
            <div className="flex h-14 items-center justify-between border-b px-4">
              <Link
                href="/gestao"
                onClick={close}
                className="text-lg font-bold text-primary"
              >
                Pista Livre
              </Link>
              <Button
                variant="ghost"
                size="icon"
                onClick={close}
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>

            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {NAV_LINKS.map((link) => {
                const active = isActiveLink(link.href, pathname);
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={close}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-md px-3 text-base font-medium",
                      active
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-accent",
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {link.label}
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center justify-between gap-2 border-t p-3">
              <span className="min-w-0 truncate text-sm text-muted-foreground">
                {userName}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <ThemeToggle />
                <form action={logout}>
                  <Button
                    type="submit"
                    variant="ghost"
                    size="icon"
                    title="Sair"
                  >
                    <LogOut className="h-5 w-5" />
                  </Button>
                </form>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
