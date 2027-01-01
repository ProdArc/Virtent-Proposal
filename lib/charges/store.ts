import "server-only";
import { billingKindOf, type BillingKind } from "../billing-methods";
import type { FinancialBillingRow, FinancialClientRow } from "../financial";
import { getSupabaseServerClient } from "../supabase";
import type { ChargeNotice, ChargeStatus, Payer, PaymentMethod } from "./types";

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
  received_cents: number | null;
  received_via: PaymentMethod | null;
  /** Dia em que o cliente pagou. */
  received_on: string | null;
  /** Baixa concluída: nada mais mexe na cobrança sozinho. */
  settled_at: string | null;
  updated_at: string;
}

// Bem acima do tempo máximo de uma execução (5 minutos).
const LOCK_MS = 15 * 60_000;

// Canceladas e vencidas ficam de fora: emitir de novo é decisão de uma pessoa.
const RETRYABLE: ReadonlySet<BankChargeStatus> = new Set(["issuing", "uncertain", "blocked", "error", "failed"]);

/** A cobrança foi excluída e gerada de novo: o boleto cancelado era da antiga. */
const belongedToAnother = (charge: BankChargeRow, billingId: string) =>
  (charge.status === "canceled" || charge.status === "expired") && charge.billing_id !== billingId;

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
  if (!previous || !(RETRYABLE.has(previous.status) || belongedToAnother(previous, billing.id))) return null;
  if (previous.locked_until && Date.parse(previous.locked_until) > now) return null;

  const { data: taken, error: takeError } = await db()
    .from("bank_charges")
    .update({
      ...lock,
      billing_id: billing.id,
      attempts: previous.attempts + 1,
      provider_id: null,
      boleto_line: null,
      pix_code: null,
    })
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
    | "status"
    | "amount_cents"
    | "due_date"
    | "provider_id"
    | "boleto_line"
    | "pix_code"
    | "problem"
    | "issued_at"
    | "received_cents"
    | "received_via"
    | "received_on"
    | "settled_at"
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

