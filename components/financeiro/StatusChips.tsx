import Link from "next/link";
import { FILTER_LABEL, type StatusFilter } from "@/lib/financeiro-status";

const ORDER: StatusFilter[] = ["", "urgent", "overdue", "upcoming", "ok"];

const ACTIVE_CLASS: Record<StatusFilter, string> = {
  "": "bg-brand-light text-brand-ink border-transparent",
  urgent: "bg-overdue-bg text-overdue-ink border-transparent",
  overdue: "bg-overdue-bg text-overdue-ink border-transparent",
  upcoming: "bg-pending-bg text-pending-ink border-transparent",
  ok: "bg-paid-bg text-paid-ink border-transparent",
};

/**
 * Filtro rápido por status. São links (não JS) pra manter a lista renderizada
 * no servidor e o filtro compartilhável pela URL. Preserva a busca ativa.
 */
export function StatusChips({
  active,
  counts,
  search,
  reference,
  segment,
  view,
  inactive,
  metaOnly,
}: {
  active: StatusFilter;
  counts: Record<StatusFilter, number>;
  search: string;
  reference?: string;
  segment?: string;
  view?: string;
  inactive?: boolean;
  metaOnly?: boolean;
}) {
  const hrefFor = (filter: StatusFilter) => {
    const params = new URLSearchParams();
    if (filter) params.set("status", filter);
    if (search) params.set("q", search);
    if (reference) params.set("ref", reference);
    if (segment) params.set("segment", segment);
    if (view) params.set("view", view);
    if (inactive) params.set("inactive", "1");
    if (metaOnly) params.set("meta", "1");
    const query = params.toString();
    return query ? `/financeiro?${query}` : "/financeiro";
  };

  return (
    <div className="fin-scroll-x -mx-4 flex items-center gap-2 px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
      {ORDER.map((filter) => {
        const isActive = filter === active;
        return (
          <Link
            key={filter || "all"}
            href={hrefFor(filter)}
            aria-current={isActive ? "true" : undefined}
            className={`inline-flex h-[30px] pointer-coarse:h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
              isActive
                ? ACTIVE_CLASS[filter]
                : "border-transparent bg-card text-muted shadow-card hover:text-ink"
            }`}
          >
            {FILTER_LABEL[filter]}
            <span className={`tabular-nums ${isActive ? "opacity-80" : "text-secondary-ink"}`}>
              {counts[filter]}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
