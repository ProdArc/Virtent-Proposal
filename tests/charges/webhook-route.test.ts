import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../../app/api/cobrancas/webhook/route";

const call = (query: string) =>
  POST(new NextRequest(`http://localhost/api/cobrancas/webhook${query}`, { method: "POST", body: "[]" }));
afterEach(() => {
  delete process.env.COBRANCA_WEBHOOK_SECRET;
});

test("sem o segredo certo, o aviso nem é lido", async () => {
  for (const query of ["", "?token=", "?token=undefined"]) assert.equal((await call(query)).status, 401, "sem segredo configurado");
  process.env.COBRANCA_WEBHOOK_SECRET = "segredo-falso";
  for (const query of ["", "?token=", "?token=errado", "?secret=segredo-falso"]) assert.equal((await call(query)).status, 401);
});
