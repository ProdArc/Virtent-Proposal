import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { completeClient, lacksCompanyData } from "../../lib/company-fill";
import type { FinancialClientRow } from "../../lib/financial";
import { startFakeSupabase } from "./fake-supabase";
import { insertClient } from "./scenario";

let db: Awaited<ReturnType<typeof startFakeSupabase>>;
before(async () => {
  db = await startFakeSupabase();
  process.env.SUPABASE_URL = db.url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-falsa";
});
beforeEach(() => db.reset());
after(() => db.close());

const RECEITA = {
  razao_social: "EMPRESA FICTICIA LTDA", descricao_tipo_de_logradouro: "RUA", logradouro: "NOVA", numero: "5", complemento: "",
  bairro: "CENTRO", municipio: "CAMPINAS", uf: "SP", cep: "13010000", descricao_situacao_cadastral: "ATIVA",
};
const replying = (body: unknown, status = 200) => async () => Response.json(body, { status });
function add(client = {}) {
  insertClient(db, 1, { client: { legal_name: null, ...client } });
  return db.table("financial_clients")[0] as unknown as FinancialClientRow;
}

test("completa a razão social sem trocar o endereço que já existe", async () => {
  const row = add();
  assert.equal(lacksCompanyData(row), true);
  assert.equal(await completeClient(row, replying(RECEITA)), null);
  assert.equal(row.legal_name, "EMPRESA FICTICIA LTDA");
  assert.equal(row.address_street, "Avenida Brasil");
  assert.equal(lacksCompanyData(row), false);
});

test("sem endereço, completa os dois", async () => {
  const row = add({ address_street: null, address_city: null });
  assert.equal(await completeClient(row, replying(RECEITA)), null);
  assert.deepEqual([row.address_street, row.address_district, row.address_city, row.legal_name], ["Rua Nova", "Centro", "Campinas", "EMPRESA FICTICIA LTDA"]);
});

test("empresa baixada ou não encontrada fica para uma pessoa, sem gravar nada", async () => {
  const row = add();
  assert.match((await completeClient(row, replying({ ...RECEITA, descricao_situacao_cadastral: "BAIXADA" })))!, /baixada/);
  assert.match((await completeClient(row, replying({}, 404)))!, /não encontrado/);
  assert.match((await completeClient(row, replying({ ...RECEITA, razao_social: "" })))!, /razão social/);
  assert.equal(row.legal_name, null);
});

test("só consulta quem tem CNPJ, está ativo e tem algo faltando", () => {
  const base = { cnpj: "11.222.333/0001-81", canceled_at: null, address_street: "Rua", legal_name: null };
  const lacks = (extra = {}) => lacksCompanyData({ ...base, ...extra } as FinancialClientRow);
  assert.equal(lacks(), true);
  for (const extra of [{ legal_name: "X" }, { cnpj: null }, { cnpj: "529.982.247-25" }, { canceled_at: "2026-12-01" }]) assert.equal(lacks(extra), false);
});
