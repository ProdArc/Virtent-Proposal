// Ciclo completo de uma cobrança FICTÍCIA no sandbox: emite, consulta, baixa o
// PDF e cancela. Recusa produção, sem exceção. Rode com `npm run inter:emissao`.
import { config } from "dotenv";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_TERMS, type Charge, type ChargeProvider, type Payer } from "../lib/charges/types";
import { localToday, shiftDay } from "../lib/dates";
import { createInterCharges } from "../lib/inter/charges";
import { createInterClient } from "../lib/inter/client";
import { loadInterConfig } from "../lib/inter/config";

export const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export const FICTITIOUS_PAYER: Payer = {
  name: "Cliente Fictício de Teste",
  document: "11.222.333/0001-81",
  street: "Avenida Brasil",
  number: "1200",
  district: "Centro",
  city: "Belo Horizonte",
  state: "MG",
  postalCode: "30110-000",
};

// O sandbox aceita 10 chamadas por minuto, daí a pausa longa entre consultas.
export async function until(provider: ChargeProvider, id: string, done: (c: Charge) => boolean, sleep: typeof wait) {
  for (let attempt = 1; ; attempt++) {
    const charge = await provider.get(id);
    if (done(charge) || attempt === 5) return charge;
    await sleep(10_000);
  }
}

export async function runChargeCheck(provider: ChargeProvider, pdfPath: string, log = console.log, sleep = wait) {
  const reference = `T${Date.now().toString(36).toUpperCase()}`;
  const dueDate = shiftDay(localToday(), 10);
  const id = await provider.issue({
    reference,
    amountCents: 1234,
    dueDate,
    payer: FICTITIOUS_PAYER,
    terms: DEFAULT_TERMS,
    message: ["Cobrança de teste, não pagar"],
  });
  log(`1. Emitida: ${reference}, R$ 12,34, vence em ${dueDate}`);

  const issued = await until(provider, id, (c) => c.status !== "processing", sleep);
  log(`2. Consultada: situação "${issued.status}", boleto ${issued.boletoLine ? "ok" : "AUSENTE"}, Pix ${issued.pixCode ? "ok" : "AUSENTE"}`);

  await writeFile(pdfPath, await provider.getPdf(id));
  log(`3. PDF salvo em: ${pdfPath}`);

  const found = await provider.findByReference(reference, dueDate);
  log(`4. Busca pelo número: ${found.length} encontrada(s)`);

  await provider.cancel(id, "Teste de integração");
  const canceled = await until(provider, id, (c) => c.status === "canceled", sleep);
  log(`5. Depois de cancelar: situação "${canceled.status}"`);
  return { issued, found, canceled };
}

async function main() {
  config({ path: ".env.local", quiet: true });
  const inter = loadInterConfig();
  if (inter.env !== "sandbox") throw new Error("este teste só roda no sandbox. Tire INTER_ENV=production do .env.local.");
  const client = createInterClient(inter, { read: async () => null, write: async () => {} });
  await runChargeCheck(createInterCharges(client), join(tmpdir(), "boleto-teste-inter.pdf"));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: unknown) => {
    console.error("Falhou:", error instanceof Error ? error.message : "erro desconhecido");
    process.exitCode = 1;
  });
}
