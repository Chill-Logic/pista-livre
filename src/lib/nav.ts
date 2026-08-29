import {
  Car,
  ClipboardCheck,
  FileSignature,
  FileText,
  LayoutDashboard,
  ScrollText,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_LINKS: NavLink[] = [
  { href: "/gestao", label: "Painel", icon: LayoutDashboard },
  { href: "/gestao/veiculos", label: "Veículos", icon: Car },
  { href: "/gestao/clientes", label: "Clientes", icon: UserRound },
  { href: "/gestao/locacoes", label: "Locações", icon: FileSignature },
  { href: "/gestao/modelos-contrato", label: "Modelos", icon: ScrollText },
  { href: "/gestao/modelos-vistoria", label: "Vistorias", icon: ClipboardCheck },
  { href: "/gestao/documentos", label: "Documentos", icon: FileText },
  { href: "/gestao/usuarios", label: "Usuários", icon: Users },
];

/** Whether a link is the active route ("/gestao" matches only exactly). */
export function isActiveLink(href: string, pathname: string): boolean {
  return href === "/gestao"
    ? pathname === "/gestao"
    : pathname === href || pathname.startsWith(`${href}/`);
}
