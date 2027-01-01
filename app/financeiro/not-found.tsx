import Link from "next/link";
import { EmptyState, btnPrimary } from "@/components/financeiro/ui";

export default function NotFound() {
  return (
    <EmptyState
      title="Não encontramos esta página"
      description="O cadastro pode ter sido excluído ou o endereço está errado."
      action={
        <Link href="/financeiro" className={btnPrimary}>
          Ir para A receber
        </Link>
      }
    />
  );
}
