// Testa só a conexão com o Inter (certificado + token). Não cria nem consulta
// cobrança e não grava nada no banco. Rode com `npm run inter:check`.
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import { X509Certificate } from "node:crypto";
import { createInterClient } from "../lib/inter/client";
import { loadInterConfig } from "../lib/inter/config";

async function main() {
  const inter = loadInterConfig();
  if (inter.env === "production" && !process.argv.includes("--producao")) {
    throw new Error("INTER_ENV está em produção. Para testar lá mesmo assim: npm run inter:check -- --producao");
  }
  const validTo = new Date(new X509Certificate(inter.cert).validTo);
  console.log(`Ambiente: ${inter.env}`);
  console.log(`Certificado válido até: ${validTo.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`);
  await createInterClient(inter, { read: async () => null, write: async () => {} }).connect();
  console.log("Conexão OK: o Inter aceitou o certificado e gerou o token.");
}

main().catch((error: unknown) => {
  console.error("Falhou:", error instanceof Error ? error.message : "erro desconhecido");
  process.exitCode = 1;
});
