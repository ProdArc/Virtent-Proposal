import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { processEvents, tryReconcile } from "../../lib/charges/reconcile";
import { runDailyCharges } from "../../lib/charges/routine";
import { claimSettlement, getCharge, listUnfinishedCharges, saveNotices, settleCharge, type BankChargeRow } from "../../lib/charges/store";
import { dayOf, shiftDay } from "../../lib/dates";
import { setBillingPaid } from "../../lib/financial";
import { createInterCharges } from "../../lib/inter/charges";
import { createInterClient } from "../../lib/inter/client";
import { payFake, startFakeInter } from "../inter/fake-inter";
import { startFakeSupabase, type Row } from "./fake-supabase";
import { insertClient, TODAY, type NewClient } from "./scenario";

let inter: Awaited<ReturnType<typeof startFakeInter>>;
let db: Awaited<ReturnType<typeof startFakeSupabase>>;
before(async () => {
  [inter, db] = await Promise.all([startFakeInter(), startFakeSupabase()]);
  process.env.SUPABASE_URL = db.url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-falsa";
});
beforeEach(() => {
  inter.reset();
  db.reset();
});
after(() => Promise.all([inter.close(), db.close()]));

function newProvider() {
  const sleep = async () => {};
  const store = { read: async () => null, write: async () => {} };
  return createInterCharges(createInterClient(inter.config, store, { timeoutMs: 300, sleep }), { sleep, today: () => TODAY });
}
const run = () => runDailyCharges({ provider: newProvider(), today: TODAY });

const charges = () => db.table("bank_charges") as unknown as BankChargeRow[];
const events = () => db.table("bank_charge_events");
/** Entradas e saídas no Caixa, em centavos. */
const cash = () => db.table("cash_movements").map((m) => Math.round(Number(m.amount) * 100) * (m.direction === "in" ? 1 : -1));
const balance = () => cash().reduce((sum, v) => sum + v, 0);
const bank = (charge: BankChargeRow) => inter.state.charges.get(charge.provider_id ?? "")!;
const queries = () => inter.state.apiRequests.length;

/** Cliente com boleto já emitido e confirmado. */
async function issued(...args: NewClient) {
  const client = insertClient(db, ...args);
  await run();
  await run();
  const charge = charges().find((c) => c.reference === client.reference)!;
  assert.equal(charge.status, "open");
  return { ...client, charge };
}

const noticeOf = (charge: BankChargeRow, situacao = "RECEBIDO", extra: Row = {}) => ({
  codigoSolicitacao: charge.provider_id, seuNumero: charge.reference, situacao,
  dataHoraSituacao: `${TODAY}T10:00:00-03:00`, valorTotalRecebido: "1500.00", origemRecebimento: "BOLETO", ...extra,
});
/** O que a rota do webhook faz: lê, guarda e processa. */
async function receive(notices: unknown) {
  const provider = newProvider();
  const parsed = provider.readNotices(JSON.stringify(notices));
  assert.ok(parsed);
  await processEvents(await saveNotices(parsed), { provider, today: TODAY });
}

test("aviso de pagamento: confirma no banco e dá baixa com valor, dia e forma", async () => {
  const { charge, billing } = await issued(1);
  const paidOn = shiftDay(TODAY, -1);
  payFake(bank(charge), { on: paidOn, via: "PIX" });
  await receive([noticeOf(charge)]);
  assert.equal(billing.paid, true);
  assert.equal(dayOf(String(billing.paid_at)), paidOn);
  assert.deepEqual(cash(), [150_000]);
  assert.deepEqual([charge.status, charge.received_cents, charge.received_via, charge.received_on, charge.problem], ["paid", 150_000, "pix", paidOn, null]);
  assert.ok(charge.settled_at);
  assert.equal(events()[0].result, "baixa feita");
});

test("aviso repetido não dá baixa duas vezes nem volta ao banco", async () => {
  const { charge } = await issued(1);
  payFake(bank(charge));
  await receive([noticeOf(charge)]);
  const before = queries();
  await receive([noticeOf(charge)]);
  await receive([noticeOf(charge), noticeOf(charge, "RECEBIDO", { dataHoraSituacao: "outro-horário" })]);
  await run();
  assert.equal(queries(), before);
  assert.deepEqual(cash(), [150_000]);
  assert.equal(events().length, 2);
});

