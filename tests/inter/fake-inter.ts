import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localToday } from "../../lib/dates";
import type { InterConfig } from "../../lib/inter/config";

// O Git para Windows traz o openssl, mas não o coloca no PATH do PowerShell.
const GIT_OPENSSL = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
const OPENSSL = existsSync(GIT_OPENSSL) ? GIT_OPENSSL : "openssl";

/** Certificados descartáveis, gerados a cada execução: nenhuma chave entra no repositório. */
function createCertificates() {
  const dir = mkdtempSync(join(tmpdir(), "inter-teste-"));
  const run = (...args: string[]) => execFileSync(OPENSSL, args, { cwd: dir, stdio: "pipe" });
  try {
    writeFileSync(join(dir, "san.txt"), "subjectAltName=DNS:localhost");
    const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
    const conf = join(dir, "openssl.cnf");
    writeFileSync(conf, "[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\n");
    run("req", "-x509", "-config", conf, "-extensions", "ca", ...ec, "-keyout", "ca.key", "-out", "ca.crt", "-days", "2", "-subj", "/CN=CA de teste");
    for (const name of ["server", "client"]) {
      run("req", "-config", conf, ...ec, "-keyout", `${name}.key`, "-out", `${name}.csr`, "-subj", `/CN=${name}`);
      run("x509", "-req", "-in", `${name}.csr`, "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", `${name}.crt`, "-days", "2", "-extfile", "san.txt");
    }
    run("req", "-x509", "-config", conf, ...ec, "-keyout", "intruder.key", "-out", "intruder.crt", "-days", "2", "-subj", "/CN=intruso");
    const read = (file: string) => readFileSync(join(dir, file));
    return {
      ca: read("ca.crt"),
      server: { cert: read("server.crt"), key: read("server.key") },
      client: { cert: read("client.crt"), key: read("client.key") },
      intruder: { cert: read("intruder.crt"), key: read("intruder.key") },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Reply = { status: number; body?: unknown } | "hang";

const CHARGES = "/cobranca/v3/cobrancas";

export interface FakeCharge {
  request: Record<string, unknown> & { seuNumero: string; valorNominal: number; dataVencimento: string };
  situacao: string;
  received?: { valorTotalRecebido: string; origemRecebimento: string; dataSituacao: string };
}

/** O cliente fictício paga. Sem `cents`, paga o valor exato. */
export function payFake(charge: FakeCharge, { cents, on = localToday(), via = "BOLETO" }: { cents?: number; on?: string; via?: string } = {}) {
  charge.situacao = "RECEBIDO";
  charge.received = {
    valorTotalRecebido: ((cents ?? Math.round(charge.request.valorNominal * 100)) / 100).toFixed(2),
    origemRecebimento: via,
    dataSituacao: on,
  };
}

/** Imita a API Cobrança v3 a partir dos exemplos da documentação oficial. */
function chargeApi(charges: Map<string, FakeCharge>, webhook: { url: string | null }, method: string, url: URL, body: string): Reply {
  const [id, action] = url.pathname.slice(CHARGES.length + 1).split("/");
  const describe = (key: string, c: FakeCharge, listed: boolean) => ({
    cobranca: {
      codigoSolicitacao: key,
      seuNumero: c.request.seuNumero,
      dataEmissao: "2027-01-04",
      dataVencimento: c.request.dataVencimento,
      valorNominal: listed ? c.request.valorNominal.toFixed(2) : c.request.valorNominal,
      tipoCobranca: "SIMPLES",
      situacao: c.situacao,
      dataSituacao: "2027-01-04",
      ...c.received,
    },
    ...(c.situacao === "EM_PROCESSAMENTO"
      ? {}
      : { boleto: { nossoNumero: "1", codigoBarras: "0".repeat(44), linhaDigitavel: "1".repeat(47) }, pix: { txid: "a".repeat(30), pixCopiaECola: "pix-falso" } }),
  });

  if (id === "webhook") {
    if (method === "PUT") {
      webhook.url = (JSON.parse(body) as { webhookUrl: string }).webhookUrl;
      return { status: 204 };
    }
    return webhook.url ? { status: 200, body: { webhookUrl: webhook.url } } : { status: 404, body: { title: "Não Encontrado" } };
  }
  if (!id && method === "POST") {
    const request = JSON.parse(body) as FakeCharge["request"];
    const key = `00000000-0000-4000-8000-${String(charges.size + 1).padStart(12, "0")}`;
    charges.set(key, { request, situacao: "EM_PROCESSAMENTO" });
    return { status: 200, body: { codigoSolicitacao: key } };
  }
  if (!id) {
    const [from, to, reference] = ["dataInicial", "dataFinal", "seuNumero"].map((k) => url.searchParams.get(k));
    if (!from || !to) return { status: 400, body: { title: "Dados inválidos." } };
    const cobrancas = [...charges]
      // "Começa com" de propósito: o sistema não pode confiar que o filtro é exato.
      .filter(([, c]) => c.request.seuNumero.startsWith(reference ?? "") && c.request.dataVencimento >= from && c.request.dataVencimento <= to)
      .map(([key, c]) => describe(key, c, true));
    return { status: 200, body: { totalPaginas: 1, ultimaPagina: true, cobrancas } };
  }
  const charge = charges.get(id);
  if (!charge) return { status: 404, body: { title: "Não Encontrado", status: 404, detail: "Entidade não encontrada." } };
  if (action === "pdf") return { status: 200, body: { pdf: Buffer.from("%PDF-1.5 falso").toString("base64") } };
  if (action === "cancelar") {
    if (charge.situacao === "CANCELADO") return { status: 400, body: { title: "Cobrança já cancelada." } };
    charge.situacao = "CANCELADO";
    return { status: 202 };
  }
  if (action === "pagar") {
    const { pagarCom } = JSON.parse(body) as { pagarCom: string };
    payFake(charge, { via: pagarCom });
    return { status: 204 };
  }
  // A emissão é assíncrona: a primeira consulta ainda vê "em processamento".
  const answer = describe(id, charge, false);
  if (charge.situacao === "EM_PROCESSAMENTO") charge.situacao = "A_RECEBER";
  return { status: 200, body: answer };
}

export async function startFakeInter() {
  const certs = createCertificates();
  const state = {
    tokenRequests: [] as { contentType?: string; form: Record<string, string> }[],
    apiRequests: [] as { method?: string; path?: string; token?: string }[],
    validTokens: new Set<string>(),
    /** Respostas forçadas, na ordem; vazio = comportamento normal. */
    tokenReplies: [] as Reply[],
    apiReplies: [] as Reply[],
    /** Próximas chamadas que o servidor executa de verdade, mas cuja resposta se perde. */
    loseReplies: 0,
    charges: new Map<string, FakeCharge>(),
    webhook: { url: null as string | null },
    expiresIn: 3600,
  };
  let issued = 0;

  const server = https.createServer(
    { ...certs.server, ca: certs.ca, requestCert: true, rejectUnauthorized: true },
    (req, res) => {
      const reply = (answer: Reply) => {
        if (answer === "hang") return;
        res.writeHead(answer.status, { "Content-Type": "application/json" });
        res.end(answer.body === undefined ? "" : JSON.stringify(answer.body));
      };
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        if (req.url === "/oauth/v2/token") {
          state.tokenRequests.push({
            contentType: req.headers["content-type"],
            form: Object.fromEntries(new URLSearchParams(body)),
          });
          const forced = state.tokenReplies.shift();
          if (forced) return reply(forced);
          const token = `token-falso-${++issued}`;
          state.validTokens.add(token);
          return reply({
            status: 200,
            body: { access_token: token, token_type: "Bearer", expires_in: state.expiresIn, scope: "" },
          });
        }
        const token = req.headers.authorization?.replace("Bearer ", "");
        state.apiRequests.push({ method: req.method, path: req.url, token });
        const forced = state.apiReplies.shift();
        if (forced) return reply(forced);
        if (!token || !state.validTokens.has(token)) return reply({ status: 401, body: { title: "Token inválido" } });
        const url = new URL(req.url ?? "/", "https://localhost");
        if (!url.pathname.startsWith(CHARGES)) return reply({ status: 200, body: { ok: true } });
        const answer = chargeApi(state.charges, state.webhook, req.method ?? "GET", url, body);
        if (state.loseReplies > 0) {
          state.loseReplies--;
          return reply("hang");
        }
        return reply(answer);
      });
    }
  );
  await new Promise<void>((done) => server.listen(0, "localhost", done));

  const config: InterConfig = {
    env: "sandbox",
    baseUrl: `https://localhost:${(server.address() as AddressInfo).port}`,
    minGapMs: 0,
    clientId: "cliente-falso",
    clientSecret: "segredo-falso",
    ...certs.client,
    ca: certs.ca,
  };
  return {
    state,
    config,
    intruder: certs.intruder,
    reset() {
      state.tokenRequests.length = state.apiRequests.length = 0;
      state.tokenReplies.length = state.apiReplies.length = 0;
      state.validTokens.clear();
      state.charges.clear();
      state.webhook.url = null;
      state.loseReplies = 0;
      state.expiresIn = 3600;
    },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
