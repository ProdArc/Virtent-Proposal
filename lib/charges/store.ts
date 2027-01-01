import "server-only";
import { billingKindOf, type BillingKind } from "../billing-methods";
import type { FinancialBillingRow, FinancialClientRow } from "../financial";
import { getSupabaseServerClient } from "../supabase";
import type { ChargeStatus, Payer } from "./types";

/** As do banco, mais as etapas antes de o boleto existir lá (ver migrations/019). */
export type BankChargeStatus = ChargeStatus | "issuing" | "uncertain" | "blocked" | "error";

export interface BankChargeRow {
  id: string;
  client_id: string | null;
  billing_id: string | null;
  kind: BillingKind;
  cycle_month: string;
  reference: string;
  amount_cents: number;
  due_date: string;
  status: BankChargeStatus;
  provider_id: string | null;
  boleto_line: string | null;
  pix_code: string | null;
  problem: string | null;
  attempts: number;
  locked_until: string | null;
  issued_at: string | null;
  updated_at: string;
}

// Bem acima do tempo máximo de uma execução (5 minutos).
const LOCK_MS = 15 * 60_000;

// Canceladas e vencidas ficam de fora: emitir de novo é decisão de uma pessoa.
const RETRYABLE: ReadonlySet<BankChargeStatus> = new Set(["issuing", "uncertain", "blocked", "error", "failed"]);

const db = getSupabaseServerClient;

function fail(what: string, error: { message: string }): never {
  throw new Error(`Falha ao ${what}: ${error.message}`);
}

export function payerOf(client: FinancialClientRow): Payer {
  return {
    name: client.name,
    document: client.cnpj ?? "",
    street: client.address_street ?? "",
    number: client.address_number ?? undefined,
    complement: client.address_complement ?? undefined,
    district: client.address_district ?? undefined,
    city: client.address_city ?? "",
    state: client.address_state ?? "",
    postalCode: client.address_postal_code ?? "",
  };
}

/** C0001-202701 na mensalidade e C0001-202701-M no repasse Meta, que é outro boleto. */
export function chargeReference(clientNumber: number, kind: BillingKind, cycleMonth: string): string {
  const base = `C${String(clientNumber).padStart(4, "0")}-${cycleMonth.replace("-", "")}`;
  return kind === "meta" ? `${base}-M` : base;
}

export async function listChargeClients(): Promise<FinancialClientRow[]> {
  const { data, error } = await db()
    .from("financial_clients")
    .select("*")
    .eq("bank_charge_enabled", true)
    .is("canceled_at", null);
  if (error) fail("listar clientes com boleto automático", error);
  return data ?? [];
}

export async function listBillingsDue(clientIds: string[], from: string, to: string): Promise<FinancialBillingRow[]> {
  if (clientIds.length === 0) return [];
  const { data, error } = await db()
    .from("financial_billings")
    .select("*")
    .in("client_id", clientIds)
    .eq("paid", false)
    .gte("due_date", from)
    .lte("due_date", to)
    .order("due_date", { ascending: true });
  if (error) fail("listar cobranças a emitir", error);
  return data ?? [];
}

export interface Claim {
  charge: BankChargeRow;
  /** Uma tentativa anterior pode ter criado o boleto: procurar no banco antes de emitir. */
  mayExist: boolean;
}

/**
 * Reserva a cobrança para esta execução, ou devolve null se ela já foi emitida
 * ou está com outra. Quem garante é o banco de dados: a linha é única por
 * cliente, mês e tipo, e a retomada só vale se ninguém mexeu nela no meio.
 */
export async function claimCharge(
  client: FinancialClientRow,
  billing: FinancialBillingRow,
  amountCents: number,
  now = Date.now()
): Promise<Claim | null> {
  const kind = billingKindOf(billing);
  const cycle_month = billing.due_date.slice(0, 7);
  const lock = {
    status: "issuing",
    problem: null,
    locked_until: new Date(now + LOCK_MS).toISOString(),
    updated_at: new Date(now).toISOString(),
  };

  const { data: created, error } = await db()
    .from("bank_charges")
    .insert({
      ...lock,
      client_id: client.id,
      billing_id: billing.id,
      kind,
      cycle_month,
      reference: chargeReference(client.client_number, kind, cycle_month),
      amount_cents: amountCents,
      due_date: billing.due_date,
    })
    .select("*")
    .single();
  if (!error) return { charge: created as BankChargeRow, mayExist: false };
  if (error.code !== "23505") fail("reservar a cobrança", error);

  const { data: existing, error: readError } = await db()
    .from("bank_charges")
    .select("*")
    .eq("client_id", client.id)
    .eq("kind", kind)
    .eq("cycle_month", cycle_month)
    .maybeSingle();
  if (readError) fail("ler a cobrança reservada", readError);
  const previous = existing as BankChargeRow | null;
  if (!previous || !RETRYABLE.has(previous.status)) return null;
  if (previous.locked_until && Date.parse(previous.locked_until) > now) return null;

  const { data: taken, error: takeError } = await db()
    .from("bank_charges")
    .update({ ...lock, billing_id: billing.id, attempts: previous.attempts + 1 })
    .eq("id", previous.id)
    .eq("attempts", previous.attempts)
    .select("*")
    .maybeSingle();
  if (takeError) fail("retomar a cobrança", takeError);
  if (!taken) return null;
  return {
    charge: taken as BankChargeRow,
    mayExist: previous.status === "issuing" || previous.status === "uncertain",
  };
}

export type ChargePatch = Partial<
  Pick<
    BankChargeRow,
    "status" | "amount_cents" | "due_date" | "provider_id" | "boleto_line" | "pix_code" | "problem" | "issued_at"
  >
>;

/** Atualiza valor e vencimento sem soltar a reserva. */
export async function setChargeTarget(id: string, amountCents: number, dueDate: string): Promise<void> {
  const { error } = await db()
    .from("bank_charges")
    .update({ amount_cents: amountCents, due_date: dueDate, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail("atualizar a cobrança reservada", error);
}

/** Grava o resultado e solta a reserva. */
export async function settleCharge(id: string, patch: ChargePatch): Promise<void> {
  const { error } = await db()
    .from("bank_charges")
    .update({ ...patch, locked_until: null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail("gravar a cobrança", error);
}

export async function listProcessingCharges(): Promise<BankChargeRow[]> {
  const { data, error } = await db()
    .from("bank_charges")
    .select("*")
    .eq("status", "processing")
    .order("due_date", { ascending: true });
  if (error) fail("listar boletos em processamento", error);
  return (data ?? []) as BankChargeRow[];
}