test("aviso falso não dá baixa: vale o que o banco responde", async () => {
  const { charge, billing } = await issued(1);
  await receive([noticeOf(charge)]);
  assert.equal(billing.paid, false);
  assert.deepEqual(cash(), []);
  assert.equal(charge.settled_at, null);
  assert.match(String(events()[0].result), /^divergente/);
  assert.match(charge.problem ?? "", /dizia pago, mas a consulta mostra o boleto a receber/);
  await run();
  assert.equal(charge.problem, null, "a conferência seguinte limpa o alerta");
});

test("o valor do aviso é ignorado: entra no Caixa o que o banco informar", async () => {
  const { charge } = await issued(1);
  payFake(bank(charge));
  await receive([noticeOf(charge, "RECEBIDO", { valorTotalRecebido: "999999.00" })]);
  assert.deepEqual(cash(), [150_000]);
});

test("aviso de cobrança desconhecida é guardado e não faz nada", async () => {
  const { billing } = await issued(1);
  const before = queries();
  await receive([{ codigoSolicitacao: "00000000-0000-4000-8000-999999999999", situacao: "RECEBIDO" }]);
  assert.equal(billing.paid, false);
  assert.equal(queries(), before);
  assert.equal(events()[0].result, "cobrança desconhecida");
});

test("formato errado é recusado, e só campos conhecidos são guardados", async () => {
  const { readNotices } = newProvider();
  for (const bad of ["", "oi", "{}", "[1]", "[null]", '[{"codigoSolicitacao":"../x"}]', '[{"situacao":"RECEBIDO"}]']) {
    assert.equal(readNotices(bad), null, bad);
  }
  const [notice] = readNotices(JSON.stringify([{ codigoSolicitacao: "abc", situacao: "RECEBIDO", cpfCnpj: "11222333000181" }]))!;
  assert.ok(!JSON.stringify(notice).includes("11222333000181"));
});

test("aviso perdido: a conferência diária encontra o pagamento e dá baixa", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  const report = await run();
  assert.deepEqual(report.paid, [charge.reference]);
  assert.equal(billing.paid, true);
  assert.deepEqual(cash(), [150_000]);
  assert.deepEqual((await run()).paid, []);
});

test("aviso guardado mas não processado: o reenvio do banco processa", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  inter.state.apiReplies.push(...Array.from({ length: 4 }, () => ({ status: 503 })));
  await receive([noticeOf(charge)]);
  assert.equal(billing.paid, false);
  assert.equal(events()[0].processed_at, undefined);
  await receive([noticeOf(charge)]);
  assert.equal(billing.paid, true);
  assert.equal(events().length, 1);
});

test("avisos e conferência ao mesmo tempo: uma baixa só, sem alerta falso", async () => {
  const { charge } = await issued(1);
  payFake(bank(charge));
  await Promise.all([run(), receive([noticeOf(charge)]), receive([noticeOf(charge, "RECEBIDO", { dataHoraSituacao: "b" })]), run()]);
  assert.deepEqual(cash(), [150_000]);
  assert.equal(charge.problem, null);
  assert.ok(charge.settled_at);
});

test("queda no meio da baixa: a conferência termina, sem perder nem repetir o dinheiro", async () => {
  for (const table of ["cash_movements", "bank_charges"]) {
    inter.reset();
    db.reset();
    const { charge, billing } = await issued(1);
    payFake(bank(charge), { cents: 153_000 });
    db.state.failWrites = (name, row) => name === table && (table === "cash_movements" || "received_cents" in row);
    await run();
    assert.equal(billing.paid, true);
    assert.equal(charge.settled_at, null);
    db.state.failWrites = null;
    charge.locked_until = "2020-01-01T00:00:00Z";
    await run();
    assert.ok(charge.settled_at, table);
    assert.deepEqual(cash(), [153_000], table);
  }
});

test("erro em um cliente não impede a baixa dos outros", async () => {
  const a = await issued(1, { dueIn: 3 });
  const b = await issued(2, { dueIn: 5 });
  payFake(bank(a.charge));
  payFake(bank(b.charge));
  inter.state.apiReplies.push({ status: 404, body: { title: "Não Encontrado" } });
  const report = await run();
  assert.deepEqual(report.paid, [b.reference]);
  assert.equal(report.problems.length, 1);
  assert.deepEqual((await run()).paid, [a.reference]);
});

