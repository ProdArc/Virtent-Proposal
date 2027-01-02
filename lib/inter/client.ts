import "server-only";
import type { InterConfig } from "./config";
import { InterError } from "./errors";
import { createInterHttp, type HttpOptions, type InterRequest, type RetryOptions } from "./http";
import { createTokenSource } from "./token";
import type { TokenStore } from "./token-store";

export interface InterClient {
  /** Pede (ou reaproveita) o token. Não cria nem consulta cobrança. */
  connect(): Promise<void>;
  call<T>(request: InterRequest, retry?: Partial<RetryOptions>): Promise<T>;
}

export function createInterClient(
  config: InterConfig,
  store: TokenStore,
  options: HttpOptions & { now?: () => number; scopes?: string } = {}
): InterClient {
  const http = createInterHttp(config, options);
  const tokens = createTokenSource(config, http, store, options.now, options.scopes);
  const { sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) } = options;
  let nextSlot = 0;

  async function waitTurn() {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + config.minGapMs;
    if (slot > now) await sleep(slot - now);
  }

  return {
    async connect() {
      await tokens.get();
    },
    async call<T>(request: InterRequest, retry: Partial<RetryOptions> = {}) {
      const policy = { attempts: 4, repeatable: request.method === "GET", ...retry };
      const send = async (token: string) => {
        await waitTurn();
        return http.send<T>({ ...request, headers: { ...request.headers, Authorization: `Bearer ${token}` } }, policy);
      };

      const token = await tokens.get();
      try {
        return await send(token);
      } catch (error) {
        // 401 é recusado antes de processar, então repetir é seguro até na emissão.
        if (!(error instanceof InterError) || error.status !== 401) throw error;
        return send(await tokens.get(token));
      }
    },
  };
}
