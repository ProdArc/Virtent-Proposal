import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { runDailyCharges } from "../../lib/charges/routine";
import { createInterCharges } from "../../lib/inter/charges";
import { createInterClient } from "../../lib/inter/client";
import { loadFocusConfig } from "../../lib/focus/invoices";
import type { FinancialBillingRow, FinancialClientRow } from "../../lib/financial";
import { findCityCode } from "../../lib/invoices/cities";
import { cancelInvoice, findInvoiceProblems, issueInvoice, refreshInvoice } from "../../lib/invoices/issue";
import { issueDueInvoices } from "../../lib/invoices/routine";
import { currentInvoice, type InvoiceRow } from "../../lib/invoices/store";
import type { InvoiceProvider } from "../../lib/invoices/types";
import { startFakeMail } from "../charges/fake-mail";
import { startFakeSupabase } from "../charges/fake-supabase";
import { insertClient, TODAY } from "../charges/scenario";
import { startFakeInter } from "../inter/fake-inter";
import { startFakeFocus } from "./fake-focus";

let inter: Awaited<ReturnType<typeof startFakeInter>>;
let db: Awaited<ReturnType<typeof startFakeSupabase>>;
let mail: Awaited<ReturnType<typeof startFakeMail>>;
let focus: ReturnType<typeof startFakeFocus>;
before(async () => {
  [inter, db, mail] = await Promise.all([startFakeInter(), startFakeSupabase(), startFakeMail()]);
  focus = startFakeFocus();
  process.env.SUPABASE_URL = db.url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-falsa";
  process.env.NOTA_FISCAL_ATIVA = "sim";
});
beforeEach(() => [inter, db, mail, focus].forEach((fake) => fake.reset()));
after(() => {
  focus.close();
  return Promise.all([inter.close(), db.close(), mail.close()]);
});

const COMPLETE = { legal_name: "EMPRESA FICTICIA LTDA", address_district: "Centro", email: "cliente@exemplo.com" };
const add = (number: number, { client = {}, billing = {} } = {}) =>
  insertClient(db, number, { client: { ...COMPLETE, ...client }, billing });
const clientRow = (n = 1) => db.table("financial_clients").find((c) => c.id === `cliente-${n}`) as unknown as FinancialClientRow;
const billingRow = (n = 1) => db.table("financial_billings").find((b) => b.id === `cobranca-${n}`) as unknown as FinancialBillingRow;
const rows = () => db.table("service_invoices") as unknown as InvoiceRow[];
const issue = (provider: InvoiceProvider = focus.provider(), reissue = false) =>
  issueInvoice({ provider, client: clientRow(), billing: billingRow(), reissue });

/** Roda duas vezes: o banco falso só confirma o boleto na segunda. */
async function run(invoices: InvoiceProvider | null = focus.provider(), live = true, confirmWaitMs = 0) {
  const sleep = async () => {};
  const store = { read: async () => null, write: async () => {} };
  const bank = createInterCharges(createInterClient(inter.config, store, { timeoutMs: 300, sleep }), { sleep, today: () => TODAY, live });
  const report = await runDailyCharges({ provider: bank, invoices, today: TODAY, confirmWaitMs });
  return { ...report, texts: report.problems.map((p) => `${p.reference}: ${p.text}`) };
}

test("boleto pronto: emite a nota, anexa o PDF e o e-mail sai com os dois", async () => {
  const { reference } = add(1);
  await run();
  assert.equal(focus.sends(), 0, "sem boleto confirmado, a nota espera");
  const report = await run();
  assert.equal(report.invoiced, 1);
  assert.deepEqual(report.texts, []);
  assert.deepEqual(focus.authorized(), [reference]);
  assert.match(billingRow().nfe_path ?? "", new RegExp(`-nfe-${reference}\\.pdf$`));
  assert.equal(rows()[0].number, "100");
  assert.deepEqual(mail.state.sent.map((m) => m.attachments?.map((a) => a.filename)), [[`boleto-${reference}.pdf`, `nfe-${reference}.pdf`]]);
  await run();
  assert.equal(focus.sends(), 1);
  assert.equal(mail.state.sent.length, 1);
});

test("esperando o banco registrar, boleto, nota e e-mail saem na mesma execução", async () => {
  const { reference } = add(1);
  const report = await run(focus.provider(), true, 20_000);
  assert.deepEqual([report.issued, report.confirmed, report.invoiced, report.sent], [[reference], [reference], 1, 1]);
  assert.deepEqual(report.texts, []);
});

