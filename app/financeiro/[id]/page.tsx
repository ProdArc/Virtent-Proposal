import { notFound } from "next/navigation";
import {
  calcBillingTotal,
  distinctSegments,
  ensureCurrentBilling,
  getComprovanteSignedUrl,
  getFinancialClient,
  getNfeSignedUrl,
  listBillingsForClient,
  listFinancialClients,
  nextCycleDueDate,
  type FinancialBillingRow,
} from "@/lib/financial";
import { billingEmailBlockedReason, renderBillingEmail, renderSetupEmail, setupEmailBlockedReason } from "@/lib/email";
import { billingKindOf, billingMethodTags, formatFee, hasMonthlyBilling } from "@/lib/billing-methods";
import { CycleSwitcher, type CycleTab } from "@/components/financeiro/CycleSwitcher";
import type { Tone } from "@/lib/urgency";
import { EditClientButton } from "./EditClientForm";
import { ConfirmButton } from "./ConfirmButton";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { SendEmailButton } from "@/components/ui/SendEmailButton";
import { btnSecondary, PageHeader } from "@/components/financeiro/ui";
import { RegisterPaymentButton } from "@/components/financeiro/RegisterPaymentButton";
import { missingValueWarning, paymentLabel } from "@/lib/financeiro-status";
import { formatCnpj } from "@/lib/cnpj";
import {
  deleteBillingAction,
  deleteBillingComprovanteAction,
  deleteClientAction,
  deleteNfeAction,
  deleteSetupComprovanteAction,
  deleteSetupNfeAction,
  generateNextBillingAction,
  sendBillingEmailAction,
  sendSetupEmailAction,
  setClientCanceledAction,
  toggleBillingPaidAction,
  toggleSetupPaidAction,
  updateBillingMetaAction,
  updateBillingMonthlyValueAction,
  updateBillingPixLinkAction,
  updateBillingRevenueAction,
  updateSetupPixLinkAction,
  uploadBillingComprovanteAction,
  uploadNfeAction,
  uploadSetupComprovanteAction,
  uploadSetupNfeAction,
} from "./actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const intFmt = new Intl.NumberFormat("pt-BR");
const monthYearFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function cycleLabel(iso: string): string {
  return capitalize(monthYearFmt.format(new Date(`${iso}T00:00:00`)));
}

function isOverdue(b: FinancialBillingRow, todayIso: string): boolean {
  return !b.paid && b.due_date < todayIso;
}

