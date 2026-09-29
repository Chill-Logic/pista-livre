import {
  Car,
  ClipboardCheck,
  FileSignature,
  FileText,
  PenLine,
  HandCoins,
  Megaphone,
  Handshake,
  Tags,
  LayoutDashboard,
  Receipt,
  ScrollText,
  Building2,
  UserRound,
  Users,
  Wallet,
  Wrench,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

export interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Extra path prefixes that should also mark this link active. */
  match?: string[];
}

export const NAV_LINKS: NavLink[] = [
  { href: "/gestao", label: "Painel", icon: LayoutDashboard },
  { href: "/gestao/veiculos", label: "Veículos", icon: Car },
  { href: "/gestao/clientes", label: "Clientes", icon: UserRound },
  {
    href: "/gestao/crm",
    label: "CRM",
    icon: Megaphone,
    match: ["/gestao/crm"],
  },
  { href: "/gestao/planos", label: "Planos", icon: Tags },
  { href: "/gestao/propostas", label: "Propostas", icon: Handshake },
  { href: "/gestao/locacoes", label: "Locações", icon: FileSignature },
  {
    href: "/gestao/modelos",
    label: "Modelos",
    icon: ScrollText,
    // Detail/edit pages still live under the original route prefixes.
    match: ["/gestao/modelos-contrato", "/gestao/modelos-vistoria"],
  },
  { href: "/gestao/vistorias", label: "Vistorias", icon: ClipboardCheck },
  { href: "/gestao/manutencoes", label: "Manutenções", icon: Wrench },
  { href: "/gestao/fornecedores", label: "Fornecedores", icon: Receipt },
  { href: "/gestao/financeiro", label: "Financeiro", icon: Wallet },
  { href: "/gestao/projecoes", label: "Projeções", icon: TrendingUp },
  { href: "/gestao/reembolsos", label: "Reembolsos", icon: HandCoins },
  { href: "/gestao/assinaturas", label: "Assinaturas", icon: PenLine },
  { href: "/gestao/documentos", label: "Documentos", icon: FileText },
  { href: "/gestao/empresa", label: "Empresa", icon: Building2 },
  { href: "/gestao/usuarios", label: "Usuários", icon: Users },
];

/** Whether a link is the active route ("/gestao" matches only exactly). */
export function isActiveLink(link: NavLink, pathname: string): boolean {
  if (link.href === "/gestao") return pathname === "/gestao";

  const prefixes = [link.href, ...(link.match ?? [])];
  return prefixes.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}
