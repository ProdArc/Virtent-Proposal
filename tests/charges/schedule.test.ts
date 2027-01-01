import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChargeMessageRow } from "../../lib/charges/messages";
import { buildSchedule, eventsOf, hasFailed, willBlock, type ScheduleData, type ScheduleItem, type StepKey } from "../../lib/charges/schedule";
import type { BankChargeRow } from "../../lib/charges/store";
import type { FinancialBillingRow, FinancialClientRow } from "../../lib/financial";
import type { InvoiceRow } from "../../lib/invoices/store";

const TODAY = "2027-01-01";
const at = (day: string) => `${day}T12:00:00Z`;

const client = (extra = {}) =>
  ({
    id: "a", client_number: 1, name: "Empresa Fictícia", legal_name: "Empresa Fictícia Ltda", cnpj: "11.222.333/0001-81", email: "cliente@exemplo.com",
    address_street: "Rua Fictícia", address_number: "10", address_district: "Centro", address_city: "Campinas", address_state: "SP",
    address_postal_code: "13010000", bank_charge_enabled: true, canceled_at: null, ...extra,
  }) as FinancialClientRow;
const billing = (due_date: string, extra = {}) =>
  ({
    id: "b", client_id: "a", due_date, kind: "monthly", monthly_value: 1500, commission_pct: 0, revenue_amount: 0, paid: false, paid_at: null,
    nfe_path: null, pix_link: null, email_sent_at: null, ...extra,
  }) as FinancialBillingRow;
const charge = (extra = {}) =>
  ({
    id: "c", client_id: "a", billing_id: "b", kind: "monthly", amount_cents: 150000, status: "open", provider_id: "p1", boleto_line: "1", problem: null,
    issued_at: at("2026-12-31"), updated_at: at("2026-12-31"), settled_at: null, ...extra,
  }) as BankChargeRow;
const invoice = (extra = {}) =>
  ({
    id: "n", client_id: "a", billing_id: "b", reference: "C0001-202701", live: true, status: "authorized", amount_cents: 150000, number: "7", problem: null,
    issued_at: at("2026-12-31"), updated_at: at("2026-12-31"), ...extra,
  }) as InvoiceRow;
const message = (kind: string, day: string | null, extra = {}) =>
  ({ id: kind, charge_id: "c", boleto_id: "p1", kind, status: day ? "sent" : "failed", sent_at: day && at(day), problem: null, ...extra }) as ChargeMessageRow;
const ATTACHED = { nfe_path: "a/b/123-nfe-C0001-202701.pdf" };

function build(data: Partial<ScheduleData>, { autoInvoices = true, today = TODAY } = {}): ScheduleItem {
  const items = buildSchedule({ clients: [client()], billings: [], charges: [], invoices: [], messages: [], ...data }, { today, autoInvoices });
  assert.equal(items.length, 1);
  return items[0];
}
const step = (item: ScheduleItem, key: StepKey) => item.steps.find((s) => s.key === key)!;
const states = (item: ScheduleItem) => item.steps.map((s) => s.state).join(" ");
const reminders = (item: ScheduleItem) => item.reminders.map((r) => `${r.kind} ${r.day} ${r.state}`);

test("cobrança futura: boleto, nota e e-mail saem 10 dias antes, com os lembretes nas datas da rotina", () => {
  const item = build({ billings: [billing("2027-01-20")] });
  assert.equal(states(item), "scheduled scheduled scheduled scheduled");
  assert.deepEqual(item.steps.map((s) => s.day), ["2027-01-10", "2027-01-10", "2027-01-10", "2027-01-20"]);
  assert.equal(step(item, "boleto").text, "Sai em 10/01");
  assert.deepEqual(reminders(item), ["before_due 2027-01-15 scheduled", "overdue_3 2027-01-23 scheduled", "overdue_7 2027-01-27 scheduled"]);
  assert.equal(hasFailed(item) || willBlock(item), false);
});