test("pagamento atrasado: entra o valor com multa e juros, sem alerta", async () => {
  const { charge, billing } = await issued(1);
  // Como se tivesse vencido há 15 dias: 2% de multa + 0,5% de juros = R$ 37,50.
  billing.due_date = charge.due_date = shiftDay(TODAY, -15);
  payFake(bank(charge), { cents: 153_750 });
  await run();
  assert.deepEqual(cash(), [153_750]);
  assert.equal(charge.problem, null);
});

test("valor diferente do boleto dá baixa com o valor real e sinaliza", async () => {
  const less = await issued(1);
  const more = await issued(2);
  payFake(bank(less.charge), { cents: 140_000 });
  payFake(bank(more.charge), { cents: 160_000 });
  const report = await run();
  assert.equal(balance(), 300_000);
  assert.equal(report.problems.length, 2);
  assert.match(less.charge.problem ?? "", /100,00 a menos/);
  assert.match(more.charge.problem ?? "", /100,00 a mais/);
});

test("banco confirma sem informar o valor: não dá baixa às cegas", async () => {
  const { charge, billing } = await issued(1);
  bank(charge).situacao = "RECEBIDO";
  await run();
  assert.equal(billing.paid, false);
  assert.match(charge.problem ?? "", /sem informar o valor/);
  payFake(bank(charge));
  await run();
  assert.equal(billing.paid, true);
});

test("baixa manual cancela o boleto para o cliente não pagar duas vezes", async () => {
  const { charge, billing } = await issued(1);
  await setBillingPaid(String(billing.id), true);
  await tryReconcile(charge, { provider: newProvider(), today: TODAY });
  assert.equal(bank(charge).situacao, "CANCELADO");
  assert.deepEqual([charge.status, charge.problem], ["canceled", null]);
  assert.deepEqual(cash(), [150_000]);
});

test("baixa manual do dinheiro que entrou pelo próprio boleto: uma entrada só", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  await setBillingPaid(String(billing.id), true);
  await run();
  assert.deepEqual(cash(), [150_000]);
  assert.deepEqual([charge.status, charge.problem], ["paid", null]);
});

test("já paga à mão em outro dia e paga também pelo boleto: avisa, sem segunda entrada", async () => {
  const { charge, billing } = await issued(1);
  await setBillingPaid(String(billing.id), true, `${shiftDay(TODAY, -3)}T15:00:00.000Z`);
  payFake(bank(charge));
  await run();
  assert.deepEqual(cash(), [150_000]);
  assert.match(charge.problem ?? "", /não pagou duas vezes/);
});

test("baixa automática desfeita à mão não volta sozinha", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  await run();
  await setBillingPaid(String(billing.id), false);
  await receive([noticeOf(charge)]);
  await run();
  assert.equal(billing.paid, false);
  assert.equal(balance(), 0);
  assert.equal(inter.state.charges.size, 1, "e não emite outro boleto");
});

test("cobrança excluída cancela o boleto; gerada de novo, ganha outro", async () => {
  const { charge, billing } = await issued(1);
  const old = bank(charge);
  const table = db.table("financial_billings");
  table.splice(table.indexOf(billing), 1);
  charge.billing_id = null;
  db.table("financial_billing_skips").push({ client_id: "cliente-1", kind: "monthly", cycle_month: billing.due_date?.toString().slice(0, 7) });
  await run();
  assert.equal(old.situacao, "CANCELADO");
  assert.deepEqual([charge.status, charge.problem], ["canceled", null]);
  table.push({ ...billing, id: "cobranca-nova" });
  await run();
  assert.equal(inter.state.charges.size, 2);
  assert.equal(charge.billing_id, "cobranca-nova");
});

test("pagamento de cobrança excluída é sinalizado, não some", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  const table = db.table("financial_billings");
  table.splice(table.indexOf(billing), 1);
  db.table("financial_clients")[0].bank_charge_enabled = false;
  await run();
  assert.match(charge.problem ?? "", /cobrança excluída: lance a entrada no Caixa/);
  assert.ok(charge.settled_at);
});

