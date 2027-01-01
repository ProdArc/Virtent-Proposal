import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Bank,
  ChartBar,
  FileText,
  HandCoins,
  Receipt,
  Wallet,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { getSessionUser } from "@/lib/auth";
import { isPhone } from "@/lib/device";
import { listProposals } from "@/lib/proposals";
import { listFinancialClients, getBillingSummaryByClient } from "@/lib/financial";
import { PageHeader } from "@/components/financeiro/ui";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const SHORTCUTS: { href: string; label: string; icon: Icon }[] = [
  { href: "/financeiro/dashboard", label: "Dashboard", icon: ChartBar },
  { href: "/financeiro/pagar", label: "A pagar", icon: Receipt },
  { href: "/financeiro/caixa", label: "Caixa", icon: Bank },
  { href: "/financeiro/meta", label: "Repasse Meta", icon: HandCoins },
];

/** Cartão de uma área: ele todo leva a `href`; `children` fica por cima, com links próprios. */
function AreaCard({
  href,
  icon: IconCmp,
  title,
  description,
  value,
  unit,
  note,
  children,
}: {
  href: string;
  icon: Icon;
  title: string;
  description: string;
  value: string;
  unit: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <section className="group relative flex flex-col rounded-3xl bg-card p-5 shadow-card transition-shadow hover:shadow-float sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-light text-brand-ink">
          <IconCmp size={20} aria-hidden="true" />
        </span>
        <ArrowRight
          size={18}
          aria-hidden="true"
          className="text-secondary-ink transition-[translate,color] group-hover:translate-x-0.5 group-hover:text-ink"
        />
      </div>
      <h2 className="mt-4 text-[17px] font-semibold tracking-[-0.01em] text-ink">
        <Link
          href={href}
          className="after:absolute after:inset-0 after:rounded-3xl focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand/50"
        >
          {title}
        </Link>
      </h2>
      <p className="mt-1 text-sm text-secondary-ink">{description}</p>
      <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[34px] font-semibold leading-none tracking-[-0.025em] tabular-nums text-ink">
        {value}
        <span className="text-sm font-normal tracking-normal text-secondary-ink">{unit}</span>
      </p>
      {note && <p className="mt-2 text-[13px] text-secondary-ink">{note}</p>}
      {children}
    </section>
  );
}

// Os números dos cards (propostas cadastradas, cobranças em aberto) mudam a
// cada acesso — sem cache, senão o painel fica desatualizado.
export const dynamic = "force-dynamic";

export default async function PainelPage() {
  // No celular não há o que escolher: financeiro é o uso do dia a dia.
  if (await isPhone()) redirect("/financeiro");

  // Sem banco configurado o número vira "—"; o painel continua servindo de menu.
  const [user, proposals, finance] = await Promise.all([
    getSessionUser(),
    listProposals()
      .then((list) => list.length)
      .catch(() => null),
    Promise.all([listFinancialClients(), getBillingSummaryByClient()])
      .then(([clients, summaries]) => ({
        clients: clients.length,
        open: Object.values(summaries).reduce((sum, s) => sum + s.openTotal, 0),
      }))
      .catch(() => null),
  ]);

  return (
    <>
      <PageHeader
        title={user ? `Olá, ${capitalize(user)}` : "Painel"}
        subtitle="Escolha por onde começar."
      />

      <div className="grid gap-4 md:grid-cols-[1.35fr_1fr]">
        <AreaCard
          href="/financeiro"
          icon={Wallet}
          title="Financeiro"
          description="Cobranças, contas a pagar, caixa e resultado."
          value={finance ? currency.format(finance.open) : "—"}
          unit="em aberto"
          note={
            finance
              ? `${finance.clients} ${finance.clients === 1 ? "cliente cadastrado" : "clientes cadastrados"}`
              : undefined
          }
        >
          <nav
            aria-label="Atalhos do financeiro"
            className="relative mt-6 flex flex-wrap gap-2 border-t border-hairline pt-4"
          >
            {SHORTCUTS.map(({ href, label, icon: IconCmp }) => (
              <Link
                key={href}
                href={href}
                className="inline-flex h-[30px] items-center gap-[7px] rounded-lg bg-control px-3 text-[13px] font-medium text-ink shadow-bevel-in transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-11"
              >
                <IconCmp size={15} aria-hidden="true" className="text-muted" />
                {label}
              </Link>
            ))}
          </nav>
        </AreaCard>

        <AreaCard
          href="/propostas"
          icon={FileText}
          title="Propostas"
          description="Crie propostas e copie o link para enviar ao cliente."
          value={proposals === null ? "—" : String(proposals)}
          unit={proposals === 1 ? "proposta" : "propostas"}
        />
      </div>
    </>
  );
}
