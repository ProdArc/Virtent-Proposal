import "server-only";
import { dayOf, localToday } from "../dates";
import {
  calcBillingTotal,
  getBillingById,
  recordBillingReceipt,
  setBillingPaid,
  type FinancialBillingRow,
} from "../financial";
import {
  claimSettlement,
  finishEvent,
  getCharge,
  getChargeByProviderId,
  settleCharge,
  type BankChargeRow,
  type ChargeEvent,
  type ChargePatch,
} from "./store";
import {
  DEFAULT_TERMS,
  LIVE_STATUSES,
  type Charge,
  type ChargeProvider,
  type ChargeStatus,
  type ChargeTerms,
} from "./types";

/**
 * Põe o sistema de acordo com o banco. É o único caminho para a baixa
 * automática: aviso do banco, conferência diária e ações da tela passam todos
 * por aqui, e sempre vale o que a consulta ao banco responder.
 */

export interface Context {
  provider: ChargeProvider;
  terms?: ChargeTerms;
  today?: string;
}

export interface Outcome {
  /** "ready": boleto e Pix acabaram de ficar prontos. "paid": baixa feita agora. */
  change: "ready" | "paid" | null;
  /** Precisa de alguém. */
  problem: string | null;
  /** false: o banco não respondeu, então a situação guardada aqui pode estar velha. */
  checked: boolean;
}

/** O que precisa de alguém, pronto para o alerta. */
export interface Problem {
  reference: string;
  clientId: string | null;
  text: string;
}

const STATUS_LABEL: Record<ChargeStatus, string> = {
  processing: "em processamento",
  open: "a receber",
  overdue: "em atraso",
  paid: "pago",
  marked_paid: "marcado como recebido",
  canceled: "cancelado",
  expired: "expirado",
  failed: "com falha",
};

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (cents: number) => reais.format(cents / 100);
const totalCents = (billing: FinancialBillingRow) => Math.round(calcBillingTotal(billing).total_value * 100);
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "erro desconhecido");

/** Valor recebido fora do esperado, já descontando a multa e os juros de um pagamento atrasado. */
function amountProblem(charge: BankChargeRow, received: number, paidOn: string, terms: ChargeTerms): string | null {
  if (received < charge.amount_cents) {
    return `recebeu ${money(received)}, ${money(charge.amount_cents - received)} a menos que o boleto`;
  }
  const daysLate = Math.max(0, (Date.parse(paidOn) - Date.parse(charge.due_date)) / 86_400_000);
  const surcharge = daysLate > 0 ? terms.finePercent + (terms.monthlyInterestPercent * daysLate) / 30 : 0;
  // Folga de 5 centavos para o arredondamento do banco.
  if (received > charge.amount_cents * (1 + surcharge / 100) + 5) {
    return `recebeu ${money(received)}, ${money(received - charge.amount_cents)} a mais que o boleto`;
  }
  return null;
}

async function settlePayment(charge: BankChargeRow, current: Charge, terms: ChargeTerms, today: string): Promise<Outcome> {
  if (!(await claimSettlement(charge))) return { change: null, problem: null, checked: true };

  const received: ChargePatch = {
    status: "paid",
    received_cents: current.receivedCents,
    received_via: current.receivedVia,
    received_on: current.statusDate,
  };
  const unfinished = async (problem: string): Promise<Outcome> => {
    await settleCharge(charge.id, { ...received, problem });
    return { change: null, problem, checked: true };
  };
  if (current.receivedCents === null || !current.statusDate) {
    return unfinished("o banco confirmou o pagamento sem informar o valor ou a data; a baixa não foi feita");
  }

  try {
    const cents = current.receivedCents;
    const paidOn = current.statusDate;
    const billing = charge.billing_id ? await getBillingById(charge.billing_id) : null;
    const problems: (string | null)[] = [];

    if (!billing) {
      problems.push(`recebeu ${money(cents)} de uma cobrança excluída: lance a entrada no Caixa`);
    } else {
      const paidAt = paidOn === today ? new Date().toISOString() : new Date(`${paidOn}T12:00:00-03:00`).toISOString();
      problems.push(amountProblem(charge, cents, paidOn, terms));
      if (totalCents(billing) !== charge.amount_cents) {
        problems.push(`o boleto era de ${money(charge.amount_cents)}, mas a cobrança aqui está em ${money(totalCents(billing))}`);
      }
      if (!billing.paid) {
        await setBillingPaid(billing.id, true, paidAt, cents / 100);
      } else if (!(await recordBillingReceipt(billing, paidAt, cents / 100))) {
        // Baixa dada à mão. No mesmo dia e valor, é o mesmo dinheiro; fora disso, pode ter sido pago duas vezes.
        if (!billing.paid_at || dayOf(billing.paid_at) !== paidOn) {
          problems.push("já estava registrada como paga em outra data: confira se o cliente não pagou duas vezes");
        } else if (cents !== totalCents(billing)) {
          problems.push(`a baixa manual lançou ${money(totalCents(billing))} no Caixa, mas o boleto recebeu ${money(cents)}`);
        }
      }
    }

    const problem = problems.filter(Boolean).join("; ") || null;
    await settleCharge(charge.id, { ...received, problem, settled_at: new Date().toISOString() });
    return { change: "paid", problem, checked: true };
  } catch (error) {
    // Sem settled_at, a próxima conferência termina a baixa.
    return unfinished(`pagamento confirmado, mas a baixa falhou: ${messageOf(error)}`);
  }
}

