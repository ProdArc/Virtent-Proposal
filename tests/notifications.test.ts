import assert from "node:assert/strict";
import { test } from "node:test";
import type { CashMovementRow } from "../lib/cash";
import type { BankChargeRow } from "../lib/charges/store";
import type { FinancialBillingRow, FinancialClientRow } from "../lib/financial";
import { buildNotifications, isUnread, parseSeen, type NotificationData } from "../lib/notifications";
import type { InvoiceRow } from "../lib/invoices/store";
import type { PayableRow } from "../lib/payables";

const TODAY = "2026-06-15";

const client = (id: string, extra = {}) =>
  ({
    id, name: `Empresa Fictícia ${id}`, email: "financeiro@exemplo.com", canceled_at: null, bank_charge_enabled: false,
    setup_value: 0, setup_paid: false, setup_due_date: null, first_billing_date: "2026-01-10", ...extra,
  }) as unknown as FinancialClientRow;
const billing = (id: string, clientId: string, due: string, extra = {}) =>
  ({
    id, client_id: clientId, due_date: due, kind: "monthly", monthly_value: 100, commission_pct: 0, revenue_amount: 0,
    meta_dispatches: 0, meta_cost: 0, meta_fee_per_dispatch: 0, paid: false, nfe_path: null, pix_link: null, email_sent_at: null, ...extra,
  }) as unknown as FinancialBillingRow;
const movement = (id: string, at: string, extra = {}) =>
  ({
    id, occurred_at: at, created_at: at, direction: "in", amount: 100, kind: "monthly", description: "Mensalidade", counterpart: "Empresa Fictícia",
    source_type: null, source_id: null, reverses_id: null, bank_transaction_id: null, ...extra,
  }) as CashMovementRow;
const payable = (id: string, due: string, extra = {}) =>
  ({ id, title: `Conta ${id}`, amount: 50, paid_amount: 0, due_date: due, status: "pending", ...extra }) as PayableRow;
const charge = (id: string, extra = {}) =>
  ({ id, client_id: "a", billing_id: null, amount_cents: 1000, problem: null, settled_at: null, received_via: null, updated_at: "2026-06-10T12:00:00Z", ...extra }) as unknown as BankChargeRow;

const build = (data: Partial<NotificationData>) =>
  buildNotifications({ clients: [], billings: [], payables: [], movements: [], charges: [], invoices: [], ...data }, TODAY);
const ids = (data: Partial<NotificationData>) => build(data).map((n) => n.id);

test("mensalidade só vira atraso no dia seguinte, e a mais antiga vem primeiro", () => {
  const clients = [client("a"), client("b")];
  const sent = { email_sent_at: "2026-06-01T12:00:00Z" };
  const list = build({
    clients,
    billings: [billing("ontem", "a", "2026-06-14"), billing("hoje", "a", TODAY, sent), billing("maio", "b", "2026-05-10"), billing("paga", "b", "2026-04-10", { paid: true })],
  });
  assert.deepEqual(list.map((n) => n.id), ["overdue-maio", "overdue-ontem"]);
  assert.equal(list[1].at, "2026-06-15T00:00:00-03:00");
  assert.equal(list[1].href, "/financeiro/a?ref=2026-06");
  assert.match(list[1].text, /1 dia de atraso/);
});

test("implantação vencida avisa, e cliente inativo fica de fora", () => {
  const setup = { setup_value: 900, setup_due_date: "2026-06-01" };
  assert.deepEqual(ids({ clients: [client("a", setup), client("b", { ...setup, canceled_at: "2026-06-10" })] }), ["overdue-setup-a"]);
});

test("repasse Meta zerado não é dívida nem cobrança para enviar", () => {
  assert.deepEqual(ids({ clients: [client("a")], billings: [billing("m1", "a", "2026-06-01", { monthly_value: 0, kind: "meta" }), billing("m2", "a", TODAY, { monthly_value: 0, kind: "meta" })] }), []);
});

