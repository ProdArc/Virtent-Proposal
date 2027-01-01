import { Barcode, BellRinging, CalendarCheck, CaretLeft, CaretRight, EnvelopeSimple, FileText, Warning } from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { btnSecondary, Panel } from "@/components/financeiro/ui";
import type { EventType, ScheduleEvent, StepState } from "@/lib/charges/schedule";
import { shiftDay } from "@/lib/dates";

const TYPES: { type: EventType; one: string; many: string; icon: Icon }[] = [
  { type: "boleto", one: "boleto e Pix", many: "boletos e Pix", icon: Barcode },
  { type: "invoice", one: "nota fiscal", many: "notas fiscais", icon: FileText },
  { type: "email", one: "e-mail", many: "e-mails", icon: EnvelopeSimple },
  { type: "reminder", one: "lembrete", many: "lembretes", icon: BellRinging },
  { type: "due", one: "vencimento", many: "vencimentos", icon: CalendarCheck },
];

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Vale o pior: um item com erro no meio de dez prontos precisa aparecer. */
function toneOf(states: StepState[]): { className: string; alert: string } {
  if (states.includes("failed")) return { className: "text-overdue-ink font-medium", alert: "deu errado" };
  if (states.includes("late")) return { className: "text-overdue-ink", alert: "em atraso" };
  if (states.includes("blocked")) return { className: "text-pending-ink", alert: "falta completar" };
  if (states.every((s) => s === "done")) return { className: "text-paid-ink", alert: "" };
  return { className: "text-ink", alert: "" };
}

function DayEvents({ events }: { events: ScheduleEvent[] }) {
  return (
    <ul className="space-y-0.5">
      {TYPES.map(({ type, one, many, icon: IconCmp }) => {
        const states = events.filter((e) => e.type === type).map((e) => e.state);
        if (states.length === 0) return null;
        const { className, alert } = toneOf(states);
        return (
          <li key={type} className={`flex items-center gap-1.5 text-[12px] leading-[18px] tabular-nums ${className}`}>
            <IconCmp size={13} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 truncate">
              {states.length} {states.length === 1 ? one : many}
            </span>
            {alert && (
              <>
                <Warning size={12} weight="fill" aria-hidden="true" className="shrink-0" />
                <span className="sr-only">({alert})</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  month: string;
  title: string;
  today: string;
  selected: string | null;
  events: ScheduleEvent[];
  hrefOf: (params: { mes?: string; dia?: string | null }) => string;
  previous: string | null;
  next: string | null;
}

const focusRing = "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50";

/** Mês inteiro no computador; no celular, só os dias com alguma coisa. */
export function Calendar({ month, title, today, selected, events, hrefOf, previous, next }: Props) {
  const first = `${month}-01`;
  const days: string[] = [];
  for (let day = first; day.startsWith(month); day = shiftDay(day, 1)) days.push(day);
  const byDay = new Map(days.map((day) => [day, events.filter((e) => e.day === day)]));
  const busy = days.filter((day) => byDay.get(day)!.length > 0);

  const arrow = (target: string | null, label: string, IconCmp: Icon) =>
    target ? (
      <Link href={hrefOf({ mes: target, dia: null })} scroll={false} aria-label={label} className={`${btnSecondary} w-[30px] !px-0 pointer-coarse:w-11`}>
        <IconCmp size={14} weight="bold" aria-hidden="true" />
      </Link>
    ) : (
      <span aria-hidden="true" className={`${btnSecondary} pointer-events-none w-[30px] !px-0 opacity-40 pointer-coarse:w-11`}>
        <IconCmp size={14} weight="bold" />
      </span>
    );

  return (
    <Panel>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        <div className="flex items-center gap-1.5">
          {arrow(previous, "Mês anterior", CaretLeft)}
          {arrow(next, "Próximo mês", CaretRight)}
        </div>
      </div>

      <div className="hidden lg:block">
        <div aria-hidden="true" className="grid grid-cols-7 pb-1.5">
          {WEEKDAYS.map((name) => (
            <span key={name} className="px-2 text-[12px] text-secondary-ink">{name}</span>
          ))}
        </div>
        <ul className="grid grid-cols-7 gap-px overflow-hidden rounded-xl bg-line ring-1 ring-line">
          {Array.from({ length: weekdayOf(first) }, (_, i) => <li key={`before-${i}`} aria-hidden="true" className="bg-tint" />)}
          {days.map((day) => {
            const list = byDay.get(day)!;
            const number = (
              <span
                className={`mb-1 inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-[12px] tabular-nums ${
                  day === today ? "bg-brand font-medium text-white" : "text-secondary-ink"
                }`}
              >
                {Number(day.slice(8))}
                {day === today && <span className="sr-only"> (hoje)</span>}
              </span>
            );
            return (
              <li key={day} data-dia={day} className="min-h-[92px] bg-card">
                {list.length > 0 ? (
                  <Link
                    href={hrefOf({ dia: day === selected ? null : day })}
                    scroll={false}
                    aria-current={day === selected ? "date" : undefined}
                    className={`block h-full p-1.5 transition-colors ${focusRing} ${
                      day === selected ? "bg-track ring-2 ring-inset ring-brand/50" : "hover:bg-tint"
                    }`}
                  >
                    {number}
                    <DayEvents events={list} />
                  </Link>
                ) : (
                  <div className="p-1.5">{number}</div>
                )}
              </li>
            );
          })}
          {Array.from({ length: (7 - ((weekdayOf(first) + days.length) % 7)) % 7 }, (_, i) => (
            <li key={`after-${i}`} aria-hidden="true" className="bg-tint" />
          ))}
        </ul>
      </div>

      <ul className="-mx-2 lg:hidden">
        {busy.map((day) => (
          <li key={day} data-dia-lista={day}>
            <Link
              href={hrefOf({ dia: day === selected ? null : day })}
              scroll={false}
              aria-current={day === selected ? "date" : undefined}
              className={`flex gap-3 rounded-xl p-2 transition-colors ${focusRing} ${day === selected ? "bg-track" : "active:bg-tint"}`}
            >
              <span
                className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg tabular-nums ${
                  day === today ? "bg-brand text-white" : "bg-raised text-ink"
                }`}
              >
                <span className="text-sm font-medium leading-tight">{Number(day.slice(8))}</span>
                <span className="text-[11px] leading-tight">{day === today ? "hoje" : WEEKDAYS[weekdayOf(day)]}</span>
              </span>
              <span className="min-w-0 flex-1">
                <DayEvents events={byDay.get(day)!} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {busy.length === 0 && <p className="text-sm text-secondary-ink lg:mt-3">Nada programado neste mês.</p>}
    </Panel>
  );
}
