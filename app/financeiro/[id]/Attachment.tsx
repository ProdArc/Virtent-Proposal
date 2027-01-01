import { ActionForm } from "@/components/financeiro/ActionForm";
import { btnGhost, btnSecondary } from "@/components/financeiro/ui";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ConfirmButton } from "./ConfirmButton";

const KINDS = {
  nfe: { title: "NFe", label: "NFe", accept: ".pdf,.xml", added: "NFe anexada", removed: "NFe excluída" },
  comprovante: {
    title: "Comprovante de pagamento",
    label: "comprovante",
    accept: ".pdf,.jpg,.jpeg,.png",
    added: "Comprovante anexado",
    removed: "Comprovante excluído",
  },
} as const;

/** NFe ou comprovante: abrir e excluir quando existe, anexar quando falta. */
export function Attachment({
  kind,
  path,
  url,
  automaticUrl,
  ids,
  confirmText,
  upload,
  remove,
}: {
  kind: keyof typeof KINDS;
  path: string | null;
  url: string | null | undefined;
  /** Documento que o sistema já tem: dispensa anexar, mas um arquivo anexado vale mais. */
  automaticUrl?: string;
  /** Campos ocultos que dizem de quem é o arquivo (clientId, billingId). */
  ids: Record<string, string>;
  confirmText: string;
  upload: (data: FormData) => Promise<void>;
  remove: (data: FormData) => Promise<void>;
}) {
  const { title, label, accept, added, removed } = KINDS[kind];
  const hidden = Object.entries(ids).map(([name, value]) => (
    <input key={name} type="hidden" name={name} value={value} />
  ));

  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-[13px] font-medium text-muted">{title}</p>
      {path ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {url ? (
            <a href={url} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
              Ver {label}
            </a>
          ) : (
            <p className="text-xs text-secondary-ink">
              Não foi possível abrir o arquivo agora. Recarregue a página.
            </p>
          )}
          <ActionForm action={remove} done={removed}>
            {hidden}
            <input type="hidden" name="path" value={path} />
            <ConfirmButton
              confirmText={confirmText}
              className={`${btnGhost} text-overdue-ink hover:text-overdue-ink`}
            >
              Excluir {label}
            </ConfirmButton>
          </ActionForm>
        </div>
      ) : automaticUrl ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <a href={automaticUrl} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
            Ver {label}
          </a>
          <p className="text-xs text-secondary-ink">Gerado com a confirmação do banco</p>
        </div>
      ) : (
        <ActionForm action={upload} done={added} className="flex flex-wrap items-center gap-2">
          {hidden}
          <input
            type="file"
            name="file"
            aria-label={`Arquivo: ${title}`}
            accept={accept}
            required
            className="min-w-0 max-w-full text-[13px] text-secondary-ink file:mr-2 file:h-[30px] file:cursor-pointer file:rounded-lg file:border-0 file:bg-control file:px-3 file:text-[13px] file:font-medium file:text-ink file:shadow-bevel-in pointer-coarse:file:h-11"
          />
          <SubmitButton pendingLabel="Enviando..." className={btnSecondary}>
            Anexar {label}
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
