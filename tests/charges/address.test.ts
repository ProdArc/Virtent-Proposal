import assert from "node:assert/strict";
import { test } from "node:test";
import { formatPostalCode, parseAddress } from "../../lib/address";
import { lookupCompany } from "../../lib/cnpj-lookup";

const CNPJ = "11.222.333/0001-81";
const receita = {
  razao_social: "EMPRESA  FICTICIA LTDA ",
  descricao_tipo_de_logradouro: "AVENIDA", logradouro: "DAS  ROSAS", numero: "S/N", complemento: "SALA 2   ANDAR 3",
  bairro: "JARDIM DO LAGO", municipio: "SAO PAULO", uf: "SP", cep: "1310100", descricao_situacao_cadastral: "ATIVA",
};
const replying = (status: number, body: unknown) => async () => Response.json(body, { status });

test("monta o endereço e envia só o CNPJ", async () => {
  const urls: string[] = [];
  const result = await lookupCompany(CNPJ, async (url, init) => {
    urls.push(String(url));
    // A BrasilAPI recusa quem não se identifica.
    assert.ok(new Headers(init?.headers).get("User-Agent"));
    return Response.json(receita);
  });
  assert.deepEqual(urls, ["https://brasilapi.com.br/api/cnpj/v1/11222333000181"]);
  assert.deepEqual(result, {
    legalName: "EMPRESA FICTICIA LTDA",
    address: { street: "Avenida das Rosas", number: "S/N", complement: "Sala 2 Andar 3", district: "Jardim do Lago", city: "Sao Paulo", state: "SP", postalCode: "01310100" },
  });
});

test("CNPJ inválido nem sai do sistema", async () => {
  const never = () => assert.fail("não deveria consultar");
  for (const bad of ["", "11.222.333/0001-82"]) assert.ok("error" in (await lookupCompany(bad, never)));
});

test("avisa empresa baixada e trata falhas sem estourar", async () => {
  const baixada = await lookupCompany(CNPJ, replying(200, { ...receita, descricao_situacao_cadastral: "BAIXADA" }));
  assert.ok("address" in baixada && baixada.warning?.includes("baixada"));
  for (const [status, body] of [[404, {}], [503, {}], [200, { ...receita, cep: null }], [200, { ...receita, uf: "EX" }]] as const) {
    assert.ok("error" in (await lookupCompany(CNPJ, replying(status, body))));
  }
  assert.ok("error" in (await lookupCompany(CNPJ, async () => { throw new Error("rede"); })));
});

test("endereço do formulário: aceita incompleto, recusa errado", () => {
  const parse = (fields: Record<string, string>) => parseAddress((field) => fields[field]);
  assert.ok("data" in parse({}));
  const ok = parse({ state: "mg", postalCode: "30110-000" });
  assert.ok("data" in ok && ok.data.state === "MG" && ok.data.postalCode === "30110000");
  assert.ok("error" in parse({ postalCode: "301" }));
  assert.ok("error" in parse({ state: "XX" }));
  assert.equal(formatPostalCode("30110000"), "30110-000");
});
