"use client";

import { useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { AppSidebar } from "./app-sidebar";

/**
 * App layout shell: a fixed sidebar on desktop; on mobile the sidebar becomes
 * an off-canvas drawer opened from a top bar, so the content keeps full width.
 */
export function AppShell({
  userName,
  children,
}: {
  userName: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <AppSidebar userName={userName} className="hidden md:flex" />

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0">
            <AppSidebar
              userName={userName}
              mobile
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="flex h-14 items-center gap-3 border-b bg-card px-4 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(true)}
            title="Menu"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <span className="text-lg font-bold text-primary">Pista Livre</span>
        </header>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