test("valor mudou: cancela o boleto antigo e emite outro na mesma rotina", async () => {
  const { charge, billing } = await issued(1);
  const old = bank(charge);
  billing.monthly_value = 1800;
  const report = await run();
  assert.equal(old.situacao, "CANCELADO");
  assert.deepEqual(report.issued, [charge.reference]);
  assert.equal(inter.state.charges.size, 2);
  assert.equal(bank(charge).request.valorNominal, 1800);
  await run();
  assert.deepEqual([charge.status, charge.amount_cents, charge.problem], ["open", 180_000, null]);
});

test("valor mudou no dia do vencimento: mantém o boleto e avisa", async () => {
  const { charge, billing } = await issued(1);
  billing.due_date = charge.due_date = TODAY;
  billing.monthly_value = 1800;
  await run();
  assert.equal(bank(charge).situacao, "A_RECEBER");
  assert.match(charge.problem ?? "", /tarde demais/);
});

test("valor mudou depois de pago: dá baixa e sinaliza, sem trocar o boleto", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  billing.monthly_value = 1800;
  await run();
  assert.deepEqual(cash(), [150_000]);
  assert.match(charge.problem ?? "", /o boleto era de .*1\.500,00, mas a cobrança aqui está em .*1\.800,00/);
  assert.equal(inter.state.charges.size, 1);
});

test("cancelamento que o banco recusa fica registrado e é tentado de novo", async () => {
  const { charge, billing } = await issued(1);
  billing.paid = true;
  const row = async () => (await getCharge(charge.id))!;
  const seen = bank(charge);
  seen.situacao = "A_RECEBER";
  const provider = newProvider();
  await tryReconcile(await row(), { provider: { ...provider, cancel: async () => { throw new Error("recusado"); } }, today: TODAY });
  assert.match(charge.problem ?? "", /conferência com o banco falhou: recusado/);
  await run();
  assert.equal(seen.situacao, "CANCELADO");
  assert.equal(charge.problem, null);
});

test("cancelado, expirado ou marcado como recebido no banco: avisa e não dá baixa", async () => {
  for (const [situacao, expected] of [["CANCELADO", /cancelado no banco/], ["EXPIRADO", /expirou/], ["MARCADO_RECEBIDO", /marcado como recebido/]] as const) {
    inter.reset();
    db.reset();
    const { charge, billing } = await issued(1);
    bank(charge).situacao = situacao;
    const report = await run();
    assert.equal(report.problems.length, 1);
    assert.match(charge.problem ?? "", expected);
    assert.equal(billing.paid, false);
    assert.deepEqual((await run()).problems, [], "não alerta de novo todo dia");
    assert.equal(inter.state.charges.size, 1);
  }
});

test("emissão incerta de cobrança que já foi paga por fora: acha o boleto perdido e cancela", async () => {
  const { billing } = insertClient(db, 1);
  db.state.failWrites = (table, row) => table === "bank_charges" && row.status === "processing";
  await run();
  db.state.failWrites = null;
  assert.equal(charges()[0].status, "uncertain");
  billing.paid = true;
  const lost = [...inter.state.charges.values()][0];
  lost.situacao = "A_RECEBER";
  await run();
  assert.equal(lost.situacao, "CANCELADO");
  assert.equal((await listUnfinishedCharges()).length, 0);
});

test("baixa reservada por outra execução não é feita de novo", async () => {
  const { charge, billing } = await issued(1);
  payFake(bank(charge));
  const stale = { ...charge };
  charge.locked_until = new Date(Date.now() + 60_000).toISOString();
  await run();
  assert.equal(billing.paid, false, "a outra execução ainda está com ela");
  charge.locked_until = null;
  await run();
  assert.equal(billing.paid, true);
  assert.equal(await claimSettlement(stale), false, "quem leu antes da baixa não consegue refazê-la");
});

test("reenvio de aviso já processado não consulta o banco, mesmo com a cobrança em aberto", async () => {
  const { charge } = await issued(1);
  await receive([noticeOf(charge, "A_RECEBER")]);
  const before = queries();
  await receive([noticeOf(charge, "A_RECEBER")]);
  assert.equal(queries(), before);
});

test("consulta atrasada não desfaz uma baixa concluída", async () => {
  const { charge } = await issued(1);
  payFake(bank(charge));
  await run();
  await settleCharge(charge.id, { status: "open", problem: "atrasada" });
  assert.deepEqual([charge.status, charge.problem], ["paid", null]);
});
