import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { buildActivity, type ActivityData } from "../../lib/charges/activity";
import type { ChargeMessageRow } from "../../lib/charges/messages";
import { readyNow, type ScheduleItem } from "../../lib/charges/schedule";
import type { BankChargeRow } from "../../lib/charges/store";
import type { FinancialClientRow } from "../../lib/financial";
import type { InvoiceRow } from "../../lib/invoices/store";

const SINCE = "2027-01-01T00:00:00-03:00";
const NOW = Date.parse("2027-01-02T12:00:00Z");
const at = (time: string) => `2027-01-02T${time}:00Z`;
const LOCK = at("12:10");

const charge = (extra = {}) =>
  ({ id: "c", client_id: "a", status: "open", issued_at: at("11:00"), updated_at: at("11:01"), settled_at: null, problem: null, locked_until: null, ...extra }) as BankChargeRow;
const invoice = (extra = {}) =>
  ({ id: "n", client_id: "a", status: "authorized", number: "46", issued_at: at("11:02"), updated_at: at("11:02"), canceled_at: null, problem: null, locked_until: null, ...extra }) as InvoiceRow;
const message = (extra = {}) =>
  ({ id: "m", charge_id: "c", kind: "boleto", status: "sent", sent_at: at("11:03"), created_at: at("11:03"), problem: null, locked_until: null, ...extra }) as ChargeMessageRow;
const build = (data: Partial<ActivityData>) =>
  buildActivity({ clients: [{ id: "a", name: "Empresa Fictícia" } as FinancialClientRow], charges: [], invoices: [], messages: [], ...data }, SINCE, NOW);
const texts = (list: { text: string }[]) => list.map((e) => e.text);

test("conta o que saiu, do mais novo para o mais antigo", () => {
  const { running, recent } = build({ charges: [charge({ settled_at: at("11:30") })], invoices: [invoice()], messages: [message()] });
  assert.deepEqual(running, []);
  assert.deepEqual(texts(recent), ["Pagamento recebido", "E-mail com boleto e nota enviado", "Nota fiscal nº 46 autorizada", "Boleto com Pix emitido"]);
  assert.equal(recent[0].clientName, "Empresa Fictícia");
});

test("mostra cada etapa enquanto ela acontece", () => {
  const { running, recent } = build({
    charges: [charge({ status: "processing", updated_at: at("11:59") }), charge({ id: "d", status: "issuing", issued_at: null, locked_until: LOCK, updated_at: at("11:58") })],
    invoices: [invoice({ status: "processing", issued_at: null, updated_at: at("11:57") })],
    messages: [message({ status: "sending", sent_at: null, locked_until: LOCK, created_at: at("11:56") })],
  });
  assert.deepEqual(texts(running), ["Boleto em registro no banco", "Emitindo o boleto com Pix", "Nota fiscal aguardando o governo", "E-mail com boleto e nota sendo enviado"]);
  assert.deepEqual(recent, []);
});

test("execução que morreu no meio não fica girando para sempre", () => {
  const old = { locked_until: at("11:00") };
  const { running } = build({
    charges: [charge({ status: "issuing", issued_at: null, ...old })], invoices: [invoice({ status: "sending", issued_at: null, ...old })],
    messages: [message({ status: "sending", sent_at: null, ...old })],
  });
  assert.deepEqual(running, []);
});

test("falha aparece com o motivo, e o que é antigo fica de fora", () => {
  const { recent } = build({
    charges: [charge({ status: "blocked", issued_at: "2026-12-20T12:00:00Z", problem: "CEP inválido" })],
    messages: [message({ status: "failed", sent_at: null, problem: "recusado" })],
  });
  assert.deepEqual(recent.map((e) => [e.text, e.detail, e.state]), [
    ["E-mail com boleto e nota não saiu", "recusado", "failed"], ["Boleto com problema", "CEP inválido", "failed"],
  ]);
});

test("pronto para sair: só cliente ligado e só o que já está na data", () => {
  const item = (clientName: string, day: string, extra: Partial<ScheduleItem> = {}) =>
    ({
      clientName, enabled: true, reminders: [],
      steps: (["boleto", "invoice", "email", "payment"] as const).map((key) => ({ key, state: "scheduled", day, text: "", reason: null })), ...extra,
    }) as unknown as ScheduleItem;
  const stuck = item("Travada", "2027-01-02");
  Object.assign(stuck.steps[1], { state: "blocked", reason: "falta a razão social" });
  Object.assign(stuck.steps[2], { state: "waiting" });
  const ready = readyNow([item("Hoje", "2027-01-02"), item("Amanhã", "2027-01-03"), item("Desligada", "2027-01-02", { enabled: false }), stuck], "2027-01-02");
  assert.deepEqual(ready, {
    boleto: 2, invoice: 1, email: 1, reminder: 0, clients: ["Hoje", "Travada"], stuck: [{ name: "Travada", reason: "falta a razão social" }],
  });
});

test("o agendador chama a rota que existe, uma vez por dia", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.deepEqual(crons, [{ path: "/api/cron/cobrancas", schedule: "0 12 * * *" }]);
  assert.ok(readFileSync(`app${crons[0].path}/route.ts`, "utf8").includes("export async function GET"));
});
