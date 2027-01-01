import "server-only";
import { documentKind, normalizeDocument } from "../charges/document";
import { maskDocuments } from "../inter/errors";
import { InvoiceRejectedError, type InvoiceProvider, type InvoiceState, type InvoiceStatus } from "../invoices/types";

export type FocusEnv = "homologacao" | "production";

export interface FocusConfig {
  env: FocusEnv;
  baseUrl: string;
  token: string;
}

const BASE_URLS: Record<FocusEnv, string> = {
  homologacao: "https://homologacao.focusnfe.com.br",
  production: "https://api.focusnfe.com.br",
};

// Nomes diferentes por ambiente: trocar só FOCUS_NFE_ENV nunca aproveita, sem querer, o token do outro lado.
const TOKEN_NAMES: Record<FocusEnv, string> = {
  homologacao: "FOCUS_NFE_TOKEN_HOMOLOGACAO",
  production: "FOCUS_NFE_TOKEN_PRODUCAO",
};

export function loadFocusConfig(env: Record<string, string | undefined> = process.env): FocusConfig {
  const name = env.FOCUS_NFE_ENV?.trim() || "homologacao";
  if (name !== "homologacao" && name !== "production") {
    throw new Error('FOCUS_NFE_ENV inválida: use "homologacao" ou "production".');
  }
  const token = env[TOKEN_NAMES[name]]?.trim();
  if (!token) throw new Error(`Nota fiscal não configurada. Falta: ${TOKEN_NAMES[name]}.`);
  return { env: name, baseUrl: BASE_URLS[name], token };
}

/** Iguais aos das notas que a Virtent já emitia pelo portal nacional. */
const ISSUER = {
  emitente_dps: 1,
  codigo_municipio_emissora: 3509502,
  cnpj_prestador: "67869627000154",
  // Simples Nacional, com o ISS pago dentro dele.
  codigo_opcao_simples_nacional: 3,
  regime_tributario_simples_nacional: 1,
  regime_especial_tributacao: 0,
};
const SERVICE = {
  codigo_municipio_prestacao: 3509502,
  codigo_tributacao_nacional_iss: "100901",
  codigo_tributacao_municipal_iss: "020",
  codigo_nbs: "102010000",
  descricao_servico:
    "Prestação de serviços de disponibilização de plataforma de comunicação integrada à API Oficial da Meta para WhatsApp, incluindo licenciamento de software para gerenciamento, automação e disparo de mensagens, suporte técnico e manutenção da plataforma.",
  tributacao_iss: 1,
  tipo_retencao_iss: 1,
  percentual_total_tributos_simples_nacional: 6,
  indicador_destinatario: 0,
};

const STATUS: Record<string, InvoiceStatus> = {
  processando_autorizacao: "processing",
  autorizado: "authorized",
  erro_autorizacao: "rejected",
  negado: "rejected",
  cancelado: "canceled",
};

interface FocusReply {
  status?: string;
  numero?: string | number;
  codigo_verificacao?: string;
  url?: string;
  url_danfse?: string;
  codigo?: string;
  mensagem?: string;
  erros?: { codigo?: string; mensagem?: string }[];
}

function describe(reply: FocusReply): string {
  const errors = (reply.erros ?? []).map((e) => [e.codigo, e.mensagem].filter(Boolean).join(": "));
  return maskDocuments((errors.length ? errors.join("; ") : (reply.mensagem ?? "")).replace(/\s+/g, " ").trim()).slice(0, 500);
}

const text = (value: unknown) => (value === undefined || value === null || value === "" ? null : String(value));

/** "2027-01-05T09:58:00-03:00". Dois minutos atrás, porque o governo recusa horário à frente do relógio dele. */
function issueMoment(now: number): string {
  return `${new Date(now - 3 * 3_600_000 - 120_000).toISOString().slice(0, 19)}-03:00`;
}

