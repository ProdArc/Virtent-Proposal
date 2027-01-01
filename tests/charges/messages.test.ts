import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { sendAlert } from "../../lib/charges/alerts";
import { messageDue, sendChargeMessage, type ChargeMessageRow } from "../../lib/charges/messages";
import { runDailyCharges } from "../../lib/charges/routine";
import type { BankChargeRow } from "../../lib/charges/store";
import { shiftDay } from "../../lib/dates";
import { ALERT_EMAIL } from "../../lib/email";
import type { FinancialBillingRow, FinancialClientRow } from "../../lib/financial";
import { createInterCharges } from "../../lib/inter/charges";
import { createInterClient } from "../../lib/inter/client";
import { payFake, startFakeInter } from "../inter/fake-inter";
import { startFakeMail } from "./fake-mail";
import { startFakeSupabase, type Row } from "./fake-supabase";
import { insertClient, TODAY } from "./scenario";

let inter: Awaited<ReturnType<typeof startFakeInter>>;
let db: Awaited<ReturnType<typeof startFakeSupabase>>;
let mail: Awaited<ReturnType<typeof startFakeMail>>;
before(async () => {
  [inter, db, mail] = await Promise.all([startFakeInter(), startFakeSupabase(), startFakeMail()]);
  process.env.SUPABASE_URL = db.url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-falsa";
});
beforeEach(() => {
  inter.reset();
  db.reset();
  mail.reset();
});
after(() => Promise.all([inter.close(), db.close(), mail.close()]));

function newProvider(options: { live?: boolean; credentialsExpireOn?: string } = {}) {
  const sleep = async () => {};
  const store = { read: async () => null, write: async () => {} };
  const client = createInterClient(inter.config, store, { timeoutMs: 300, sleep });
  return createInterCharges(client, { sleep, today: () => TODAY, live: true, ...options });
}
/** A rotina de daqui a `day` dias. */
const run = (day = 0, options = {}) => runDailyCharges({ provider: newProvider(options), today: shiftDay(TODAY, day) });

const charge = () => db.table("bank_charges")[0] as unknown as BankChargeRow;
const messages = () => db.table("bank_charge_messages") as unknown as ChargeMessageRow[];
const subjects = () => mail.state.sent.map((m) => m.subject);
const bank = () => inter.state.charges.get(charge().provider_id ?? "")!;

const CLIENT = { email: "financeiro@exemplo.com; socio@exemplo.com" };
const READY = { nfe_path: "cliente-1/nota-fiscal.pdf" };
/** Cliente completo, com boleto vencendo em 10 dias e pronto no banco depois da primeira execução. */
function ready(number = 1, client: Row = {}, billing: Row = READY) {
  return insertClient(db, number, { dueIn: 10, client: { ...CLIENT, ...client }, billing });
}
/** Como se os e-mails já gravados tivessem saído há `days` dias. */
const backdate = (days: number) =>
  messages().forEach((m) => (m.sent_at = new Date(Date.parse(m.sent_at!) - days * 86_400_000).toISOString()));

test("calendário: envio, 5 dias antes, 3 e 7 dias depois, nada no dia", () => {
  const due = "2027-02-10";
  const sent: { kind: "boleto" | "before_due" | "overdue_3" | "overdue_7"; day: string }[] = [];
  const calendar: Record<string, string> = {};
  for (let day = "2027-01-31"; day <= "2027-03-10"; day = shiftDay(day, 1)) {
    const kind = messageDue(due, sent, day);
    if (!kind) continue;
    calendar[day] = kind;
    sent.push({ kind, day });
  }
  assert.deepEqual(calendar, { "2027-01-31": "boleto", "2027-02-05": "before_due", "2027-02-13": "overdue_3", "2027-02-17": "overdue_7" });
});

test("calendário: dia perdido sai no seguinte, e boleto enviado em cima da hora não ganha lembrete no dia seguinte", () => {
  const due = "2027-02-10";
  const boleto = (day: string) => [{ kind: "boleto" as const, day }];
  assert.equal(messageDue(due, boleto("2027-01-31"), "2027-02-06"), "before_due");
  assert.equal(messageDue(due, boleto("2027-01-31"), "2027-02-09"), null, "véspera já é tarde para o lembrete de 5 dias");
  assert.equal(messageDue(due, boleto("2027-02-05"), "2027-02-06"), null);
  assert.equal(messageDue(due, boleto("2027-02-12"), "2027-02-13"), null);
  assert.equal(messageDue(due, [...boleto("2027-01-31"), { kind: "overdue_3", day: "2027-02-16" }], "2027-02-17"), null);
  assert.equal(messageDue(due, boleto("2027-01-31"), "2027-03-01"), null, "não cobra para sempre");
});

