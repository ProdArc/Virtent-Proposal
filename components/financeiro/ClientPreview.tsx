import Link from "next/link";
import type { ReactNode } from "react";
import { Check } from "@phosphor-icons/react/dist/ssr";
import type { FinancialBillingRow, FinancialClientRow } from "@/lib/financial";
import { calcBillingTotal } from "@/lib/financial";
import {
  bucketOf,
  dueText,
  hasSetupCharge,
  missingToSend,
  missingValueWarning,
  paymentLabel,
  sumItems,
  type ClientStatus,
  type OpenItem,
} from "@/lib/financeiro-status";
import { billingKindOf, billingMethodTags } from "@/lib/billing-methods";
import { formatCnpj } from "@/lib/cnpj";
import { dayOf } from "@/lib/dates";
import { daysUntil } from "@/lib/urgency";
import { CopyButton } from "./CopyButton";
import { RegisterPaymentButton } from "./RegisterPaymentButton";
import { btnPrimary, btnSecondary } from "./ui";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthLong = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const shortDate = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const fullDate = (iso: string) => iso.split("-").reverse().join("/");
const days = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;
const HISTORY = 5;

const itemLabel = (item: OpenItem) => (item.billing ? paymentLabel(item.billing) : "Implantação");

function Title({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 mt-6 text-[13px] font-semibold text-ink">{children}</h3>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className="shrink-0 text-secondary-ink">{label}</dt>
      <dd className="min-w-0 break-words text-right text-ink">{children}</dd>
    </div>
  );
}

/** Em que ponto está a cobrança: nota → PIX → envio → recebimento. */
function Progress({ item }: { item: OpenItem }) {
  const steps = [
    { label: "NFe", done: item.hasNfe },
    { label: "PIX", done: item.hasPix },
    { label: "Envio", done: Boolean(item.sentAt), note: item.sentAt ? shortDate(dayOf(item.sentAt)) : undefined },
    { label: "Recebido", done: false },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.label} className="relative text-center">
          {i > 0 && (
            <span
              aria-hidden="true"
              className={`absolute right-1/2 top-[11px] mr-[15px] h-0.5 w-[calc(100%-30px)] rounded-full ${
                steps[i - 1].done && s.done ? "bg-paid-solid" : "bg-track"
              }`}
            />
          )}
          <span
            className={`mx-auto flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold ${
              s.done
                ? "bg-paid-solid text-white"
                : i === next
                  ? "text-brand-ink ring-2 ring-inset ring-brand"
                  : "bg-raised text-muted shadow-bevel-in"
            }`}
          >
            {s.done ? <Check size={13} weight="bold" aria-hidden="true" /> : i + 1}
          </span>
          <span className={`mt-1.5 block text-xs ${i === next ? "font-medium text-ink" : "text-secondary-ink"}`}>
            {s.label}
            <span className="sr-only">{s.done ? ": feito" : i === next ? ": próximo passo" : ": pendente"}</span>
          </span>
          {s.note && <span className="block text-xs text-secondary-ink">{s.note}</span>}
        </li>
      ))}
    </ol>
  );
}

/** Mediana de dias entre o vencimento e o pagamento; null com menos de 2 pagamentos. */
function usualDelay(paid: FinancialBillingRow[]): number | null {
  const delays = paid
    .filter((b) => b.paid_at)
    .map((b) => daysUntil(dayOf(b.paid_at as string), b.due_date))
    .sort((a, b) => a - b);
  return delays.length < 2 ? null : delays[Math.floor((delays.length - 1) / 2)];
}

