import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

export type Row = Record<string, unknown>;

const UNIQUE: Record<string, string[][]> = {
  bank_charges: [["client_id", "kind", "cycle_month"], ["reference"], ["provider_id"]],
  financial_billings: [["client_id", "due_date", "kind"]],
  bank_charge_events: [["event_key"]],
  bank_charge_messages: [["charge_id", "boleto_id", "kind"]],
  service_invoices: [["reference", "live"]],
};

// No banco é um índice parcial: uma entrada viva por cobrança (ver lib/cash.ts).
const sameReceipt = (a: Row, b: Row) =>
  !a.reverses_id && !b.reverses_id && a.source_id != null && a.source_type === b.source_type && a.source_id === b.source_id;

const DEFAULTS: Record<string, Row> = {
  service_invoices: {
    number: null, access_key: null, public_url: null, pdf_url: null, problem: null, attempts: 1,
    issued_at: null, canceled_at: null,
  },
  bank_charge_messages: { problem: null, attempts: 1, sent_at: null },
  bank_charges: { provider_id: null, boleto_line: null, pix_code: null, problem: null, attempts: 1, issued_at: null, settled_at: null },
  financial_billings: {
    paid: false, paid_at: null, meta_dispatches: 0, meta_cost: 0, nfe_path: null,
    comprovante_path: null, pix_link: null, email_sent_at: null,
  },
};

function matches(value: unknown, filter: string): boolean {
  const dot = filter.indexOf(".");
  const [op, arg] = [filter.slice(0, dot), filter.slice(dot + 1)];
  if (op === "is") return arg === "null" ? value == null : String(value) === arg;
  if (op === "in") return arg.slice(1, -1).split(",").map((v) => v.replace(/"/g, "")).includes(String(value));
  const text = String(value);
  if (op === "not") return !matches(value, arg);
  if (op === "eq") return text === arg;
  // No banco, comparar com nulo nunca é verdadeiro.
  if (value == null) return false;
  if (op === "gt") return text > arg;
  if (op === "gte") return text >= arg;
  if (op === "lte") return text <= arg;
  throw new Error(`filtro não simulado: ${op}`);
}

/** O suficiente do PostgREST para o supabase-js de verdade rodar sobre dados fictícios. */
export async function startFakeSupabase() {
  const tables: Record<string, Row[]> = {};
  const state = {
    /** Decide, por tabela e dados gravados, se a gravação falha. */
    failWrites: null as ((table: string, row: Row, method: "POST" | "PATCH") => boolean) | null,
    /** Segura as próximas N listagens de notas até todas chegarem: a corrida acontece sempre, não só às vezes. */
    holdReads: 0,
  };
  let held: (() => void)[] = [];
  const table = (name: string) => (tables[name] ??= []);

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname.startsWith("/storage/")) {
      if (req.method !== "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(req.method === "DELETE" ? "[]" : JSON.stringify({ Key: "nfes/x", Id: "x" }));
      }
      res.writeHead(200, { "Content-Type": "application/pdf" });
      return res.end("%PDF-1.5 nota falsa");
    }
    const name = url.pathname.split("/").at(-1) ?? "";
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const ignored = new Set(["select", "order", "limit", "columns"]);
    const filters = [...url.searchParams].filter(([key]) => !ignored.has(key));
    let rows = table(name).filter((row) => filters.every(([key, filter]) => matches(row[key], filter)));

    if (req.method === "POST") {
      if (state.failWrites?.(name, JSON.parse(raw) as Row, "POST")) return reply(500, { code: "XX000", message: "gravação simulada falhou" });
      const now = new Date().toISOString();
      const added = [JSON.parse(raw) as Row | Row[]]
        .flat()
        .map((row): Row => ({ id: randomUUID(), created_at: now, updated_at: now, ...DEFAULTS[name], ...row }));
      const clash = added.some((row) =>
        (name === "cash_movements" && table(name).some((other) => sameReceipt(row, other))) ||
        (UNIQUE[name] ?? []).some((keys) =>
          table(name).some((other) => keys.every((key) => row[key] != null && row[key] === other[key]))
        )
      );
      if (clash) return reply(409, { code: "23505", message: "duplicate key" });
      table(name).push(...added);
      rows = added;
    }
    if (req.method === "PATCH") {
      const patch = JSON.parse(raw) as Row;
      if (state.failWrites?.(name, patch, "PATCH")) return reply(500, { code: "XX000", message: "gravação simulada falhou" });
      for (const row of rows) Object.assign(row, patch);
    }
    if (req.method === "DELETE") tables[name] = table(name).filter((row) => !rows.includes(row));

    if (req.method === "GET" && name === "service_invoices" && state.holdReads > 0) {
      await new Promise<void>((release) => {
        held.push(release);
        if (held.length < state.holdReads) return;
        state.holdReads = 0;
        held.forEach((go) => go());
        held = [];
      });
      // Cada uma recebe a linha como estava, sem ver a mudança das outras.
      rows = rows.map((row) => ({ ...row }));
    }

    const order = url.searchParams.get("order")?.split(",")[0].split(".")[0];
    if (order) rows = [...rows].sort((a, b) => (String(a[order]) < String(b[order]) ? -1 : 1));
    if (req.headers.accept?.includes("pgrst.object")) {
      return rows.length === 1 ? reply(200, rows[0]) : reply(406, { code: "PGRST116", details: "The result contains 0 rows", message: "" });
    }
    reply(200, rows);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    state,
    table,
    reset() {
      for (const name of Object.keys(tables)) tables[name] = [];
      state.failWrites = null;
      state.holdReads = 0;
    },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
