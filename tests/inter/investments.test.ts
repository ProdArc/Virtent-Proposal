import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createInvestmentReader, sumInvested, type InvestmentMark } from "../../lib/bank-investments";
import { createInterClient } from "../../lib/inter/client";
import { fetchInvestmentMoves } from "../../lib/inter/statement";
import { startFakeInter } from "./fake-inter";

const TODAY = "2027-01-04";
const BANK = Promise.resolve({ balance: 10, asOf: null, live: true });

let inter: Awaited<ReturnType<typeof startFakeInter>>;
before(async () => {
  inter = await startFakeInter();
});
beforeEach(() => inter.reset());
after(() => inter.close());

const connect = () =>
  createInterClient(inter.config, { read: async () => null, write: async () => {} }, { timeoutMs: 300, sleep: async () => {} });
const entry = (dataEntrada: string, tipoOperacao: string, valor: string, extra = {}) => ({
  dataEntrada, tipoTransacao: "INVESTIMENTO", tipoOperacao, valor, titulo: "CDB", ...extra,
});
const reply = (...transacoes: unknown[]) => void inter.state.apiReplies.push({ status: 200, body: { transacoes } });
const refuse = (status: number) => void inter.state.apiReplies.push({ status, body: { title: "Dados inválidos." } });
const periods = () =>
  inter.state.apiRequests.map(({ path }) => {
    const query = new URL(path!, "https://x").searchParams;
    return [query.get("dataInicio"), query.get("dataFim")];
  });
const markOf = (extra: Partial<InvestmentMark> = {}): InvestmentMark => ({
  amountCents: 1_000_000, asOf: TODAY, dayNetCents: 0, savedAt: "a", ...extra,
});

test("soma aplicações, desconta resgates e ignora o resto do extrato", async () => {
  reply(
    entry("2026-12-01", "D", "20000.00"),
    entry("2026-12-20", "C", "5000.50"),
    entry("2026-12-21", "C", "99.00", { tipoTransacao: "PIX", titulo: "Pix recebido" }),
    entry("2026-12-22", "D", "300.00", { tipoTransacao: "OUTROS", titulo: "Aplicação automática" })
  );
  const found = await fetchInvestmentMoves(connect(), "2026-11-01", TODAY);
  assert.deepEqual(found.moves.map((m) => m.cents), [-500_050, 2_000_000]);
  assert.deepEqual(found.unsure.map((m) => m.title), ["Aplicação automática"]);
  assert.equal(sumInvested(null, found, true).cents, 1_499_950);
});

test("divide o período em partes de até 90 dias, sem buraco nem repetição", async () => {
  reply(); reply(); reply(); reply();
  const found = await fetchInvestmentMoves(connect(), "2026-01-10", TODAY);
  assert.deepEqual(periods(), [
    ["2026-10-07", "2027-01-04"],
    ["2026-07-09", "2026-10-06"],
    ["2026-04-10", "2026-07-08"],
    ["2026-01-10", "2026-04-09"],
  ]);
  assert.equal(found.since, "2026-01-10");
});

test("período antigo recusado: fica com o que veio e diz desde quando", async () => {
  reply(entry("2026-12-01", "D", "100.00"));
  refuse(400);
  const found = await fetchInvestmentMoves(connect(), "2026-01-10", TODAY);
  assert.equal(found.since, "2026-10-07");
  assert.equal(found.moves.length, 1);
});

test("falha no período atual, ou passageira em um antigo, nunca vira soma pela metade", async () => {
  refuse(400);
  await assert.rejects(fetchInvestmentMoves(connect(), "2026-12-01", TODAY));
  reply(entry("2026-12-01", "D", "100.00"));
  refuse(503); refuse(503);
  await assert.rejects(fetchInvestmentMoves(connect(), "2026-01-10", TODAY));
  reply(entry("2026-12-01", "X", "100.00"));
  await assert.rejects(fetchInvestmentMoves(connect(), "2026-12-01", TODAY));
});

test("valor acertado: conta só o que veio depois, mesmo no próprio dia", () => {
  const move = (cents: number) => ({ day: TODAY, cents, title: "CDB" });
  const found = { since: TODAY, moves: [move(50_000), move(20_000)], unsure: [] };
  // Os 200 reais já estavam no extrato quando o valor foi informado.
  assert.equal(sumInvested(markOf({ dayNetCents: 20_000 }), found, true).cents, 1_050_000);
});

test("resgate com lucro não mostra valor negativo", () => {
  const found = { since: TODAY, moves: [{ day: TODAY, cents: -500, title: "CDB" }], unsure: [] };
  const result = sumInvested(null, found, true);
  assert.equal(result.cents, 0);
  assert.equal(result.negative, true);
});

test("consulta a partir do acerto, guarda por 5 minutos e relê quando o valor muda", async () => {
  const clock = { now: 0 };
  let mark: InvestmentMark | null | undefined = markOf({ asOf: "2026-12-30" });
  const read = createInvestmentReader({ client: connect, mark: async () => mark, now: () => clock.now, today: () => TODAY });
  const client = connect();
  const same = createInvestmentReader({ client: () => client, mark: async () => mark, now: () => clock.now, today: () => TODAY });
  reply();
  const first = await same(BANK);
  assert.ok(first && "cents" in first && first.cents === 1_000_000);
  assert.deepEqual(periods(), [["2026-12-30", TODAY]]);
  await same(BANK);
  assert.equal(inter.state.apiRequests.length, 1);
  mark = markOf({ asOf: "2026-12-30", savedAt: "b" });
  reply();
  await same(BANK);
  assert.equal(inter.state.apiRequests.length, 2);
  clock.now += 6 * 60_000;
  reply();
  await same(BANK);
  assert.equal(inter.state.apiRequests.length, 3);

  mark = undefined;
  reply(); refuse(404);
  const withoutTable = await read(BANK);
  assert.ok(withoutTable && "cents" in withoutTable && withoutTable.canAdjust === false);
});

test("sem acesso ao banco não tenta o extrato, e falha vira aviso", async () => {
  const read = createInvestmentReader({ client: connect, mark: async () => null, today: () => TODAY });
  assert.equal(await read(Promise.resolve({ error: "fora" })), null);
  assert.equal(inter.state.apiRequests.length, 0);
  refuse(403);
  const result = await read(BANK);
  assert.ok(result && "error" in result && result.error.includes("não liberou"));
});