export function ClientPreview({
  client,
  billings,
  status,
}: {
  client: FinancialClientRow;
  billings: FinancialBillingRow[];
  status: ClientStatus;
}) {
  const [current, ...others] = status.openItems;
  const overdue = sumItems(status.openItems.filter((i) => i.daysUntilDue < 0));
  const refHref = (b?: FinancialBillingRow) =>
    b ? `/financeiro/${client.id}?ref=${b.due_date.slice(0, 7)}` : `/financeiro/${client.id}`;

  const missing = current ? missingToSend(client, current) : [];
  const nextAction = !current || current.sentAt ? null : missing.length > 0 ? "Completar cobrança" : "Enviar cobrança";
  const paid = billings.filter((b) => b.paid).sort((a, b) => b.due_date.localeCompare(a.due_date));
  const delay = usualDelay(paid);
  const tone = !current ? "" : bucketOf(current.daysUntilDue);

  const register = (item: OpenItem, variant: "primary" | "secondary", label?: string) => (
    <RegisterPaymentButton
      clientId={client.id}
      clientName={client.name}
      billingId={item.billing?.id}
      what={itemLabel(item)}
      amount={item.value}
      dueLabel={`Vencimento ${fullDate(item.dueDate)}`}
      warning={item.billing && missingValueWarning(item.billing)}
      variant={variant}
      label={label}
    />
  );

  return (
    <div className="text-[13px]">
      {current ? (
        <div className="rounded-2xl bg-surface p-4">
          <p className="text-xs text-muted">{itemLabel(current)}</p>
          <p className="mt-1 text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink">
            {currency.format(current.value)}
          </p>
          <p className="mb-5 mt-1.5 text-xs text-secondary-ink">
            <span
              className={`font-medium ${
                tone === "overdue" ? "text-overdue-ink" : tone === "week" ? "text-pending-ink" : "text-ink"
              }`}
            >
              {dueText(current.daysUntilDue)}
            </span>{" "}
            · {current.daysUntilDue < 0 ? "venceu" : "vence"} em {fullDate(current.dueDate)}
          </p>
          <Progress item={current} />
          {missing.includes("e-mail") && (
            <p className="mt-3 text-xs text-secondary-ink">Falta também o e-mail da unidade.</p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {nextAction && (
              <Link href={refHref(current.billing)} className={btnPrimary}>
                {nextAction}
              </Link>
            )}
            {register(current, nextAction ? "secondary" : "primary")}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-surface p-4">
          <p className="text-[15px] font-semibold text-ink">✓ Tudo em dia</p>
          <p className="text-xs text-secondary-ink">Nenhuma cobrança em aberto.</p>
        </div>
      )}

      {others.length > 0 && (
        <>
          <Title>
            Também em aberto
            <span className="ml-2 text-xs font-normal text-secondary-ink">
              {currency.format(status.openTotal)} no total
              {overdue > current.value && `, ${currency.format(overdue)} vencidos`}
            </span>
          </Title>
          <ul>
            {others.map((item) => (
              <li key={item.billing?.id ?? "implantacao"} className="flex items-center justify-between gap-3 py-1.5">
                <Link href={refHref(item.billing)} className="group/item min-w-0">
                  <span className="block truncate text-ink group-hover/item:text-brand-ink group-hover/item:underline">
                    {itemLabel(item)}
                  </span>
                  <span className={`text-xs ${item.daysUntilDue < 0 ? "text-overdue-ink" : "text-secondary-ink"}`}>
                    <span className="tabular-nums">{currency.format(item.value)}</span> · {dueText(item.daysUntilDue).toLowerCase()}
                  </span>
                </Link>
                {register(item, "secondary", "Registrar")}
              </li>
            ))}
          </ul>
        </>
      )}

      {paid.length > 0 && (
        <>
          <Title>
            Últimos pagamentos
            {delay !== null && (
              <span className="ml-2 text-xs font-normal text-secondary-ink">
                costuma pagar {delay > 0 ? `${days(delay)} depois` : "no prazo"}
              </span>
            )}
          </Title>
          <ul>
            {paid.slice(0, HISTORY).map((b) => {
              const late = b.paid_at ? daysUntil(dayOf(b.paid_at), b.due_date) : 0;
              return (
                <li key={b.id}>
                  <Link
                    href={refHref(b)}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-surface"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Check size={13} weight="bold" aria-hidden="true" className="shrink-0 text-paid-ink" />
                      <span className="truncate text-ink">
                        {monthLong.format(new Date(`${b.due_date}T00:00:00`)).replace(" de ", " ")}
                        {billingKindOf(b) === "meta" && " · Meta"}
                      </span>
                      <span className="shrink-0 text-xs text-secondary-ink">
                        {b.paid_at && shortDate(dayOf(b.paid_at))}
                        {late > 0 && ` · +${days(late)}`}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums text-ink">
                      {currency.format(calcBillingTotal(b).total_value)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <Title>Contrato</Title>
      <dl>
        <Fact label="Cobrança">
          {billingMethodTags(client).map((t) => (
            <span key={t.key} className="block">
              {t.label}
            </span>
          ))}
        </Fact>
        <Fact label="Vencimento">Todo dia {client.due_day}</Fact>
        {hasSetupCharge(client) && (
          <Fact label="Implantação">
            {currency.format(client.setup_value)}
            {client.setup_paid && " · paga"}
          </Fact>
        )}
        <Fact label="Já recebido">{currency.format(status.receivedTotal)}</Fact>
        {client.segment && <Fact label="Segmento">{client.segment}</Fact>}
        {client.cnpj && (
          <Fact label="CNPJ">
            <span className="flex items-center gap-1 tabular-nums">
              {formatCnpj(client.cnpj)}
              <CopyButton value={formatCnpj(client.cnpj)} what="CNPJ" />
            </span>
          </Fact>
        )}
        <Fact label="E-mail">
          {client.email ? (
            <span className="flex items-center gap-1">
              <span title={client.email} className="max-w-[11rem] truncate">
                {client.email}
              </span>
              <CopyButton value={client.email} what="E-mail" />
            </span>
          ) : (
            "Não cadastrado"
          )}
        </Fact>
      </dl>

      <Link href={`/financeiro/${client.id}`} className={`${btnSecondary} mt-4 w-full`}>
        Abrir ficha completa
      </Link>
    </div>
  );
}
