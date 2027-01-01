import Link from "next/link";
import { ArrowDown, ArrowUp, Bank, CaretLeft } from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

/**
 * Peças visuais do painel financeiro (UI_UX.md §7). Tudo aqui é
 * server-safe — sem hooks. Classes escritas por extenso pro Tailwind enxergar.
 */

export const btnPrimary =
  "inline-flex h-[30px] cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,scale] duration-150 active:scale-[0.97] pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 bg-brand text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50";

export const btnSecondary =
  "inline-flex h-[30px] cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,scale] duration-150 active:scale-[0.97] pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 bg-control text-ink shadow-bevel-in hover:bg-[color-mix(in_oklab,var(--color-control)_92%,var(--color-ink))] disabled:cursor-not-allowed disabled:opacity-50";

export const btnGhost =
  "inline-flex h-[30px] cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,scale] duration-150 active:scale-[0.97] pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 text-muted hover:bg-neutral-bg hover:text-ink";

export const btnDanger =
  "inline-flex h-[30px] cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,scale] duration-150 active:scale-[0.97] pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 bg-overdue-solid text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

/** Campo de texto padrão dos formulários. */
export const inputClass =
  "w-full rounded-lg border border-border bg-card px-3 text-sm text-ink placeholder:text-subtle focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25";

/** Busca e seletores das barras de filtro. */
export const filterFieldClass =
  "w-full rounded-lg border-0 bg-control px-3 text-ellipsis text-sm text-ink shadow-bevel-in placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30";

/** Rótulo em cima do campo. */
export const labelClass = "mb-1.5 block text-[13px] font-medium text-muted";

/** Cartão branco flutuando no fundo cinza. */
export function Panel({
  children,
  className = "",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section
      className={`rounded-3xl bg-card shadow-card ${padded ? "p-4 sm:p-5" : ""} ${className}`}
    >
      {children}
    </section>
  );
}

/** Título dentro de um cartão, com texto de apoio e algo à direita (valor, ação). */
export function CardHeader({
  title,
  description,
  aside,
}: {
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-secondary-ink">{description}</p>}
      </div>
      {aside}
    </div>
  );
}

/** Seta de entrada (verde) ou saída (azul). Vermelho fica só para problema. */
export function DirectionIcon({ direction }: { direction: "in" | "out" }) {
  const isIn = direction === "in";
  const IconCmp = isIn ? ArrowUp : ArrowDown;
  return (
    <span
      aria-hidden="true"
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
        isIn ? "bg-paid-bg text-paid-ink" : "bg-onboarding-bg text-onboarding-ink"
      }`}
    >
      <IconCmp size={15} weight="bold" />
    </span>
  );
}

/** Título de seção acima de um cartão/lista. */
export function SectionTitle({
  children,
  action,
  className = "",
}: {
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mb-3 flex items-center justify-between gap-3 px-1 ${className}`}>
      <h2 className="text-[15px] font-bold tracking-tight text-ink">{children}</h2>
      {action}
    </div>
  );
}

/**
 * Cabeçalho da página. Em subpáginas (`back`), mostra o botão redondo de
 * voltar à esquerda, como nos apps de banco.
 */
export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {back && (
          <Link
            href={back.href}
            aria-label={back.label}
            className="mt-0.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-card text-ink shadow-bevel-in transition-colors hover:bg-surface active:scale-95 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <CaretLeft size={16} weight="bold" aria-hidden="true" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.025em] text-ink">
            {title}
          </h1>
          {subtitle && <div className="mt-1 text-sm text-secondary-ink">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex max-w-full items-center gap-2">{actions}</div>}
    </header>
  );
}

/**
 * Cartão de destaque do topo de cada módulo: o número que importa grande,
 * contexto embaixo e, opcionalmente, a fileira de atalhos.
 */
export function HeroCard({
  label,
  value,
  hint,
  tone = "neutral",
  children,
  side,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  tone?: "neutral" | "overdue" | "paid";
  children?: ReactNode;
  /** Coluna à direita do valor principal — ex: saldo real dos bancos conectados. */
  side?: ReactNode;
}) {
  const valueClass =
    tone === "overdue" ? "text-overdue-ink" : tone === "paid" ? "text-paid-ink" : "text-ink";
  return (
    <section className="rounded-3xl bg-card p-5 shadow-card sm:p-6">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-secondary-ink">{label}</p>
          <p
            className={`mt-1 text-[34px] font-semibold leading-none tracking-[-0.025em] tabular-nums sm:text-[44px] ${valueClass}`}
          >
            {value}
          </p>
          {hint && <div className="mt-2 text-[13px] text-secondary-ink">{hint}</div>}
          {children && <div className="mt-5">{children}</div>}
        </div>
        {side && <div className="w-full shrink-0 sm:w-72">{side}</div>}
      </div>
    </section>
  );
}

/** Banco identificado pelo nome da conta/instituição — logo real quando a gente tem, senão iniciais. */
const BANK_LOGOS: Record<string, { label: string; src: string }> = {
  santander: { label: "Santander", src: "/bank-logos/santander.png" },
  c6: { label: "C6 Bank", src: "/bank-logos/c6.svg" },
  bandeirado: { label: "C6 Bank", src: "/bank-logos/c6.svg" },
};

function detectBank(name: string): { label: string; src: string } | null {
  const key = name.toLowerCase();
  for (const [needle, info] of Object.entries(BANK_LOGOS)) {
    if (key.includes(needle)) return info;
  }
  return null;
}

/** Logo do banco reconhecido pelo nome da conta; sem ele, o ícone genérico. */
export function BankLogo({ name }: { name: string }) {
  const bank = detectBank(name);
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-hairline">
      {bank ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={bank.src} alt="" className="h-5 w-5 object-contain" />
      ) : (
        <Bank size={18} weight="fill" className="text-brand" aria-hidden="true" />
      )}
    </span>
  );
}

