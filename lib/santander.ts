import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import https from "node:https";
import { randomBytes } from "node:crypto";

/**
 * Cliente da API PIX Cobrança do Santander (padrão Banco Central: PUT/PATCH/GET
 * em /cob/{txid}). Isolado neste arquivo de propósito, igual lib/pluggy.ts —
 * se algo mudar no formato do Santander, o ajuste fica contido aqui.
 *
 * Exige mTLS em toda chamada (inclusive a de token) — por isso usa `node:https`
 * direto em vez do `fetch` global, que não expõe cert/key client-side sem a
 * API experimental de dispatcher do undici.
 *
 * Endpoints confirmados na documentação técnica do Portal do Desenvolvedor
 * Santander (API Pix v2.0, 21/08/2026):
 *   Token homologação: POST https://trust-pix-h.santander.com.br/oauth/token
 *   Token produção:    POST https://trust-pix.santander.com.br/oauth/token
 *   API sandbox:       https://pix.santander.com.br/api/v1/sandbox
 *   API produção:      https://trust-pix.santander.com.br
 */

type SantanderEnv = "sandbox" | "production";

const BASE_URLS: Record<SantanderEnv, { token: string; api: string }> = {
  sandbox: {
    token: "https://trust-pix-h.santander.com.br/oauth/token",
    api: "https://pix.santander.com.br/api/v1/sandbox",
  },
  production: {
    token: "https://trust-pix.santander.com.br/oauth/token",
    api: "https://trust-pix.santander.com.br",
  },
};

function getEnv(): SantanderEnv {
  return process.env.SANTANDER_ENV === "production" ? "production" : "sandbox";
}

interface SantanderConfig {
  clientId: string;
  clientSecret: string;
  certPath: string;
  keyPath: string;
}

// Credenciais necessárias em QUALQUER chamada (token, consulta, criação).
function requireConfig(): SantanderConfig {
  const clientId = process.env.SANTANDER_CLIENT_ID;
  const clientSecret = process.env.SANTANDER_CLIENT_SECRET;
  const certPath = process.env.SANTANDER_CERT_PATH;
  const keyPath = process.env.SANTANDER_KEY_PATH;

  if (!clientId || !clientSecret || !certPath || !keyPath) {
    throw new Error("Credenciais do Santander não configuradas. Veja .env.local.example.");
  }
  return { clientId, clientSecret, certPath, keyPath };
}

// Só usada pra CRIAR cobrança — consultar/autenticar não depende da chave PIX.
function requirePixKey(): string {
  const pixKey = process.env.SANTANDER_PIX_KEY;
  if (!pixKey) {
    throw new Error("SANTANDER_PIX_KEY não configurada. Veja .env.local.example.");
  }
  return pixKey;
}

// Agente HTTPS com o certificado mTLS carregado uma vez (lazy) — igual
// lib/supabase.ts, pra não derrubar o build em ambiente sem as env vars.
let cachedAgent: https.Agent | null = null;

function getAgent(): https.Agent {
  if (cachedAgent) return cachedAgent;
  const { certPath, keyPath } = requireConfig();
  cachedAgent = new https.Agent({
    cert: readFileSync(join(process.cwd(), certPath)),
    key: readFileSync(join(process.cwd(), keyPath)),
  });
  return cachedAgent;
}

/** POST/PUT/PATCH/GET genérico via `node:https` com o agente mTLS — fetch global não dá pra anexar cert/key. */
function request<T>(url: string, options: https.RequestOptions, body?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { ...options, agent: getAgent() }, (res) => {
      let data = "";
      res.on("data", (chunk: Buffer) => (data += chunk.toString("utf8")));
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          reject(new Error(`Santander ${url} falhou (${status}): ${data}`));
          return;
        }
        try {
          resolve(data ? (JSON.parse(data) as T) : (undefined as T));
        } catch {
          reject(new Error(`Santander ${url}: resposta não é JSON válido: ${data}`));
        }
      });
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

// Token OAuth2 cacheado em memória do processo (expira em `expires_in`
// segundos) — mesmo padrão de lib/pluggy.ts. Renova 60s antes do prazo real
// pra nunca usar um token vencido por uma corrida de poucos segundos.
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.token;

  const { clientId, clientSecret } = requireConfig();
  const env = getEnv();
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret }).toString();

  const data = await request<TokenResponse>(
    `${BASE_URLS[env].token}?grant_type=client_credentials`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": Buffer.byteLength(body),
      },
    },
    body
  );

  cachedToken = { token: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000 };
  return cachedToken.token;
}

/** 32 caracteres alfanuméricos — dentro do range [a-zA-Z0-9]{26,35} exigido pelo `txid`. */
export function generatePixTxid(): string {
  return randomBytes(16).toString("hex");
}

export interface PixChargeInput {
  /** Identificador único da cobrança — usar generatePixTxid() ou algo determinístico (ex: o id da cobrança no seu banco). */
  txid: string;
  /** Valor no formato "0.00" (exatamente 2 casas decimais), igual ao total a cobrar. */
  valor: string;
  devedor: { nome: string } & ({ cpf: string; cnpj?: never } | { cnpj: string; cpf?: never });
  /** Tempo de vida da cobrança em segundos a partir da criação. Default: 24h. */
  expiracaoSegundos?: number;
  /** Texto livre mostrado ao pagador (ex: "Mensalidade nov/2026"). */
  solicitacaoPagador?: string;
}

export interface PixChargeResult {
  txid: string;
  status: "ATIVA" | "CONCLUIDA" | "REMOVIDA_PELO_USUARIO_RECEBEDOR" | "REMOVIDA_PELO_PSP";
  /** URL do payload — é o que vira o QR Code (ver components que renderizam o QR). */
  location: string;
  calendario: { criacao: string; expiracao: number };
  valor: { original: string };
  chave: string;
}

/** Cria uma cobrança PIX imediata — PUT /cob/{txid}. */
export async function createPixCharge(input: PixChargeInput): Promise<PixChargeResult> {
  const pixKey = requirePixKey();
  const token = await getAccessToken();
  const env = getEnv();

  const payload = {
    calendario: { expiracao: input.expiracaoSegundos ?? 86400 },
    devedor: input.devedor,
    valor: { original: input.valor },
    chave: pixKey,
    ...(input.solicitacaoPagador ? { solicitacaoPagador: input.solicitacaoPagador } : {}),
  };
  const body = JSON.stringify(payload);

  return request<PixChargeResult>(
    `${BASE_URLS[env].api}/cob/${encodeURIComponent(input.txid)}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, application/problem+json",
        Authorization: `Bearer ${token}`,
        "Content-Length": Buffer.byteLength(body),
      },
    },
    body
  );
}

/** Consulta o status de uma cobrança já criada — GET /cob/{txid}. */
export async function getPixCharge(txid: string): Promise<PixChargeResult> {
  const token = await getAccessToken();
  const env = getEnv();

  return request<PixChargeResult>(`${BASE_URLS[env].api}/cob/${encodeURIComponent(txid)}`, {
    method: "GET",
    headers: {
      Accept: "application/json, application/problem+json",
      Authorization: `Bearer ${token}`,
    },
  });
}
