import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeMail {
  to: string[];
  subject: string;
  html: string;
  attachments?: { filename: string }[];
}

/** Imita o Resend, inclusive a chave que evita envio repetido. Nenhum e-mail sai daqui. */
export async function startFakeMail() {
  const state = {
    sent: [] as FakeMail[],
    /** Respostas forçadas, na ordem. "lost": envia, mas a resposta não chega. */
    replies: [] as (number | "lost")[],
  };
  const keys = new Set<string>();
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const forced = state.replies.shift();
    if (typeof forced === "number") {
      res.writeHead(forced, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ name: "application_error", statusCode: forced, message: "recusado" }));
    }
    const key = String(req.headers["idempotency-key"]);
    if (!keys.has(key)) {
      keys.add(key);
      state.sent.push(JSON.parse(raw) as FakeMail);
    }
    if (forced === "lost") return req.socket.destroy();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: key }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.RESEND_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.RESEND_API_KEY = "chave-falsa";
  process.env.RESEND_FROM_EMAIL = "Virtent <teste@exemplo.com>";
  return {
    state,
    reset() {
      state.sent.length = state.replies.length = 0;
      keys.clear();
    },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
