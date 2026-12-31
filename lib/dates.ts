// O servidor roda em UTC: sem fixar o fuso, tudo que acontece depois das 21h
// em Brasília cai no dia (e às vezes no mês) seguinte.
const timeZone = "America/Sao_Paulo";
const isoDay = new Intl.DateTimeFormat("sv-SE", { timeZone });
const brDay = new Intl.DateTimeFormat("pt-BR", { timeZone });
const brStamp = new Intl.DateTimeFormat("pt-BR", { timeZone, dateStyle: "short", timeStyle: "short" });

/** Dia (YYYY-MM-DD) em que um horário caiu. Só para horários: uma data pura já é o dia. */
export const dayOf = (timestamp: string) => isoDay.format(new Date(timestamp));
/** Hoje, como YYYY-MM-DD. */
export const localToday = () => isoDay.format(new Date());
/** 31/12/2026 */
export const dayLabel = (timestamp: string) => brDay.format(new Date(timestamp));
/** 31/12/2026, 21:40 */
export const stampLabel = (timestamp: string) => brStamp.format(new Date(timestamp));

export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}
