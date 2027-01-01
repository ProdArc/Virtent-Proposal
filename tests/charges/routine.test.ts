import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { runDailyCharges } from "../../lib/charges/routine";
import { localToday, shiftDay, shiftMonth } from "../../lib/dates";
import { createInterCharges } from "../../lib/inter/charges";
import { createInterClient } from "../../lib/inter/client";
import { startFakeInter } from "../inter/fake-inter";
import { startFakeSupabase, type Row } from "./fake-supabase";

// A rotina usa a data real para gerar os ciclos, então o cenário parte de hoje.
const TODAY = localToday();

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

/** Cliente fictício com uma mensalidade vencendo em `dueIn` dias. */
function addClient(number: number, { dueIn = 7, client = {}, billing = {} }: { dueIn?: number; client?: Row; billing?: Row } = {}) {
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
const charges = () => db.table("bank_charges");
const inBank = () => [...inter.state.charges.values()].map((c) => c.request.seuNumero).sort();
const expireLocks = () => charges().forEach((c) => (c.locked_until = "2020-01-01T00:00:00Z"));

test("emite o que vence em até 10 dias e guarda boleto e Pix", async () => {
  const a = addClient(1, { dueIn: 10 });
  addClient(2, { dueIn: 11 });
  const first = await run();
  assert.deepEqual(first, { issued: [a.reference], confirmed: [], problems: [], remaining: 0 });
  assert.deepEqual(inBank(), [a.reference]);
  const second = await run();
  assert.deepEqual(second.confirmed, [a.reference]);
  assert.equal(charges()[0].status, "open");
  assert.equal(charges()[0].amount_cents, 150_000);
  assert.equal(charges()[0].pix_code, "pix-falso");
});

test("rodar várias vezes no mesmo dia gera uma cobrança por cliente", async () => {
  const expected = [1, 2, 3].map((n) => addClient(n).reference);
  for (let i = 0; i < 3; i++) await run();
  assert.deepEqual(inBank(), expected);
  assert.equal(charges().length, 3);
});

test("duas execuções ao mesmo tempo não duplicam", async () => {
  const expected = [1, 2, 3, 4, 5].map((n) => addClient(n).reference);
  await Promise.all([run(), run(), run()]);
  assert.deepEqual(inBank(), expected);
});

test("erro em um cliente não interrompe os outros, e ele entra depois de corrigido", async () => {
  const bad = addClient(1, { dueIn: 3, client: { address_postal_code: null, address_city: null } });
  const good = addClient(2, { dueIn: 5 });
  const report = await run();
  assert.deepEqual(report.issued, [good.reference]);
  assert.deepEqual(report.problems, [`${bad.reference}: falta a cidade; falta o CEP`]);
  assert.equal(charges().find((c) => c.reference === bad.reference)?.status, "blocked");
  Object.assign(db.table("financial_clients")[0], { address_city: "Campinas", address_postal_code: "13010000" });
  assert.deepEqual((await run()).issued, [bad.reference]);
});

test("execuções simultâneas retomando cobranças que falharam também não duplicam", async () => {
  const expected = [1, 2, 3, 4, 5].map((n) => addClient(n, { client: { address_postal_code: null } }).reference);
  await run();
  assert.equal(inter.state.charges.size, 0);
  db.table("financial_clients").forEach((c) => (c.address_postal_code = "13010000"));
  await Promise.all([run(), run(), run()]);
  assert.deepEqual(inBank(), expected);
});

test("recusa do banco em um cliente não afeta os outros", async () => {
  addClient(1, { dueIn: 3 });
  const good = addClient(2, { dueIn: 5 });
  inter.state.apiReplies.push({ status: 400, body: { title: "Dados inválidos." } });
  const report = await run();
  assert.deepEqual(report.issued, [good.reference]);
  assert.equal(report.problems.length, 1);
  assert.equal(charges()[0].status, "error");
});

test("queda no meio da emissão: a próxima execução acha o boleto no banco e não emite outro", async () => {
  const a = addClient(1);
  // O banco cria, mas a gravação do resultado falha (como se a função tivesse caído ali).
  db.state.failWrites = (table) => table === "bank_charges";
  const broken = await run();
  assert.equal(broken.issued.length, 0);
  assert.equal(charges()[0].status, "issuing");
  db.state.failWrites = null;

  assert.deepEqual((await run()).issued, [], "ainda reservada pela execução que caiu");
  expireLocks();
  assert.deepEqual((await run()).issued, [a.reference]);
  assert.deepEqual(inBank(), [a.reference]);
});

test("banco emitiu mas o número não foi salvo: fica incerta e não duplica", async () => {
  const a = addClient(1);
  db.state.failWrites = (table, patch) => table === "bank_charges" && patch.status === "processing";
  await run();
  assert.equal(charges()[0].status, "uncertain");
  db.state.failWrites = null;
  await run();
  assert.deepEqual(inBank(), [a.reference]);
  assert.ok(charges()[0].provider_id);
});

test("incerta é procurada pelo vencimento em que foi emitida, mesmo que ele mude depois", async () => {
  const a = addClient(1, { dueIn: 5 });
  db.state.failWrites = (table, patch) => table === "bank_charges" && patch.status === "processing";
  await run();
  db.state.failWrites = null;
  const moved = [6, 4, 7, 3].map((d) => shiftDay(TODAY, d)).find((d) => d.slice(0, 7) === a.due.slice(0, 7) && d !== a.due);
  if (moved) a.billing.due_date = moved;
  await run();
  assert.equal(inter.state.charges.size, 1);
});

test("sem resposta do banco: incerta, e a execução seguinte procura antes de emitir", async () => {
  const a = addClient(1);
  inter.state.apiReplies.push("hang", ...Array.from({ length: 4 }, () => ({ status: 503 })));
  assert.equal((await run()).problems.length, 1);
  assert.equal(charges()[0].status, "uncertain");
  inter.state.apiRequests.length = 0;
  assert.deepEqual((await run()).issued, [a.reference]);
  assert.equal(inter.state.apiRequests[0].method, "GET");
  assert.deepEqual(inBank(), [a.reference]);
});

test("valor que depende de lançamento manual espera o lançamento", async () => {
  const a = addClient(1, { client: { bill_commission: true, commission_pct: 5 }, billing: { commission_pct: 5 } });
  assert.deepEqual((await run()).problems, [`${a.reference}: falta informar a arrecadação do mês`]);
  assert.equal(inter.state.charges.size, 0);
  a.billing.revenue_amount = 10_000;
  assert.deepEqual((await run()).issued, [a.reference]);
  assert.equal([...inter.state.charges.values()][0].request.valorNominal, 2000);
});

test("mensalidade e repasse Meta do mesmo mês são dois boletos", async () => {
  const a = addClient(1, { client: { bill_meta: true } });
  db.table("financial_billings").push({ ...a.billing, id: "meta-1", kind: "meta", monthly_value: 0, meta_cost: 300, meta_dispatches: 10_000, meta_fee_per_dispatch: 0.005 });
  await run();
  assert.deepEqual(inBank(), [a.reference, `${a.reference}-M`]);
  const meta = [...inter.state.charges.values()].find((c) => c.request.seuNumero.endsWith("-M"));
  assert.equal(meta?.request.valorNominal, 350);
});

test("ficam de fora: desligado, cancelado, pago e já cobrado à mão", async () => {
  addClient(1, { client: { bank_charge_enabled: false } });
  addClient(2, { client: { canceled_at: "2026-12-01" } });
  addClient(3, { billing: { paid: true } });
  addClient(4, { billing: { email_sent_at: "2026-12-30" } });
  addClient(5, { billing: { pix_link: "pix" } });
  assert.deepEqual(await run(), { issued: [], confirmed: [], problems: [], remaining: 0 });
  assert.equal(charges().length, 0);
});

test("boleto cancelado no banco não é emitido de novo sozinho", async () => {
  addClient(1);
  await run();
  charges()[0].status = "canceled";
  await run();
  assert.equal(inter.state.charges.size, 1);
});

test("cria a cobrança do mês sem ninguém abrir a ficha do cliente", async () => {
  const a = addClient(1);
  db.table("financial_billings").length = 0;
  assert.deepEqual((await run()).issued, [a.reference]);
  const months = db.table("financial_billings").map((b) => String(b.due_date).slice(0, 7));
  assert.ok(months.includes(shiftMonth(a.due.slice(0, 7), 1)));
});

test("sem tempo, deixa para a próxima execução em vez de ser cortada no meio", async () => {
  addClient(1);
  addClient(2);
  const report = await runDailyCharges({ provider: newProvider(), today: TODAY, deadline: Date.now() - 1 });
  assert.equal(report.remaining, 2);
  assert.equal(inter.state.charges.size, 0);
  assert.equal((await run()).issued.length, 2);
});