function isFuture(b: FinancialBillingRow, todayIso: string): boolean {
  return !b.paid && b.due_date > todayIso;
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className="h-4 w-4 shrink-0 text-subtle transition-transform duration-200 group-open:rotate-90"
    >
      <path
        d="M7 4l6 6-6 6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Status de pagamento muda a cada baixa; e a cobrança do ciclo atual precisa
// ser gerada (ensureCurrentBilling) sempre que a página é aberta.
export const dynamic = "force-dynamic";

export default async function FinanceiroClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ref?: string }>;
}) {
  const { id } = await params;
  const { ref } = await searchParams;

  const clientRow = await getFinancialClient(id);
  if (!clientRow) notFound();
  const client = clientRow;

  await ensureCurrentBilling(client);
  const billings = await listBillingsForClient(id);

  let segmentSuggestions: string[] = [];
  try {
    segmentSuggestions = distinctSegments(await listFinancialClients());
  } catch {
    segmentSuggestions = [];
  }

  const nfeUrls: Record<string, string> = {};
  const comprovanteUrls: Record<string, string> = {};
  await Promise.all([
    ...billings
      .filter((b) => b.nfe_path)
      .map(async (b) => {
        const url = await getNfeSignedUrl(b.nfe_path!);
        if (url) nfeUrls[b.id] = url;
      }),
    ...billings
      .filter((b) => b.comprovante_path)
      .map(async (b) => {
        const url = await getComprovanteSignedUrl(b.comprovante_path!);
        if (url) comprovanteUrls[b.id] = url;
      }),
  ]);

  const setupComprovanteUrl = client.setup_comprovante_path
    ? await getComprovanteSignedUrl(client.setup_comprovante_path)
    : null;
  const setupNfeUrl = client.setup_nfe_path ? await getNfeSignedUrl(client.setup_nfe_path) : null;

  const setupEmailPreview = renderSetupEmail(client);
  const setupEmailBlocked = setupEmailBlockedReason(client);

  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);

  const openBillings = billings.filter((b) => !b.paid);
  const overdueBillings = openBillings.filter((b) => isOverdue(b, todayIso));
  const paidBillings = billings.filter((b) => b.paid);
  const openTotal = openBillings.reduce((sum, b) => sum + calcBillingTotal(b).total_value, 0);
  const receivedTotal = paidBillings.reduce((sum, b) => sum + calcBillingTotal(b).total_value, 0);

  // Ciclo que o botão "Gerar próxima mensalidade" criaria — além do que
  // ensureCurrentBilling já adianta automaticamente, pra quando o usuário
  // quer forçar a mão (ver lib/financial.ts).
  const lastDueDate = billings.reduce(
    (latest, b) => (b.due_date > latest ? b.due_date : latest),
    client.first_billing_date
  );
  const nextCycleDate =
    billings.length === 0 ? client.first_billing_date : nextCycleDueDate(lastDueDate, client.due_day);
  const nextCycleAlreadyExists = billings.some((b) => b.due_date.slice(0, 7) === nextCycleDate.slice(0, 7));

  const methodTags = billingMethodTags(client);
  const hasMetaBillings = billings.some((b) => billingKindOf(b) === "meta");

  function billingCard(b: FinancialBillingRow) {
    const { commission_value, meta_fee_value, pass_through_value, total_value } = calcBillingTotal(b);
    const isMeta = billingKindOf(b) === "meta";
    // Valor arrecadado só importa pra quem cobra % — em cliente de valor fixo vira ruído.
    const showRevenue = Number(b.commission_pct) > 0 || Number(b.revenue_amount) > 0;
    const overdue = isOverdue(b, todayIso);
    const future = isFuture(b, todayIso);
    const billingEmailPreview = renderBillingEmail(client, b);
    const billingEmailBlocked = billingEmailBlockedReason(client, b);
    const statusLabel = b.paid ? "Paga" : overdue ? "Atrasada" : future ? "Futura" : "Pendente";
    const statusClass = b.paid
      ? "bg-paid-bg text-paid-ink"
      : overdue
        ? "bg-overdue-bg text-overdue-ink"
        : future
          ? "bg-neutral-bg text-secondary-ink"
          : "bg-pending-bg text-pending-ink";

    return (
      <section key={b.id} className="border-t border-hairline pt-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{cycleLabel(b.due_date)}</h3>
              <span className={`rounded-md px-1.5 py-0.5 text-[12px] font-medium ${statusClass}`}>{statusLabel}</span>
              {isMeta && (
                <span className="rounded-md bg-meta-bg px-1.5 py-0.5 text-[12px] font-medium text-meta-ink">
                  Repasse Meta
                </span>
              )}
              {!isMeta && hasMetaBillings && (
                <span className="rounded-md bg-neutral-bg px-1.5 py-0.5 text-[12px] font-medium text-neutral-ink">
                  Mensalidade
                </span>
              )}
            </div>
            <p className="mt-1 text-2xl font-semibold tracking-[-0.02em] tabular-nums text-ink">
              {currency.format(total_value)}
            </p>
            <p className="text-xs text-secondary-ink">
              Vencimento {dateFmt(b.due_date)}
              {b.paid && b.paid_at && ` · recebido em ${new Date(b.paid_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`}
            </p>
          </div>

          {b.paid ? (
            <form action={toggleBillingPaidAction}>
              <input type="hidden" name="billingId" value={b.id} />
              <input type="hidden" name="clientId" value={client.id} />
              <input type="hidden" name="paid" value="false" />
              <ConfirmButton
                confirmText={`Desfazer o recebimento de ${currency.format(total_value)}? A cobrança volta a ficar em aberto e o Caixa ganha um estorno.`}
                className={btnSecondary}
              >
                Desfazer recebimento
              </ConfirmButton>
            </form>
          ) : (
            <RegisterPaymentButton
              clientId={client.id}
              clientName={client.name}
              billingId={b.id}
              what={paymentLabel(b)}
              amount={total_value}
              dueLabel={`Vencimento ${dateFmt(b.due_date)}`}
              warning={missingValueWarning(b)}
            />
          )}
        </div>

        <div>
          {future && (
            <p className="mt-4 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
              Ciclo futuro ({cycleLabel(b.due_date)}). O que for lançado aqui entra no faturamento
              de {cycleLabel(b.due_date).toLowerCase()}, não no do mês atual.
            </p>
          )}
          <div className="mb-4 mt-5 flex flex-wrap items-end gap-3">
            {isMeta ? (
              <>
                <form action={updateBillingMetaAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="billingId" value={b.id} />
                  <input type="hidden" name="clientId" value={client.id} />
                  <div>
                    <label className="block text-[12px] font-semibold text-muted mb-1">
                      Contatos disparados
                    </label>
                    <input
                      name="metaDispatches"
                      type="text"
                      inputMode="numeric"
                      defaultValue={b.meta_dispatches ? intFmt.format(b.meta_dispatches) : ""}
                      placeholder="Ex: 100.000"
                      className="w-36 rounded-lg border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-muted mb-1">
                      Custo Meta no mês
                    </label>
                    <CurrencyInput name="metaCost" defaultValue={b.meta_cost} className="w-36" />
                  </div>
                  <SubmitButton
                    pendingLabel="Salvando..."
                    className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                  >
                    Salvar
                  </SubmitButton>
                </form>

                <div className="text-xs text-secondary-ink ml-auto text-right">
                  <p>
                    Custo Meta {currency.format(pass_through_value)} · {intFmt.format(b.meta_dispatches)}{" "}
                    disparos × {formatFee(b.meta_fee_per_dispatch)} = {currency.format(meta_fee_value)}
                  </p>
                  <p className="font-semibold text-ink tabular-nums">
                    Total a cobrar: {currency.format(total_value)}
                  </p>
                </div>
              </>
            ) : (
              <>
                <form action={updateBillingMonthlyValueAction} className="flex items-end gap-2">
                  <input type="hidden" name="billingId" value={b.id} />
                  <input type="hidden" name="clientId" value={client.id} />
                  <div>
                    <label className="block text-[12px] font-semibold text-muted mb-1">
                      Mensalidade deste ciclo
                    </label>
                    <CurrencyInput name="monthlyValue" defaultValue={b.monthly_value} className="w-36" />
                  </div>
                  <SubmitButton
                    pendingLabel="Salvando..."
                    className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                  >
                    Salvar
                  </SubmitButton>
                </form>

                {showRevenue && (
                  <form action={updateBillingRevenueAction} className="flex items-end gap-2">
                    <input type="hidden" name="billingId" value={b.id} />
                    <input type="hidden" name="clientId" value={client.id} />
                    <div>
                      <label className="block text-[12px] font-semibold text-muted mb-1">
                        Valor arrecadado
                      </label>
                      <CurrencyInput name="revenueAmount" defaultValue={b.revenue_amount} className="w-36" />
                    </div>
                    <SubmitButton
                      pendingLabel="Salvando..."
                      className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                    >
                      Salvar
                    </SubmitButton>
                  </form>
                )}

                <div className="text-xs text-secondary-ink ml-auto text-right">
                  <p>
                    Mensalidade {currency.format(b.monthly_value)}
                    {showRevenue && (
                      <>
                        {" "}
                        · comissão {b.commission_pct}% = {currency.format(commission_value)}
                      </>
                    )}
                  </p>
                  <p className="font-semibold text-ink tabular-nums">
                    Total a cobrar: {currency.format(total_value)}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl bg-tint p-4">
            <p className="text-xs font-semibold text-secondary-ink mb-3">
              Anexos e pagamento
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[12px] font-semibold text-muted mb-1.5">NFe</p>
                {b.nfe_path ? (
                  <div className="flex items-center gap-3">
                    <a
                      href={nfeUrls[b.id] ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors"
                    >
                      Ver NFe
                    </a>
                    <form action={deleteNfeAction}>
                      <input type="hidden" name="billingId" value={b.id} />
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="path" value={b.nfe_path} />
                      <ConfirmButton
                        confirmText="Excluir a NFe desta cobrança?"
                        className="text-xs font-medium text-overdue-ink hover:text-overdue-deep transition-colors"
                      >
                        Excluir
                      </ConfirmButton>
                    </form>
                  </div>
                ) : (
                  <form action={uploadNfeAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="billingId" value={b.id} />
                    <input type="hidden" name="clientId" value={client.id} />
                    <input
                      type="file"
                      name="file"
                      accept=".pdf,.xml"
                      required
                      className="text-xs text-secondary-ink file:mr-2 file:text-xs file:font-semibold file:px-2.5 file:py-1.5 file:rounded-md file:border file:border-border file:bg-card file:text-ink hover:file:bg-surface file:cursor-pointer min-h-10"
                    />
                    <SubmitButton
                      pendingLabel="Enviando..."
                      className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border bg-card text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                    >
                      Enviar
                    </SubmitButton>
                  </form>
                )}
              </div>

              <div>
                <p className="text-[12px] font-semibold text-muted mb-1.5">Comprovante de pagamento</p>
                {b.comprovante_path ? (
                  <div className="flex items-center gap-3">
                    <a
                      href={comprovanteUrls[b.id] ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors"
                    >
                      Ver comprovante
                    </a>
                    <form action={deleteBillingComprovanteAction}>
                      <input type="hidden" name="billingId" value={b.id} />
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="path" value={b.comprovante_path} />
                      <ConfirmButton
                        confirmText="Excluir o comprovante desta cobrança?"
                        className="text-xs font-medium text-overdue-ink hover:text-overdue-deep transition-colors"
                      >
                        Excluir
                      </ConfirmButton>
                    </form>
                  </div>
                ) : (
                  <form
                    action={uploadBillingComprovanteAction}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input type="hidden" name="billingId" value={b.id} />
                    <input type="hidden" name="clientId" value={client.id} />
                    <input
                      type="file"
                      name="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      required
                      className="text-xs text-secondary-ink file:mr-2 file:text-xs file:font-semibold file:px-2.5 file:py-1.5 file:rounded-md file:border file:border-border file:bg-card file:text-ink hover:file:bg-surface file:cursor-pointer min-h-10"
                    />
                    <SubmitButton
                      pendingLabel="Enviando..."
                      className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border bg-card text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                    >
                      Enviar
                    </SubmitButton>
                  </form>
                )}
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <form action={updateBillingPixLinkAction} className="flex items-end gap-2">
                <input type="hidden" name="billingId" value={b.id} />
                <input type="hidden" name="clientId" value={client.id} />
                <div className="flex-1">
                  <label className="block text-[12px] font-semibold text-muted mb-1">
                    Link de cobrança PIX
                  </label>
                  <input
                    name="pixLink"
                    type="text"
                    defaultValue={b.pix_link ?? ""}
                    placeholder="Link ou código copia-e-cola"
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
                  />
                </div>
                <SubmitButton
                  pendingLabel="Salvando..."
                  className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border bg-card text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                >
                  Salvar
                </SubmitButton>
              </form>
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <SendEmailButton
                action={sendBillingEmailAction}
                hiddenFields={{ billingId: b.id, clientId: client.id }}
                to={billingEmailPreview.to}
                subject={billingEmailPreview.subject}
                previewHtml={billingEmailPreview.html}
                blockedReason={billingEmailBlocked}
                sentAt={b.email_sent_at}
              />
            </div>
          </div>

          <form action={deleteBillingAction} className="mt-3 flex justify-end">
            <input type="hidden" name="billingId" value={b.id} />
            <input type="hidden" name="clientId" value={client.id} />
            <ConfirmButton
              confirmText={`Excluir a cobrança de ${cycleLabel(b.due_date).toLowerCase()}? ${b.paid ? `O recebimento de ${currency.format(total_value)} é estornado no Caixa. ` : ""}Não dá para desfazer.`}
              className="text-xs font-medium text-secondary-ink transition-colors hover:text-overdue-ink"
            >
              Excluir cobrança
            </ConfirmButton>
          </form>
        </div>
      </section>
    );
  }

  // Faixa de meses: um chip por referência, na ordem do tempo. Quando o mês tem
  // mensalidade + repasse Meta, vale o estado que mais pede ação.
  const monthKeys = [...new Set(billings.map((b) => b.due_date.slice(0, 7)))].sort();
  const cycleState = (b: FinancialBillingRow): "overdue" | "pending" | "future" | "paid" =>
    b.paid ? "paid" : isOverdue(b, todayIso) ? "overdue" : isFuture(b, todayIso) ? "future" : "pending";
  const STATE_RANK = ["overdue", "pending", "future", "paid"] as const;
  const STATE_TONE: Record<(typeof STATE_RANK)[number], Tone> = {
    overdue: "overdue",
    pending: "pending",
    future: "neutral",
    paid: "paid",
  };
  const STATE_HINT: Record<(typeof STATE_RANK)[number], string> = {
    overdue: "Atrasada",
    pending: "Pendente",
    future: "Futura",
    paid: "Paga",
  };
  const monthShort = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" });

  const cycleTabs: CycleTab[] = monthKeys.map((key) => {
    const rows = billings.filter((b) => b.due_date.slice(0, 7) === key);
    const states = rows.map(cycleState);
    const worst = STATE_RANK.find((st) => states.includes(st)) ?? "paid";
    return {
      key,
      label: capitalize(monthShort.format(new Date(`${key}-01T00:00:00`)).replace(".", "")),
      tone: STATE_TONE[worst],
      hint: STATE_HINT[worst],
    };
  });

  const cyclePanels: Record<string, React.ReactNode> = {};
  for (const key of monthKeys) {
    cyclePanels[key] = (
      <div className="flex flex-col gap-6">
        {billings.filter((b) => b.due_date.slice(0, 7) === key).map(billingCard)}
      </div>
    );
  }

  // Mês aberto de início: o da URL (?ref=2026-10), senão o ciclo atual, senão
  // a pendência mais antiga, senão o último gerado.
  const currentKey = todayIso.slice(0, 7);
  const firstUnpaidKey = cycleTabs.find((t) => t.tone !== "paid")?.key;
  const initialCycle =
    ref && monthKeys.includes(ref)
      ? ref
      : monthKeys.includes(currentKey)
        ? currentKey
        : (firstUnpaidKey ?? monthKeys[monthKeys.length - 1] ?? "");

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={{ href: "/financeiro", label: "Voltar para A receber" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {client.name}
            {client.canceled_at && (
              <span className="rounded-md bg-neutral-bg px-2.5 py-0.5 text-xs font-semibold text-secondary-ink">
                Cancelado
              </span>
            )}
          </span>
        }
        subtitle={
          <span className="flex flex-wrap gap-x-3 gap-y-0.5">
            {client.cnpj && <span>CNPJ {formatCnpj(client.cnpj)}</span>}
            {client.email && <span className="break-all">{client.email}</span>}
            {client.segment && <span>{client.segment}</span>}
          </span>
        }
        actions={
          <EditClientButton
            client={client}
            segmentSuggestions={segmentSuggestions}
            openCount={openBillings.length}
            situation={
              <div className="mt-3 space-y-4">
                <form action={setClientCanceledAction} className="flex flex-wrap items-center justify-between gap-3">
                  <input type="hidden" name="id" value={client.id} />
                  <input type="hidden" name="canceled" value={(!client.canceled_at).toString()} />
                  <p className="min-w-0 flex-1 basis-56 text-xs text-secondary-ink">
                    {client.canceled_at
                      ? "Reativar faz as cobranças mensais voltarem a ser geradas."
                      : "Cancelar para de gerar cobranças novas. O histórico e o que está em aberto continuam."}
                  </p>
                  <ConfirmButton
                    confirmText={
                      client.canceled_at
                        ? `Reativar "${client.name}"? As cobranças mensais voltam a ser geradas a partir de agora.`
                        : `Cancelar "${client.name}"? Para de gerar cobranças novas. O histórico e o que já está em aberto continuam.`
                    }
                    className={btnSecondary}
                  >
                    {client.canceled_at ? "Reativar cliente" : "Cancelar cliente"}
                  </ConfirmButton>
                </form>
                <form action={deleteClientAction} className="flex flex-wrap items-center justify-between gap-3">
                  <input type="hidden" name="id" value={client.id} />
                  <p className="min-w-0 flex-1 basis-56 text-xs text-secondary-ink">
                    Excluir apaga o cliente e todas as cobranças dele, inclusive as pagas.
                  </p>
                  <ConfirmButton
                    confirmText={`Excluir "${client.name}" e todas as cobranças? Os recebimentos dele são estornados no Caixa. Não dá para desfazer.`}
                    className={`${btnSecondary} !text-overdue-ink`}
                  >
                    Excluir cliente
                  </ConfirmButton>
                </form>
              </div>
            }
          />
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {methodTags.map((t) => (
          <span
            key={t.key}
            className={`rounded-md px-2.5 py-1 text-[12px] font-semibold ${t.key === "meta" ? "bg-meta-bg text-meta-ink" : "bg-neutral-bg text-neutral-ink"}`}
          >
            {t.label}
          </span>
        ))}
      </div>

        {/* Implantação */}
        <details
          open={!client.setup_paid && Number(client.setup_value) > 0}
          className="group mt-3.5 overflow-hidden rounded-3xl bg-card shadow-card"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 sm:p-5 select-none hover:bg-surface transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              <ChevronIcon />
              <div className="min-w-0">
                <p className="text-[15px] font-bold tracking-tight text-ink mb-1">
                  Implantação
                </p>
                <p className="text-lg font-bold text-ink tabular-nums">
                  {currency.format(client.setup_value)}
                </p>
                {client.setup_due_date && (
                  <p className="text-xs text-subtle">
                    Vencimento: {dateFmt(client.setup_due_date)}
                  </p>
                )}
              </div>
            </div>
            <span
              className={`shrink-0 text-[12px] font-semibold px-2.5 py-1 rounded-md ${
                client.setup_paid ? "bg-paid-bg text-paid-ink" : "bg-pending-bg text-pending-ink"
              }`}
            >
              {client.setup_paid ? "Paga" : "Pendente"}
            </span>
          </summary>

          <div className="px-4 pb-4 sm:px-5 sm:pb-5">
            <div className="border-t border-hairline pt-4">
              {client.setup_paid ? (
                <form action={toggleSetupPaidAction}>
                  <input type="hidden" name="id" value={client.id} />
                  <input type="hidden" name="paid" value="false" />
                  <ConfirmButton
                    confirmText={`Desfazer o recebimento de ${currency.format(client.setup_value)}? A implantação volta a ficar em aberto e o Caixa ganha um estorno.`}
                    className={btnSecondary}
                  >
                    Desfazer recebimento
                  </ConfirmButton>
                </form>
              ) : (
                <RegisterPaymentButton
                  clientId={client.id}
                  clientName={client.name}
                  what="Implantação"
                  amount={Number(client.setup_value)}
                  dueLabel={client.setup_due_date ? `Vencimento ${dateFmt(client.setup_due_date)}` : "Sem vencimento definido"}
                />
              )}
            </div>

          <div className="mt-4 rounded-2xl bg-tint p-4">
            <p className="text-xs font-semibold text-secondary-ink mb-3">
              Anexos e pagamento
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[12px] font-semibold text-muted mb-1.5">NFe</p>
                {client.setup_nfe_path ? (
                  <div className="flex items-center gap-3">
                    <a
                      href={setupNfeUrl ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors"
                    >
                      Ver NFe
                    </a>
                    <form action={deleteSetupNfeAction}>
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="path" value={client.setup_nfe_path} />
                      <ConfirmButton
                        confirmText="Excluir a NFe da implantação?"
                        className="text-xs font-medium text-overdue-ink hover:text-overdue-deep transition-colors"
                      >
                        Excluir
                      </ConfirmButton>
                    </form>
                  </div>
                ) : (
                  <form
                    action={uploadSetupNfeAction}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input type="hidden" name="clientId" value={client.id} />
                    <input
                      type="file"
                      name="file"
                      accept=".pdf,.xml"
                      required
                      className="text-xs text-secondary-ink file:mr-2 file:text-xs file:font-semibold file:px-2.5 file:py-1.5 file:rounded-md file:border file:border-border file:bg-card file:text-ink hover:file:bg-surface file:cursor-pointer min-h-10"
                    />
                    <SubmitButton
                      pendingLabel="Enviando..."
                      className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border bg-card text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                    >
                      Enviar
                    </SubmitButton>
                  </form>
                )}
              </div>

              <div>
                <p className="text-[12px] font-semibold text-muted mb-1.5">Comprovante de pagamento</p>
                {client.setup_comprovante_path ? (
                  <div className="flex items-center gap-3">
                    <a
                      href={setupComprovanteUrl ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors"
                    >
                      Ver comprovante
                    </a>
                    <form action={deleteSetupComprovanteAction}>
                      <input type="hidden" name="clientId" value={client.id} />
                      <input type="hidden" name="path" value={client.setup_comprovante_path} />
                      <ConfirmButton
                        confirmText="Excluir o comprovante da implantação?"
                        className="text-xs font-medium text-overdue-ink hover:text-overdue-deep transition-colors"
                      >
                        Excluir
                      </ConfirmButton>
                    </form>
                  </div>
                ) : (
                  <form
                    action={uploadSetupComprovanteAction}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input type="hidden" name="clientId" value={client.id} />
                    <input
                      type="file"
                      name="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      required
                      className="text-xs text-secondary-ink file:mr-2 file:text-xs file:font-semibold file:px-2.5 file:py-1.5 file:rounded-md file:border file:border-border file:bg-card file:text-ink hover:file:bg-surface file:cursor-pointer min-h-10"
                    />
                    <SubmitButton
                      pendingLabel="Enviando..."
                      className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border bg-card text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                    >
                      Enviar
                    </SubmitButton>
                  </form>
                )}
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <form action={updateSetupPixLinkAction} className="flex items-end gap-2">
                <input type="hidden" name="clientId" value={client.id} />
                <div className="flex-1">
                  <label className="block text-[12px] font-semibold text-muted mb-1">
                    Link de cobrança PIX
                  </label>
                  <input
                    name="pixLink"
                    type="text"
                    defaultValue={client.setup_pix_link ?? ""}
                    placeholder="Link ou código copia-e-cola"
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
                  />
                </div>
                <SubmitButton
                  pendingLabel="Salvando..."
                  className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border bg-card text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                >
                  Salvar
                </SubmitButton>
              </form>
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <SendEmailButton
                action={sendSetupEmailAction}
                hiddenFields={{ clientId: client.id }}
                to={setupEmailPreview.to}
                subject={setupEmailPreview.subject}
                previewHtml={setupEmailPreview.html}
                blockedReason={setupEmailBlocked}
                sentAt={client.setup_email_sent_at}
              />
            </div>
          </div>
          </div>
        </details>

        {/* Cobranças mensais */}
        <section className="mt-3.5 rounded-3xl bg-card p-4 shadow-card sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <p className="text-[15px] font-bold tracking-tight text-ink">
              Cobranças mensais
            </p>
            {client.canceled_at ? (
              <span className="text-xs text-subtle">Cliente cancelado — sem geração de ciclo novo</span>
            ) : nextCycleAlreadyExists ? (
              <span className="text-xs text-subtle">
                {cycleLabel(nextCycleDate)} já foi gerada
              </span>
            ) : (
              <form action={generateNextBillingAction}>
                <input type="hidden" name="clientId" value={client.id} />
                <button
                  type="submit"
                  className="text-[13px] font-medium px-3 py-1 rounded-lg border border-border text-ink hover:bg-surface transition-colors min-h-[30px] pointer-coarse:min-h-11"
                >
                  Gerar {cycleLabel(nextCycleDate)}
                </button>
              </form>
            )}
          </div>
          <div className="text-xs text-subtle mb-5 space-y-0.5">
            {hasMonthlyBilling(client) && (
              <p>
                Mensalidade por ciclo ={" "}
                {[
                  client.bill_fixed && `valor fixo (${currency.format(client.monthly_value)})`,
                  client.bill_commission &&
                    `${client.commission_pct}% sobre o valor arrecadado informado no ciclo`,
                ]
                  .filter(Boolean)
                  .join(" + ")}
                .
              </p>
            )}
            {client.bill_meta && (
              <p>
                Repasse Meta (boleto separado) = custo da Meta no mês +{" "}
                {formatFee(client.meta_fee_per_dispatch)} por contato disparado.
              </p>
            )}
          </div>

          <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-2xl bg-tint px-3 py-3 sm:px-4">
              <p className="text-[12px] font-semibold text-muted mb-1">Em aberto</p>
              <p className="text-[13px] font-bold sm:text-base text-ink tabular-nums">{currency.format(openTotal)}</p>
              <p className="text-[12px] text-subtle">
                {openBillings.length} cobrança{openBillings.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="rounded-2xl bg-tint px-3 py-3 sm:px-4">
              <p className="text-[12px] font-semibold text-muted mb-1">Atrasadas</p>
              <p
                className={`text-[13px] font-bold sm:text-base tabular-nums ${overdueBillings.length > 0 ? "text-overdue-ink" : "text-ink"}`}
              >
                {overdueBillings.length}
              </p>
            </div>
            <div className="rounded-2xl bg-tint px-3 py-3 sm:px-4">
              <p className="text-[12px] font-semibold text-muted mb-1">Recebido</p>
              <p className="text-[13px] font-bold sm:text-base text-ink tabular-nums">
                {currency.format(receivedTotal)}
              </p>
              <p className="text-[12px] text-subtle">
                {paidBillings.length} cobrança{paidBillings.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <CycleSwitcher tabs={cycleTabs} initial={initialCycle} panels={cyclePanels} />
        </section>
    </div>
  );
}
