import type { ReactNode } from "react";
import { AppSidebar } from "./app-sidebar";
import { MobileNav } from "./mobile-nav";

/**
 * App layout shell: fixed graphite sidebar on desktop; on mobile a top bar with
 * a dedicated menu (MobileNav), so the content keeps full width.
 */
export function AppShell({
  userName,
  children,
}: {
  userName: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <AppSidebar userName={userName} className="hidden md:flex" />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-2 border-b bg-card px-3 md:hidden">
          <MobileNav userName={userName} />
          <span className="text-lg font-bold text-primary">Pista Livre</span>
        </header>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
