import "server-only";
import { after } from "next/server";
import { getChargeProvider } from "./index";
import { messageOf, tryReconcile } from "./reconcile";
import { getCharge, listUnfinishedCharges, type BankChargeRow } from "./store";

/**
 * Para as ações da tela que mexem numa cobrança. Chame ANTES da mudança
 * (excluir apaga a ligação com o boleto) e execute o retorno depois dela: o
 * boleto é cancelado ou trocado no banco assim que a resposta sair. Se algo
 * falhar, a conferência diária refaz.
 */
export async function followCharges(filter: { billingId: string } | { clientId: string }): Promise<() => void> {
  let charges: BankChargeRow[];
  try {
    charges = await listUnfinishedCharges(filter);
  } catch (error) {
    console.error("[boletos] não deu para acompanhar a mudança agora:", messageOf(error));
    return () => {};
  }
  if (charges.length === 0) return () => {};
  return () =>
    after(async () => {
      try {
        const provider = getChargeProvider();
        for (const { id } of charges) {
          const charge = await getCharge(id);
          if (charge) await tryReconcile(charge, { provider });
        }
      } catch (error) {
        console.error("[boletos] não deu para acompanhar a mudança agora:", messageOf(error));
      }
    });
}
