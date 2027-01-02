import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createBalanceReader } from "../../lib/bank-balance";
import { createInterClient } from "../../lib/inter/client";
import { BALANCE_SCOPES } from "../../lib/inter/token";
import type { StoredToken } from "../../lib/inter/token-store";
import { startFakeInter } from "./fake-inter";

let inter: Awaited<ReturnType<typeof startFakeInter>>;
before(async () => {
  inter = await startFakeInter();
});
beforeEach(() => inter.reset());
after(() => inter.close());

function setup() {
  const clock = { now: Date.parse("2027-01-04T12:00:00Z") };
  const rows = new Map<string, StoredToken>();
  const client = createInterClient(
    inter.config,
    { read: async (key) => rows.get(key) ?? null, write: async (key, value) => void rows.set(key, value) },
    { now: () => clock.now, timeoutMs: 300, sleep: async () => {}, scopes: BALANCE_SCOPES }
  );
  return { clock, rows, read: createBalanceReader(() => ({ client, live: true }), () => clock.now) };
}

const reply = (body: unknown, status = 200) => void inter.state.apiReplies.push({ status, body });

test("lê o saldo com um token só de leitura, guardado separado do dos boletos", async () => {
  const { read, rows } = setup();
  reply({ disponivel: 2850.55, limite: 510.35 });
  assert.deepEqual(await read(), { balance: 2850.55, asOf: null, live: true });
  assert.equal(inter.state.tokenRequests[0].form.scope, "extrato.read");
  assert.deepEqual([...rows.keys()], ["sandbox:extrato.read"]);
  assert.equal(inter.state.apiRequests[0].method, "GET");
  assert.equal(inter.state.apiRequests[0].path, "/banking/v2/saldo");
});

test("aceita saldo zero e negativo, e diz o dia quando não é de hoje", async () => {
  const { read, clock } = setup();
  reply({ disponivel: 0 });
  assert.deepEqual(await read(), { balance: 0, asOf: null, live: true });
  clock.now += 31_000;
  reply({ disponivel: -12.3, dataReferencia: "31/12/2026" });
  assert.deepEqual(await read(), { balance: -12.3, asOf: "31/12/2026", live: true });
});

test("telas abertas juntas ou em seguida fazem uma consulta só", async () => {
  const { read, clock } = setup();
  reply({ disponivel: 10 });
  await Promise.all([read(), read(), read()]);
  clock.now += 29_000;
  await read();
  assert.equal(inter.state.apiRequests.length, 1);
  clock.now += 2_000;
  reply({ disponivel: 20 });
  assert.deepEqual(await read(), { balance: 20, asOf: null, live: true });
});

test("sem permissão, explica e não gasta pedidos de token dos boletos", async () => {
  const { read, clock } = setup();
  inter.state.tokenReplies.push({ status: 400, body: { title: "No registered scope value" } });
  const first = await read();
  assert.ok("error" in first && first.error.includes("não liberou"));
  clock.now += 60_000;
  assert.equal(await read(), first);
  assert.equal(inter.state.tokenRequests.length, 1);
  clock.now += 5 * 60_000;
  reply({ disponivel: 5 });
  assert.deepEqual(await read(), { balance: 5, asOf: null, live: true });
});

test("banco fora do ar ou resposta estranha vira aviso, nunca um número errado", async () => {
  const { read, clock } = setup();
  inter.state.apiReplies.push("hang", "hang");
  const down = await read();
  assert.ok("error" in down && down.error.includes("não respondeu"));
  clock.now += 6 * 60_000;
  reply({ disponivel: "abc" });
  assert.ok("error" in (await read()));
});

test("sem credencial, avisa em vez de quebrar a tela", async () => {
  const read = createBalanceReader(() => {
    throw new Error("Banco Inter (production) não configurado.");
  });
  assert.deepEqual(await read(), { error: "Banco Inter não configurado." });
});
