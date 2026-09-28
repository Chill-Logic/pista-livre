import type { ReactNode } from "react";

/** Casca pública do questionário: mobile-first, sem sidebar, sem sessão. */
export default function QuestionnaireLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col gap-6 px-4 py-8">
      {children}
    </main>
  );
}
