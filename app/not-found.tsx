import { content } from "@/lib/content";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-surface px-6 text-center">
      <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink">Proposta não encontrada</h1>
      <p className="mt-2 max-w-[42ch] text-sm leading-relaxed text-secondary-ink">
        O link pode ter vindo incompleto ou a proposta foi substituída. Peça o link certo ao seu consultor.
      </p>
      <a
        href={`mailto:${content.company.email}`}
        className="mt-6 inline-flex items-center rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
      >
        Escrever para a Virtent
      </a>
    </main>
  );
}
