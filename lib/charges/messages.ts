import "server-only";
import { dayOf } from "../dates";
import { chargeEmailBlockedReason, renderChargeEmail, sendChargeEmail, type ChargeMessageKind } from "../email";
import {
  calcBillingTotal,
  downloadNfe,
  getBillingById,
  markBillingEmailSent,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "../financial";
import { invoicesEnabled } from "../invoices";
import { attachedInvoiceProblem } from "../invoices/issue";
import { getSupabaseServerClient } from "../supabase";
import { messageOf } from "./reconcile";
import type { RoutineReport } from "./routine";
import { listUnfinishedCharges, type BankChargeRow } from "./store";
import type { ChargeProvider } from "./types";

export interface ChargeMessageRow {
  id: string;
  charge_id: string;
  boleto_id: string;
  kind: ChargeMessageKind;
  status: "sending" | "sent" | "failed";
  problem: string | null;
  attempts: number;
  locked_until: string | null;
  sent_at: string | null;
  created_at: string;
}

const LOCK_MS = 15 * 60_000;
/** A partir daqui a falta de NFe ou de e-mail vira alerta. */
export const WARN_DAYS_BEFORE = 5;
/** Dois e-mails da mesma cobrança nunca saem em dias seguidos. */
const MIN_GAP_DAYS = 2;

const db = getSupabaseServerClient;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export async function listMessages(chargeIds: string[]): Promise<ChargeMessageRow[]> {
  const list: ChargeMessageRow[] = [];
  // Os códigos vão no endereço da consulta, que tem tamanho máximo.
  for (let i = 0; i < chargeIds.length; i += 100) {
    const { data, error } = await db().from("bank_charge_messages").select("*").in("charge_id", chargeIds.slice(i, i + 100));
    if (error) throw new Error(`Falha ao listar os e-mails dos boletos: ${error.message}`);
    list.push(...((data ?? []) as ChargeMessageRow[]));
  }
  return list;
}

export async function listMessagesSince(since: string): Promise<ChargeMessageRow[]> {
  const { data, error } = await db().from("bank_charge_messages").select("*").gte("created_at", since);
  if (error) throw new Error(`Falha ao listar os e-mails recentes: ${error.message}`);
  return (data ?? []) as ChargeMessageRow[];
}

/**
 * O e-mail do dia para uma cobrança, ou null. Cada lembrete tem alguns dias de
 * folga: se a rotina falhar no dia certo, ele ainda sai no seguinte.
 */
export function messageDue(
  dueDate: string,
  sent: { kind: ChargeMessageKind; day: string }[],
  today: string
): ChargeMessageKind | null {
  if (!sent.some((m) => m.kind === "boleto")) return "boleto";
  if (sent.some((m) => daysBetween(m.day, today) < MIN_GAP_DAYS)) return null;
  const late = daysBetween(dueDate, today);
  const kind: ChargeMessageKind | null =
    late >= -5 && late <= -2 ? "before_due" : late >= 3 && late <= 6 ? "overdue_3" : late >= 7 && late <= 13 ? "overdue_7" : null;
  return kind && !sent.some((m) => m.kind === kind) ? kind : null;
}

/** Reserva o envio. Devolve null se ele já saiu ou está saindo por outra execução. */
async function claimMessage(charge: BankChargeRow, kind: ChargeMessageKind, resend: boolean): Promise<ChargeMessageRow | null> {
  const now = Date.now();
  const lock = { status: "sending", problem: null, locked_until: new Date(now + LOCK_MS).toISOString() };
  const key = { charge_id: charge.id, boleto_id: charge.provider_id ?? "", kind };

  const { data: created, error } = await db().from("bank_charge_messages").insert({ ...key, ...lock }).select("*").single();
  if (!error) return created as ChargeMessageRow;
  if (error.code !== "23505") throw new Error(`Falha ao reservar o envio: ${error.message}`);

  const { data, error: readError } = await db()
    .from("bank_charge_messages")
    .select("*")
    .eq("charge_id", key.charge_id)
    .eq("boleto_id", key.boleto_id)
    .eq("kind", kind)
    .maybeSingle();
  if (readError) throw new Error(`Falha ao ler o envio: ${readError.message}`);
  const previous = data as ChargeMessageRow | null;
  if (!previous || (previous.status === "sent" && !resend)) return null;
  if (previous.locked_until && Date.parse(previous.locked_until) > now) return null;

  const { data: taken, error: takeError } = await db()
    .from("bank_charge_messages")
    .update({ ...lock, attempts: previous.attempts + 1 })
    .eq("id", previous.id)
    .eq("attempts", previous.attempts)
    .select("*")
    .maybeSingle();
  if (takeError) throw new Error(`Falha ao retomar o envio: ${takeError.message}`);
  return taken as ChargeMessageRow | null;
}

async function finishMessage(id: string, patch: Partial<ChargeMessageRow>): Promise<void> {
  const { error } = await db().from("bank_charge_messages").update({ ...patch, locked_until: null }).eq("id", id);
  if (error) throw new Error(`Falha ao gravar o envio: ${error.message}`);
}

interface SendInput {
  provider: ChargeProvider;
  client: FinancialClientRow;
  billing: FinancialBillingRow;
  charge: BankChargeRow;
  kind: ChargeMessageKind;
  /** Já foi enviado outro boleto desta cobrança. */
  replaces: boolean;
  /** Pedido de uma pessoa: manda de novo mesmo que já tenha saído. */
  resend?: boolean;
}

/** O nome guardado começa com um número interno, que não diz nada a quem recebe. */
async function nfeAttachment(path: string, reference: string) {
  const { filename, content } = await downloadNfe(path);
  return { filename: `nfe-${reference}${filename.match(/\.\w+$/)?.[0].toLowerCase() ?? ""}`, content };
}

/** Envia um e-mail da cobrança com o PDF do boleto. Devolve false se ele já tinha saído. */
export async function sendChargeMessage({
  provider,
  client,
  billing,
  charge,
  kind,
  replaces,
  resend = false,
}: SendInput): Promise<boolean> {
  const blocked = chargeEmailBlockedReason(client, billing);
  if (blocked) throw new Error(`Não é possível enviar: ${blocked}.`);
  if (!charge.provider_id || !charge.boleto_line) throw new Error("O boleto ainda está sendo registrado no banco.");

  const wrongInvoice = kind === "boleto" && invoicesEnabled() ? await attachedInvoiceProblem(billing) : null;
  if (wrongInvoice) throw new Error(wrongInvoice);

  const message = await claimMessage(charge, kind, resend);
  if (!message) return false;
  try {
    const attachments = [
      { filename: `boleto-${charge.reference}.pdf`, content: await provider.getPdf(charge.provider_id) },
      ...(kind === "boleto" ? [await nfeAttachment(billing.nfe_path!, charge.reference)] : []),
    ];
    // No automático a chave é sempre a mesma; um reenvio pedido precisa de outra, senão o Resend o ignora.
    const key = `${charge.id}/${charge.provider_id}/${kind}${resend ? `/${message.attempts}` : ""}`;
    await sendChargeEmail(renderChargeEmail(kind, client, billing, charge, replaces), attachments, key, !provider.live);
  } catch (error) {
    await finishMessage(message.id, { status: "failed", problem: messageOf(error) });
    throw error;
  }
  await finishMessage(message.id, { status: "sent", sent_at: new Date().toISOString() });
  if (kind === "boleto" && provider.live) await markBillingEmailSent(billing.id);
  return true;
}

interface DailyInput {
  provider: ChargeProvider;
  today: string;
  deadline: number;
  /** Só clientes ativos e com boleto automático: os outros não recebem nada sozinhos. */
  clients: Map<string, FinancialClientRow>;
  /** Conferidas no banco nesta execução. Sem isso, quem acabou de pagar receberia cobrança. */
  verified: Set<string>;
  report: RoutineReport;
}

/** Envia os boletos prontos e os lembretes do dia. */
export async function sendDueMessages({ provider, today, deadline, clients, verified, report }: DailyInput): Promise<void> {
  const charges = (await listUnfinishedCharges()).filter(
    (c) => (c.status === "open" || c.status === "overdue") && c.boleto_line && c.provider_id && verified.has(c.id)
  );
  const history = new Map<string, ChargeMessageRow[]>();
  for (const message of await listMessages(charges.map((c) => c.id))) {
    if (message.sent_at) history.set(message.charge_id, [...(history.get(message.charge_id) ?? []), message]);
  }

  for (const charge of charges) {
    const client = charge.client_id ? clients.get(charge.client_id) : undefined;
    if (!client || !charge.billing_id) continue;
    if (Date.now() >= deadline) {
      report.remaining++;
      continue;
    }
    const flag = (text: string) => report.problems.push({ reference: charge.reference, clientId: client.id, text });
    try {
      const past = history.get(charge.id) ?? [];
      const sent = past
        .filter((m) => m.boleto_id === charge.provider_id)
        .map((m) => ({ kind: m.kind, day: dayOf(m.sent_at!) }));
      const kind = messageDue(charge.due_date, sent, today);
      if (!kind) continue;

      const billing = await getBillingById(charge.billing_id);
      if (!billing || billing.paid) continue;
      // Boleto com valor antigo já está apontado para alguém resolver; mandar só confundiria o cliente.
      if (Math.round(calcBillingTotal(billing).total_value * 100) !== charge.amount_cents) continue;

      const blocked = chargeEmailBlockedReason(client, billing);
      if (blocked) {
        if (daysBetween(today, charge.due_date) <= WARN_DAYS_BEFORE) {
          const due = charge.due_date.split("-").reverse().join("/");
          flag(`o cliente ainda não recebeu o boleto que vence em ${due}: ${blocked}`);
        }
        continue;
      }
      const replaces = past.some((m) => m.boleto_id !== charge.provider_id);
      if (await sendChargeMessage({ provider, client, billing, charge, kind, replaces })) report.sent++;
    } catch (error) {
      flag(`o e-mail não foi enviado: ${messageOf(error)}`);
    }
  }
}