/** Cartão de saldo de uma conta bancária conectada via Open Finance, com o logo do banco quando reconhecido. */
export function BankBalanceCard({ name, value, error }: { name: string; value?: string; error?: string }) {
  const bank = detectBank(name);
  return (
    <div className="rounded-2xl border border-hairline bg-card p-4">
      <div className="flex items-center gap-2.5">
        <BankLogo name={name} />
        <p className="truncate text-sm font-bold leading-tight text-ink">{bank?.label ?? name}</p>
      </div>
      {error ? (
        <p className="mt-2.5 text-[12px] text-overdue-ink">{error}</p>
      ) : (
        <>
          <p className="mt-3 text-[12px] font-medium text-secondary-ink">Saldo</p>
          <p className="text-xl font-extrabold tabular-nums leading-tight text-ink">{value}</p>
        </>
      )}
    </div>
  );
}

/** Atalho do topo do módulo: botão secundário com ícone e contagem opcional. */
export function QuickAction({
  href,
  label,
  icon: IconCmp,
  badge,
  tone = "brand",
}: {
  href: string;
  label: string;
  icon: Icon;
  /** Contagem ao lado do rótulo (some quando 0). */
  badge?: number;
  tone?: "brand" | "danger";
}) {
  const count = badge ?? 0;
  return (
    <Link href={href} className={btnSecondary}>
      <IconCmp
        size={15}
        aria-hidden="true"
        className={tone === "danger" && count > 0 ? "text-overdue-ink" : "text-muted"}
      />
      {label}
      {count > 0 && (
        <span
          className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 text-[12px] font-medium tabular-nums ${
            tone === "danger" ? "bg-overdue-bg text-overdue-ink" : "bg-neutral-bg text-neutral-ink"
          }`}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

/** Estado vazio: mensagem + chamada pra ação. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-3xl bg-card px-6 py-12 text-center shadow-card">
      <p className="text-[15px] font-bold text-ink">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-sm text-sm text-secondary-ink">{description}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** Erro ao ler o banco de dados, dentro do shell. `hint`: o que mais pode ser. */
export function ConfigError({
  title = "Não foi possível conectar ao banco",
  message,
  hint,
}: {
  title?: string;
  message: string;
  hint?: string;
}) {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-3xl bg-card p-8 text-center shadow-card">
      <h1 className="mb-2 text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</h1>
      <p className="break-words text-sm leading-relaxed text-secondary-ink">{message}</p>
      {hint && <p className="mt-3 text-xs text-secondary-ink">{hint}</p>}
    </div>
  );
}

/** Segmentado em que cada opção é um endereço (abas, modo de exibição). */
export function SegmentedLinks({
  label,
  options,
}: {
  label: string;
  options: { href: string; label: string; active: boolean; icon?: Icon }[];
}) {
  return (
    <nav aria-label={label} className="inline-flex shrink-0 rounded-[10px] bg-raised p-[3px] shadow-bevel-in">
      {options.map((o) => (
        <Link
          key={o.label}
          href={o.href}
          scroll={false}
          aria-current={o.active ? "page" : undefined}
          className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-10 ${
            o.active ? "bg-selected text-ink shadow-bevel-selected" : "text-muted hover:text-ink"
          }`}
        >
          {o.icon && <o.icon size={15} aria-hidden="true" />}
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
