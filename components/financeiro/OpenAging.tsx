import Link from "next/link";
import type { Bucket } from "@/lib/financeiro-status";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const BUCKET: Record<Bucket, { label: string; fill: string }> = {
  overdue: { label: "Vencido", fill: "bg-overdue-solid" },
  week: { label: "Vence em até 7 dias", fill: "bg-pending-solid" },
  month: { label: "Vence em 8 a 30 dias", fill: "bg-ink/45" },
  later: { label: "Vence depois", fill: "bg-ink/20" },
};

export interface AgingSlice {
  bucket: Bucket;
  value: number;
  clients: number;
}

/**
 * Quanto do total em aberto já venceu e quanto ainda vai vencer. As faixas são
 * o próprio filtro da lista: clicar mostra só os clientes daquela faixa.
 */
export function OpenAging({
  slices,
  openClients,
  oldestDays,
  active,
  hrefFor,
}: {
  slices: AgingSlice[];
  openClients: number;
  /** Dias de atraso da cobrança mais antiga; 0 se nada venceu. */
  oldestDays: number;
  active: string;
  hrefFor: (bucket: Bucket | "") => string;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const overdue = slices.find((s) => s.bucket === "overdue");
  const isLate = Boolean(overdue && overdue.clients > 0);

  return (
    <section className="rounded-3xl bg-card p-2 shadow-card">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-3 pt-3 sm:px-4 sm:pt-4">
        <div>
          <p className="text-[13px] font-medium text-secondary-ink">
            {isLate ? "Vencido, para cobrar agora" : "Vencido"}
          </p>
          <p
            className={`mt-1 text-[34px] font-semibold leading-none tracking-[-0.025em] sm:text-[44px] ${
              isLate ? "text-overdue-ink" : "text-ink"
            }`}
          >
            {currency.format(overdue?.value ?? 0)}
          </p>
          <p className="mt-2 text-[13px] text-secondary-ink">
            {isLate
              ? `${overdue?.clients} ${overdue?.clients === 1 ? "cliente" : "clientes"} · o mais antigo há ${oldestDays} ${oldestDays === 1 ? "dia" : "dias"}`
              : "✓ Ninguém em atraso"}
          </p>
        </div>
        <div className="sm:text-right">
          <p className="text-[13px] font-medium text-secondary-ink">Total em aberto</p>
          <p className="mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink">
            {currency.format(total)}
          </p>
          <p className="text-[13px] text-secondary-ink">
            {openClients} {openClients === 1 ? "cliente" : "clientes"}
          </p>
        </div>
      </div>

      <div aria-hidden="true" className="mx-3 mb-3 mt-5 flex h-2 gap-0.5 overflow-hidden rounded-full sm:mx-4">
        {total === 0 && <span className="flex-1 bg-track" />}
        {slices
          .filter((s) => s.value > 0)
          .map((s) => (
            <span
              key={s.bucket}
              className={`${BUCKET[s.bucket].fill} min-w-1 transition-opacity ${
                active && active !== s.bucket ? "opacity-30" : ""
              }`}
              style={{ flexGrow: s.value, flexBasis: 0 }}
            />
          ))}
      </div>

      <div className="grid grid-cols-2 gap-1 lg:grid-cols-4">
        {slices.map((s) => {
          const isActive = active === s.bucket;
          return (
            <Link
              key={s.bucket}
              href={hrefFor(isActive ? "" : s.bucket)}
              scroll={false}
              aria-current={isActive ? "true" : undefined}
              title={isActive ? "Mostrar todos" : "Mostrar só estes clientes"}
              className={`block min-w-0 rounded-2xl px-3 py-2.5 transition-colors sm:px-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
                isActive ? "bg-brand-light" : "hover:bg-surface"
              }`}
            >
              <span className="flex items-center gap-2 text-xs text-muted">
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${BUCKET[s.bucket].fill}`} />
                {BUCKET[s.bucket].label}
              </span>
              <span className="mt-1 block text-[15px] font-semibold tabular-nums text-ink">
                {currency.format(s.value)}
              </span>
              <span className="block text-xs text-secondary-ink">
                {s.clients} {s.clients === 1 ? "cliente" : "clientes"}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
