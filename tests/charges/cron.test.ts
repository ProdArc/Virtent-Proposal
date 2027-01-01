import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "../../app/api/cron/cobrancas/route";

const call = (authorization?: string) =>
  GET(new NextRequest("http://localhost/api/cron/cobrancas", { headers: authorization ? { authorization } : {} }));

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.BOLETOS_ATIVOS;
});

test("sem a senha certa, ninguém dispara a rotina", async () => {
  process.env.BOLETOS_ATIVOS = "sim";
  assert.equal((await call("Bearer undefined")).status, 401);
  process.env.CRON_SECRET = "segredo-falso";
  for (const bad of [undefined, "", "Bearer ", "Bearer errado", "segredo-falso"]) assert.equal((await call(bad)).status, 401);
});

test("desligada, não faz nada mesmo com a senha certa", async () => {
  process.env.CRON_SECRET = "segredo-falso";
  const response = await call("Bearer segredo-falso");
  assert.deepEqual([response.status, await response.json()], [200, { status: "desligada" }]);
});
