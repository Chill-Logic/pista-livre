import type { Metadata } from "next";
import { env } from "@/infra/config/env";
import "./globals.css";

export const metadata: Metadata = {
  // Base para resolver URLs relativas (imagem de Open Graph/Twitter). Sem ela o
  // Next avisa e cai num `http://localhost:<porta>`, que em produção gera
  // preview de link quebrado. Vem do ambiente para dev/sandbox/produção se
  // resolverem sozinhos — não fixar domínio aqui.
  metadataBase: new URL(env.APP_URL),
  title: { default: "Pista Livre", template: "%s · Pista Livre" },
  description: "Plataforma de gestão de locação de veículos",
  applicationName: "Pista Livre",
  openGraph: {
    title: "Pista Livre",
    description: "Plataforma de gestão de locação de veículos",
    siteName: "Pista Livre",
    images: ["/og.png"],
    type: "website",
  },
};

// Tudo aqui é dado vivo do banco (sessão, locações, cobranças): nada é
// pré-renderizado. Sem isso o `next build` tenta gerar cada página estática,
// bate num banco que não existe no build (erro "Can't reach database server"
// no log) e só então desiste — tempo de build jogado fora a cada deploy.
export const dynamic = "force-dynamic";

// Applies the saved theme before paint to avoid a flash of the wrong theme.
const themeScript = `(function(){try{var t=localStorage.getItem('pl-theme');var d=document.documentElement;d.classList.remove('light','dark');if(t==='dark')d.classList.add('dark');else if(t==='light')d.classList.add('light');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {children}
      </body>
    </html>
  );
}
