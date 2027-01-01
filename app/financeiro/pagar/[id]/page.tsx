import { ActionForm } from "@/components/financeiro/ActionForm";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getPayable, getPayableAttachmentUrl, listCategories, listSuppliers } from "@/lib/payables";
import {
  dueLabel,
  payableState,
  remainingAmount,
  PAYABLE_STATE_LABEL,
  PAYABLE_STATE_TONE,
  PAYMENT_METHOD_LABEL,
  RECURRENCE_LABEL,
} from "@/lib/payables-status";
import { dayLabel, dayOf, stampLabel } from "@/lib/dates";
import { todayIso } from "@/lib/urgency";
import { btnGhost, btnSecondary, CardHeader, PageHeader, Panel } from "@/components/financeiro/ui";
import { StatusBadge } from "@/components/financeiro/StatusBadge";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { EditPayableButton } from "./EditPayableButton";
import { PaymentDateButton } from "./PaymentDateButton";
import { PayButton } from "../PayButton";
import {
  cancelPayableAction,
  deleteAttachmentAction,
  deletePayableAction,
  duplicatePayableAction,
  reopenPayableAction,
  uploadAttachmentAction,
} from "../actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");

export const dynamic = "force-dynamic";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-secondary-ink">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

export default async function PayableDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const payable = await getPayable(id);
  if (!payable) notFound();

  const [suppliers, categories, attachmentUrl] = await Promise.all([
    listSuppliers(),
    listCategories(true),
    payable.attachment_path ? getPayableAttachmentUrl(payable.attachment_path) : null,
  ]);
  const supplierName = suppliers.find((s) => s.id === payable.supplier_id)?.name;
  const category = categories.find((c) => c.id === payable.category_id);

  const today = todayIso();
  const state = payableState(payable, today);
  const remaining = remainingAmount(payable);
  const alreadyPaid = Number(payable.paid_amount);
  const isOpen = payable.status === "pending";
  const cashNote = alreadyPaid > 0 ? ` Os ${currency.format(alreadyPaid)} pagos voltam para o Caixa.` : "";

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={{ href: "/financeiro/pagar", label: "Voltar para A pagar" }}
        title={supplierName ?? "Fornecedor removido"}
        subtitle={payable.title}
        actions={
          <EditPayableButton
            payable={payable}
            supplierName={supplierName ?? ""}
            categoryName={category?.name ?? ""}
            suppliers={suppliers.map((s) => s.name)}
            categories={categories.filter((c) => !c.archived).map((c) => c.name)}
          />
        }
      />

      <div className="space-y-4">
        <Panel className="sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[13px] font-medium text-secondary-ink">
                {isOpen ? "Falta pagar" : "Valor da conta"}
                <StatusBadge tone={PAYABLE_STATE_TONE[state]}>
                  {state === "paid" && "✓ "}
                  {PAYABLE_STATE_LABEL[state]}
                </StatusBadge>
              </div>
              <p className="mt-2 text-[34px] font-semibold leading-none tracking-[-0.025em] tabular-nums text-ink">
                {currency.format(isOpen ? remaining : Number(payable.amount))}
              </p>
              <p className="mt-2 text-[13px] text-secondary-ink">
                {payable.status === "paid" && payable.paid_at
                  ? `Paga em ${dayLabel(payable.paid_at)} · vencimento ${dateFmt(payable.due_date)}`
                  : isOpen
                    ? `${dueLabel(payable, today)} · ${dateFmt(payable.due_date)}`
                    : `Vencimento ${dateFmt(payable.due_date)}`}
              </p>
              {isOpen && alreadyPaid > 0 && (
                <p className="text-[13px] text-secondary-ink">
                  {currency.format(alreadyPaid)} já pagos de {currency.format(Number(payable.amount))}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isOpen && remaining > 0 && (
                <PayButton
                  id={payable.id}
                  supplier={supplierName ?? "Fornecedor removido"}
                  title={payable.title}
                  remaining={remaining}
                  dueText={`Vencimento ${dateFmt(payable.due_date)}`}
                  variant="primary"
                />
              )}
              {payable.status === "paid" && (
                <>
                  <PaymentDateButton
                    id={payable.id}
                    paidOn={payable.paid_at ? dayOf(payable.paid_at) : payable.due_date}
                  />
                  <ActionForm action={reopenPayableAction} done="Conta reaberta">
                    <input type="hidden" name="id" value={payable.id} />
                    <ConfirmButton
                      confirmText={`Reabrir esta conta? O pagamento é desfeito: a conta volta para em aberto.${cashNote}`}
                      className={btnGhost}
                    >
                      Reabrir conta
                    </ConfirmButton>
                  </ActionForm>
                </>
              )}
            </div>
          </div>
        </Panel>

        <Panel className="sm:p-6">
          <CardHeader title="Dados da conta" />
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            <Fact label="Categoria">
              {category ? (
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color }}
                  />
                  {category.name}
                </span>
              ) : (
                "Sem categoria"
              )}
            </Fact>
            <Fact label="Forma de pagamento">
              {payable.payment_method
                ? (PAYMENT_METHOD_LABEL[payable.payment_method] ?? payable.payment_method)
                : "Não definida"}
            </Fact>
            {payable.installment_total && (
              <Fact label="Parcela">
                {payable.installment_number} de {payable.installment_total}
              </Fact>
            )}
            {payable.recurrence && (
              <Fact label="Repetição">{RECURRENCE_LABEL[payable.recurrence] ?? payable.recurrence}</Fact>
            )}
            {payable.issue_date && <Fact label="Emissão">{dateFmt(payable.issue_date)}</Fact>}
            {payable.account_origin && <Fact label="Conta de origem">{payable.account_origin}</Fact>}
            {payable.cost_center && <Fact label="Centro de custo">{payable.cost_center}</Fact>}
            {payable.notes && (
              <div className="col-span-full">
                <dt className="text-xs text-secondary-ink">Observações</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm text-ink">{payable.notes}</dd>
              </div>
            )}
          </dl>
          {payable.status_changed_at && (
            <p className="mt-5 text-xs text-secondary-ink">
              Situação alterada em {stampLabel(payable.status_changed_at)}
            </p>
          )}
        </Panel>

        <Panel className="sm:p-6">
          <CardHeader
            title="Comprovante ou nota fiscal"
            description={payable.attachment_path ? undefined : "PDF, XML ou imagem"}
          />
          {payable.attachment_path ? (
            <div className="flex flex-wrap items-center gap-2">
              {attachmentUrl ? (
                <a href={attachmentUrl} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
                  Abrir arquivo
                </a>
              ) : (
                <p className="text-[13px] text-secondary-ink">
                  Não foi possível abrir o arquivo agora. Recarregue a página.
                </p>
              )}
              <ActionForm action={deleteAttachmentAction} done="Arquivo excluído">
                <input type="hidden" name="id" value={payable.id} />
                <input type="hidden" name="path" value={payable.attachment_path} />
                <ConfirmButton
                  confirmText="Excluir o arquivo desta conta? Não dá para desfazer."
                  className={`${btnGhost} text-overdue-ink hover:text-overdue-ink`}
                >
                  Excluir arquivo
                </ConfirmButton>
              </ActionForm>
            </div>
          ) : (
            <ActionForm action={uploadAttachmentAction} done="Arquivo enviado" className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="id" value={payable.id} />
              <input
                type="file"
                name="file"
                aria-label="Arquivo do comprovante"
                accept=".pdf,.xml,.jpg,.jpeg,.png"
                required
                className="min-w-0 max-w-full text-[13px] text-secondary-ink file:mr-3 file:h-[30px] file:cursor-pointer file:rounded-lg file:border-0 file:bg-control file:px-3 file:text-[13px] file:font-medium file:text-ink file:shadow-bevel-in pointer-coarse:file:h-11"
              />
              <SubmitButton pendingLabel="Enviando..." className={btnSecondary}>
                Enviar arquivo
              </SubmitButton>
            </ActionForm>
          )}
        </Panel>

        <div className="flex flex-wrap items-center gap-2 px-1">
          <ActionForm action={duplicatePayableAction} done="Conta duplicada">
            <input type="hidden" name="id" value={payable.id} />
            <SubmitButton pendingLabel="Duplicando..." className={btnSecondary}>
              Duplicar conta
            </SubmitButton>
          </ActionForm>
          {payable.status !== "canceled" && (
            <ActionForm action={cancelPayableAction} done="Conta cancelada">
              <input type="hidden" name="id" value={payable.id} />
              <ConfirmButton
                confirmText={`Cancelar esta conta? Ela sai dos totais e fica no histórico.${cashNote}`}
                className={btnGhost}
              >
                Cancelar conta
              </ConfirmButton>
            </ActionForm>
          )}
          <ActionForm action={deletePayableAction}>
            <input type="hidden" name="id" value={payable.id} />
            <ConfirmButton
              confirmText={`Excluir esta conta? Não dá para desfazer.${cashNote}`}
              className={`${btnGhost} text-overdue-ink hover:text-overdue-ink`}
            >
              Excluir conta
            </ConfirmButton>
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
