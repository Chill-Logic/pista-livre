import { Fragment } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface Crumb {
  label: string;
  href?: string;
}

/** Explorer-style breadcrumb path; the last item is the current location. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          <Fragment key={i}>
            {i > 0 && (
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            {item.href && !last ? (
              <Link
                href={item.href}
                className="text-muted-foreground hover:text-primary"
              >
                {item.label}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{item.label}</span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
