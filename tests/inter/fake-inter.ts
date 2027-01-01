import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

export async function startFakeInter() {
  const certs = createCertificates();
  const state = {
    tokenRequests: [] as { contentType?: string; form: Record<string, string> }[],
    apiRequests: [] as { method?: string; path?: string; token?: string }[],
    validTokens: new Set<string>(),
    /** Respostas forçadas, na ordem; vazio = comportamento normal. */
    tokenReplies: [] as Reply[],
    apiReplies: [] as Reply[],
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
        return reply({ status: 200, body: { ok: true } });
      });
    }
  );
  await new Promise<void>((done) => server.listen(0, "localhost", done));

  const config: InterConfig = {
    env: "sandbox",
    baseUrl: `https://localhost:${(server.address() as AddressInfo).port}`,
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
      state.expiresIn = 3600;
    },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
