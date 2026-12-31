import { redirect } from "next/navigation";

/** Endereço antigo: a conta nova agora se lança num painel dentro da lista. */
export default function NovaContaPage() {
  redirect("/financeiro/pagar");
}
