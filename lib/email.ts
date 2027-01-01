import "server-only";
import { formatBoletoLine } from "./format";
import { Resend } from "resend";
import {
  calcBillingTotal,
  downloadNfe,
  markBillingEmailSent,
  markSetupEmailSent,
  type DownloadedFile,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "@/lib/financial";
import { BILLING_KIND_LABEL, billingKindOf, formatFee } from "@/lib/billing-methods";
import type { BankChargeRow } from "@/lib/charges/store";

let resendClient: Resend | null = null;

function getResendClient(): Resend {
  if (resendClient) return resendClient;

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY não configurada. Veja .env.local.example.");
  }

  resendClient = new Resend(apiKey);
  return resendClient;
}

function requireFromAddress(): string {
  const from = process.env.RESEND_FROM_EMAIL;
  if (!from) {
    throw new Error("RESEND_FROM_EMAIL não configurada. Veja .env.local.example.");
  }
  return from;
}

/** Canal de suporte citado no e-mail — mesmo endereço do remetente, extraído de "Nome <email>" ou usado puro. */
function supportEmail(): string {
  const from = process.env.RESEND_FROM_EMAIL ?? "";
  const match = from.match(/<([^>]+)>/);
  return match ? match[1] : from || "contact@virtent.com.br";
}

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://virtent-proposal.vercel.app";
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthYearFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a@x.com, b@y.com; c@z.com" -> ["a@x.com", "b@y.com", "c@z.com"] — o campo aceita vírgula ou ponto-e-vírgula. */
function parseEmailList(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface EmailPreview {
  to: string;
  subject: string;
  html: string;
}

// Aspas SIMPLES nos nomes com espaço: essas strings são interpoladas dentro de
// style="…" e uma aspa dupla aqui encerraria o atributo, quebrando o estilo
// inteiro do elemento (e todos os atributos seguintes).
const FONT_STACK = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;
const MONO_STACK = `'SF Mono', SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace`;

/**
 * Casca do e-mail. Montada com <table> e estilos inline de propósito: cliente
 * de e-mail (Gmail, Outlook) descarta <style> e não suporta flex/grid, então
 * layout em tabela é o único jeito confiável de manter a faixa e o card
 * inteiros em todos eles.
 *
 * `preheader` é o texto de prévia que o cliente mostra ao lado do assunto na
 * caixa de entrada — fica escondido no corpo.
 */
function emailShell(
  preheader: string,
  bodyHtml: string,
  footer = `Este é um e-mail automático de cobrança da <strong style="color:#18181B;">Virtent</strong>.
          A nota fiscal referente a esta fatura segue em anexo.`
): string {
  const logoUrl = `${siteUrl()}/images/virtent-logo-icon.png`;
  return `<div style="background:#F1F3EF; margin:0; padding:32px 16px; font-family:${FONT_STACK}; color:#18181B;">
  <span style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent; height:0; width:0;">${preheader}</span>

  <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="width:100%; max-width:560px; margin:0 auto; background:#ffffff; border-radius:18px; overflow:hidden; border:1px solid #E1E4DD;">
    <tr>
      <td style="font-family:${FONT_STACK}; background:#0E1210; padding:26px 32px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="vertical-align:middle;" width="42">
              <img src="${logoUrl}" alt="Virtent" width="42" height="42" style="display:block; border-radius:11px;" />
            </td>
            <td style="vertical-align:middle; padding-left:14px;">
              <p style="margin:0; color:#ffffff; font-size:15px; font-weight:800; letter-spacing:0.24em; text-transform:uppercase; line-height:1.1;">Virtent</p>
              <p style="margin:4px 0 0; color:#8A938C; font-size:11.5px; line-height:1.3;">Operação virtual no WhatsApp</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="height:3px; background:#065F46; font-size:0; line-height:0;">&nbsp;</td>
    </tr>
    <tr>
      <td style="font-family:${FONT_STACK}; padding:32px;">${bodyHtml}</td>
    </tr>
    <tr>
      <td style="font-family:${FONT_STACK}; background:#F9FBF8; border-top:1px solid #E1E4DD; padding:20px 32px;">
        <p style="margin:0; font-size:11.5px; color:#71717A; line-height:1.6;">
          ${footer}
        </p>
      </td>
    </tr>
  </table>
</div>`;
}

/** Valor em destaque — é o que o cliente procura primeiro ao abrir uma fatura. */
function amountBlock(value: string, dueLabel: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%; margin:0 0 24px;">
    <tr>
      <td style="font-family:${FONT_STACK}; background:#F0FAF6; border:1px solid #C9E9DA; border-radius:14px; padding:20px 22px;">
        <p style="margin:0 0 6px; font-size:10.5px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#065F46;">Valor total</p>
        <p style="margin:0; font-size:30px; font-weight:800; color:#18181B; line-height:1.1; letter-spacing:-0.02em;">${value}</p>
        <p style="margin:10px 0 0; font-size:12.5px; color:#52525B; line-height:1.4;">${dueLabel}</p>
      </td>
    </tr>
  </table>`;
}

function detailsTable(rows: [string, string][]): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-family:${FONT_STACK}; width:100%; font-size:13.5px; border-collapse:collapse; margin:0 0 26px;">
    ${rows
      .map(
        ([label, value], i) => `<tr>
          <td style="padding:11px 0; color:#71717A; ${i === 0 ? "" : "border-top:1px solid #F1F1EF;"}">${label}</td>
          <td style="padding:11px 0; text-align:right; font-weight:600; color:#18181B; ${i === 0 ? "" : "border-top:1px solid #F1F1EF;"}">${value}</td>
        </tr>`
      )
      .join("")}
  </table>`;
}

/**
 * O código Pix traz um endereço no meio, e o Gmail o transforma em link: quem
 * clica cai numa página que não paga nada. Quebrar o endereço em pedaços evita
 * isso sem mudar o texto copiado.
 */
const unlinkable = (code: string) => escapeHtml(code).replace(/[./]/g, "<span>$&</span>");

function paymentBlock(pixLink: string): string {
  const isUrl = /^https?:\/\//i.test(pixLink.trim());
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%; margin:0 0 26px;">
    <tr>
      <td style="font-family:${FONT_STACK}; border:1px solid #E1E4DD; border-radius:14px; padding:20px 22px;">
        <p style="margin:0 0 12px; font-size:10.5px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#52525B;">Pagamento via PIX</p>
        ${
          isUrl
            ? `<a href="${escapeHtml(pixLink)}" style="display:inline-block; background:#065F46; color:#ffffff; text-decoration:none; font-size:14px; font-weight:700; padding:13px 28px; border-radius:10px;">Pagar via PIX</a>
               <p style="margin:12px 0 0; font-size:11.5px; color:#A1A1AA; line-height:1.5;">O botão abre a cobrança para pagamento.</p>`
            : `<p style="margin:0; font-size:12px; font-family:${MONO_STACK}; background:#F6F7F4; border:1px solid #E9EBE5; border-radius:10px; padding:14px; word-break:break-all; line-height:1.7; color:#18181B;">${unlinkable(pixLink)}</p>
               <p style="margin:12px 0 0; font-size:11.5px; color:#A1A1AA; line-height:1.5;">Copie o código acima e cole na opção <strong style="color:#52525B;">PIX Copia e Cola</strong> do app do seu banco.</p>`
        }
      </td>
    </tr>
  </table>`;
}

function supportAndSignature(): string {
  const email = supportEmail();
  return `<p style="font-size:13px; color:#71717A; line-height:1.65; margin:0 0 26px;">
    Em caso de dúvidas, entre em contato pelo <a href="mailto:${email}" style="color:#065F46; text-decoration:none; font-weight:600;">${email}</a>.
  </p>
  <p style="font-size:13.5px; line-height:1.65; color:#52525B; margin:0;">
    Atenciosamente,<br />
    <strong style="color:#18181B;">Equipe Virtent</strong>
  </p>`;
}

function greeting(name: string, intro: string): string {
  return `<p style="font-size:14px; line-height:1.65; margin:0 0 14px; color:#18181B;">Prezado(a) <strong>${name}</strong>,</p>
  <p style="font-size:14px; line-height:1.65; margin:0 0 26px; color:#52525B;">${intro}</p>`;
}

/** Prévia da cobrança de implantação — enviada no máximo 1 vez por cliente (ver `client.setup_email_sent_at`). */
export function renderSetupEmail(client: FinancialClientRow): EmailPreview {
  const name = escapeHtml(client.name);
  const subject = `Fatura de implantação Virtent — ${client.name}`;
  const dueLabel = client.setup_due_date
    ? `Vencimento em <strong style="color:#18181B;">${dateFmt(client.setup_due_date)}</strong>`
    : `Vencimento <strong style="color:#18181B;">a combinar</strong>`;

  const html = emailShell(
    `Fatura de implantação · ${currency.format(client.setup_value)}`,
    `
    ${greeting(
      name,
      `Informamos que a fatura referente à implantação da Virtent para <strong style="color:#18181B;">${name}</strong> está disponível.`
    )}
    ${amountBlock(currency.format(client.setup_value), dueLabel)}
    ${detailsTable([
      ["Serviço", "Implantação Virtent"],
      ["Cobrança", "Parcela única"],
    ])}
    ${paymentBlock(client.setup_pix_link ?? "")}
    ${supportAndSignature()}
  `
  );
  return { to: parseEmailList(client.email).join(", "), subject, html };
}

/** Linhas de "Serviço, Referência, valores" de uma cobrança. */
function billingRows(billing: FinancialBillingRow): [string, string][] {
  const { commission_value, meta_fee_value, pass_through_value } = calcBillingTotal(billing);
  const reference = referenceOf(billing);
  const rows: [string, string][] =
    billingKindOf(billing) === "meta"
      ? [
          ["Serviço", "Repasse Meta — WhatsApp API oficial"],
          ["Referência", reference],
          ["Custo Meta", currency.format(pass_through_value)],
          ["Contatos disparados", new Intl.NumberFormat("pt-BR").format(billing.meta_dispatches)],
          [
            `Adicional (${formatFee(billing.meta_fee_per_dispatch)} por disparo)`,
            currency.format(meta_fee_value),
          ],
        ]
      : [
          ["Serviço", "Mensalidade Virtent"],
          ["Referência", reference],
          ["Mensalidade", currency.format(billing.monthly_value)],
        ];
  // Só mostra a linha de comissão quando ela existe — senão vira ruído com "R$ 0,00".
  if (commission_value > 0) {
    rows.push([`Comissão (${billing.commission_pct}%)`, currency.format(commission_value)]);
  }
  return rows;
}

const referenceOf = (billing: FinancialBillingRow) =>
  capitalize(monthYearFmt.format(new Date(`${billing.due_date}T00:00:00`)));

/** Prévia da cobrança de mensalidade de um ciclo — enviada no máximo 1 vez por referência (ver `billing.email_sent_at`). */
export function renderBillingEmail(client: FinancialClientRow, billing: FinancialBillingRow): EmailPreview {
  const name = escapeHtml(client.name);
  const { total_value } = calcBillingTotal(billing);
  const reference = referenceOf(billing);
  const isMeta = billingKindOf(billing) === "meta";
  const service = isMeta ? "repasse Meta (WhatsApp API oficial)" : "mensalidade";
  const subject = isMeta
    ? `Fatura de repasse Meta Virtent — ${reference} — ${client.name}`
    : `Fatura de mensalidade Virtent — ${reference} — ${client.name}`;

  const html = emailShell(
    `Fatura de ${reference} · ${currency.format(total_value)}`,
    `
    ${greeting(
      name,
      `Informamos que a fatura referente ${isMeta ? "ao" : "à"} ${service} Virtent de <strong style="color:#18181B;">${name}</strong>, referente a ${reference}, está disponível.`
    )}
    ${amountBlock(
      currency.format(total_value),
      `Vencimento em <strong style="color:#18181B;">${dateFmt(billing.due_date)}</strong>`
    )}
    ${detailsTable(billingRows(billing))}
    ${paymentBlock(billing.pix_link ?? "")}
    ${supportAndSignature()}
  `
  );
  return { to: parseEmailList(client.email).join(", "), subject, html };
}

/** Por que o botão de envio está desabilitado, ou null se está tudo pronto pra enviar. */
export function setupEmailBlockedReason(client: FinancialClientRow): string | null {
  if (parseEmailList(client.email).length === 0) return "cadastre o e-mail da unidade";
  if (!client.setup_nfe_path) return "anexe a NFe da implantação";
  if (!client.setup_pix_link) return "informe o link de cobrança PIX da implantação";
  return null;
}

export function billingEmailBlockedReason(
  client: FinancialClientRow,
  billing: FinancialBillingRow
): string | null {
  if (parseEmailList(client.email).length === 0) return "cadastre o e-mail da unidade";
  if (!billing.nfe_path) return "anexe a NFe desta cobrança";
  if (!billing.pix_link) return "informe o link de cobrança PIX desta cobrança";
  return null;
}

/**
 * Envia a cobrança de implantação por e-mail com a NFe em anexo, e marca
 * `setup_email_sent_at`. Reenviar é permitido (ex: e-mail cadastrado errado
 * na primeira vez) — a UI mostra a data do último envio e pede confirmação
 * com a prévia do destinatário antes de disparar de novo. Revalida as mesmas
 * condições da UI (email + NFe + link PIX) server-side, não confia só no
 * botão já estar desabilitado no cliente.
 */
export async function sendSetupEmail(client: FinancialClientRow): Promise<void> {
  const blockedReason = setupEmailBlockedReason(client);
  if (blockedReason) throw new Error(`Não é possível enviar: ${blockedReason}.`);

  const { subject, html } = renderSetupEmail(client);
  const attachment = await downloadNfe(client.setup_nfe_path!);

  const resend = getResendClient();
  const { error } = await resend.emails.send({
    from: requireFromAddress(),
    to: parseEmailList(client.email),
    subject,
    html,
    attachments: [{ filename: attachment.filename, content: attachment.content }],
  });

  if (error) {
    throw new Error(`Falha ao enviar e-mail: ${error.message}`);
  }

  await markSetupEmailSent(client.id);
}

/** Mesma lógica de `sendSetupEmail`, mas pra cobrança de mensalidade de um ciclo específico. */
export async function sendBillingEmail(
  client: FinancialClientRow,
  billing: FinancialBillingRow
): Promise<void> {
  const blockedReason = billingEmailBlockedReason(client, billing);
  if (blockedReason) throw new Error(`Não é possível enviar: ${blockedReason}.`);

  const { subject, html } = renderBillingEmail(client, billing);
  const attachment = await downloadNfe(billing.nfe_path!);

  const resend = getResendClient();
  const { error } = await resend.emails.send({
    from: requireFromAddress(),
    to: parseEmailList(client.email),
    subject,
    html,
    attachments: [{ filename: attachment.filename, content: attachment.content }],
  });

  if (error) {
    throw new Error(`Falha ao enviar e-mail: ${error.message}`);
  }

  await markBillingEmailSent(billing.id);
}

// ── Boleto automático ──────────────────────────────────────────────────

export type ChargeMessageKind = "boleto" | "before_due" | "overdue_3" | "overdue_7";

function boletoBlock(line: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%; margin:0 0 26px;">
    <tr>
      <td style="font-family:${FONT_STACK}; border:1px solid #E1E4DD; border-radius:14px; padding:20px 22px;">
        <p style="margin:0 0 12px; font-size:10.5px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#52525B;">Pagamento via boleto</p>
        <p style="margin:0; font-size:12px; font-family:${MONO_STACK}; background:#F6F7F4; border:1px solid #E9EBE5; border-radius:10px; padding:14px; line-height:1.7; color:#18181B;">${escapeHtml(formatBoletoLine(line))}</p>
        <p style="margin:12px 0 0; font-size:11.5px; color:#71717A; line-height:1.5;">Use a linha digitável acima ou o boleto em anexo.</p>
      </td>
    </tr>
  </table>`;
}

/** `replaces`: o cliente já tinha recebido outro boleto desta cobrança, que foi cancelado. */
export function renderChargeEmail(
  kind: ChargeMessageKind,
  client: FinancialClientRow,
  billing: FinancialBillingRow,
  charge: BankChargeRow,
  replaces = false
): EmailPreview {
  const name = escapeHtml(client.name);
  const isMeta = billingKindOf(billing) === "meta";
  const service = `${BILLING_KIND_LABEL[billingKindOf(billing)]} de ${referenceOf(billing).toLowerCase()}`;
  const inText = isMeta ? `do ${service}` : `da ${service.toLowerCase()}`;
  const due = dateFmt(charge.due_date);
  const amount = currency.format(charge.amount_cents / 100);
  const strong = (text: string) => `<strong style="color:#18181B;">${text}</strong>`;
  const overdue = kind === "overdue_3" || kind === "overdue_7";

  const subject =
    kind === "boleto"
      ? `${replaces ? "Novo boleto" : "Boleto"} Virtent — ${service} — ${client.name}`
      : kind === "before_due"
        ? `Lembrete: boleto Virtent vence em ${due} — ${client.name}`
        : `Boleto Virtent vencido em ${due} — ${client.name}`;
  const intro =
    kind === "boleto"
      ? `O boleto ${strong(inText)} está disponível.${replaces ? " Ele substitui o boleto enviado antes, que foi cancelado." : ""}`
      : kind === "before_due"
        ? `Lembramos que o boleto ${strong(inText)} vence em ${strong(due)}. Se o pagamento já foi feito, desconsidere este aviso.`
        : `Até agora não identificamos o pagamento do boleto ${strong(inText)}, vencido em ${strong(due)}. Você pode pagar com este mesmo boleto: a multa e os juros são calculados na hora. Se o pagamento já foi feito, desconsidere este aviso.`;

  const html = emailShell(
    `${overdue ? "Venceu" : "Vence"} em ${due} · ${amount}`,
    `
    ${greeting(name, intro)}
    ${amountBlock(amount, `${overdue ? "Venceu" : "Vencimento"} em ${strong(due)}`)}
    ${detailsTable(billingRows(billing))}
    ${charge.pix_code ? paymentBlock(charge.pix_code) : ""}
    ${charge.boleto_line ? boletoBlock(charge.boleto_line) : ""}
    ${supportAndSignature()}
  `,
    `Este é um e-mail automático de cobrança da ${strong("Virtent")}. ${
      kind === "boleto" ? "O boleto e a nota fiscal seguem em anexo." : "O boleto segue em anexo."
    }`
  );
  return { to: parseEmailList(client.email).join(", "), subject, html };
}

/** O que falta para o boleto poder ser enviado ao cliente, ou null. */
export function chargeEmailBlockedReason(client: FinancialClientRow, billing: FinancialBillingRow): string | null {
  if (parseEmailList(client.email).length === 0) return "cadastre o e-mail da unidade";
  return billing.nfe_path ? null : "anexe a NFe desta cobrança";
}

const SEND_TIMEOUT_MS = 20_000;

/**
 * Envia com até 3 tentativas. A chave faz o Resend reconhecer a repetição por
 * 24 horas: sem resposta, dá para tentar de novo sem o cliente receber duas vezes.
 */
async function deliver(
  message: { to: string[]; subject: string; html: string; attachments?: DownloadedFile[] },
  idempotencyKey: string
): Promise<void> {
  const resend = getResendClient();
  const from = requireFromAddress();
  for (let attempt = 1; ; attempt++) {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<{ error: { message: string; statusCode: null } }>((done) => {
      timer = setTimeout(() => done({ error: { message: "sem resposta do serviço de e-mail", statusCode: null } }), SEND_TIMEOUT_MS);
    });
    const { error } = await Promise.race([resend.emails.send({ from, ...message }, { idempotencyKey }), timeout]);
    clearTimeout(timer);
    if (!error) return;
    const transient = error.statusCode === null || error.statusCode >= 500 || error.statusCode === 429;
    if (!transient || attempt === 3) throw new Error(`Recusado pelo serviço de e-mail (${error.message})`);
    await new Promise((done) => setTimeout(done, 1000 * attempt));
  }
}

export async function sendChargeEmail(
  preview: EmailPreview,
  attachments: DownloadedFile[],
  idempotencyKey: string,
  /** Ambiente de testes do banco: vai só para quem recebe os alertas. */
  test: boolean
): Promise<void> {
  await deliver(
    {
      to: test ? [ALERT_EMAIL] : parseEmailList(preview.to),
      subject: test ? `[TESTE] ${preview.subject}` : preview.subject,
      html: preview.html,
      attachments,
    },
    idempotencyKey
  );
}

// ── Alertas internos ───────────────────────────────────────────────────

/** Quem recebe os avisos de erro dos boletos. */
export const ALERT_EMAIL = "ryan@virtent.com.br";

export interface AlertItem {
  title: string;
  text: string;
  /** Caminho dentro do site: "/financeiro/123". */
  path?: string;
}

export async function sendAlertEmail(items: AlertItem[]): Promise<void> {
  const list = items
    .map(({ title, text, path }, i) => {
      const label = escapeHtml(title);
      const heading = path
        ? `<a href="${escapeHtml(siteUrl() + path)}" style="color:#065F46; text-decoration:none;">${label}</a>`
        : label;
      return `<tr><td style="padding:12px 0; ${i === 0 ? "" : "border-top:1px solid #F1F1EF;"}">
        <p style="margin:0; font-size:13.5px; font-weight:700; color:#18181B;">${heading}</p>
        <p style="margin:3px 0 0; font-size:13px; line-height:1.55; color:#52525B;">${escapeHtml(capitalize(text))}.</p>
      </td></tr>`;
    })
    .join("");
  await deliver(
    {
      to: [ALERT_EMAIL],
      subject: items.length === 1 ? `Boletos: ${items[0].title}` : `Boletos: ${items.length} avisos`,
      html: emailShell(
        items[0].text,
        `<p style="font-size:14px; line-height:1.65; margin:0 0 14px; color:#18181B;">Precisa da sua atenção:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-family:${FONT_STACK}; width:100%; border-collapse:collapse;">${list}</table>`,
        "Alerta automático do sistema financeiro da Virtent. Os clientes não recebem este e-mail."
      ),
    },
    crypto.randomUUID()
  );
}
