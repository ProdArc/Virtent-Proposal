import "server-only";
import { documentKind } from "../charges/document";
import { messageOf } from "../charges/reconcile";
import { payerOf } from "../charges/store";
import type { Payer } from "../charges/types";
import { findPayerProblems } from "../charges/validation";
import {
  calcBillingTotal,
  deleteBillingNfe,
  getBillingById,
  uploadBillingNfe,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "../financial";
import { findCityCode } from "./cities";
import { claimInvoice, listClientInvoices, saveInvoice, type InvoiceRow } from "./store";
import { InvoiceRejectedError, type InvoiceProvider, type InvoiceState } from "./types";

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (cents: number) => reais.format(cents / 100);
const totalCents = (billing: FinancialBillingRow) => Math.round(calcBillingTotal(billing).total_value * 100);

/** Pessoa física usa o próprio nome; empresa precisa da razão social, porque o nome aqui é um apelido. */
function customerOf(client: FinancialClientRow): Payer {
  const isPerson = documentKind(client.cnpj ?? "") === "cpf";
  return { ...payerOf(client), name: client.legal_name || (isPerson ? client.name : "") };
}

/** O que falta no cadastro para a nota ser aceita. */
export function findInvoiceProblems(client: FinancialClientRow): string[] {
  const problems = findPayerProblems(payerOf(client));
  const customer = customerOf(client);
  if (!customer.name && documentKind(customer.document)) problems.push("falta a razão social");
  if (!customer.district?.trim()) problems.push("falta o bairro");
  return problems;
}

const fileName = (reference: string) => `nfe-${reference}.pdf`;

/** O arquivo anexado à cobrança é o desta nota, e não um que alguém anexou. */
export const isAttached = (invoice: InvoiceRow, billing: FinancialBillingRow) =>
  Boolean(billing.nfe_path?.endsWith(`-${fileName(invoice.reference)}`));

/** A nota já emitida não acompanha mudança de valor: só cancelando e emitindo outra. */
export function amountMismatch(invoice: InvoiceRow, billing: FinancialBillingRow): string | null {
  if (invoice.status !== "authorized" || totalCents(billing) === invoice.amount_cents) return null;
  return `a nota saiu com ${money(invoice.amount_cents)}, mas a cobrança está em ${money(totalCents(billing))}: cancele a nota e emita outra`;
}

/** Motivo para não mandar ao cliente a nota que está anexada. */
export async function attachedInvoiceProblem(billing: FinancialBillingRow): Promise<string | null> {
  const attached = (await listClientInvoices(billing.client_id, true)).find((i) => isAttached(i, billing));
  return attached ? amountMismatch(attached, billing) : null;
}

/** Aplica aqui o que o emissor respondeu, e solta a reserva. */
function applyState(invoice: InvoiceRow, state: InvoiceState): Promise<InvoiceRow> {
  return saveInvoice(invoice.id, {
    status: state.status,
    number: state.number ?? invoice.number,
    access_key: state.accessKey ?? invoice.access_key,
    public_url: state.publicUrl ?? invoice.public_url,
    pdf_url: state.pdfUrl ?? invoice.pdf_url,
    problem: state.problem,
    locked_until: null,
    ...(state.status === "authorized" ? { issued_at: invoice.issued_at ?? new Date().toISOString() } : {}),
    ...(state.status === "canceled" ? { canceled_at: new Date().toISOString() } : {}),
  });
}

/** Anexa o PDF à cobrança. Nota de teste nunca é anexada: de lá ela iria para o cliente. */
async function attachPdf(provider: InvoiceProvider, invoice: InvoiceRow): Promise<InvoiceRow> {
  if (!invoice.live) return invoice;
  const billing = invoice.billing_id ? await getBillingById(invoice.billing_id) : null;
  if (!billing) return invoice;

  let problem = amountMismatch(invoice, billing);
  if (!billing.nfe_path) {
    try {
      if (!invoice.pdf_url) throw new Error("o emissor não informou o endereço do PDF");
      const pdf = await provider.getPdf(invoice.pdf_url);
      const file = new File([new Uint8Array(pdf)], fileName(invoice.reference), { type: "application/pdf" });
      await uploadBillingNfe(billing.id, billing.client_id, file);
    } catch (error) {
      problem ??= `a nota foi autorizada, mas não foi anexada: ${messageOf(error)}`;
    }
  } else if (!isAttached(invoice, billing)) {
    problem ??= "já havia outra NFe anexada nesta cobrança: confira se o cliente não ficou com duas notas";
  }
  return problem === invoice.problem ? invoice : saveInvoice(invoice.id, { problem });
}

function sameEnvironment(provider: InvoiceProvider, invoice: InvoiceRow): void {
  if (provider.live !== invoice.live) throw new Error("Esta nota é de outro ambiente do emissor.");
}

/** Atualiza uma nota em andamento e, quando ela é autorizada, anexa o PDF. */
export async function refreshInvoice(provider: InvoiceProvider, invoice: InvoiceRow): Promise<InvoiceRow> {
  sameEnvironment(provider, invoice);
  let current = invoice;
  if (current.status === "sending" || current.status === "processing") {
    const state = await provider.get(current.reference);
    current = state
      ? await applyState(current, state)
      : await saveInvoice(current.id, { status: "rejected", problem: "a nota não chegou ao emissor", locked_until: null });
  }
  return current.status === "authorized" ? attachPdf(provider, current) : current;
}

interface IssueInput {
  provider: InvoiceProvider;
  client: FinancialClientRow;
  billing: FinancialBillingRow;
  /** Pedido de uma pessoa para emitir outra no lugar da cancelada. A rotina nunca faz isso. */
  reissue?: boolean;
}

/**
 * Envia a nota da cobrança. Devolve null se ela já existe ou está com outra
 * execução. Falha não vira exceção: fica escrita na nota, que só é enviada de
 * novo depois de o emissor confirmar que a anterior não valeu.
 */
export async function issueInvoice({ provider, client, billing, reissue = false }: IssueInput): Promise<InvoiceRow | null> {
  const amountCents = totalCents(billing);
  const claim = await claimInvoice(client, billing, { amountCents, live: provider.live, reissue });
  if (!claim) return null;
  const { invoice, mayExist } = claim;

  // Enquanto for true, a falha deixa a nota "sem confirmação", e não recusada.
  let maybeIssued = mayExist;
  try {
    if (mayExist) {
      const state = await provider.get(invoice.reference);
      if (state && state.status !== "rejected") return await applyState(invoice, state);
      maybeIssued = false;
    }

    const problems = findInvoiceProblems(client);
    if (amountCents <= 0) problems.push("a cobrança está sem valor");
    if (problems.length > 0) throw new InvoiceRejectedError(problems.join("; "));
    const customer = customerOf(client);
    const cityCode = await findCityCode(customer.city, customer.state);
    if (!cityCode) throw new InvoiceRejectedError(`o IBGE não tem a cidade "${customer.city}" em ${customer.state}`);

    if (invoice.amount_cents !== amountCents) await saveInvoice(invoice.id, { amount_cents: amountCents });
    maybeIssued = true;
    await provider.issue({ reference: invoice.reference, amountCents, customer, cityCode });
    return await saveInvoice(invoice.id, { status: "processing", locked_until: null });
  } catch (error) {
    const certain = error instanceof InvoiceRejectedError || !maybeIssued;
    return saveInvoice(invoice.id, { status: certain ? "rejected" : "sending", problem: messageOf(error), locked_until: null });
  }
}

/** Cancela no governo e tira o PDF da cobrança. Só a pedido de uma pessoa. */
export async function cancelInvoice(provider: InvoiceProvider, invoice: InvoiceRow, reason: string): Promise<InvoiceRow> {
  sameEnvironment(provider, invoice);
  let refused: unknown = null;
  await provider.cancel(invoice.reference, reason).catch((error: unknown) => (refused = error));
  // Vale a consulta: o pedido pode ter dado certo sem a resposta chegar.
  const state = await provider.get(invoice.reference);
  if (state?.status !== "canceled") throw refused ?? new Error("o cancelamento ainda não foi confirmado");

  const billing = invoice.billing_id ? await getBillingById(invoice.billing_id) : null;
  if (billing && isAttached(invoice, billing)) await deleteBillingNfe(billing.id, billing.nfe_path!);
  return applyState(invoice, state);
}