test("a menos de 10 dias, sai na próxima conferência, e o lembrete respeita o intervalo", () => {
  const item = build({ billings: [billing("2027-01-05")] });
  assert.equal(step(item, "boleto").day, TODAY);
  assert.equal(step(item, "boleto").text, "Sai na próxima conferência");
  assert.deepEqual(reminders(item)[0], "before_due 2027-01-03 scheduled");
});

test("cliente desligado mostra só previsão", () => {
  const item = build({ clients: [client({ bank_charge_enabled: false })], billings: [billing("2027-01-20")] });
  assert.equal(item.enabled, false);
  assert.equal(step(item, "boleto").text, "Sairia em 10/01");
});

test("cadastro incompleto aparece antes de travar, com o motivo e o que fica esperando", () => {
  const item = build({ clients: [client({ legal_name: null })], billings: [billing("2027-01-20")] });
  assert.equal(states(item), "scheduled blocked waiting scheduled");
  assert.match(step(item, "invoice").reason!, /razão social/);
  assert.equal(willBlock(item) && !hasFailed(item), true);

  const noAddress = build({ clients: [client({ address_street: null })], billings: [billing("2027-01-20")] });
  assert.equal(step(noAddress, "boleto").state, "blocked");
  assert.match(step(noAddress, "boleto").reason!, /endereço/);

  const noRevenue = build({ billings: [billing("2027-01-20", { commission_pct: 5 })] });
  assert.match(step(noRevenue, "boleto").reason!, /arrecadação/);

  const noEmail = build({ clients: [client({ email: null })], billings: [billing("2027-01-20")] });
  assert.match(step(noEmail, "email").reason!, /e-mail/);
});

test("tudo feito: as datas são as de verdade", () => {
  const item = build({
    billings: [billing("2027-01-10", ATTACHED)], charges: [charge()], invoices: [invoice()], messages: [message("boleto", "2026-12-31")],
  });
  assert.equal(states(item), "done done done scheduled");
  assert.equal(step(item, "invoice").text, "Nº 7");
  assert.deepEqual(item.steps.map((s) => s.day), ["2026-12-31", "2026-12-31", "2026-12-31", "2027-01-10"]);
  assert.deepEqual(eventsOf(item).map((e) => `${e.type} ${e.day}`), [
    "boleto 2026-12-31", "invoice 2026-12-31", "email 2026-12-31", "due 2027-01-10",
    "reminder 2027-01-05", "reminder 2027-01-13", "reminder 2027-01-17",
  ]);
});

test("boleto recusado trava o resto da esteira", () => {
  const item = build({ billings: [billing("2027-01-10")], charges: [charge({ status: "blocked", problem: "CEP inválido", provider_id: null, issued_at: null })] });
  assert.equal(states(item), "failed waiting waiting scheduled");
  assert.equal(step(item, "boleto").reason, "CEP inválido");
  assert.equal(hasFailed(item), true);
});

test("boleto trocado por mudança de valor volta para a fila, sem virar erro", () => {
  const item = build({ billings: [billing("2027-01-10")], charges: [charge({ status: "error", problem: null, provider_id: null })] });
  assert.equal(states(item), "scheduled scheduled scheduled scheduled");
});

test("nota recusada aparece com o motivo, mesmo com o cliente desligado", () => {
  const item = build({
    clients: [client({ bank_charge_enabled: false })], billings: [billing("2027-01-20")],
    invoices: [invoice({ status: "rejected", number: null, problem: "E0014: já existe", updated_at: at("2027-01-01") })],
  }, { autoInvoices: false });
  assert.equal(step(item, "invoice").state, "failed");
  assert.equal(step(item, "invoice").reason, "E0014: já existe");
  assert.equal(step(item, "invoice").day, "2027-01-01");
  assert.equal(step(item, "email").state, "waiting");
});