/** NFS-e Nacional pela Focus NFe. Documentação conferida em 31/12/2026. */
export function createFocusInvoices(
  config: FocusConfig,
  { request = fetch, timeoutMs = 20_000 }: { request?: typeof fetch; timeoutMs?: number } = {}
): InvoiceProvider {
  const authorization = `Basic ${Buffer.from(`${config.token}:`).toString("base64")}`;

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; reply: FocusReply }> {
    const response = await request(config.baseUrl + path, {
      method,
      headers: { Authorization: authorization, "Content-Type": "application/json", "User-Agent": "erp/1.0" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    }).catch((error: Error) => {
      throw new Error(error.name === "TimeoutError" ? "a Focus NFe não respondeu a tempo" : "falha de conexão com a Focus NFe");
    });
    const reply = ((await response.json().catch(() => null)) ?? {}) as FocusReply;
    if (response.status === 401 || response.status === 403) {
      throw new InvoiceRejectedError(`a Focus NFe recusou o acesso: ${describe(reply) || "confira o token"}`);
    }
    if (response.status === 429) throw new InvoiceRejectedError("a Focus NFe pediu para esperar: tente daqui a pouco");
    if (response.status >= 500) throw new Error(`a Focus NFe está com falha (${response.status})`);
    return { status: response.status, reply };
  }
  const pathOf = (reference: string) => `/v2/nfsen/${encodeURIComponent(reference)}`;

  async function get(reference: string): Promise<InvoiceState | null> {
    const { status, reply } = await call("GET", pathOf(reference));
    if (status === 404) return null;
    const known = STATUS[reply.status ?? ""];
    if (!known) throw new Error(`a Focus NFe devolveu uma situação desconhecida: ${reply.status ?? status}`);
    return {
      status: known,
      number: text(reply.numero),
      accessKey: text(reply.codigo_verificacao),
      publicUrl: text(reply.url),
      pdfUrl: text(reply.url_danfse),
      problem: known === "rejected" ? describe(reply) || "a nota foi recusada sem explicação" : null,
    };
  }

  return {
    get,
    live: config.env === "production",

    async issue({ reference, amountCents, customer, cityCode }) {
      const moment = issueMoment(Date.now());
      const { status, reply } = await call("POST", `/v2/nfsen?ref=${encodeURIComponent(reference)}`, {
        ...ISSUER,
        ...SERVICE,
        data_emissao: moment,
        data_competencia: moment.slice(0, 10),
        [documentKind(customer.document) === "cpf" ? "cpf_tomador" : "cnpj_tomador"]: normalizeDocument(customer.document),
        razao_social_tomador: customer.name.trim(),
        codigo_municipio_tomador: Number(cityCode),
        cep_tomador: customer.postalCode.replace(/\D/g, ""),
        logradouro_tomador: customer.street.trim(),
        numero_tomador: customer.number?.trim() || "S/N",
        ...(customer.complement?.trim() ? { complemento_tomador: customer.complement.trim() } : {}),
        bairro_tomador: customer.district?.trim(),
        valor_servico: amountCents / 100,
      });
      if (status < 300) return;
      // Pode ser um envio repetido, e o texto da recusa varia: quem diz se a nota já está lá é a consulta.
      const existing = await get(reference);
      if (existing && existing.status !== "rejected") return;
      throw new InvoiceRejectedError(describe(reply) || `a Focus NFe recusou o envio (${status})`);
    },

    async getPdf(address) {
      const url = new URL(address);
      if (url.protocol !== "https:" || !/(^|\.)(amazonaws\.com|focusnfe\.com\.br)$/.test(url.hostname)) {
        throw new Error("endereço do PDF inesperado");
      }
      // Arquivo público: o token não vai junto.
      const response = await request(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
      const content = Buffer.from(await response.arrayBuffer());
      if (!response.ok || content.subarray(0, 4).toString() !== "%PDF") throw new Error("o PDF ainda não está pronto");
      return content;
    },

    async cancel(reference, reason) {
      const { status, reply } = await call("DELETE", pathOf(reference), { justificativa: reason });
      if (status >= 300 || reply.status !== "cancelado") {
        throw new Error(describe(reply) || "o cancelamento não foi aceito");
      }
    },
  };
}