/** Cobrança sem código do banco que a emissão não vai mais procurar: acha o boleto, se ele existir. */
async function adopt(charge: BankChargeRow, provider: ChargeProvider, unwanted: boolean): Promise<string | null> {
  const found = await provider.findByReference(charge.reference, charge.due_date);
  const alive = found.filter((c) => LIVE_STATUSES.has(c.status) || c.status === "paid");
  if (alive.length > 1) throw new Error("há mais de um boleto no banco com esse número.");
  if (alive.length === 0) {
    await settleCharge(
      charge.id,
      unwanted ? { status: "canceled", problem: null } : { status: "blocked", problem: "venceu sem boleto emitido" }
    );
    return null;
  }
  await settleCharge(charge.id, { status: "processing", provider_id: alive[0].id, amount_cents: alive[0].amountCents });
  return alive[0].id;
}

/** Consulta uma cobrança no banco e aplica aqui o resultado. */
export async function reconcileCharge(
  charge: BankChargeRow,
  { provider, terms = DEFAULT_TERMS, today = localToday() }: Context
): Promise<Outcome> {
  const nothing: Outcome = { change: null, problem: null, checked: true };
  const billing = charge.billing_id ? await getBillingById(charge.billing_id) : null;
  // Cobrança excluída ou já recebida por fora: o boleto não pode continuar valendo.
  const unwanted = !billing || billing.paid;

  let id = charge.provider_id;
  if (!id) {
    const beingIssued = charge.locked_until !== null && Date.parse(charge.locked_until) > Date.now();
    if (beingIssued || (!unwanted && billing.due_date >= today)) return nothing;
    id = await adopt(charge, provider, unwanted);
    if (!id) return nothing;
  }

  let current = await provider.get(id);
  const changed =
    !unwanted && (totalCents(billing) !== charge.amount_cents || billing.due_date !== charge.due_date);
  // No dia do vencimento não dá mais tempo de a rotina emitir outro.
  const replace = changed && billing.due_date > today;
  if ((unwanted || replace) && (current.status === "open" || current.status === "overdue")) {
    await provider.cancel(id, unwanted ? "Cobrança encerrada" : "Substituída por outra");
    // O cancelamento é assíncrono: se ainda não valeu, a próxima conferência termina.
    current = await provider.get(id);
  }

  const finish = async (patch: ChargePatch, problem: string | null, change: Outcome["change"] = null) => {
    await settleCharge(charge.id, { ...patch, problem });
    return { change, problem, checked: true };
  };
  const live: ChargePatch = { status: current.status, boleto_line: current.boletoLine, pix_code: current.pixCode };

  switch (current.status) {
    case "paid":
      // Pela linha atual: adotar a cobrança acima pode ter mudado o valor.
      return settlePayment((await getCharge(charge.id)) ?? charge, current, terms, today);
    case "processing":
      return nothing;
    case "open":
    case "overdue": {
      const problem = unwanted || replace
        ? null
        : changed
          ? "o valor ou o vencimento mudou tarde demais para trocar o boleto: ele continua com os dados antigos"
          : terms.methods.includes("pix") && !current.pixCode
            ? "boleto sem QR Code: confira a chave Pix da conta"
            : null;
      return finish(live, problem, charge.status === "processing" && !unwanted && !replace ? "ready" : null);
    }
    case "canceled":
      if (replace) {
        // "error" faz a rotina emitir de novo, já com os dados novos.
        return finish({ status: "error", provider_id: null, boleto_line: null, pix_code: null }, null);
      }
      return finish(live, unwanted ? null : "o boleto foi cancelado no banco, mas a cobrança continua em aberto");
    case "expired":
      return finish(live, unwanted ? null : "o boleto expirou sem pagamento");
    case "failed":
      return finish(live, unwanted ? null : "o banco não conseguiu registrar o boleto");
    case "marked_paid":
      return finish(live, billing?.paid ? null : "foi marcado como recebido direto no banco: confira e registre o recebimento aqui");
  }
}

/** Igual a reconcileCharge, mas o erro fica guardado na cobrança em vez de subir. */
export async function tryReconcile(charge: BankChargeRow, context: Context): Promise<Outcome> {
  try {
    return await reconcileCharge(charge, context);
  } catch (error) {
    const problem = `a conferência com o banco falhou: ${messageOf(error)}`;
    await settleCharge(charge.id, { problem }).catch(() => {});
    return { change: null, problem, checked: false };
  }
}

/** Processa avisos já guardados e devolve o que precisa de alguém. O que falhar aqui a conferência diária recupera. */
export async function processEvents(events: ChargeEvent[], context: Context): Promise<Problem[]> {
  const problems: Problem[] = [];
  for (const event of events) {
    try {
      const charge = await getChargeByProviderId(event.provider_id);
      if (!charge) {
        await finishEvent(event.id, "cobrança desconhecida");
        continue;
      }
      if (charge.settled_at) {
        await finishEvent(event.id, "já estava baixada");
        continue;
      }
      const { change, problem } = await reconcileCharge(charge, context);
      const after = await getCharge(charge.id);
      if (event.status === "paid" && after?.status !== "paid") {
        const now = after && after.status in STATUS_LABEL ? STATUS_LABEL[after.status as ChargeStatus] : "sem boleto ativo";
        const divergence = `o aviso do banco dizia pago, mas a consulta mostra o boleto ${now}`;
        await settleCharge(charge.id, { problem: divergence });
        await finishEvent(event.id, `divergente: ${divergence}`);
        problems.push({ reference: charge.reference, clientId: charge.client_id, text: divergence });
        continue;
      }
      await finishEvent(event.id, change === "paid" ? "baixa feita" : "conferida");
      if (problem && problem !== charge.problem) {
        problems.push({ reference: charge.reference, clientId: charge.client_id, text: problem });
      }
    } catch (error) {
      console.error("[boletos] aviso não processado, fica para a conferência:", messageOf(error));
    }
  }
  return problems;
}
