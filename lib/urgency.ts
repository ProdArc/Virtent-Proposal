/**
 * Prazos compartilhados por contas a receber e a pagar. Livre de imports
 * server-only de propósito: também é usado por client components.
 */

/** Camada visual — cada tom tem um significado único em todo o painel. */
export type Tone = "paid" | "pending" | "overdue" | "onboarding" | "neutral";

export type UrgencyGroup = "immediate" | "week" | "month" | "ok";

/** Janela do "vence em breve". Vale igual em receber e pagar. */
export const URGENT_WINDOW_DAYS = 7;

export { localToday as todayIso } from "@/lib/dates";

/** Dias entre duas datas ISO. Negativo = já passou. */
export function daysUntil(dueDateIso: string, fromIso: string): number {
  return Math.round(
    (Date.parse(`${dueDateIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000
  );
}
