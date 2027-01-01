// Mostra ou cadastra no Inter o endereço que recebe os avisos de pagamento.
//   npm run inter:webhook                               mostra o que está cadastrado
//   npm run inter:webhook -- https://core.virtent.com.br   cadastra
// Em produção só com `--producao`. O segredo da URL nunca aparece na tela.
import { config } from "dotenv";
import { pathToFileURL } from "node:url";
import { createInterClient, type InterClient } from "../lib/inter/client";
import { loadInterConfig } from "../lib/inter/config";
import { InterError } from "../lib/inter/errors";

const PATH = "/cobranca/v3/cobrancas/webhook";
const withoutSecret = (url: string) => url.split("?")[0];

export async function registerWebhook(client: InterClient, site: string, secret: string): Promise<void> {
  if (!/^https:\/\/[^\s/?#]+\/?$/.test(site)) throw new Error("informe só o endereço do site, começando com https://");
  const url = new URL("/api/cobrancas/webhook", site);
  url.searchParams.set("token", secret);
  await client.call<void>(
    { method: "PUT", path: PATH, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ webhookUrl: url.href }) },
    { repeatable: true }
  );
}

export async function currentWebhook(client: InterClient): Promise<string | null> {
  try {
    const answer = await client.call<{ webhookUrl?: string } | undefined>({ method: "GET", path: PATH });
    return answer?.webhookUrl ? withoutSecret(answer.webhookUrl) : null;
  } catch (error) {
    if (error instanceof InterError && error.status === 404) return null;
    throw error;
  }
}

async function main() {
  config({ path: ".env.local", quiet: true });
  const inter = loadInterConfig();
  const args = process.argv.slice(2);
  if (inter.env === "production" && !args.includes("--producao")) {
    throw new Error("INTER_ENV está em produção. Para mexer lá mesmo assim, acrescente --producao.");
  }
  const client = createInterClient(inter, { read: async () => null, write: async () => {} });
  const site = args.find((arg) => !arg.startsWith("--"));
  if (site) {
    const secret = process.env.COBRANCA_WEBHOOK_SECRET?.trim();
    if (!secret) throw new Error("falta COBRANCA_WEBHOOK_SECRET no .env.local.");
    await registerWebhook(client, site, secret);
  }
  console.log(`Ambiente: ${inter.env}`);
  console.log(`Endereço cadastrado: ${(await currentWebhook(client)) ?? "nenhum"}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: unknown) => {
    console.error("Falhou:", error instanceof Error ? error.message : "erro desconhecido");
    process.exitCode = 1;
  });
}
