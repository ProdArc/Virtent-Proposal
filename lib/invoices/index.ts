import "server-only";
import { createFocusInvoices, loadFocusConfig } from "../focus/invoices";
import type { InvoiceProvider } from "./types";

/** Sem isto ligado, a nota fiscal não aparece na tela nem entra na rotina. */
export const invoicesEnabled = () => process.env.NOTA_FISCAL_ATIVA?.trim().toLowerCase() === "sim";

/** Único ponto em que o sistema escolhe o emissor das notas. null: desligado. */
export function getInvoiceProvider(): InvoiceProvider | null {
  return invoicesEnabled() ? createFocusInvoices(loadFocusConfig()) : null;
}
