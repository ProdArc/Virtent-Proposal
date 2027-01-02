import "server-only";
import { localToday } from "./dates";
import { getSupabaseServerClient } from "./supabase";

export interface SantanderBalance {
  cents: number;
  /** null: ninguém informou ainda. */
  asOf: string | null;
}

const TABLE = "santander_balances";

/** Nunca lança. null: sem leitura, ou a migração 024 ainda não foi executada. */
export async function getSantanderBalance(): Promise<SantanderBalance | null> {
  const { data, error } = await getSupabaseServerClient()
    .from(TABLE)
    .select("amount_cents, as_of")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) {
    if (error.code !== "PGRST205" && error.code !== "42P01") console.error("[saldo santander]", error.message);
    return null;
  }
  const row = data?.[0];
  return row ? { cents: Number(row.amount_cents), asOf: row.as_of } : { cents: 0, asOf: null };
}

export async function saveSantanderBalance(cents: number, user: string | null): Promise<void> {
  const { error } = await getSupabaseServerClient()
    .from(TABLE)
    .insert({ amount_cents: cents, as_of: localToday(), created_by: user });
  if (error) throw new Error(`Falha ao salvar o saldo do Santander: ${error.message}`);
}