test("envia o boleto com PDF, nota, Pix e linha digitável para todos os e-mails do cliente", async () => {
  const { billing } = ready();
  await run();
  assert.equal(mail.state.sent.length, 0, "espera o banco registrar o boleto");
  const report = await run();
  assert.equal(report.sent, 1);
  const [email] = mail.state.sent;
  assert.deepEqual(email.to, ["financeiro@exemplo.com", "socio@exemplo.com"]);
  assert.match(email.subject, /^Boleto Virtent — Mensalidade de /);
  assert.deepEqual(email.attachments?.map((a) => a.filename), [`boleto-${charge().reference}.pdf`, `nfe-${charge().reference}.pdf`]);
  assert.ok(email.html.includes("pix-falso"));
  assert.ok(email.html.includes("11111.11111 11111.111111 11111.111111 1 11111111111111"));
  assert.ok(billing.email_sent_at);
});

test("rodar várias vezes, ou ao mesmo tempo, não repete o e-mail", async () => {
  ready();
  await run();
  await Promise.all([run(), run(), run()]);
  await run();
  assert.equal(mail.state.sent.length, 1);
});

test("sem NFe não envia; avisa a partir de 5 dias antes e envia quando ela chega", async () => {
  const { billing } = ready(1, {}, {});
  await run();
  assert.deepEqual((await run()).problems, []);
  const report = await run(5);
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0].text, /ainda não recebeu o boleto que vence em .*: anexe a NFe/);
  assert.equal(mail.state.sent.length, 0);
  billing.nfe_path = READY.nfe_path;
  assert.equal((await run(6)).sent, 1);
});

test("cliente sem e-mail vira aviso", async () => {
  ready(1, { email: null });
  await run();
  assert.match((await run(5)).problems[0].text, /cadastre o e-mail/);
});

test("lembrete e avisos de atraso saem uma vez cada, só com o boleto em anexo", async () => {
  ready();
  await run();
  await run();
  for (const day of [5, 5, 6, 10, 13, 13, 17, 18]) {
    // O envio grava o horário real; aqui os anteriores são afastados para simular os dias passando.
    backdate(3);
    await run(day);
  }
  assert.equal(mail.state.sent.length, 4);
  assert.match(subjects()[1], /^Lembrete: boleto Virtent vence em /);
  assert.match(subjects()[2], /^Boleto Virtent vencido em /);
  assert.match(subjects()[3], /^Boleto Virtent vencido em /);
  assert.equal(mail.state.sent[2].attachments?.length, 1);
  assert.deepEqual(messages().map((m) => m.kind), ["boleto", "before_due", "overdue_3", "overdue_7"]);
});

test("quem já pagou não recebe lembrete, mesmo que o aviso do banco tenha se perdido", async () => {
  ready();
  await run();
  await run();
  payFake(bank());
  const report = await run(13);
  assert.deepEqual([report.paid.length, report.sent, mail.state.sent.length], [1, 0, 1]);
});

test("banco fora do ar: não cobra sem conferir se já foi pago", async () => {
  ready();
  await run();
  await run();
  inter.state.apiReplies.push(...Array.from({ length: 4 }, () => ({ status: 503 })));
  assert.equal((await run(13)).sent, 0);
  assert.equal((await run(13)).sent, 1);
});

test("cliente cancelado ou com boleto automático desligado não recebe nada sozinho", async () => {
  ready();
  await run();
  await run();
  const client = db.table("financial_clients")[0];
  client.canceled_at = "2027-01-01";
  assert.equal((await run(13)).sent, 0);
  Object.assign(client, { canceled_at: null, bank_charge_enabled: false });
  assert.equal((await run(13)).sent, 0);
});

test("valor mudou depois do envio: o cliente recebe o boleto novo, avisando que substitui o outro", async () => {
  const { billing } = ready();
  await run();
  await run();
  billing.monthly_value = 1800;
  assert.equal((await run()).issued.length, 1, "já ter enviado o antigo não impede o novo");
  await run();
  assert.equal(mail.state.sent.length, 2);
  assert.match(subjects()[1], /^Novo boleto Virtent/);
  assert.match(mail.state.sent[1].html, /substitui o boleto enviado antes/);
  assert.match(mail.state.sent[1].html, /1\.800,00/);
});

