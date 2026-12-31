import { PageHeader } from "@/components/financeiro/ui";
import { notFound } from "next/navigation";
import {
  getPayable,
  getPayableAttachmentUrl,
  listCategories,
  listSuppliers,
} from "@/lib/payables";
import {
  dueLabel,
  payableState,
  remainingAmount,
  PAYABLE_STATE_LABEL,
  PAYABLE_STATE_TONE,
} from "@/lib/payables-status";
import { todayIso } from "@/lib/urgency";
import { StatusBadge } from "@/components/financeiro/StatusBadge";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { EditPayableForm } from "./EditPayableForm";

/** Data (AAAA-MM-DD) de um timestamp no fuso de São Paulo — baixa dada às 22h não vira "amanhã". */
function isoDateInSaoPaulo(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}
import {
  cancelPayableAction,
  deleteAttachmentAction,
  deletePayableAction,
  duplicatePayableAction,
  partialPayAction,
  setPaymentDateAction,
  reopenPayableAction,
  uploadAttachmentAction,
} from "../actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");
const stampFmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export const dynamic = "force-dynamic";

export default async function PayableDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const payable = await getPayable(id);
  if (!payable) notFound();

  const [suppliers, categories] = await Promise.all([listSuppliers(), listCategories(true)]);
  const supplier = suppliers.find((s) => s.id === payable.supplier_id);
  const category = categories.find((c) => c.id === payable.category_id);
  const attachmentUrl = payable.attachment_path
    ? await getPayableAttachmentUrl(payable.attachment_path)
    : null;

  const today = todayIso();
  const state = payableState(payable, today);
  const remaining = remainingAmount(payable);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        back={{ href: "/financeiro/pagar", label: "Voltar para A pagar" }}
        title={supplier?.name ?? "Fornecedor removido"}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{payable.title}</span>
            <StatusBadge tone={PAYABLE_STATE_TONE[state]}>{PAYABLE_STATE_LABEL[state]}</StatusBadge>
          </span>
        }
      />

        {/* Resumo financeiro */}
        <section className="rounded-3xl bg-card shadow-card p-6 mb-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
            <div>
              <p className="text-xs font-medium text-secondary-ink">
                Valor
              </p>
              <p className="text-lg font-bold tabular-nums text-ink">
                {currency.format(Number(payable.amount))}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-secondary-ink">
                Já pago
              </p>
              <p className="text-lg font-bold tabular-nums text-ink">
                {currency.format(Number(payable.paid_amount))}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-secondary-ink">
                Restante
              </p>
              <p className="text-lg font-bold tabular-nums text-ink">{currency.format(remaining)}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-secondary-ink">
                Vencimento
              </p>
              <p className="text-lg font-bold tabular-nums text-ink">{dateFmt(payable.due_date)}</p>
              <p className="text-[12px] text-secondary-ink">{dueLabel(payable, today)}</p>
            </div>
          </div>

          {payable.status === "pending" && (
            <div className="border-t border-border pt-4">
              <p className="text-xs font-medium text-secondary-ink mb-2">
                Registrar pagamento
              </p>
              <form action={partialPayAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={payable.id} />
                <div>
                  <label className="block text-[12px] font-semibold text-neutral-ink mb-1">
                    Valor pago agora
                  </label>
                  <CurrencyInput name="amount" defaultValue={remaining} className="w-40" />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-neutral-ink mb-1">
                    Data do pagamento
                  </label>
                  <input
                    type="date"
                    name="paidOn"
                    required
                    defaultValue={today}
                    max={today}
                    className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
                  />
                </div>
                <SubmitButton
                  pendingLabel="Registrando..."
                  className="rounded-lg bg-brand px-3 py-1 text-[13px] font-medium text-white transition-colors hover:bg-brand-hover min-h-[30px] pointer-coarse:min-h-11"
                >
                  Registrar
                </SubmitButton>
                <p className="w-full text-[12px] text-secondary-ink">
                  Valor menor que o restante registra pagamento parcial e mantém a conta em aberto.
                  A data do pagamento é a que entra no caixa e no DRE.
                </p>
              </form>
            </div>
          )}

          {payable.status === "paid" && (
            <div className="border-t border-border pt-4 space-y-4">
              <form action={setPaymentDateAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={payable.id} />
                <div>
                  <label className="block text-[12px] font-semibold text-neutral-ink mb-1">
                    Data do pagamento
                  </label>
                  <input
                    type="date"
                    name="paidOn"
                    required
                    defaultValue={payable.paid_at ? isoDateInSaoPaulo(payable.paid_at) : payable.due_date}
                    className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
                  />
                </div>
                <SubmitButton
                  pendingLabel="Salvando..."
                  className="rounded-lg border border-border bg-card px-3 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-surface min-h-[30px] pointer-coarse:min-h-11"
                >
                  Salvar data
                </SubmitButton>
                <p className="w-full text-[12px] text-secondary-ink">
                  Deu baixa depois de pagar? Corrija aqui: a saída muda de data no caixa e no DRE.
                </p>
              </form>
              <form action={reopenPayableAction}>
                <input type="hidden" name="id" value={payable.id} />
                <SubmitButton
                  pendingLabel="Reabrindo..."
                  className="rounded-lg border border-border bg-card px-3 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-surface min-h-[30px] pointer-coarse:min-h-11"
                >
                  Reabrir conta
                </SubmitButton>
              </form>
            </div>
          )}

          {payable.status_changed_at && (
            <p className="mt-4 text-[12px] text-secondary-ink">
              Última mudança de status em {stampFmt(payable.status_changed_at)}
              {payable.paid_at && ` · quitada em ${stampFmt(payable.paid_at)}`}
            </p>
          )}
        </section>

        {/* Comprovante */}
        <section className="rounded-3xl bg-card shadow-card p-6 mb-5">
          <p className="text-xs font-medium text-secondary-ink mb-3">
            Comprovante / nota fiscal
          </p>
          {payable.attachment_path ? (
            <div className="flex items-center gap-4">
              <a
                href={attachmentUrl ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors"
              >
                Ver anexo
              </a>
              <form action={deleteAttachmentAction}>
                <input type="hidden" name="id" value={payable.id} />
                <input type="hidden" name="path" value={payable.attachment_path} />
                <ConfirmButton
                  confirmText="Excluir o anexo desta conta?"
                  className="text-xs font-medium text-overdue-ink hover:opacity-80 transition-opacity"
                >
                  Excluir
                </ConfirmButton>
              </form>
            </div>
          ) : (
            <form
              action={uploadAttachmentAction}
              encType="multipart/form-data"
              className="flex flex-wrap items-center gap-2"
            >
              <input type="hidden" name="id" value={payable.id} />
              <input
                type="file"
                name="file"
                accept=".pdf,.xml,.jpg,.jpeg,.png"
                required
                className="text-xs text-neutral-ink file:mr-2 file:rounded-md file:border file:border-border file:bg-card file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface file:cursor-pointer min-h-10"
              />
              <SubmitButton
                pendingLabel="Enviando..."
                className="rounded-lg border border-border bg-card px-3 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-surface min-h-[30px] pointer-coarse:min-h-11"
              >
                Enviar
              </SubmitButton>
            </form>
          )}
        </section>

        {/* Edição */}
        <EditPayableForm
          payable={payable}
          supplierName={supplier?.name ?? ""}
          categoryName={category?.name ?? ""}
          suppliers={suppliers.map((s) => s.name)}
          categories={categories.filter((c) => !c.archived).map((c) => c.name)}
        />

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <form action={duplicatePayableAction}>
            <input type="hidden" name="id" value={payable.id} />
            <SubmitButton
              pendingLabel="Duplicando..."
              className="rounded-lg border border-border bg-card px-3 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-surface min-h-[30px] pointer-coarse:min-h-11"
            >
              Duplicar conta
            </SubmitButton>
          </form>

          {payable.status !== "canceled" && (
            <form action={cancelPayableAction}>
              <input type="hidden" name="id" value={payable.id} />
              <ConfirmButton
                confirmText="Cancelar esta conta? Ela sai dos totais mas fica no histórico."
                className="text-xs font-medium text-neutral-ink hover:text-ink transition-colors"
              >
                Cancelar conta
              </ConfirmButton>
            </form>
          )}

          <form action={deletePayableAction}>
            <input type="hidden" name="id" value={payable.id} />
            <ConfirmButton
              confirmText="Excluir esta conta definitivamente? Não dá pra desfazer."
              className="text-xs font-medium text-overdue-ink hover:opacity-80 transition-opacity"
            >
              Excluir
            </ConfirmButton>
          </form>
        </div>
    </div>
  );
}
