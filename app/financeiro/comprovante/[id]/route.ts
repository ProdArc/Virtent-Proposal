import { getSessionUser } from "@/lib/auth";
import { hasReceipt, renderReceipt } from "@/lib/charges/receipt";
import { getCharge } from "@/lib/charges/store";
import { getBillingById, getFinancialClient } from "@/lib/financial";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Comprovante de um boleto pago, pelo id da cobrança bancária. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSessionUser())) return new Response("Não autorizado.", { status: 401 });

  const { id } = await params;
  const charge = UUID.test(id) ? await getCharge(id) : null;
  const [client, billing] = await Promise.all([
    charge?.client_id ? getFinancialClient(charge.client_id) : null,
    charge?.billing_id ? getBillingById(charge.billing_id) : null,
  ]);
  if (!charge || !client || !billing || !hasReceipt(charge)) {
    return new Response("Comprovante não encontrado.", { status: 404 });
  }
  return new Response(new Uint8Array(renderReceipt(charge, client, billing)), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="comprovante-${charge.reference}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
