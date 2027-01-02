import "server-only";
import type { InterClient } from "./client";
import { InterError } from "./errors";

export interface AccountBalance {
  balance: number;
  /** "dd/mm/aaaa" quando o Inter devolve a posição de um dia útil anterior. */
  asOf: string | null;
}

/** Saldo disponível da conta agora. Só leitura. */
export async function fetchInterBalance(client: InterClient): Promise<AccountBalance> {
  const data = await client.call<{ disponivel?: unknown; dataReferencia?: unknown } | undefined>(
    { method: "GET", path: "/banking/v2/saldo" },
    { attempts: 2 }
  );
  const value = data?.disponivel;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new InterError("invalid_response", "Inter devolveu o saldo em formato inesperado.");
  }
  const asOf = data?.dataReferencia;
  return {
    balance: Math.round(value * 100) / 100,
    asOf: typeof asOf === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(asOf) ? asOf : null,
  };
}
