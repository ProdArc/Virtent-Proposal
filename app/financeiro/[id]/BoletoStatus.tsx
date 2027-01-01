import { Barcode } from "@phosphor-icons/react/dist/ssr";
import { CopyButton } from "@/components/financeiro/CopyButton";
import { chargeLabel, isLive } from "@/lib/charges/labels";
import type { ChargeMessageRow } from "@/lib/charges/messages";
import type { BankChargeRow } from "@/lib/charges/store";
import { dayLabel } from "@/lib/dates";
import type { FinancialBillingRow } from "@/lib/financial";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => iso.split("-").reverse().join("/");

function received(charge: BankChargeRow): string | null {
  if (charge.received_cents === null || !charge.received_on) return null;
  const via = charge.received_via === "pix" ? " por Pix" : "";
  const extra = charge.received_cents - charge.amount_cents;
  const late = charge.received_on > charge.due_date;
  const detail = extra > 0 ? `, ${currency.format(extra / 100)} ${late ? "de multa e juros" : "a mais"}` : "";
  return `${currency.format(charge.received_cents / 100)}${via} em ${day(charge.received_on)}${detail}`;
}

const MESSAGE_LABEL: Record<ChargeMessageRow["kind"], string> = {
  boleto: "Enviado",
  before_due: "Lembrete antes de vencer",
  overdue_3: "1º aviso de atraso",
  overdue_7: "2º aviso de atraso",
};

/** "Enviado em 05/01/2027 · Lembrete antes de vencer em 10/01/2027" */
function history(messages: ChargeMessageRow[]): string {
  return messages
    .filter((m) => m.sent_at)
    .sort((a, b) => a.sent_at!.localeCompare(b.sent_at!))
    .map((m) => `${MESSAGE_LABEL[m.kind]} em ${dayLabel(m.sent_at!)}`)
    .join(" · ");
}

/** Situação do boleto automático dentro da cobrança. */
export function BoletoStatus({
  charge,
  billing,
  messages,
}: {
  charge: BankChargeRow;
  billing: FinancialBillingRow;
  messages: ChargeMessageRow[];
}) {
  const emails = history(messages.filter((m) => m.boleto_id === charge.provider_id));
  const failed = messages.find((m) => m.status === "failed" && m.boleto_id === charge.provider_id);
  const notes = [charge.problem, failed && `o e-mail não foi enviado: ${failed.problem}`].filter((n): n is string => Boolean(n));
  const payment = received(charge);
  const payable = isLive(charge) && !billing.paid;
  return (
    <div className="mt-4 rounded-2xl bg-tint px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-ink">
          <Barcode size={16} aria-hidden="true" className="shrink-0 text-muted" />
          {chargeLabel(charge, billing)}
        </p>
        {payment && <p className="text-xs tabular-nums text-secondary-ink">{payment}</p>}
        {payable && charge.boleto_line && (
          <span className="flex items-center gap-1 text-xs text-secondary-ink">
            Linha digitável <CopyButton value={charge.boleto_line} what="Linha digitável" />
          </span>
        )}
        {payable && charge.pix_code && (
          <span className="flex items-center gap-1 text-xs text-secondary-ink">
            Pix copia e cola <CopyButton value={charge.pix_code} what="Pix" />
          </span>
        )}
      </div>
      {emails && <p className="mt-1.5 text-xs text-secondary-ink">{emails}</p>}
      {notes.map((note) => (
        <p key={note} className="mt-2 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
          {note.charAt(0).toUpperCase() + note.slice(1).replace(/\.$/, "")}.
        </p>
      ))}
    </div>
  );
}
