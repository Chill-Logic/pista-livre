import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Pista Livre", template: "%s · Pista Livre" },
  description: "Plataforma de gestão de locação de veículos",
  applicationName: "Pista Livre",
  openGraph: {
    title: "Pista Livre",
    description: "Plataforma de gestão de locação de veículos",
    siteName: "Pista Livre",
    images: ["/logo.png"],
    type: "website",
  },
};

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
