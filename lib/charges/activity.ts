import "server-only";
import { shiftDay, localToday } from "../dates";
import { listFinancialClients, type FinancialClientRow } from "../financial";
import { listInvoicesUpdatedSince, type InvoiceRow } from "../invoices/store";
import { listMessagesSince, type ChargeMessageRow } from "./messages";
import { listChargesUpdatedSince, type BankChargeRow } from "./store";

/** O que a emissão está fazendo e o que acabou de fazer, para acompanhar ao vivo. Sai do que ela mesma grava a cada passo. */

export interface ActivityEntry {
  id: string;
  at: string;
  clientId: string | null;
  clientName: string;
  text: string;
  detail: string | null;
  state: "running" | "done" | "failed";
}

export interface Activity {
  running: ActivityEntry[];
  /** Do mais novo para o mais antigo. */
  recent: ActivityEntry[];
}

export interface ActivityData {
  clients: FinancialClientRow[];
  charges: BankChargeRow[];
  /** Só as de verdade. */
  invoices: InvoiceRow[];
  messages: ChargeMessageRow[];
}

const DAYS = 3;
const MAX_RECENT = 30;

const MESSAGE: Record<ChargeMessageRow["kind"], string> = {
  boleto: "E-mail com boleto e nota",
  before_due: "Lembrete antes de vencer",
  overdue_3: "Lembrete de 3 dias de atraso",
  overdue_7: "Lembrete de 7 dias de atraso",
};

export function buildActivity(data: ActivityData, since: string, now = Date.now()): Activity {
  const names = new Map(data.clients.map((c) => [c.id, c.name]));
  const entries: ActivityEntry[] = [];
  const locked = (row: { locked_until: string | null }) => row.locked_until !== null && Date.parse(row.locked_until) > now;
  const add = (
    clientId: string | null,
    id: string,
    at: string | null,
    state: ActivityEntry["state"],
    text: string,
    detail: string | null = null
  ) => {
    if (!at || Date.parse(at) < Date.parse(since)) return;
    entries.push({ id, at, clientId, clientName: (clientId && names.get(clientId)) || "Cliente excluído", text, detail, state });
  };

  for (const charge of data.charges) {
    const put = add.bind(null, charge.client_id);
    if (charge.status === "issuing" && locked(charge)) put(`${charge.id}-issuing`, charge.updated_at, "running", "Emitindo o boleto com Pix");
    if (charge.status === "processing") put(`${charge.id}-processing`, charge.updated_at, "running", "Boleto em registro no banco");
    else put(`${charge.id}-issued`, charge.issued_at, "done", "Boleto com Pix emitido");
    if (charge.settled_at) put(`${charge.id}-paid`, charge.settled_at, "done", "Pagamento recebido");
    if (charge.status === "canceled" && !charge.problem) put(`${charge.id}-canceled`, charge.updated_at, "done", "Boleto cancelado");
    if (charge.problem) put(`${charge.id}-problem`, charge.updated_at, "failed", "Boleto com problema", charge.problem);
  }
  for (const invoice of data.invoices) {
    const put = add.bind(null, invoice.client_id);
    if (invoice.issued_at) put(`${invoice.id}-issued`, invoice.issued_at, "done", `Nota fiscal nº ${invoice.number} autorizada`);
    if (invoice.canceled_at) put(`${invoice.id}-canceled`, invoice.canceled_at, "done", `Nota fiscal nº ${invoice.number} cancelada`);
    if (invoice.problem) put(`${invoice.id}-problem`, invoice.updated_at, "failed", "Nota fiscal com problema", invoice.problem);
    else if (invoice.status === "processing") put(`${invoice.id}-processing`, invoice.updated_at, "running", "Nota fiscal aguardando o governo");
    else if (invoice.status === "sending" && locked(invoice)) put(`${invoice.id}-sending`, invoice.updated_at, "running", "Enviando a nota fiscal");
  }
  const chargeClient = new Map(data.charges.map((c) => [c.id, c.client_id]));
  for (const message of data.messages) {
    const clientId = chargeClient.get(message.charge_id);
    if (clientId === undefined) continue;
    const what = MESSAGE[message.kind];
    if (message.status === "sent") add(clientId, message.id, message.sent_at, "done", `${what} enviado`);
    else if (message.status === "failed") add(clientId, message.id, message.created_at, "failed", `${what} não saiu`, message.problem);
    else if (locked(message)) add(clientId, message.id, message.created_at, "running", `${what} sendo enviado`);
  }

  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return {
    running: entries.filter((e) => e.state === "running"),
    recent: entries.filter((e) => e.state !== "running").slice(0, MAX_RECENT),
  };
}

export async function loadActivity(): Promise<Activity> {
  const since = `${shiftDay(localToday(), -DAYS)}T00:00:00-03:00`;
  const [clients, charges, invoices, messages] = await Promise.all([
    listFinancialClients(),
    listChargesUpdatedSince(since),
    listInvoicesUpdatedSince(since),
    listMessagesSince(since),
  ]);
  return buildActivity({ clients, charges, invoices, messages }, since);
}
