import type { FinancialBillingRow } from "../financial";
import type { BankChargeRow, BankChargeStatus } from "./store";

const LABEL: Record<BankChargeStatus, string> = {
  issuing: "Boleto em emissão",
  uncertain: "Boleto aguardando confirmação do banco",
  blocked: "Boleto não emitido",
  error: "Boleto na fila para emissão",
  processing: "Boleto em processamento no banco",
  open: "Boleto emitido",
  overdue: "Boleto vencido, ainda pode ser pago",
  paid: "Boleto pago",
  marked_paid: "Boleto marcado como recebido no banco",
  canceled: "Boleto cancelado",
  expired: "Boleto expirado",
  failed: "Boleto recusado pelo banco",
};

/** O boleto ainda existe no banco e pode ser pago. */
export const isLive = (charge: BankChargeRow) => ["processing", "open", "overdue"].includes(charge.status);

export function chargeLabel(charge: BankChargeRow, billing: FinancialBillingRow): string {
  return billing.paid && isLive(charge) ? "Boleto sendo cancelado no banco" : LABEL[charge.status];
}
