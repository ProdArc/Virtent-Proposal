import "server-only";
import { sendAlertEmail } from "../email";
import { listFinancialClients } from "../financial";
import { messageOf, type Problem } from "./reconcile";

/** Um único e-mail interno com tudo que precisa de alguém. Nunca lança erro: alertar não pode derrubar a rotina. */
export async function sendAlert(problems: Problem[]): Promise<void> {
  if (problems.length === 0) return;
  for (const { reference, text } of problems) console.warn(`[boletos] ${reference}: ${text}`);
  try {
    const names = new Map(
      (await listFinancialClients().catch(() => [])).map((client) => [client.id, client.name])
    );
    await sendAlertEmail(
      problems.map(({ reference, clientId, text }) => {
        const name = clientId && names.get(clientId);
        return {
          title: name && name !== reference ? `${name} (${reference})` : reference,
          text,
          path: clientId ? `/financeiro/${clientId}` : undefined,
        };
      })
    );
  } catch (error) {
    console.error("[boletos] o alerta por e-mail não saiu:", messageOf(error));
  }
}
