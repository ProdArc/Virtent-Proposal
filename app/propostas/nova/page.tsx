import { redirect } from "next/navigation";

/** Endereço antigo: a proposta nova agora se cria num painel dentro da lista. */
export default function NovaPropostaPage() {
  redirect("/propostas");
}
