import "server-only";
import https from "node:https";
import type { InterConfig } from "./config";
import { describeProblem, InterError } from "./errors";

export interface InterRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface RetryOptions {
  attempts: number;
  /**
   * false para emissão: em timeout ou 5xx o Inter pode ter criado a cobrança,
   * então repetir às cegas duplicaria. Só o 429 (recusada antes de processar)
   * é repetido.
   */
  repeatable: boolean;
}

export interface InterHttp {
  send<T>(request: InterRequest, retry: RetryOptions): Promise<T>;
}

export interface HttpOptions {
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// `node:https` em vez do fetch global porque o fetch não aceita certificado de cliente (mTLS).
export function createInterHttp(config: InterConfig, options: HttpOptions = {}): InterHttp {
  const { timeoutMs = 15_000, sleep = wait } = options;
  const agent = new https.Agent({
    cert: config.cert,
    key: config.key,
    ca: config.ca,
    keepAlive: true,
    minVersion: "TLSv1.2",
  });

  function once<T>({ method, path, headers, body }: InterRequest): Promise<T> {
    return new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(timeoutMs);
      const fail = (error: NodeJS.ErrnoException) =>
        reject(
          signal.aborted
            ? new InterError("timeout", `Inter não respondeu em ${timeoutMs / 1000}s (${method} ${path}).`)
            : new InterError("network", `Falha de conexão com o Inter (${error.code ?? "sem código"}).`)
        );

      const req = https.request(
        config.baseUrl + path,
        {
          method,
          agent,
          signal,
          headers: {
            Accept: "application/json, application/problem+json",
            ...headers,
            ...(body === undefined ? {} : { "Content-Length": Buffer.byteLength(body) }),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("error", fail);
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode ?? 0;
            if (status < 200 || status >= 300) {
              const detail = describeProblem(text);
              const message = `Inter recusou ${method} ${path.split("?")[0]} (${status})${detail ? `: ${detail}` : "."}`;
              reject(new InterError("http", message, status));
              return;
            }
            try {
              resolve((text ? JSON.parse(text) : undefined) as T);
            } catch {
              reject(new InterError("invalid_response", "Inter devolveu uma resposta que não é JSON.", status));
            }
          });
        }
      );
      req.on("error", fail);
      req.end(body);
    });
  }

  return {
    async send<T>(request: InterRequest, { attempts, repeatable }: RetryOptions) {
      for (let attempt = 1; ; attempt++) {
        try {
          return await once<T>(request);
        } catch (error) {
          const canRepeat = error instanceof InterError && (repeatable ? error.transient : error.status === 429);
          if (!canRepeat || attempt >= attempts) throw error;
          // 1s, 4s, 16s… com até 25% de variação, para não voltarem todas juntas.
          await sleep(1000 * 4 ** (attempt - 1) * (1 + Math.random() / 4));
        }
      }
    },
  };
}
