import "server-only";
import { documentKind, normalizeDocument } from "../charges/document";
import {
  ChargeUncertainError,
  ChargeValidationError,
  DEAD_STATUSES,
  type Charge,
  type ChargeInput,
  type ChargeNotice,
  type ChargeProvider,
  type ChargeStatus,
  type PaymentMethod,
} from "../charges/types";
import { findChargeProblems } from "../charges/validation";
import { localToday } from "../dates";
import type { InterClient } from "./client";
import { InterError } from "./errors";

const BASE = "/cobranca/v3/cobrancas";

const STATUS: Record<string, ChargeStatus> = {
  EM_PROCESSAMENTO: "processing",
  A_RECEBER: "open",
  ATRASADO: "overdue",
  PROTESTO: "overdue",
  RECEBIDO: "paid",
  MARCADO_RECEBIDO: "marked_paid",
  CANCELADO: "canceled",
  EXPIRADO: "expired",
  FALHA_EMISSAO: "failed",
};

const METHOD_TO_INTER: Record<PaymentMethod, string> = { boleto: "BOLETO", pix: "PIX" };
const METHOD_FROM_INTER: Record<string, PaymentMethod> = { BOLETO: "boleto", PIX: "pix" };

interface InterCharge {
  cobranca: {
    codigoSolicitacao: string;
    seuNumero: string;
    situacao: string;
    dataVencimento: string;
    dataSituacao?: string;
    /** Número no detalhe e texto na listagem. */
    valorNominal: number | string;
    valorTotalRecebido?: number | string;
    origemRecebimento?: string;
  };
  boleto?: { linhaDigitavel?: string };
  pix?: { pixCopiaECola?: string };
}

/** Pelo texto, sem conta com vírgula: "1234.56" e 1234.5 viram centavos exatos. */
export function decimalToCents(value: number | string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new InterError("invalid_response", "Inter devolveu um valor em formato inesperado.");
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

function parseCharge(data: InterCharge | undefined): Charge {
  const info = data?.cobranca;
  const status = info && STATUS[info.situacao];
  if (!info?.codigoSolicitacao || !status) {
    throw new InterError("invalid_response", `Inter devolveu uma situação desconhecida (${info?.situacao ?? "vazia"}).`);
  }
  return {
    id: info.codigoSolicitacao,
    reference: info.seuNumero,
    status,
    amountCents: decimalToCents(info.valorNominal),
    dueDate: info.dataVencimento,
    statusDate: info.dataSituacao ?? null,
    receivedCents: info.valorTotalRecebido == null ? null : decimalToCents(info.valorTotalRecebido),
    receivedVia: METHOD_FROM_INTER[info.origemRecebimento ?? ""] ?? null,
    boletoLine: data.boleto?.linhaDigitavel || null,
    pixCode: data.pix?.pixCopiaECola || null,
  };
}

const NOTICE_DETAILS = ["seuNumero", "situacao", "dataHoraSituacao", "valorTotalRecebido", "origemRecebimento"];

/** O Inter manda uma lista de cobranças; só entram campos conhecidos, nunca o corpo inteiro. */
function readNotices(body: string): ChargeNotice[] | null {
  let items: unknown;
  try {
    items = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(items)) return null;
  const notices: ChargeNotice[] = [];
  for (const item of items) {
    const id = item?.codigoSolicitacao;
    if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) return null;
    const details = Object.fromEntries(
      NOTICE_DETAILS.filter((field) => item[field] != null).map((field) => [field, String(item[field]).slice(0, 80)])
    );
    notices.push({
      chargeId: id,
      key: [id, details.situacao ?? "", details.dataHoraSituacao ?? ""].join("|"),
      status: STATUS[details.situacao ?? ""] ?? null,
      details,
    });
  }
  return notices;
}

const clip = (text: string | undefined, max: number) => text?.trim().slice(0, max).trim() || undefined;

/**
 * E-mail e telefone do cliente ficam de fora de propósito: são opcionais, e a
 * documentação não diz se o Inter os usa para avisar o pagador por conta própria.
 */
function buildRequest({ reference, amountCents, dueDate, payer, terms, message }: ChargeInput) {
  const lines = (message ?? []).map((line) => clip(line, 78)).filter(Boolean).slice(0, 5);
  return {
    seuNumero: reference,
    // Divisão exata na escrita: todo valor de 2 casas até o limite do Inter sai certo no JSON.
    valorNominal: amountCents / 100,
    dataVencimento: dueDate,
    numDiasAgenda: terms.daysToPayAfterDue,
    pagador: {
      cpfCnpj: normalizeDocument(payer.document),
      tipoPessoa: documentKind(payer.document) === "cpf" ? "FISICA" : "JURIDICA",
      nome: clip(payer.name, 100),
      endereco: clip(payer.street, 100),
      numero: clip(payer.number, 10),
      complemento: clip(payer.complement, 30),
      bairro: clip(payer.district, 60),
      cidade: clip(payer.city, 60),
      uf: payer.state.trim().toUpperCase(),
      cep: payer.postalCode.replace(/\D/g, ""),
    },
    multa: terms.finePercent > 0 ? { codigo: "PERCENTUAL", taxa: terms.finePercent } : undefined,
    mora: terms.monthlyInterestPercent > 0 ? { codigo: "TAXAMENSAL", taxa: terms.monthlyInterestPercent } : undefined,
    mensagem: lines.length ? Object.fromEntries(lines.map((line, i) => [`linha${i + 1}`, line])) : undefined,
    formasRecebimento: terms.methods.map((method) => METHOD_TO_INTER[method]),
  };
}

