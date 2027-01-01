import { billingKindOf } from "./billing-methods";
import type { BillingMethodsInput, FinancialBillingRow, FinancialClientRow } from "./financial";

export interface OpenBillingChange {
  id: string;
  dueDate: string;
  /** "R$ 3.000,00 + 5%" */
  from: string;
  to: string;
  patch: { monthly_value: number; commission_pct: number };
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const describe = (value: number, pct: number) =>
  [value > 0 && currency.format(value), pct > 0 && `${pct.toLocaleString("pt-BR")}% da arrecadação`].filter(Boolean).join(" + ") || "sem valor";

/**
 * Mensalidades já geradas que ficaram com a regra antiga depois de mudar o
 * cadastro. Vencida, paga ou com NFe fica de fora: o valor já foi combinado.
 */
export function outdatedBillings(
  billings: FinancialBillingRow[],
  client: FinancialClientRow,
  next: BillingMethodsInput,
  today: string
): OpenBillingChange[] {
  // Sem mensalidade nenhuma, as futuras são removidas em vez de corrigidas.
  if (!next.billFixed && !next.billCommission) return [];
  const fixed = next.billFixed ? next.monthlyValue : 0;
  const pct = next.billCommission ? next.commissionPct : 0;
  const fixedChanged = fixed !== (client.bill_fixed ? Number(client.monthly_value) : 0);

  return billings
    .filter((b) => !b.paid && !b.nfe_path && b.due_date >= today && billingKindOf(b) !== "meta")
    .map((b) => {
      const before = { monthly_value: Number(b.monthly_value), commission_pct: Number(b.commission_pct) };
      // O valor fixo pode ter sido ajustado só naquele mês: sem mudança no cadastro, ele fica como está.
      const patch = { monthly_value: fixedChanged ? fixed : before.monthly_value, commission_pct: pct };
      return {
        id: b.id,
        dueDate: b.due_date,
        from: describe(before.monthly_value, before.commission_pct),
        to: describe(patch.monthly_value, patch.commission_pct),
        patch,
        same: patch.monthly_value === before.monthly_value && patch.commission_pct === before.commission_pct,
      };
    })
    .filter((change) => !change.same)
    .map(({ id, dueDate, from, to, patch }) => ({ id, dueDate, from, to, patch }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