test("cobrança não enviada avisa a partir de 5 dias antes, dizendo o que falta", () => {
  const list = build({
    clients: [client("a", { email: null }), client("b")],
    billings: [
      billing("cinco", "a", "2026-06-20"), billing("seis", "a", "2026-06-21"),
      billing("pronta", "b", TODAY, { nfe_path: "x", pix_link: "y" }),
      billing("enviada", "b", "2026-06-18", { email_sent_at: "2026-06-10T12:00:00Z" }),
    ],
  });
  assert.deepEqual(list.map((n) => n.id), ["to_send-pronta", "to_send-cinco"]);
  assert.match(list[0].text, /vence hoje, pronta para enviar/);
  assert.match(list[1].text, /faltam e-mail, NFe e PIX/);
});

test("conta a pagar avisa a 3 dias e de novo quando vence", () => {
  const list = build({
    payables: [payable("tres", "2026-06-18"), payable("quatro", "2026-06-19"), payable("vencida", "2026-06-10"), payable("paga", "2026-06-10", { status: "paid" })],
  });
  assert.deepEqual(list.map((n) => [n.id, n.urgent]), [["payable-vencida-2026-06-10", true], ["payable-tres-2026-06-18", false]]);
  assert.deepEqual(list.map((n) => n.at), ["2026-06-11T00:00:00-03:00", "2026-06-15T00:00:00-03:00"]);
});

test("recebimento mostra o valor que entrou e a baixa automática", () => {
  const [item] = build({
    clients: [client("a")],
    billings: [billing("b1", "a", "2026-06-10", { paid: true })],
    movements: [movement("m1", "2026-06-15T13:00:00Z", { amount: 102.5, source_type: "billing", source_id: "b1" })],
    charges: [charge("c1", { billing_id: "b1", settled_at: "2026-06-15T13:00:00Z", received_via: "pix" })],
  });
  assert.equal(item.amount, 102.5);
  assert.match(item.text, /Pix do boleto, baixa automática/);
  assert.equal(item.href, "/financeiro/a?ref=2026-06");
});

test("estorno, saída, saldo inicial e entrada antiga não viram aviso", () => {
  assert.deepEqual(
    ids({
      movements: [
        movement("estornada", "2026-06-10T12:00:00Z"),
        movement("estorno", "2026-06-11T12:00:00Z", { direction: "out", reverses_id: "estornada" }),
        movement("saida", "2026-06-11T12:00:00Z", { direction: "out" }),
        movement("saldo", "2026-06-11T12:00:00Z", { kind: "opening" }),
        movement("antiga", "2026-05-10T12:00:00Z"),
        movement("valida", "2026-06-12T01:00:00Z"),
      ],
    }),
    ["received-valida"]
  );
});

test("recebimento à noite aparece no dia de Brasília", () => {
  assert.equal(build({ movements: [movement("m", "2026-06-12T01:00:00Z")] })[0].day, "2026-06-11");
});

test("boleto com problema fica no topo e continua contando até ser conferido", () => {
  const list = build({
    clients: [client("a")],
    billings: [billing("b", "a", "2026-06-01")],
    charges: [charge("c", { problem: "valor recebido diferente" }), charge("d", { problem: "cancelado no banco", client_id: null }), charge("ok")],
  });
  assert.deepEqual(list.map((n) => n.id), ["boleto-c", "boleto-d", "overdue-b"]);
  assert.equal(list[1].title, "Cliente excluído");
  assert.equal(isUnread(list[0], "2027-01-01T00:00:00Z"), true);
  assert.equal(isUnread(list[2], "2027-01-01T00:00:00Z"), false);
  assert.equal(isUnread(list[2], "2026-06-02T02:59:00Z"), true);
});

test("primeira visita considera só os últimos 3 dias, e cookie inválido vale como primeira", () => {
  const first = "2026-06-12T00:00:00-03:00";
  assert.equal(parseSeen(undefined, TODAY), first);
  assert.equal(parseSeen("lixo", TODAY), first);
  assert.equal(parseSeen("2026-06-14T10:00:00.000Z", TODAY), "2026-06-14T10:00:00.000Z");
});

test("nota fiscal com pendência conta até alguém resolver", () => {
  const invoice = { id: "n1", client_id: null, billing_id: null, amount_cents: 150_000, problem: "falta a razão social", updated_at: "2026-06-01T12:00:00Z" } as InvoiceRow;
  const [item] = build({ invoices: [invoice] });
  assert.equal(item.kind, "invoice");
  assert.equal(item.text, "Falta a razão social");
  assert.ok(isUnread(item, "2026-06-15T12:00:00Z"));
});
