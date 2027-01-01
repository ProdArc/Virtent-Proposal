import assert from "node:assert/strict";
import { test } from "node:test";
import type { BillingMethodsInput, FinancialBillingRow, FinancialClientRow } from "../lib/financial";
import { outdatedBillings } from "../lib/open-billings";

const TODAY = "2027-01-01";
const client = (extra = {}) => ({ bill_fixed: true, monthly_value: 3000, bill_commission: true, commission_pct: 5, ...extra }) as FinancialClientRow;
const methods = (extra = {}) => ({ billFixed: true, monthlyValue: 3000, billCommission: false, commissionPct: 5, billMeta: false, ...extra }) as BillingMethodsInput;
const billing = (id: string, due_date: string, extra = {}) =>
  ({ id, due_date, kind: "monthly", monthly_value: 3000, commission_pct: 5, paid: false, nfe_path: null, ...extra }) as FinancialBillingRow;
const ids = (...args: Parameters<typeof outdatedBillings>) => outdatedBillings(...args).map((c) => c.id);

test("desligar a comissão alcança só as em aberto que ainda vão vencer", () => {
  const rows = [
    billing("fev", "2027-02-19"), billing("jan", "2027-01-19"), billing("vencida", "2026-12-19"), billing("paga", "2027-01-20", { paid: true }),
    billing("nota", "2027-01-21", { nfe_path: "x" }), billing("meta", "2027-01-19", { kind: "meta" }), billing("certa", "2027-03-19", { commission_pct: 0 }),
  ];
  assert.deepEqual(ids(rows, client(), methods(), TODAY), ["jan", "fev"]);
  const [jan] = outdatedBillings(rows, client(), methods(), TODAY);
  assert.deepEqual(jan.patch, { monthly_value: 3000, commission_pct: 0 });
  assert.match(jan.from, /3\.000,00 \+ 5% da arrecadação/);
});

test("comissão já desligada antes no cadastro também é corrigida", () => {
  assert.deepEqual(ids([billing("jan", "2027-01-19")], client({ bill_commission: false }), methods(), TODAY), ["jan"]);
});

test("desconto dado em um mês só não é desfeito ao salvar outra coisa", () => {
  const discount = [billing("jan", "2027-01-19", { monthly_value: 2500, commission_pct: 0 })];
  const fixed = client({ bill_commission: false });
  assert.deepEqual(ids(discount, fixed, methods(), TODAY), []);
  assert.deepEqual(outdatedBillings(discount, fixed, methods({ monthlyValue: 3500 }), TODAY)[0].patch.monthly_value, 3500);
  const stale = [billing("jan", "2027-01-19", { monthly_value: 2500 })];
  assert.deepEqual(outdatedBillings(stale, fixed, methods(), TODAY)[0].patch, { monthly_value: 2500, commission_pct: 0 });
});

test("sem mensalidade nenhuma não pergunta", () => {
  assert.deepEqual(ids([billing("jan", "2027-01-19")], client(), methods({ billFixed: false }), TODAY), []);
});
