import { toast } from "@/components/financeiro/Toast";

/**
 * Link que vai para o cliente. O domínio configurado vem antes do da aba: num
 * endereço de deployment da Vercel, o link copiado pediria login a quem recebe.
 */
export function proposalLink(slug: string): string {
  return `${process.env.NEXT_PUBLIC_SITE_URL || window.location.origin}/p/${slug}`;
}

export function copyProposalLink(slug: string) {
  navigator.clipboard.writeText(proposalLink(slug)).then(
    () => toast("Link copiado"),
    () => toast("Não foi possível copiar", "error")
  );
}
