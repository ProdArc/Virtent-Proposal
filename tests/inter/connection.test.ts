import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createInterClient } from "../../lib/inter/client";
import { loadInterConfig } from "../../lib/inter/config";
import { InterError, describeProblem, maskDocuments } from "../../lib/inter/errors";
import { createSupabaseTokenStore, type StoredToken, type TokenStore } from "../../lib/inter/token-store";
import { startFakeInter } from "./fake-inter";

const MINUTE = 60_000;
const LIST = { method: "GET", path: "/cobranca/v3/cobrancas" } as const;
const EMIT = { method: "POST", path: "/cobranca/v3/cobrancas", body: "{}" } as const;

let inter: Awaited<ReturnType<typeof startFakeInter>>;
before(async () => {
  inter = await startFakeInter();
});
beforeEach(() => inter.reset());
after(() => inter.close());

function memoryStore(): TokenStore {
  const rows = new Map<string, StoredToken>();
  return {
    read: async (key) => rows.get(key) ?? null,
    write: async (key, value) => void rows.set(key, value),
  };
}

function setup(store = memoryStore()) {
  const clock = { now: Date.parse("2027-01-04T12:00:00Z") };
  const waits: number[] = [];
  const client = createInterClient(inter.config, store, {
    now: () => clock.now,
    timeoutMs: 400,
    sleep: async (ms) => void waits.push(ms),
  });
  return { client, clock, waits };
}

test("pede o token no formato da documentação, só com escopos de cobrança", async () => {
  await setup().client.connect();
  const [request] = inter.state.tokenRequests;
  assert.equal(request.contentType, "application/x-www-form-urlencoded");
  assert.deepEqual(request.form, {
    client_id: "cliente-falso",
    client_secret: "segredo-falso",
    grant_type: "client_credentials",
    scope: "boleto-cobranca.read boleto-cobranca.write",
  });
});

test("reaproveita o token, inclusive em chamadas simultâneas", async () => {
  const { client } = setup();
  await Promise.all(Array.from({ length: 10 }, () => client.call(LIST)));
  await client.call(LIST);
  assert.equal(inter.state.tokenRequests.length, 1);
  assert.equal(inter.state.apiRequests.length, 11);
});

test("renova sozinho antes de vencer", async () => {
  const { client, clock } = setup();
  await client.call(LIST);
  clock.now += 54 * MINUTE;
  await client.call(LIST);
  assert.equal(inter.state.tokenRequests.length, 1);
  clock.now += 2 * MINUTE;
  await client.call(LIST);
  assert.equal(inter.state.tokenRequests.length, 2);
  assert.equal(inter.state.apiRequests.at(-1)?.token, [...inter.state.validTokens].at(-1));
});

test("token recusado pelo Inter é trocado e a chamada refeita uma vez", async () => {
  const { client } = setup();
  await client.call(LIST);
  inter.state.validTokens.clear();
  assert.deepEqual(await client.call(EMIT), { ok: true });
  assert.equal(inter.state.tokenRequests.length, 2);
  assert.equal(inter.state.apiRequests.length, 3);
});

test("401 que persiste vira erro, sem repetir para sempre", async () => {
  const { client } = setup();
  inter.state.apiReplies.push({ status: 401 }, { status: 401 });
  await assert.rejects(client.call(LIST), { status: 401 });
  assert.equal(inter.state.apiRequests.length, 2);
});

test("outra instância do site usa o token já salvo", async () => {
  const store = memoryStore();
  await setup(store).client.call(LIST);
  await setup(store).client.call(LIST);
  assert.equal(inter.state.tokenRequests.length, 1);
});

test("consulta: repete 5xx, 429 e timeout com espera crescente", async () => {
  const { client, waits } = setup();
  inter.state.apiReplies.push({ status: 503 }, { status: 429 }, "hang");
  assert.deepEqual(await client.call(LIST), { ok: true });
  assert.equal(inter.state.apiRequests.length, 4);
  assert.equal(waits.length, 3);
  assert.ok(waits[0] < waits[1] && waits[1] < waits[2]);
});

test("para depois do limite de tentativas", async () => {
  const { client } = setup();
  inter.state.apiReplies.push(...Array.from({ length: 9 }, () => ({ status: 500 })));
  await assert.rejects(client.call(LIST), { status: 500 });
  assert.equal(inter.state.apiRequests.length, 4);
});

test("erro 4xx não é repetido", async () => {
  const { client } = setup();
  inter.state.apiReplies.push({ status: 400, body: { title: "Inválida" } });
  await assert.rejects(client.call(LIST), { status: 400 });
  assert.equal(inter.state.apiRequests.length, 1);
});

