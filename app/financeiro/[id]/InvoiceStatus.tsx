import { FileText } from "@phosphor-icons/react/dist/ssr";
import { btnGhost, btnSecondary } from "@/components/financeiro/ui";
import { dayLabel } from "@/lib/dates";
import { calcBillingTotal, type FinancialBillingRow } from "@/lib/financial";
import { amountMismatch, isAttached } from "@/lib/invoices/issue";
import { isLocked, type InvoiceRow } from "@/lib/invoices/store";
import { cancelInvoiceAction, issueInvoiceAction, refreshInvoiceAction } from "./invoice-actions";
import { InvoiceButton } from "./InvoiceButton";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, "")}.`;

function label(invoice: InvoiceRow | null): string {
  switch (invoice?.status) {
    case undefined:
      return "Nota fiscal ainda não emitida";
    case "authorized":
      return `Nota fiscal nº ${invoice.number}`;
    case "canceled":
      return `Nota fiscal nº ${invoice.number} cancelada`;
    case "rejected":
      return "Nota fiscal não saiu";
    case "processing":
      return "Nota fiscal aguardando o governo";
    case "sending":
      return isLocked(invoice) ? "Nota fiscal sendo enviada" : "Nota fiscal sem confirmação";
  }
}

/** Situação da nota fiscal emitida pelo sistema, dentro da cobrança. */
export function InvoiceStatus({
  invoice,
  billing,
  live,
}: {
  invoice: InvoiceRow | null;
  billing: FinancialBillingRow;
  live: boolean;
}) {
  const attached = invoice !== null && isAttached(invoice, billing);
  // Nota emitida por fora: o arquivo anexado já conta a história.
  if (live && billing.nfe_path && !attached && (!invoice || invoice.status === "canceled" || invoice.status === "rejected")) return null;
  // Mês já recebido sem nota do sistema: ela foi emitida do jeito antigo.
  if (billing.paid && !invoice) return null;

  const ids = { clientId: billing.client_id, billingId: billing.id };
  const amount = currency.format(calcBillingTotal(billing).total_value);
  const status = invoice?.status;
  const canIssue = !status || status === "canceled" || status === "rejected";
  const waiting = status === "processing" || status === "sending";
  const problem = (invoice && amountMismatch(invoice, billing)) ?? invoice?.problem;

  return (
    <div className="mt-3 rounded-2xl bg-tint px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-ink">
          <FileText size={16} aria-hidden="true" className="shrink-0 text-muted" />
          {label(invoice)}
          {!live && (
            <span className="rounded-md bg-pending-bg px-1.5 py-0.5 text-[12px] font-medium text-pending-ink">Teste</span>
          )}
        </p>
        {status === "authorized" && invoice && (
          <p className="text-xs tabular-nums text-secondary-ink">
            {currency.format(invoice.amount_cents / 100)}
            {invoice.issued_at && ` em ${dayLabel(invoice.issued_at)}`}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          {status === "authorized" && invoice?.pdf_url && (
            <a href={invoice.pdf_url} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
              Ver nota
            </a>
          )}
          {/* Autorizada sem o PDF: busca e anexa de novo. */}
          {invoice && (waiting || (live && status === "authorized" && !billing.nfe_path)) && (
            <InvoiceButton action={refreshInvoiceAction} fields={{ ...ids, invoiceId: invoice.id }}>
              {waiting ? "Atualizar" : "Anexar a nota"}
            </InvoiceButton>
          )}
          {canIssue && (
            <InvoiceButton
              action={issueInvoiceAction}
              fields={ids}
              question={live ? `Emitir a nota fiscal de ${amount}?` : `Emitir uma nota de teste de ${amount}?`}
              detail={
                live
                  ? "É uma nota de verdade, no CNPJ da Virtent. Quando o governo autorizar, o PDF é anexado à cobrança."
                  : "Vai para o ambiente de testes do governo: não tem valor fiscal, não é anexada à cobrança e não chega ao cliente."
              }
            >
              {status === "rejected" ? "Tentar de novo" : live ? "Emitir nota fiscal" : "Emitir nota de teste"}
            </InvoiceButton>
          )}
          {status === "authorized" && invoice && (
            <InvoiceButton
              action={cancelInvoiceAction}
              fields={{ ...ids, invoiceId: invoice.id }}
              question={`Cancelar a nota fiscal nº ${invoice.number}?`}
              detail={
                live
                  ? "A nota é cancelada no governo e sai dos anexos. Se o cliente já recebeu, avise que ela não vale mais. Não dá para desfazer."
                  : "É uma nota de teste: nada muda para o cliente."
              }
              askReason
              className={`${btnGhost} text-overdue-ink hover:text-overdue-ink`}
            >
              Cancelar nota
            </InvoiceButton>
          )}
        </div>
      </div>
      {problem && (
        <p className="mt-2 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">{sentence(problem)}</p>
      )}
    </div>
  );
}
