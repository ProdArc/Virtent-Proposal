import "server-only";
import { fetchInterBalance, type AccountBalance } from "./inter/balance";
import { createInterClient, type InterClient } from "./inter/client";
import { loadInterConfig } from "./inter/config";
import { InterError } from "./inter/errors";
import { BALANCE_SCOPES } from "./inter/token";
import { createSupabaseTokenStore } from "./inter/token-store";
import { getSupabaseServerClient } from "./supabase";

export type BankBalance = (AccountBalance & { live: boolean }) | { error: string };

// O Inter aceita 10 consultas de saldo por minuto, e só 5 pedidos de token, que
// os boletos também usam: uma recusa não pode virar um pedido novo a cada tela aberta.
const FRESH_MS = 30_000;
const FAILED_MS = 5 * 60_000;

export function explainBankError(error: unknown): string {
  if (error instanceof InterError) {
    if (error.status === 400 || error.status === 401 || error.status === 403) {
      return "O Inter não liberou a leitura. Confira a permissão de saldo e extrato na integração.";
    }
    return "O Inter não respondeu agora. Tente de novo em alguns minutos.";
  }
  return "Banco Inter não configurado.";
}

export function createBalanceReader(connect: () => { client: InterClient; live: boolean }, now: () => number = Date.now) {
  let last: { result: Promise<BankBalance>; until: number } | null = null;

  async function read(): Promise<BankBalance> {
    try {
      const { client, live } = connect();
      return { ...(await fetchInterBalance(client)), live };
    } catch (error) {
      console.error("[saldo]", error instanceof Error ? error.message : "erro desconhecido");
      return { error: explainBankError(error) };
    }
  }

  /** Nunca lança: sem saldo, a tela mostra o motivo. */
  return (): Promise<BankBalance> => {
    if (last && last.until > now()) return last.result;
    const entry = { result: read(), until: Infinity };
    last = entry;
    void entry.result.then((value) => {
      entry.until = now() + ("error" in value ? FAILED_MS : FRESH_MS);
    });
    return entry.result;
  };
}

let connection: { client: InterClient; live: boolean } | null = null;

/** Acesso só de leitura (saldo e extrato), separado do que emite os boletos. */
export function interConnection() {
  if (!connection) {
    const config = loadInterConfig();
    const store = createSupabaseTokenStore(getSupabaseServerClient, config.clientSecret);
    connection = {
      client: createInterClient(config, store, { scopes: BALANCE_SCOPES, timeoutMs: 8_000 }),
      live: config.env === "production",
    };
  }
  return connection;
}

export const getBankBalance = createBalanceReader(interConnection);
