import { localToday, shiftDay } from "../../lib/dates";
import type { Row, startFakeSupabase } from "./fake-supabase";

type FakeSupabase = Awaited<ReturnType<typeof startFakeSupabase>>;
export type NewClient = Parameters<typeof insertClient> extends [unknown, ...infer Rest] ? Rest : never;

// A rotina usa a data real para gerar os ciclos, então o cenário parte de hoje.
export const TODAY = localToday();

/** Cliente fictício com uma mensalidade vencendo em `dueIn` dias. */
export function insertClient(db: FakeSupabase, number: number, { dueIn = 7, client = {}, billing = {} }: { dueIn?: number; client?: Row; billing?: Row } = {}) {
  const id = `cliente-${number}`;
  const due = shiftDay(TODAY, dueIn);
  db.table("financial_clients").push({
    id, client_number: number, name: `Empresa Fictícia ${number}`, cnpj: "11.222.333/0001-81",
    monthly_value: 1500, commission_pct: 0, due_day: Math.min(Number(due.slice(8)), 28), first_billing_date: due,
    bill_fixed: true, bill_commission: false, bill_meta: false, meta_fee_per_dispatch: 0.005, meta_first_billing_date: null,
    address_street: "Avenida Brasil", address_number: "1200", address_complement: null, address_district: null,
    address_city: "Belo Horizonte", address_state: "MG", address_postal_code: "30110000",
    bank_charge_enabled: true, canceled_at: null, ...client,
  });
  const row = {
    id: `cobranca-${number}`, client_id: id, due_date: due, kind: "monthly", monthly_value: 1500, commission_pct: 0,
    revenue_amount: 0, meta_dispatches: 0, meta_cost: 0, meta_fee_per_dispatch: 0, paid: false, pix_link: null, email_sent_at: null,
    nfe_path: null, comprovante_path: null, created_at: "2026-01-01", ...billing,
  };
  db.table("financial_billings").push(row);
  return { due, reference: `C${String(number).padStart(4, "0")}-${due.slice(0, 7).replace("-", "")}`, billing: row as Row };
}