test("nota com valor diferente do boleto é erro, e NFe anexada à mão vale como feita", () => {
  const wrong = build({ billings: [billing("2027-01-10", ATTACHED)], charges: [charge()], invoices: [invoice({ amount_cents: 100 })] });
  assert.match(step(wrong, "invoice").reason!, /cancele a nota/);
  const byHand = build({ billings: [billing("2027-01-10", { nfe_path: "a/b/nota.pdf" })], charges: [charge()], invoices: [invoice({ status: "rejected", problem: "x" })] });
  assert.equal(step(byHand, "invoice").text, "Anexada à mão");
  assert.equal(hasFailed(byHand), false);
});

test("nota automática desligada: o e-mail espera a NFe e vira erro a 5 dias do vencimento", () => {
  const data = { billings: [billing("2027-01-10")], charges: [charge()] };
  const early = build(data, { autoInvoices: false });
  assert.equal(states(early), "done manual waiting scheduled");
  const late = build(data, { autoInvoices: false, today: "2027-01-05" });
  assert.equal(states(late), "done manual failed scheduled");
  assert.match(step(late, "email").reason!, /NFe/);
});

test("repasse Meta não leva nota automática", () => {
  const item = build({ billings: [billing("2027-01-20", { kind: "meta", meta_cost: 100, meta_dispatches: 0, meta_fee_per_dispatch: 0 })] });
  assert.equal(states(item), "scheduled manual waiting scheduled");
});

test("e-mail e lembrete que falharam contam como erro", () => {
  const base = { billings: [billing("2027-01-10", ATTACHED)], charges: [charge()], invoices: [invoice()] };
  assert.equal(step(build({ ...base, messages: [message("boleto", null, { problem: "recusado" })] }), "email").reason, "recusado");
  const item = build({ ...base, messages: [message("boleto", "2026-12-31"), message("overdue_3", null, { problem: "recusado" })] }, { today: "2027-01-13" });
  assert.equal(states(item), "done done done late");
  assert.deepEqual(reminders(item), ["overdue_3 2027-01-13 failed", "overdue_7 2027-01-17 scheduled"]);
  assert.equal(hasFailed(item), true);
});

test("e-mail de um boleto substituído não conta: o novo ainda precisa sair", () => {
  const item = build({
    billings: [billing("2027-01-10", { ...ATTACHED, email_sent_at: at("2026-12-31") })], charges: [charge()], invoices: [invoice()],
    messages: [message("boleto", "2026-12-31", { boleto_id: "antigo" })],
  });
  assert.equal(step(item, "email").state, "scheduled");
});

test("atraso do cliente não é falha da esteira, e cobrança à mão não ganha datas", () => {
  const item = build({ billings: [billing("2026-12-20", { email_sent_at: at("2026-12-10") })] });
  assert.equal(states(item), "manual manual done late");
  assert.equal(step(item, "payment").text, "Atrasado há 12 dias");
  assert.deepEqual(item.reminders, []);
  assert.equal(hasFailed(item), false);
});

test("paga: nada mais é programado; baixa com diferença é erro", () => {
  const paid = { paid: true, paid_at: at("2027-01-02") };
  const item = build({ billings: [billing("2027-01-10", paid)] });
  assert.equal(states(item), "none none none done");
  assert.deepEqual(eventsOf(item), [{ day: "2027-01-10", type: "due", state: "done" }]);
  const odd = build({ billings: [billing("2027-01-10", { ...paid, ...ATTACHED })], charges: [charge({ status: "paid", problem: "recebeu a menos" })], invoices: [invoice()] });
  assert.equal(step(odd, "boleto").state, "done");
  assert.equal(step(odd, "payment").reason, "recebeu a menos");
});

test("cliente inativo só aparece se ficou pendência", () => {
  const clients = [client({ canceled_at: "2026-12-30" })];
  const run = (charges: BankChargeRow[]) =>
    buildSchedule({ clients, billings: [billing("2027-01-10")], charges, invoices: [], messages: [] }, { today: TODAY, autoInvoices: true }).length;
  assert.equal(run([]), 0);
  assert.equal(run([charge({ problem: "x" })]), 1);
});