test("falha de um cliente não impede os outros, vira aviso e é tentada de novo", async () => {
  ready(1);
  ready(2);
  await run();
  mail.state.replies.push(422);
  const report = await run();
  assert.equal(report.sent, 1);
  assert.match(report.problems[0].text, /o e-mail não foi enviado: .*recusado/);
  assert.deepEqual(messages().map((m) => m.status).sort(), ["failed", "sent"]);
  assert.equal((await run()).sent, 1);
  assert.equal(mail.state.sent.length, 2);
});

test("resposta do serviço de e-mail perdida: tenta de novo sem o cliente receber duas vezes", async () => {
  ready();
  await run();
  mail.state.replies.push("lost");
  assert.equal((await run()).sent, 1);
  assert.equal(mail.state.sent.length, 1);
});

test("queda depois de enviar e antes de gravar: a execução seguinte não repete", async () => {
  ready();
  await run();
  db.state.failWrites = (table, _row, method) => table === "bank_charge_messages" && method === "PATCH";
  await run();
  db.state.failWrites = null;
  assert.equal(messages()[0].status, "sending");
  messages()[0].locked_until = "2020-01-01T00:00:00Z";
  await run();
  assert.equal(messages()[0].status, "sent");
  assert.equal(mail.state.sent.length, 1);
});

test("no ambiente de testes do banco, nada chega ao cliente", async () => {
  const { billing } = ready();
  await run(0, { live: false });
  await run(0, { live: false });
  assert.deepEqual(mail.state.sent.map((m) => m.to), [[ALERT_EMAIL]]);
  assert.match(subjects()[0], /^\[TESTE\]/);
  assert.equal(billing.email_sent_at, null);
});

test("reenvio pedido na ficha sai de novo", async () => {
  const { billing } = ready();
  await run();
  await run();
  const input = {
    provider: newProvider(),
    client: db.table("financial_clients")[0] as unknown as FinancialClientRow,
    billing: billing as unknown as FinancialBillingRow,
    charge: charge(),
    kind: "boleto" as const,
    replaces: false,
  };
  assert.equal(await sendChargeMessage(input), false);
  assert.equal(await sendChargeMessage({ ...input, resend: true }), true);
  assert.equal(await sendChargeMessage({ ...input, resend: true }), true);
  assert.equal(mail.state.sent.length, 3);
});

test("nome do cliente não vira código no e-mail", async () => {
  ready(1, { name: '<img src=x onerror="alert(1)">' });
  await run();
  await run();
  assert.ok(!mail.state.sent[0].html.includes("<img src=x"));
});

test("alerta: um e-mail só, com nome e link, e a falha dele não derruba a rotina", async () => {
  ready();
  await sendAlert([]);
  assert.equal(mail.state.sent.length, 0);
  await sendAlert([
    { reference: "C0001-202701", clientId: "cliente-1", text: "falta o CEP" },
    { reference: "Rotina diária", clientId: null, text: "parou" },
  ]);
  const [email] = mail.state.sent;
  assert.deepEqual(email.to, [ALERT_EMAIL]);
  assert.ok(email.html.includes("Empresa Fictícia 1 (C0001-202701)"));
  assert.ok(email.html.includes("/financeiro/cliente-1"));
  mail.state.replies.push(422);
  await sendAlert([{ reference: "x", clientId: null, text: "y" }]);
});

test("certificado perto de vencer gera aviso, sem repetir todo dia", async () => {
  const warned: number[] = [];
  for (const days of [60, 31, 30, 29, 25, 8, 7, 1, 0, -1]) {
    const report = await run(0, { credentialsExpireOn: shiftDay(TODAY, days) });
    if (report.problems.length) warned.push(days);
  }
  assert.deepEqual(warned, [30, 25, 7, 1, 0, -1]);
});

test("clique em reenviar enquanto o e-mail está saindo não manda outro", async () => {
  const { billing } = ready();
  await run();
  await run();
  Object.assign(messages()[0], { status: "sending", locked_until: new Date(Date.now() + 60_000).toISOString() });
  const sent = await sendChargeMessage({
    provider: newProvider(),
    client: db.table("financial_clients")[0] as unknown as FinancialClientRow,
    billing: billing as unknown as FinancialBillingRow,
    charge: charge(),
    kind: "boleto",
    replaces: false,
    resend: true,
  });
  assert.equal(sent, false);
  assert.equal(mail.state.sent.length, 1);
});