test("emissão não é repetida às cegas em timeout nem em 5xx, só em 429", async () => {
  const { client } = setup();
  inter.state.apiReplies.push("hang");
  await assert.rejects(client.call(EMIT), { kind: "timeout" });
  assert.equal(inter.state.apiRequests.length, 1);
  inter.state.apiReplies.push({ status: 500 });
  await assert.rejects(client.call(EMIT), { status: 500 });
  assert.equal(inter.state.apiRequests.length, 2);
  inter.state.apiReplies.push({ status: 429 });
  await client.call(EMIT);
  assert.equal(inter.state.apiRequests.length, 4);
});

test("pedido de token para em 3 tentativas (limite de 5 por minuto)", async () => {
  inter.state.tokenReplies.push(...Array.from({ length: 9 }, () => ({ status: 503 })));
  await assert.rejects(setup().client.connect(), { status: 503 });
  assert.equal(inter.state.tokenRequests.length, 3);
});

test("resposta de token incompleta vira erro claro", async () => {
  inter.state.tokenReplies.push({ status: 200, body: { expires_in: 3600 } });
  await assert.rejects(setup().client.connect(), { kind: "invalid_response" });
});

test("certificado desconhecido não conecta", async () => {
  const config = { ...inter.config, ...inter.intruder };
  const client = createInterClient(config, memoryStore(), { sleep: async () => {} });
  await assert.rejects(client.connect(), { kind: "network" });
  assert.equal(inter.state.tokenRequests.length, 0);
});

test("erro não carrega segredo, token nem CPF/CNPJ", async () => {
  const { client } = setup();
  inter.state.apiReplies.push({
    status: 400,
    body: {
      title: "Erro",
      detail: "Pagador 11.222.333/0001-81 inválido",
      violacoes: [{ razao: "CPF 12345678909 inválido", propriedade: "pagador.cpfCnpj", valor: "11222333000181" }],
    },
  });
  const error = await client.call(EMIT).then(
    () => assert.fail("deveria ter falhado"),
    (e: unknown) => e as InterError
  );
  assert.match(error.message, /pagador\.cpfCnpj/);
  assert.doesNotMatch(JSON.stringify(error) + error.message, /11222333|11\.222|12345678909|segredo-falso|token-falso/);
});

test("mascara CPF e CNPJ sem mexer em outros números", () => {
  assert.equal(maskDocuments("529.982.247-25 e 52998224725"), "[CPF] e [CPF]");
  assert.equal(maskDocuments("11222333000181"), "[CNPJ]");
  assert.equal(maskDocuments("C0001-202701 valor 1500.00"), "C0001-202701 valor 1500.00");
  assert.equal(describeProblem("<html>"), "");
});

test("token salvo no banco fica criptografado e só abre com a mesma credencial", async () => {
  const rows = new Map<string, Record<string, string>>();
  const fake = {
    from: () => ({
      select: () => ({ eq: (_: string, key: string) => ({ maybeSingle: async () => ({ data: rows.get(key) ?? null, error: null }) }) }),
      upsert: async (row: Record<string, string>) => (rows.set(row.cache_key, row), { error: null }),
    }),
  } as unknown as SupabaseClient;
  const value = { token: "token-falso-x", expiresAt: Date.parse("2027-01-04T13:00:00Z") };
  await createSupabaseTokenStore(() => fake, "segredo-a").write("k", value);
  assert.doesNotMatch(JSON.stringify([...rows.values()]), /token-falso/);
  assert.deepEqual(await createSupabaseTokenStore(() => fake, "segredo-a").read("k"), value);
  assert.equal(await createSupabaseTokenStore(() => fake, "segredo-b").read("k"), null);
});

test("banco fora do ar não impede a conexão", async (t) => {
  t.mock.method(console, "warn", () => {});
  const error = { code: "42P01" };
  const broken = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error }) }) }),
      upsert: async () => ({ error }),
    }),
  } as unknown as SupabaseClient;
  assert.deepEqual(await setup(createSupabaseTokenStore(() => broken, "s")).client.call(LIST), { ok: true });
});

test("sandbox é o padrão e nunca usa a credencial de produção", () => {
  const pem = Buffer.from("x").toString("base64");
  const production = {
    INTER_PROD_CLIENT_ID: "p",
    INTER_PROD_CLIENT_SECRET: "p",
    INTER_PROD_CERT_BASE64: pem,
    INTER_PROD_KEY_BASE64: pem,
  };
  assert.throws(() => loadInterConfig(production), /sandbox.*INTER_CLIENT_ID/);
  assert.equal(
    loadInterConfig({ ...production, INTER_ENV: "production" }).baseUrl,
    "https://cdpj.partners.bancointer.com.br"
  );
  const sandbox = loadInterConfig({
    ...production,
    INTER_CLIENT_ID: "s",
    INTER_CLIENT_SECRET: "s",
    INTER_CERT_BASE64: pem,
    INTER_KEY_BASE64: pem,
  });
  assert.equal(sandbox.baseUrl, "https://cdpj-sandbox.partners.uatinter.co");
  assert.equal(sandbox.clientId, "s");
  assert.throws(() => loadInterConfig({ INTER_ENV: "prod" }), /INTER_ENV/);
});