/** Grava o resultado e solta a reserva. Não alcança uma cobrança já baixada. */
export async function settleCharge(id: string, patch: ChargePatch): Promise<void> {
  const { error } = await db()
    .from("bank_charges")
    .update({ ...patch, locked_until: null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .is("settled_at", null);
  if (error) fail("gravar a cobrança", error);
}

/**
 * Reserva a baixa para uma única execução: o aviso do banco e a conferência
 * podem chegar juntos. Devolve false se outra já está cuidando ou já cuidou.
 */
export async function claimSettlement(charge: BankChargeRow, now = Date.now()): Promise<boolean> {
  if (charge.settled_at || (charge.locked_until && Date.parse(charge.locked_until) > now)) return false;
  const { data, error } = await db()
    .from("bank_charges")
    .update({
      locked_until: new Date(now + LOCK_MS).toISOString(),
      attempts: charge.attempts + 1,
      updated_at: new Date(now).toISOString(),
    })
    .eq("id", charge.id)
    .eq("attempts", charge.attempts)
    .is("settled_at", null)
    .select("id")
    .maybeSingle();
  if (error) fail("reservar a baixa", error);
  return Boolean(data);
}

/** O que ainda pode mudar no banco, inclusive um pagamento cuja baixa não terminou. */
const UNFINISHED: BankChargeStatus[] = ["issuing", "uncertain", "processing", "open", "overdue", "paid"];

/** Sem filtro, todas. Com `billingId` ou `clientId`, só as daquela cobrança ou daquele cliente. */
export async function listUnfinishedCharges(
  filter: { billingId?: string; clientId?: string } = {}
): Promise<BankChargeRow[]> {
  let query = db().from("bank_charges").select("*").in("status", UNFINISHED).is("settled_at", null);
  if (filter.billingId) query = query.eq("billing_id", filter.billingId);
  if (filter.clientId) query = query.eq("client_id", filter.clientId);
  const { data, error } = await query.order("due_date", { ascending: true });
  if (error) fail("listar boletos em andamento", error);
  return (data ?? []) as BankChargeRow[];
}

/** Das cobranças informadas, as que já tiveram boleto emitido por aqui. */
export async function listBillingsWithBoleto(billingIds: string[]): Promise<Set<string>> {
  if (billingIds.length === 0) return new Set();
  const { data, error } = await db()
    .from("bank_charges")
    .select("billing_id")
    .in("billing_id", billingIds)
    .not("issued_at", "is", null);
  if (error) fail("verificar boletos já emitidos", error);
  return new Set((data ?? []).map((row) => row.billing_id as string));
}

async function findCharge(column: "id" | "provider_id", value: string): Promise<BankChargeRow | null> {
  const { data, error } = await db().from("bank_charges").select("*").eq(column, value).maybeSingle();
  if (error) fail("buscar o boleto", error);
  return data as BankChargeRow | null;
}
export const getCharge = (id: string) => findCharge("id", id);
export const getChargeByProviderId = (providerId: string) => findCharge("provider_id", providerId);

export async function listChargesForClient(clientId: string): Promise<BankChargeRow[]> {
  const { data, error } = await db().from("bank_charges").select("*").eq("client_id", clientId);
  if (error) fail("listar os boletos do cliente", error);
  return (data ?? []) as BankChargeRow[];
}

/** As que precisam de alguém. */
export async function listChargesWithProblem(): Promise<BankChargeRow[]> {
  const { data, error } = await db()
    .from("bank_charges")
    .select("*")
    .not("problem", "is", null)
    .order("due_date", { ascending: true });
  if (error) fail("listar boletos com pendência", error);
  return (data ?? []) as BankChargeRow[];
}

/** As que vencem a partir de `since` e, de qualquer época, as que pedem atenção. */
export async function listChargesSince(since: string): Promise<BankChargeRow[]> {
  const [flagged, { data, error }] = await Promise.all([
    listChargesWithProblem(),
    db().from("bank_charges").select("*").gte("due_date", since),
  ]);
  if (error) fail("listar os boletos", error);
  const all = [...flagged, ...((data ?? []) as BankChargeRow[])];
  return [...new Map(all.map((charge) => [charge.id, charge])).values()];
}

/** As que mudaram desde `since`, de qualquer vencimento. */
export async function listChargesUpdatedSince(since: string): Promise<BankChargeRow[]> {
  const { data, error } = await db().from("bank_charges").select("*").gte("updated_at", since);
  if (error) fail("listar os boletos recentes", error);
  return (data ?? []) as BankChargeRow[];
}

/** As que pedem atenção e as baixadas desde `since`. */
export async function listRecentCharges(since: string): Promise<BankChargeRow[]> {
  const settled = db().from("bank_charges").select("*").gte("settled_at", since);
  const [flagged, { data, error }] = await Promise.all([listChargesWithProblem(), settled]);
  if (error) fail("listar boletos baixados", error);
  const all = [...flagged, ...((data ?? []) as BankChargeRow[])];
  return [...new Map(all.map((charge) => [charge.id, charge])).values()];
}

export async function clearChargeProblem(id: string): Promise<void> {
  const { error } = await db()
    .from("bank_charges")
    .update({ problem: null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail("marcar o boleto como conferido", error);
}

export interface ChargeEvent {
  id: string;
  provider_id: string;
  status: ChargeStatus | null;
}

/** Guarda os avisos e devolve os que ainda precisam ser processados. Reenvio de aviso já processado fica de fora. */
export async function saveNotices(notices: ChargeNotice[]): Promise<ChargeEvent[]> {
  const pending: ChargeEvent[] = [];
  for (const notice of notices) {
    const { data, error } = await db()
      .from("bank_charge_events")
      .insert({
        event_key: notice.key,
        provider_id: notice.chargeId,
        status: notice.status,
        payload: notice.details,
      })
      .select("id, provider_id, status")
      .single();
    if (!error) {
      pending.push(data as ChargeEvent);
      continue;
    }
    if (error.code !== "23505") fail("guardar o aviso do banco", error);
    const { data: repeated, error: readError } = await db()
      .from("bank_charge_events")
      .select("id, provider_id, status")
      .eq("event_key", notice.key)
      .is("processed_at", null)
      .maybeSingle();
    if (readError) fail("ler o aviso do banco", readError);
    if (repeated) pending.push(repeated as ChargeEvent);
  }
  return pending;
}

export async function finishEvent(id: string, result: string): Promise<void> {
  const { error } = await db()
    .from("bank_charge_events")
    .update({ result, processed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail("concluir o aviso do banco", error);
}
