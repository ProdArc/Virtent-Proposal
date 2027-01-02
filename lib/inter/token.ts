import "server-only";
import type { InterConfig } from "./config";
import { InterError } from "./errors";
import type { InterHttp } from "./http";
import type { StoredToken, TokenStore } from "./token-store";

// Cada uso pede só o que precisa, em token separado: se o banco recusar a leitura
// do saldo, os boletos continuam. Nenhum escopo de pagamento ou Pix de saída entra aqui.
export const CHARGE_SCOPES = "boleto-cobranca.read boleto-cobranca.write";
export const BALANCE_SCOPES = "extrato.read";

const RENEW_BEFORE_MS = 5 * 60_000;

interface TokenResponse {
  access_token?: unknown;
  expires_in?: unknown;
}

export interface TokenSource {
  /** `rejected` é o token que o Inter acabou de recusar (401), para não ser reaproveitado. */
  get(rejected?: string): Promise<string>;
}

export function createTokenSource(
  config: InterConfig,
  http: InterHttp,
  store: TokenStore,
  now: () => number = Date.now,
  scopes: string = CHARGE_SCOPES
): TokenSource {
  const cacheKey = `${config.env}:${scopes}`;
  let memory: StoredToken | null = null;
  let pending: Promise<string> | null = null;

  const usable = (candidate: StoredToken | null, rejected?: string): candidate is StoredToken =>
    candidate !== null && candidate.token !== rejected && candidate.expiresAt - RENEW_BEFORE_MS > now();

  async function requestToken(): Promise<StoredToken> {
    const response = await http.send<TokenResponse | undefined>(
      {
        method: "POST",
        path: "/oauth/v2/token",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "client_credentials",
          scope: scopes,
        }).toString(),
      },
      // O Inter aceita só 5 pedidos de token por minuto.
      { attempts: 3, repeatable: true }
    );
    const token = response?.access_token;
    const seconds = Number(response?.expires_in);
    if (typeof token !== "string" || !token || !(seconds > 0)) {
      throw new InterError("invalid_response", "Inter respondeu ao pedido de token em formato inesperado.");
    }
    return { token, expiresAt: now() + seconds * 1000 };
  }

  async function renew(rejected?: string): Promise<string> {
    const shared = await store.read(cacheKey);
    if (usable(shared, rejected)) {
      memory = shared;
      return shared.token;
    }
    memory = await requestToken();
    await store.write(cacheKey, memory);
    return memory.token;
  }

  return {
    async get(rejected) {
      if (usable(memory, rejected)) return memory.token;
      pending ??= renew(rejected).finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}
