import { Barcode } from "@phosphor-icons/react/dist/ssr";
import { CopyButton } from "@/components/financeiro/CopyButton";
import { chargeLabel, isLive } from "@/lib/charges/labels";
import type { BankChargeRow } from "@/lib/charges/store";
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

/** Situação do boleto automático dentro da cobrança. */
export function BoletoStatus({ charge, billing }: { charge: BankChargeRow; billing: FinancialBillingRow }) {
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
      {charge.problem && (
        <p className="mt-2 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
          {charge.problem.charAt(0).toUpperCase() + charge.problem.slice(1)}.
        </p>
      )}
    </div>
  );
}
