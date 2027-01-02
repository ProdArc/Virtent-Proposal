import "server-only";
import { explainBankError, interConnection, type BankBalance } from "./bank-balance";
import { localToday, shiftDay } from "./dates";
import type { InterClient } from "./inter/client";
import { InterError } from "./inter/errors";
import { fetchInvestmentMoves, type InvestmentMove, type InvestmentMoves } from "./inter/statement";
import { getSupabaseServerClient } from "./supabase";

/** Valor que uma pessoa informou, a partir do qual o extrato volta a somar. */
export interface InvestmentMark {
  amountCents: number;
  asOf: string;
  /** O que o extrato do dia já mostrava ao salvar: está dentro do valor informado. */
  dayNetCents: number;
  savedAt: string;
}

export interface Invested {
  /** Aplicado menos resgatado. Não inclui rendimento, que o banco não informa. */
  cents: number;
  /** Saiu mais do que entrou: o rendimento veio no resgate, ou a aplicação é de antes do período. */
  negative: boolean;
  mark: InvestmentMark | null;
  since: string;
  moves: InvestmentMove[];
  unsure: InvestmentMove[];
  /** false enquanto a migração 023 não foi executada. */
  canAdjust: boolean;
}

export type InvestedResult = Invested | { error: string };

// Um ano cabe em cinco consultas, e o Inter aceita dez por minuto.
const LOOKBACK_DAYS = 359;
const KEEP_MS = 5 * 60_000;
const TABLE = "bank_investment_marks";

const netOf = (moves: InvestmentMove[]) => moves.reduce((sum, move) => sum + move.cents, 0);

export function sumInvested(mark: InvestmentMark | null, found: InvestmentMoves, canAdjust: boolean): Invested {
  const cents = netOf(found.moves) + (mark ? mark.amountCents - mark.dayNetCents : 0);
  return { ...found, cents: Math.max(0, cents), negative: cents < 0, mark, canAdjust };
}

/** undefined: a tabela ainda não existe. */
async function loadMark(): Promise<InvestmentMark | null | undefined> {
  const { data, error } = await getSupabaseServerClient()
    .from(TABLE)
    .select("amount_cents, as_of, day_net_cents, created_at")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error?.code === "PGRST205" || error?.code === "42P01") return undefined;
  if (error) throw new Error(`Falha ao ler o valor investido: ${error.message}`);
  const row = data?.[0];
  return row
    ? { amountCents: Number(row.amount_cents), asOf: row.as_of, dayNetCents: Number(row.day_net_cents), savedAt: row.created_at }
    : null;
}

interface Source {
  client: () => InterClient;
  mark: () => Promise<InvestmentMark | null | undefined>;
  now?: () => number;
  today?: () => string;
}

export function createInvestmentReader({ client, mark: readMark, now = Date.now, today = localToday }: Source) {
  let last: { key: string; result: Promise<InvestmentMoves>; until: number } | null = null;

  // Valor acertado de novo exige extrato novo: o guardado pode ser de antes do que ele já inclui.
  function movesBetween(from: string, to: string, savedAt = ""): Promise<InvestmentMoves> {
    const key = `${from}:${to}:${savedAt}`;
    if (last?.key === key && last.until > now()) return last.result;
    const entry = { key, result: fetchInvestmentMoves(client(), from, to), until: now() + KEEP_MS };
    last = entry;
    return entry.result;
  }

  /** Nunca lança. Espera o saldo: sem acesso ao banco, nem tenta o extrato. */
  return async (bank: Promise<BankBalance>): Promise<InvestedResult | null> => {
    if ("error" in (await bank)) return null;
    try {
      const day = today();
      const mark = await readMark();
      const found = await movesBetween(mark?.asOf ?? shiftDay(day, -LOOKBACK_DAYS), day, mark?.savedAt);
      return sumInvested(mark ?? null, found, mark !== undefined);
    } catch (error) {
      console.error("[investimentos]", error instanceof Error ? error.message : "erro desconhecido");
      return { error: error instanceof InterError ? explainBankError(error) : "Tente de novo em alguns minutos." };
    }
  };
}

const connected = () => interConnection().client;

export const getInvested = createInvestmentReader({ client: connected, mark: loadMark });

/** Guarda quanto há investido agora, segundo o aplicativo do banco. */
export async function saveInvestedMark(amountCents: number, user: string | null): Promise<void> {
  const asOf = localToday();
  const found = await fetchInvestmentMoves(connected(), asOf, asOf);
  const { error } = await getSupabaseServerClient()
    .from(TABLE)
    .insert({ amount_cents: amountCents, as_of: asOf, day_net_cents: netOf(found.moves), created_by: user });
  if (error) throw new Error(`Falha ao salvar o valor investido: ${error.message}`);
}