test("dados da nota: iguais aos das anteriores, com a razão social", async () => {
  add(1);
  await issue();
  const { body } = [...focus.state.invoices.values()][0];
  assert.equal(body.razao_social_tomador, "EMPRESA FICTICIA LTDA");
  assert.equal(body.cnpj_tomador, "11222333000181");
  assert.equal(body.codigo_municipio_tomador, 3106200);
  assert.equal(body.valor_servico, 1500);
  assert.equal(body.codigo_tributacao_nacional_iss, "100901");
  assert.equal(body.data_competencia, String(body.data_emissao).slice(0, 10));
  assert.ok(Date.parse(String(body.data_emissao)) < Date.now());
});

test("duas execuções ao mesmo tempo mandam uma nota só", async () => {
  const { reference } = add(1);
  await Promise.all([issue(), issue(), issue()]);
  assert.equal(focus.sends(), 1);
  rows()[0].status = "rejected";
  focus.state.invoices.clear();
  // Todas leem a linha antes de qualquer uma reservar.
  db.state.holdReads = 3;
  const results = await Promise.all([issue(), issue(), issue()]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(focus.sends(), 2);
  assert.deepEqual(focus.authorized(), [reference]);
});

test("envio sem resposta: pergunta antes de mandar de novo", async () => {
  add(1);
  focus.state.fail = "lost";
  const lost = await issue();
  assert.equal(lost?.status, "sending");
  focus.state.fail = "";
  const found = await issue();
  assert.equal(found?.status, "authorized");
  assert.equal(focus.sends(), 1);
});

test("envio repetido enquanto o governo processa não vira recusa", async () => {
  add(1);
  focus.state.waits = 5;
  const input = { reference: "C0001-209901", amountCents: 1000, customer: { name: "A", document: "11222333000181", street: "R", city: "C", state: "MG", postalCode: "30110000" }, cityCode: "3106200" };
  await focus.provider().issue(input);
  await focus.provider().issue(input);
  assert.equal(focus.state.invoices.size, 1);
});

test("emissor fora do ar: nada é dado como recusado, e a próxima execução resolve", async () => {
  add(1);
  focus.state.fail = "down";
  await run();
  const report = await run();
  assert.equal(report.invoiced, 0);
  assert.equal(mail.state.sent.length, 0);
  assert.ok(report.texts.some((t) => t.includes("falha de conexão")));
  focus.state.fail = "";
  await run();
  await run();
  assert.equal(focus.authorized().length, 1);
  assert.equal(mail.state.sent.length, 1);
});

test("recusada: avisa o motivo uma vez, não manda nada ao cliente e sai depois de corrigida", async () => {
  add(1);
  await run();
  focus.state.refuse = "Município diferente do cadastro 11.222.333/0001-81";
  const first = await run();
  assert.equal(first.texts.length, 1);
  assert.match(first.texts[0], /E0244: Município diferente/);
  assert.ok(!first.texts[0].includes("11.222"), "CNPJ não aparece no alerta");
  assert.equal(mail.state.sent.length, 0);
  assert.deepEqual((await run()).texts, [], "o mesmo motivo não alerta todo dia");
  focus.state.refuse = "";
  assert.equal((await run()).invoiced, 1);
  assert.equal(mail.state.sent.length, 1);
});

test("cadastro incompleto nem é enviado", async () => {
  add(1, { client: { legal_name: null, address_district: null } });
  const blocked = await issue();
  assert.equal(blocked?.status, "rejected");
  assert.equal(blocked?.problem, "falta a razão social; falta o bairro");
  assert.equal(focus.sends(), 0);
  Object.assign(clientRow(), { ...COMPLETE, address_city: "Cidade Inventada" });
  assert.match((await issue())?.problem ?? "", /Cidade Inventada/);
  assert.equal(focus.sends(), 0);
  // Pessoa física não tem razão social.
  assert.deepEqual(findInvoiceProblems({ ...clientRow(), cnpj: "529.982.247-25", legal_name: null }), []);
});

test("NFe anexada à mão, repasse Meta e cliente desligado ficam de fora", async () => {
  add(1, { billing: { nfe_path: "cliente-1/nota-do-portal.pdf" } });
  add(2, { billing: { kind: "meta", meta_dispatches: 1000, meta_cost: 50 }, client: { bill_fixed: false, bill_meta: true } });
  add(3, { client: { bank_charge_enabled: false } });
  await run();
  await run();
  assert.ok(db.table("bank_charges").some((c) => c.kind === "meta" && c.status === "open"), "o boleto do repasse saiu");
  assert.deepEqual(focus.authorized(), []);
  assert.equal(billingRow(1).nfe_path, "cliente-1/nota-do-portal.pdf");
});

test("nota de teste nunca é anexada nem sai pela rotina", async () => {
  add(1);
  const test = focus.provider("homologacao");
  await run(test);
  await run(test);
  assert.equal(focus.sends(), 0);
  const issued = await issue(test);
  const done = await refreshInvoice(test, issued!);
  assert.equal(done.status, "authorized");
  assert.equal(done.live, false);
  assert.equal(billingRow().nfe_path, null);
  assert.equal(mail.state.sent.length, 0);
  await assert.rejects(refreshInvoice(focus.provider(), done), /outro ambiente/);
});

test("boleto de teste não gera nota de verdade", async () => {
  add(1);
  await run(focus.provider(), false);
  await run(focus.provider(), false);
  assert.equal(focus.sends(), 0);
});

test("cancelada: sai dos anexos, a rotina não refaz e a nova usa outra referência", async () => {
  const { reference } = add(1);
  const note = await refreshInvoice(focus.provider(), (await issue())!);
  assert.ok(billingRow().nfe_path);
  focus.state.fail = "lost";
  await assert.rejects(cancelInvoice({ ...focus.provider(), get: async () => null }, note, "valor errado na nota"));
  focus.state.fail = "";
  const canceled = await cancelInvoice(focus.provider(), note, "valor errado na nota");
  assert.equal(canceled.status, "canceled");
  assert.equal(billingRow().nfe_path, null);
  await run();
  await run();
  assert.equal(await issue(), null);
  assert.equal(focus.sends(), 1);
  assert.equal((await issue(focus.provider(), true))?.reference, `${reference}-2`);
});

test("valor mudou depois da nota: segura o e-mail e avisa", async () => {
  add(1);
  await refreshInvoice(focus.provider(), (await issue())!);
  Object.assign(billingRow(), { monthly_value: 1800 });
  await run();
  const report = await run();
  assert.equal(mail.state.sent.length, 0);
  assert.ok(report.texts.some((t) => t.includes("a nota saiu com") && t.includes("cancele a nota")));
  assert.equal(focus.sends(), 1);
});

test("cobrança excluída e refeita reaproveita a nota que já existe", async () => {
  add(1);
  await issue();
  rows()[0].billing_id = null;
  const again = await currentInvoice(clientRow(), billingRow(), true);
  assert.equal(again?.billing_id, "cobranca-1");
  assert.equal(await issue(), null);
  assert.equal(focus.sends(), 1);
});

test("espera o governo responder; sem resposta, fica para a próxima", async () => {
  add(1);
  focus.state.waits = 2;
  await run();
  const charges = db.table("bank_charges").map((c) => ({ ...c, status: "open" })) as never;
  const newReport = () => ({ issued: [], confirmed: [], paid: [], invoiced: 0, sent: 0, problems: [], remaining: 0 });
  const input = { provider: focus.provider(), charges, clients: new Map([["cliente-1", clientRow()]]), pollMs: 5 };
  const report = newReport();
  await issueDueInvoices({ ...input, deadline: Date.now() + 60_000, report });
  assert.equal(report.invoiced, 1);
  assert.equal(rows()[0].status, "authorized");
});

test("PDF que não abre não é anexado, e entra na execução seguinte", async () => {
  add(1);
  focus.state.pdf = "<html>erro</html>";
  const note = await refreshInvoice(focus.provider(), (await issue())!);
  assert.match(note.problem ?? "", /não foi anexada/);
  assert.equal(billingRow().nfe_path, null);
  focus.state.pdf = "%PDF-1.5 nota";
  assert.equal((await refreshInvoice(focus.provider(), note)).problem, null);
  assert.ok(billingRow().nfe_path);
  const provider = focus.provider();
  for (const bad of ["http://x.amazonaws.com/a", "https://amazonaws.com.golpe.com/a"]) await assert.rejects(provider.getPdf(bad), /inesperado/);
  const i = focus.state.calls.findIndex((c) => c.includes("amazonaws"));
  assert.equal(focus.state.headers[i].get("Authorization"), null);
});

test("ambiente de testes é o padrão, e cada um tem o seu token", () => {
  assert.equal(loadFocusConfig({ FOCUS_NFE_TOKEN_HOMOLOGACAO: "t" }).env, "homologacao");
  assert.throws(() => loadFocusConfig({ FOCUS_NFE_ENV: "production", FOCUS_NFE_TOKEN_HOMOLOGACAO: "t" }), /FOCUS_NFE_TOKEN_PRODUCAO/);
  assert.throws(() => loadFocusConfig({ FOCUS_NFE_ENV: "prod" }), /inválida/);
});

test("acha a cidade sem depender de acento nem apóstrofo", async () => {
  assert.equal(await findCityCode("SANTA BARBARA D OESTE", "sp"), "3545803");
  assert.equal(await findCityCode("Patos  de Minas", "MG"), "3148004");
  assert.equal(await findCityCode("Nenhuma", "MG"), null);
});
