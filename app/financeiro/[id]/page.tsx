import { ActionForm } from "@/components/financeiro/ActionForm";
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
import {
  billingEmailBlockedReason,
  chargeEmailBlockedReason,
  renderBillingEmail,
  renderChargeEmail,
  renderSetupEmail,
  setupEmailBlockedReason,
} from "@/lib/email";
import { billingKindOf, billingMethodTags, formatFee, hasMonthlyBilling } from "@/lib/billing-methods";
import { CycleSwitcher, type CycleTab } from "@/components/financeiro/CycleSwitcher";
import type { Tone } from "@/lib/urgency";
import { isLive } from "@/lib/charges/labels";
import { hasReceipt } from "@/lib/charges/receipt";
import { listMessages, type ChargeMessageRow } from "@/lib/charges/messages";
import { listChargesForClient, type BankChargeRow } from "@/lib/charges/store";
import { getInvoiceProvider } from "@/lib/invoices";
import { isAttached } from "@/lib/invoices/issue";
import { invoiceFor, listClientInvoices, type InvoiceRow } from "@/lib/invoices/store";
import { Attachment } from "./Attachment";
import { BoletoStatus } from "./BoletoStatus";
import { EditClientButton } from "./EditClientForm";
import { InvoiceStatus } from "./InvoiceStatus";
import { ConfirmButton } from "./ConfirmButton";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { SendEmailButton } from "@/components/ui/SendEmailButton";
import { btnGhost, btnSecondary, inputClass, labelClass, PageHeader } from "@/components/financeiro/ui";
import { MetaEntryForm } from "@/components/financeiro/MetaEntryForm";
import { RegisterPaymentButton } from "@/components/financeiro/RegisterPaymentButton";
import { missingValueWarning, paymentLabel } from "@/lib/financeiro-status";
import { formatCnpj } from "@/lib/cnpj";
import { dayLabel, localToday } from "@/lib/dates";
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
// Vale para as ações da tela: a nota fiscal espera a resposta do governo.
export const maxDuration = 60;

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

  // O boleto é informação a mais: se a consulta falhar, a ficha continua abrindo.
  const boletos = new Map<string, BankChargeRow>();
  let messages: ChargeMessageRow[] = [];
  try {
    for (const charge of await listChargesForClient(id)) {
      if (charge.billing_id) boletos.set(charge.billing_id, charge);
    }
    messages = await listMessages([...boletos.values()].map((charge) => charge.id));
  } catch (err) {
    console.error("[boletos]", err instanceof Error ? err.message : "erro desconhecido");
  }

  // null: emissão desligada, e a ficha não fala de nota fiscal.
  let invoices: { live: boolean; rows: InvoiceRow[] } | null = null;
  try {
    const provider = getInvoiceProvider();
    if (provider) invoices = { live: provider.live, rows: await listClientInvoices(id, provider.live) };
  } catch (err) {
    console.error("[notas]", err instanceof Error ? err.message : "erro desconhecido");
  }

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

  const todayIso = localToday();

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
    const { commission_value, total_value } = calcBillingTotal(b);
    const isMeta = billingKindOf(b) === "meta";
    // Valor arrecadado só importa pra quem cobra % — em cliente de valor fixo vira ruído.
    const showRevenue = Number(b.commission_pct) > 0 || Number(b.revenue_amount) > 0;
    const overdue = isOverdue(b, todayIso);
    const future = isFuture(b, todayIso);
    const boleto = boletos.get(b.id);
    const boletoLive = boleto !== undefined && isLive(boleto);
    const sendBoleto = boletoLive && !b.paid;
    const invoice = invoices && !isMeta ? invoiceFor(invoices.rows, client, b) : null;
    const invoiceValid = invoice?.live && invoice.status === "authorized";
    const boletoMessages = messages.filter((m) => m.charge_id === boleto?.id);
    const billingEmailPreview = sendBoleto
      ? renderChargeEmail("boleto", client, b, boleto, boletoMessages.some((m) => m.sent_at && m.boleto_id !== boleto.provider_id))
      : renderBillingEmail(client, b);
    const billingEmailBlocked = sendBoleto
      ? (chargeEmailBlockedReason(client, b) ?? (boleto.boleto_line ? null : "o boleto ainda está sendo registrado no banco"))
      : b.paid && boleto?.status === "paid"
        ? "o boleto já foi pago"
        : client.bank_charge_enabled && !b.pix_link
        ? "o boleto ainda não foi emitido"
        : billingEmailBlockedReason(client, b);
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
              {b.paid && b.paid_at && ` · recebido em ${dayLabel(b.paid_at)}`}
            </p>
          </div>

          {b.paid ? (
            <ActionForm action={toggleBillingPaidAction} done="Recebimento desfeito">
              <input type="hidden" name="billingId" value={b.id} />
              <input type="hidden" name="clientId" value={client.id} />
              <input type="hidden" name="paid" value="false" />
              <ConfirmButton
                confirmText={`Desfazer o recebimento de ${currency.format(total_value)}? A cobrança volta a ficar em aberto e o Caixa ganha um estorno.`}
                className={btnSecondary}
              >
                Desfazer recebimento
              </ConfirmButton>
            </ActionForm>
          ) : (
            <RegisterPaymentButton
              clientId={client.id}
              clientName={client.name}
              billingId={b.id}
              what={paymentLabel(b)}
              amount={total_value}
              dueLabel={`Vencimento ${dateFmt(b.due_date)}`}
              warning={
                [missingValueWarning(b), boletoLive && "O boleto deste mês será cancelado no banco, para o cliente não pagar duas vezes."]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
          )}
        </div>

        {boleto && <BoletoStatus charge={boleto} billing={b} messages={boletoMessages} />}
        {invoices && !isMeta && <InvoiceStatus invoice={invoice} billing={b} live={invoices.live} />}

        <div>
          {future && (
            <p className="mt-4 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
              Ciclo futuro ({cycleLabel(b.due_date)}). O que for lançado aqui entra no faturamento
              de {cycleLabel(b.due_date).toLowerCase()}, não no do mês atual.
            </p>
          )}
          <div className="mb-4 mt-5 flex flex-wrap items-end gap-3">
            {isMeta ? (
              <MetaEntryForm
                billingId={b.id}
                clientId={client.id}
                cycle={cycleLabel(b.due_date).toLowerCase()}
                dispatches={Number(b.meta_dispatches ?? 0)}
                cost={Number(b.meta_cost ?? 0)}
                fee={Number(b.meta_fee_per_dispatch)}
                buttonClass={btnSecondary}
                action={updateBillingMetaAction}
              />
            ) : (
              <>
                <ActionForm action={updateBillingMonthlyValueAction} done="Mensalidade salva" className="flex items-end gap-2">
                  <input type="hidden" name="billingId" value={b.id} />
                  <input type="hidden" name="clientId" value={client.id} />
                  <div>
                    <label htmlFor={`mensalidade-${b.id}`} className={labelClass}>
                      Mensalidade deste ciclo
                    </label>
                    <CurrencyInput id={`mensalidade-${b.id}`} name="monthlyValue" defaultValue={b.monthly_value} className="w-36" />
                  </div>
                  <SubmitButton
                    pendingLabel="Salvando..."
                    className={btnSecondary}
                  >
                    Salvar
                  </SubmitButton>
                </ActionForm>

                {showRevenue && (
                  <ActionForm action={updateBillingRevenueAction} done="Valor arrecadado salvo" className="flex items-end gap-2">
                    <input type="hidden" name="billingId" value={b.id} />
                    <input type="hidden" name="clientId" value={client.id} />
                    <div>
                      <label htmlFor={`arrecadado-${b.id}`} className={labelClass}>
                        Valor arrecadado
                      </label>
                      <CurrencyInput id={`arrecadado-${b.id}`} name="revenueAmount" defaultValue={b.revenue_amount} className="w-36" />
                    </div>
                    <SubmitButton
                      pendingLabel="Salvando..."
                      className={btnSecondary}
                    >
                      Salvar
                    </SubmitButton>
                  </ActionForm>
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

          <div className="rounded-2xl bg-tint p-4 [--color-control:var(--color-control-raised)]">
            <p className="text-xs font-semibold text-secondary-ink mb-3">
              Anexos e pagamento
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Attachment
                kind="nfe"
                path={b.nfe_path}
                url={nfeUrls[b.id]}
                ids={{ billingId: b.id, clientId: client.id }}
                confirmText={
                  invoiceValid && isAttached(invoice, b)
                    ? "Excluir o arquivo da NFe desta cobrança? A nota continua valendo no governo: para anular, use Cancelar nota."
                    : "Excluir a NFe desta cobrança?"
                }
                upload={uploadNfeAction}
                remove={deleteNfeAction}
              />

              <Attachment
                kind="comprovante"
                path={b.comprovante_path}
                url={comprovanteUrls[b.id]}
                automaticUrl={b.paid && boleto && hasReceipt(boleto) ? `/financeiro/comprovante/${boleto.id}` : undefined}
                ids={{ billingId: b.id, clientId: client.id }}
                confirmText="Excluir o comprovante desta cobrança?"
                upload={uploadBillingComprovanteAction}
                remove={deleteBillingComprovanteAction}
              />
            </div>

            {!sendBoleto && (
              <div className="mt-4 pt-4 border-t border-border">
                <ActionForm action={updateBillingPixLinkAction} done="Link PIX salvo" className="flex items-end gap-2">
                  <input type="hidden" name="billingId" value={b.id} />
                  <input type="hidden" name="clientId" value={client.id} />
                  <div className="flex-1">
                    <label htmlFor={`pix-${b.id}`} className={labelClass}>
                      Link de cobrança PIX
                    </label>
                    <input
                      id={`pix-${b.id}`}
                      name="pixLink"
                      type="text"
                      defaultValue={b.pix_link ?? ""}
                      placeholder="Link ou código copia-e-cola"
                      className={inputClass}
                    />
                  </div>
                  <SubmitButton
                    pendingLabel="Salvando..."
                    className={btnSecondary}
                  >
                    Salvar
                  </SubmitButton>
                </ActionForm>
              </div>
            )}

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

          <ActionForm action={deleteBillingAction} done="Cobrança excluída" className="mt-3 flex justify-end">
            <input type="hidden" name="billingId" value={b.id} />
            <input type="hidden" name="clientId" value={client.id} />
            <ConfirmButton
              confirmText={`Excluir a cobrança de ${cycleLabel(b.due_date).toLowerCase()}? ${b.paid ? `O recebimento de ${currency.format(total_value)} é estornado no Caixa. ` : ""}${boletoLive ? "O boleto é cancelado no banco. " : ""}${invoiceValid ? `A nota fiscal nº ${invoice.number} continua valendo: cancele antes, se for o caso. ` : ""}Não dá para desfazer.`}
              className={btnGhost}
            >
              Excluir cobrança
            </ConfirmButton>
          </ActionForm>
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
                <ActionForm action={setClientCanceledAction} done={client.canceled_at ? "Cliente reativado" : "Cliente cancelado"} className="flex flex-wrap items-center justify-between gap-3">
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
                </ActionForm>
                <ActionForm action={deleteClientAction} className="flex flex-wrap items-center justify-between gap-3">
                  <input type="hidden" name="id" value={client.id} />
                  <p className="min-w-0 flex-1 basis-56 text-xs text-secondary-ink">
                    Excluir apaga o cliente e todas as cobranças dele, inclusive as pagas.
                  </p>
                  <ConfirmButton
                    confirmText={`Excluir "${client.name}" e todas as cobranças? Os recebimentos dele são estornados no Caixa.${[...boletos.values()].some(isLive) ? " Os boletos em aberto são cancelados no banco." : ""} Não dá para desfazer.`}
                    className={`${btnSecondary} !text-overdue-ink`}
                  >
                    Excluir cliente
                  </ConfirmButton>
                </ActionForm>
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
                  <p className="text-xs text-secondary-ink">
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
                <ActionForm action={toggleSetupPaidAction} done="Recebimento desfeito">
                  <input type="hidden" name="id" value={client.id} />
                  <input type="hidden" name="paid" value="false" />
                  <ConfirmButton
                    confirmText={`Desfazer o recebimento de ${currency.format(client.setup_value)}? A implantação volta a ficar em aberto e o Caixa ganha um estorno.`}
                    className={btnSecondary}
                  >
                    Desfazer recebimento
                  </ConfirmButton>
                </ActionForm>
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

          <div className="mt-4 rounded-2xl bg-tint p-4 [--color-control:var(--color-control-raised)]">
            <p className="text-xs font-semibold text-secondary-ink mb-3">
              Anexos e pagamento
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Attachment
                kind="nfe"
                path={client.setup_nfe_path}
                url={setupNfeUrl}
                ids={{ clientId: client.id }}
                confirmText="Excluir a NFe da implantação?"
                upload={uploadSetupNfeAction}
                remove={deleteSetupNfeAction}
              />

              <Attachment
                kind="comprovante"
                path={client.setup_comprovante_path}
                url={setupComprovanteUrl}
                ids={{ clientId: client.id }}
                confirmText="Excluir o comprovante da implantação?"
                upload={uploadSetupComprovanteAction}
                remove={deleteSetupComprovanteAction}
              />
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <ActionForm action={updateSetupPixLinkAction} done="Link PIX salvo" className="flex items-end gap-2">
                <input type="hidden" name="clientId" value={client.id} />
                <div className="flex-1">
                  <label htmlFor="pix-implantacao" className={labelClass}>
                    Link de cobrança PIX
                  </label>
                  <input
                    id="pix-implantacao"
                    name="pixLink"
                    type="text"
                    defaultValue={client.setup_pix_link ?? ""}
                    placeholder="Link ou código copia-e-cola"
                    className={inputClass}
                  />
                </div>
                <SubmitButton
                  pendingLabel="Salvando..."
                  className={btnSecondary}
                >
                  Salvar
                </SubmitButton>
              </ActionForm>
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
              <span className="text-xs text-secondary-ink">Cliente cancelado: cobranças novas não são geradas</span>
            ) : nextCycleAlreadyExists ? (
              <span className="text-xs text-secondary-ink">
                {cycleLabel(nextCycleDate)} já foi gerada
              </span>
            ) : (
              <ActionForm action={generateNextBillingAction} done="Cobrança gerada">
                <input type="hidden" name="clientId" value={client.id} />
                <SubmitButton pendingLabel="Gerando..." className={btnSecondary}>
                  Gerar {cycleLabel(nextCycleDate)}
                </SubmitButton>
              </ActionForm>
            )}
          </div>
          <div className="text-xs text-secondary-ink mb-5 space-y-0.5">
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
              <p className="text-xs text-secondary-ink">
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
              <p className="text-xs text-secondary-ink">
                {paidBillings.length} cobrança{paidBillings.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <CycleSwitcher tabs={cycleTabs} initial={initialCycle} panels={cyclePanels} />
        </section>
    </div>
  );
}
