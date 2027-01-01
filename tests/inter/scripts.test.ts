import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createInterCharges } from "../../lib/inter/charges";
import { createInterClient } from "../../lib/inter/client";
import { runPaymentCheck } from "../../scripts/inter-payment-check";
import { currentWebhook, registerWebhook } from "../../scripts/inter-webhook";
import { startFakeInter } from "./fake-inter";

let inter: Awaited<ReturnType<typeof startFakeInter>>;
before(async () => {
  inter = await startFakeInter();
});
beforeEach(() => inter.reset());
after(() => inter.close());

const sleep = async () => {};
const newClient = () =>
  createInterClient(inter.config, { read: async () => null, write: async () => {} }, { timeoutMs: 300, sleep });

test("pagamento simulado do sandbox volta como pago, com valor e forma", async () => {
  for (const via of ["boleto", "pix"] as const) {
    const client = newClient();
    const paid = await runPaymentCheck(client, createInterCharges(client, { sleep }), via, () => {}, sleep);
    assert.deepEqual([paid.status, paid.receivedCents, paid.receivedVia], ["paid", 1234, via]);
  }
});

test("cadastro do aviso: endereço https com o segredo, que não aparece ao consultar", async () => {
  const client = newClient();
  assert.equal(await currentWebhook(client), null);
  for (const bad of ["http://site.com", "site.com", "https://site.com/x?y=1"]) {
    await assert.rejects(registerWebhook(client, bad, "s"), /https/);
  }
  await registerWebhook(client, "https://site.com", "segredo&falso");
  assert.equal(inter.state.webhook.url, "https://site.com/api/cobrancas/webhook?token=segredo%26falso");
  assert.equal(await currentWebhook(client), "https://site.com/api/cobrancas/webhook");
});
