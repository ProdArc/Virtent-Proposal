// Pagamento SIMULADO de uma cobrança fictícia no sandbox: emite, paga e confere
// se o banco informa o valor recebido. Recusa produção, sem exceção.
// Rode com `npm run inter:pagamento` (ou `npm run inter:pagamento -- pix`).
import { config } from "dotenv";
import { pathToFileURL } from "node:url";
import { DEFAULT_TERMS, type ChargeProvider, type PaymentMethod } from "../lib/charges/types";
import { localToday, shiftDay } from "../lib/dates";
import { createInterCharges } from "../lib/inter/charges";
import { createInterClient, type InterClient } from "../lib/inter/client";
import { loadInterConfig } from "../lib/inter/config";
import { FICTITIOUS_PAYER, until, wait } from "./inter-charge-check";

/** Só existe no sandbox: faz o Inter agir como se o cliente tivesse pago. */
export function simulatePayment(client: InterClient, id: string, via: PaymentMethod): Promise<void> {
  return client.call<void>({
    method: "POST",
    path: `/cobranca/v3/cobrancas/${encodeURIComponent(id)}/pagar`,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pagarCom: via === "pix" ? "PIX" : "BOLETO" }),
  });
}

export async function runPaymentCheck(
  client: InterClient,
  provider: ChargeProvider,
  via: PaymentMethod,
  log = console.log,
  sleep = wait
) {
  const reference = `P${Date.now().toString(36).toUpperCase()}`;
  const id = await provider.issue({
    reference,
    amountCents: 1234,
    dueDate: shiftDay(localToday(), 10),
    payer: FICTITIOUS_PAYER,
    terms: DEFAULT_TERMS,
    message: ["Cobrança de teste, não pagar"],
  });
  const issued = await until(provider, id, (c) => c.status !== "processing", sleep);
  log(`1. Emitida: ${reference}, R$ 12,34, situação "${issued.status}"`);

  await simulatePayment(client, id, via);
  const paid = await until(provider, id, (c) => c.status === "paid", sleep);
  const value = paid.receivedCents === null ? "AUSENTE" : `R$ ${(paid.receivedCents / 100).toFixed(2).replace(".", ",")}`;
  log(`2. Depois de pagar: situação "${paid.status}", recebido ${value} via ${paid.receivedVia ?? "AUSENTE"} em ${paid.statusDate ?? "AUSENTE"}`);
  return paid;
}

async function main() {
  config({ path: ".env.local", quiet: true });
  const inter = loadInterConfig();
  if (inter.env !== "sandbox") throw new Error("este teste só roda no sandbox. Tire INTER_ENV=production do .env.local.");
  const client = createInterClient(inter, { read: async () => null, write: async () => {} });
  await runPaymentCheck(client, createInterCharges(client), process.argv.includes("pix") ? "pix" : "boleto");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: unknown) => {
    console.error("Falhou:", error instanceof Error ? error.message : "erro desconhecido");
    process.exitCode = 1;
  });
}
