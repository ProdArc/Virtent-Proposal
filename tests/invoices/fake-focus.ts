import { createFocusInvoices } from "../../lib/focus/invoices";

interface FakeInvoice {
  body: Record<string, unknown>;
  /** Consultas que ainda respondem "processando". */
  waits: number;
  status: string;
  number: number;
  error?: string;
}

/** Imita a Focus NFe e a lista do IBGE. Qualquer outro endereço fora do computador falha o teste. */
export function startFakeFocus() {
  const real = globalThis.fetch;
  const invoices = new Map<string, FakeInvoice>();
  const state = {
    invoices,
    calls: [] as string[],
    headers: [] as Headers[],
    /** Próximas notas saem recusadas com este motivo. */
    refuse: "",
    waits: 0,
    /** "lost": o envio chega, mas a resposta não. "down": nem chega. */
    fail: "" as "" | "lost" | "down",
    pdf: "%PDF-1.5 nota",
  };
  const reply = (status: number, body: unknown) => Response.json(body, { status });

  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.hostname === "servicodados.ibge.gov.br") {
      return reply(200, url.pathname.includes("/MG/") ? [{ id: 3106200, nome: "Belo Horizonte" }, { id: 3148004, nome: "Patos de Minas" }] : [{ id: 3545803, nome: "Santa Bárbara d'Oeste" }]);
    }
    if (url.hostname === "127.0.0.1") return real(input, init);
    state.calls.push(`${method} ${url.hostname}${url.pathname}${url.search}`);
    state.headers.push(new Headers(init?.headers));
    if (url.hostname.endsWith(".amazonaws.com")) return new Response(state.pdf);
    if (!url.hostname.endsWith("focusnfe.com.br")) throw new Error(`rede bloqueada no teste: ${url.hostname}`);
    if (state.fail === "down") throw new TypeError("sem conexão");

    if (method === "POST") {
      const reference = url.searchParams.get("ref")!;
      const previous = invoices.get(reference);
      if (previous && previous.status !== "erro_autorizacao") {
        return reply(422, { codigo: "erro_validacao", mensagem: previous.waits > 0 ? "Nota fiscal em processamento" : "Já existe um DPS com esta referência" });
      }
      invoices.set(reference, {
        body: JSON.parse(String(init?.body)),
        waits: state.waits,
        status: state.refuse ? "erro_autorizacao" : "autorizado",
        number: 100 + invoices.size,
        error: state.refuse,
      });
      if (state.fail === "lost") throw new TypeError("caiu no meio");
      return reply(202, { status: "processando_autorizacao" });
    }

    const reference = decodeURIComponent(url.pathname.split("/").at(-1)!);
    const invoice = invoices.get(reference);
    if (!invoice) return reply(404, { codigo: "nao_encontrado", mensagem: "Nota fiscal não encontrada" });
    if (method === "DELETE") {
      invoice.status = "cancelado";
      if (state.fail === "lost") throw new TypeError("caiu no meio");
      return reply(200, { status: "cancelado" });
    }
    if (invoice.waits-- > 0) return reply(200, { status: "processando_autorizacao" });
    return reply(200, {
      status: invoice.status,
      ...(invoice.error
        ? { erros: [{ codigo: "E0244", mensagem: invoice.error }] }
        : {
            numero: String(invoice.number),
            codigo_verificacao: `chave-${invoice.number}`,
            url: "https://www.nfse.gov.br/consulta",
            url_danfse: "https://focusnfe.s3.sa-east-1.amazonaws.com/nota.pdf",
          }),
    });
  };
  globalThis.fetch = request;

  return {
    state,
    /** Notas que o governo autorizou, por referência. */
    authorized: () => [...invoices].filter(([, i]) => i.status === "autorizado").map(([reference]) => reference).sort(),
    sends: () => state.calls.filter((c) => c.startsWith("POST")).length,
    provider: (env: "homologacao" | "production" = "production") =>
      createFocusInvoices(
        { env, baseUrl: env === "production" ? "https://api.focusnfe.com.br" : "https://homologacao.focusnfe.com.br", token: "token-falso" },
        { request }
      ),
    reset() {
      invoices.clear();
      Object.assign(state, { calls: [], headers: [], refuse: "", waits: 0, fail: "", pdf: "%PDF-1.5 nota" });
    },
    close: () => void (globalThis.fetch = real),
  };
}