interface Options {
  live?: boolean;
  credentialsExpireOn?: string | null;
  sleep?: (ms: number) => Promise<void>;
  today?: () => string;
}

export function createInterCharges(client: InterClient, options: Options = {}): ChargeProvider {
  const {
    live = false,
    credentialsExpireOn = null,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    today = localToday,
  } = options;
  const pathOf = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

  async function post(input: ChargeInput): Promise<string> {
    const response = await client.call<{ codigoSolicitacao?: string } | undefined>({
      method: "POST",
      path: BASE,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildRequest(input)),
    });
    if (!response?.codigoSolicitacao) {
      throw new InterError("invalid_response", "Inter aceitou a cobrança, mas não devolveu o código.");
    }
    return response.codigoSolicitacao;
  }

  async function findByReference(reference: string, dueDate: string): Promise<Charge[]> {
    const query = new URLSearchParams({
      dataInicial: dueDate,
      dataFinal: dueDate,
      filtrarDataPor: "VENCIMENTO",
      seuNumero: reference,
    });
    const response = await client.call<{ cobrancas?: InterCharge[] } | undefined>({
      method: "GET",
      path: `${BASE}?${query}`,
    });
    // A documentação não diz se o filtro é exato, então confere aqui.
    return (response?.cobrancas ?? []).filter((c) => c.cobranca?.seuNumero === reference).map(parseCharge);
  }

  /** Procura a cobrança que talvez tenha sido criada. Dúvida de qualquer tipo vira erro, nunca nova emissão. */
  async function recover({ reference, dueDate, amountCents }: ChargeInput): Promise<string | null> {
    let alive: Charge[];
    try {
      alive = (await findByReference(reference, dueDate)).filter((charge) => !DEAD_STATUSES.has(charge.status));
    } catch (error) {
      throw new ChargeUncertainError(reference, error instanceof Error ? error.message : "a consulta falhou.");
    }
    if (alive.length > 1) throw new ChargeUncertainError(reference, "há mais de uma cobrança com esse número no banco.");
    if (alive.length === 1 && alive[0].amountCents !== amountCents) {
      throw new ChargeUncertainError(reference, "já existe no banco uma cobrança com esse número e outro valor.");
    }
    return alive[0]?.id ?? null;
  }

  const mayHaveWorked = (error: unknown) =>
    error instanceof InterError && error.status !== 429 && (error.transient || error.kind === "invalid_response");

  return {
    live,
    credentialsExpireOn,

    async issue(input) {
      const problems = findChargeProblems(input, today());
      if (problems.length) throw new ChargeValidationError(problems);

      try {
        return await post(input);
      } catch (error) {
        if (!mayHaveWorked(error)) throw error;
      }

      await sleep(3000);
      const found = await recover(input);
      if (found) return found;

      // Uma única repetição. Se a primeira ainda estiver na fila do Inter, ele
      // mesmo barra a idêntica (trava de 30 minutos), e a busca abaixo a encontra.
      try {
        return await post(input);
      } catch {
        await sleep(3000);
        const late = await recover(input);
        if (late) return late;
        throw new ChargeUncertainError(input.reference, "o Inter não respondeu à emissão.");
      }
    },

    async get(id) {
      return parseCharge(await client.call<InterCharge>({ method: "GET", path: pathOf(id) }));
    },

    findByReference,
    readNotices,

    async setNoticeUrl(url) {
      await client.call<void>(
        {
          method: "PUT",
          path: `${BASE}/webhook`,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ webhookUrl: url }),
        },
        { repeatable: true }
      );
    },

    async getPdf(id) {
      const response = await client.call<{ pdf?: string } | undefined>({ method: "GET", path: `${pathOf(id)}/pdf` });
      const pdf = Buffer.from(response?.pdf ?? "", "base64");
      if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
        throw new InterError("invalid_response", "Inter não devolveu um PDF válido.");
      }
      return pdf;
    },

    async cancel(id, reason) {
      try {
        await client.call<void>(
          {
            method: "POST",
            path: `${pathOf(id)}/cancelar`,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ motivoCancelamento: clip(reason, 50) ?? "Cancelada pela Virtent" }),
          },
          { repeatable: true }
        );
      } catch (error) {
        // Repetir um cancelamento que já valeu dá erro: o que importa é como a cobrança ficou.
        const current = await this.get(id).catch(() => null);
        if (!current || !DEAD_STATUSES.has(current.status)) throw error;
      }
    },
  };
}
