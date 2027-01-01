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
  options: HttpOptions & { now?: () => number } = {}
): InterClient {
  const http = createInterHttp(config, options);
  const tokens = createTokenSource(config, http, store, options.now);

  return {
    async connect() {
      await tokens.get();
    },
    async call<T>(request: InterRequest, retry: Partial<RetryOptions> = {}) {
      const policy = { attempts: 4, repeatable: request.method === "GET", ...retry };
      const send = (token: string) =>
        http.send<T>({ ...request, headers: { ...request.headers, Authorization: `Bearer ${token}` } }, policy);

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
