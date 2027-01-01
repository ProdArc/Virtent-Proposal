import "server-only";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export type InterEnv = "sandbox" | "production";

export interface InterConfig {
  env: InterEnv;
  baseUrl: string;
  /** Intervalo mínimo entre chamadas, para não passar do limite por minuto do Inter. */
  minGapMs: number;
  clientId: string;
  clientSecret: string;
  cert: string | Buffer;
  key: string | Buffer;
  /** Só os testes preenchem, para confiar no servidor falso. */
  ca?: string | Buffer;
}

// Conferido em developers.inter.co (Token e API Cobrança v3) em 31/12/2026.
const BASE_URLS: Record<InterEnv, string> = {
  sandbox: "https://cdpj-sandbox.partners.uatinter.co",
  production: "https://cdpj.partners.bancointer.com.br",
};

// Limites: 10 chamadas por minuto no sandbox e 120 em produção, com folga.
const MIN_GAP_MS: Record<InterEnv, number> = { sandbox: 6500, production: 600 };

// Nomes diferentes por ambiente: trocar só INTER_ENV nunca aproveita, sem
// querer, a credencial do outro lado.
const PREFIXES: Record<InterEnv, string> = {
  sandbox: "INTER",
  production: "INTER_PROD",
};

type Env = Record<string, string | undefined>;

function readEnvName(env: Env): InterEnv {
  const value = env.INTER_ENV?.trim();
  if (!value || value === "sandbox") return "sandbox";
  if (value === "production") return "production";
  throw new Error('INTER_ENV inválida: use "sandbox" ou "production".');
}

/** Conteúdo em base64 (Vercel, que não tem o arquivo) ou caminho do arquivo (computador local). */
function readPem(env: Env, name: string): Buffer | null {
  const base64 = env[`${name}_BASE64`]?.trim();
  if (base64) return Buffer.from(base64, "base64");
  const path = env[`${name}_PATH`]?.trim();
  if (!path) return null;
  try {
    return readFileSync(resolve(/* turbopackIgnore: true */ process.cwd(), path));
  } catch {
    throw new Error(`Arquivo indicado em ${name}_PATH não foi encontrado.`);
  }
}

export function loadInterConfig(env: Env = process.env): InterConfig {
  const name = readEnvName(env);
  const prefix = PREFIXES[name];
  const clientId = env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim();
  const cert = readPem(env, `${prefix}_CERT`);
  const key = readPem(env, `${prefix}_KEY`);

  if (!clientId || !clientSecret || !cert || !key) {
    const missing = [
      !clientId && `${prefix}_CLIENT_ID`,
      !clientSecret && `${prefix}_CLIENT_SECRET`,
      !cert && `${prefix}_CERT_PATH (ou _BASE64)`,
      !key && `${prefix}_KEY_PATH (ou _BASE64)`,
    ].filter(Boolean);
    throw new Error(`Banco Inter (${name}) não configurado. Falta: ${missing.join(", ")}.`);
  }
  return { env: name, baseUrl: BASE_URLS[name], minGapMs: MIN_GAP_MS[name], clientId, clientSecret, cert, key };
}
