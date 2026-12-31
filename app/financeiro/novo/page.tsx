import { redirect } from "next/navigation";

/** Endereço antigo: o cliente novo agora se cadastra num painel dentro da lista. */
export default function NovoClientePage() {
  redirect("/financeiro");
}
