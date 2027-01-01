import "server-only";
import { chargeReference } from "../charges/store";
import type { FinancialBillingRow, FinancialClientRow } from "../financial";
import { getSupabaseServerClient } from "../supabase";
import type { InvoiceStatus } from "./types";

export interface InvoiceRow {
  id: string;
  client_id: string | null;
  billing_id: string | null;
  reference: string;
  live: boolean;
  /** "sending": o envio começou e ainda não se sabe se chegou ao emissor. */
  status: InvoiceStatus | "sending";
  amount_cents: number;
  number: string | null;
  access_key: string | null;
  public_url: string | null;
  pdf_url: string | null;
  problem: string | null;
  attempts: number;
  locked_until: string | null;
  issued_at: string | null;
  canceled_at: string | null;
  created_at: string;
  updated_at: string;
}

// Acima do tempo máximo de uma execução (5 minutos).
const LOCK_MS = 10 * 60_000;

const table = () => getSupabaseServerClient().from("service_invoices");
function fail(what: string, error: { message: string }): never {
  throw new Error(`Falha ao ${what}: ${error.message}`);
}

export const isLocked = (invoice: InvoiceRow, now = Date.now()) =>
  invoice.locked_until !== null && Date.parse(invoice.locked_until) > now;

async function list(filters: Record<string, string | boolean>, statuses?: InvoiceRow["status"][]): Promise<InvoiceRow[]> {
  let query = table().select("*");
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
  if (statuses) query = query.in("status", statuses);
  const { data, error } = await query.order("created_at", { ascending: true });
  if (error) fail("listar as notas fiscais", error);
  return (data ?? []) as InvoiceRow[];
}

export const listClientInvoices = (clientId: string, live: boolean) => list({ client_id: clientId, live });
export const listUnfinishedInvoices = (live: boolean) => list({ live }, ["sending", "processing"]);

export async function getInvoice(id: string): Promise<InvoiceRow | null> {
  const { data, error } = await table().select("*").eq("id", id).maybeSingle();
  if (error) fail("buscar a nota fiscal", error);
  return data as InvoiceRow | null;
}

/** As de verdade que precisam de alguém. */
export async function listInvoicesWithProblem(): Promise<InvoiceRow[]> {
  const { data, error } = await table().select("*").eq("live", true).not("problem", "is", null);
  if (error) fail("listar notas fiscais com pendência", error);
  return (data ?? []) as InvoiceRow[];
}

/** As de verdade criadas a partir de `since` e, de qualquer época, as que precisam de alguém. */
export async function listInvoicesSince(since: string): Promise<InvoiceRow[]> {
  const [flagged, { data, error }] = await Promise.all([
    listInvoicesWithProblem(),
    table().select("*").eq("live", true).gte("created_at", since),
  ]);
  if (error) fail("listar as notas fiscais", error);
  const all = [...flagged, ...((data ?? []) as InvoiceRow[])];
  return [...new Map(all.map((invoice) => [invoice.id, invoice])).values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** As de verdade que mudaram desde `since`. */
export async function listInvoicesUpdatedSince(since: string): Promise<InvoiceRow[]> {
  const { data, error } = await table().select("*").eq("live", true).gte("updated_at", since);
  if (error) fail("listar as notas fiscais recentes", error);
  return (data ?? []) as InvoiceRow[];
}

export async function saveInvoice(id: string, patch: Partial<InvoiceRow>): Promise<InvoiceRow> {
  const { data, error } = await table()
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) fail("gravar a nota fiscal", error);
  return data as InvoiceRow;
}

const baseReference = (client: FinancialClientRow, billing: FinancialBillingRow) =>
  chargeReference(client.client_number, "monthly", billing.due_date.slice(0, 7));

/**
 * A nota que vale para a cobrança: a última dela ou, se a cobrança foi
 * excluída e gerada de novo, a que ficou sem dono naquele mês.
 */
export function invoiceFor(
  invoices: InvoiceRow[],
  client: FinancialClientRow,
  billing: FinancialBillingRow
): InvoiceRow | null {
  const base = baseReference(client, billing);
  const own = invoices.filter((i) => i.billing_id === billing.id);
  const orphans = invoices.filter(
    (i) => !i.billing_id && i.status !== "canceled" && (i.reference === base || i.reference.startsWith(`${base}-`))
  );
  return own.at(-1) ?? orphans.at(-1) ?? null;
}

/** Como `invoiceFor`, e religa à cobrança a nota que tinha ficado sem dono. */
export async function currentInvoice(
  client: FinancialClientRow,
  billing: FinancialBillingRow,
  live: boolean
): Promise<InvoiceRow | null> {
  const invoice = invoiceFor(await listClientInvoices(client.id, live), client, billing);
  return invoice && !invoice.billing_id ? saveInvoice(invoice.id, { billing_id: billing.id }) : invoice;
}

export interface InvoiceClaim {
  invoice: InvoiceRow;
  /** Houve uma tentativa antes: perguntar ao emissor antes de enviar. */
  mayExist: boolean;
}

/**
 * Reserva a nota da cobrança, ou devolve null se ela já existe ou está com
 * outra execução. Quem garante é o banco: a referência é única, e a retomada
 * só vale se ninguém mexeu na linha no meio. `reissue` é o pedido de uma
 * pessoa para emitir outra no lugar de uma cancelada.
 */
export async function claimInvoice(
  client: FinancialClientRow,
  billing: FinancialBillingRow,
  { amountCents, live, reissue }: { amountCents: number; live: boolean; reissue: boolean }
): Promise<InvoiceClaim | null> {
  const invoices = await listClientInvoices(client.id, live);
  const previous = invoiceFor(invoices, client, billing);
  const lock = { status: "sending" as const, problem: null, locked_until: new Date(Date.now() + LOCK_MS).toISOString() };

  if (!previous || (previous.status === "canceled" && reissue)) {
    const base = baseReference(client, billing);
    const used = new Set(invoices.map((i) => i.reference));
    let reference = base;
    for (let n = 2; used.has(reference); n++) reference = `${base}-${n}`;
    const { data, error } = await table()
      .insert({ ...lock, client_id: client.id, billing_id: billing.id, reference, live, amount_cents: amountCents })
      .select("*")
      .single();
    if (error?.code === "23505") return null;
    if (error) fail("reservar a nota fiscal", error);
    return { invoice: data as InvoiceRow, mayExist: false };
  }

  if (previous.status !== "sending" && previous.status !== "rejected") return null;
  if (isLocked(previous)) return null;
  const { data, error } = await table()
    .update({ ...lock, billing_id: billing.id, attempts: previous.attempts + 1, updated_at: new Date().toISOString() })
    .eq("id", previous.id)
    .eq("attempts", previous.attempts)
    .select("*")
    .maybeSingle();
  if (error) fail("retomar a nota fiscal", error);
  return data ? { invoice: data as InvoiceRow, mayExist: true } : null;
}
