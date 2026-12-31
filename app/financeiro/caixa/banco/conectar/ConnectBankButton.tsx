"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary } from "@/components/financeiro/ui";
import { createConnectTokenAction, saveConnectionAction, type ConnectResult } from "./actions";

// A biblioteca usa `window` ao ser carregada: no servidor, derrubava a página.
const PluggyConnect = dynamic(() => import("react-pluggy-connect").then((m) => m.PluggyConnect), { ssr: false });

// Conector "MeuPluggy" (meu.pluggy.ai) — id fixo no catálogo da Pluggy,
// confirmado via GET /connectors?name=MeuPluggy. É o plano gratuito: conecta
// contas do MESMO titular via OAuth, sem entrar no plano pago "Dados" (esse
// é só pra conectar contas de terceiros/clientes). Travar nele aqui evita
// que o widget mostre bancos "de verdade", que cairiam no plano pago.
const MEU_PLUGGY_CONNECTOR_ID = 200;

/**
 * Abre o widget oficial da Pluggy pra conectar uma conta bancária. O token
 * de conexão é gerado no servidor (precisa do CLIENT_SECRET, que nunca vai
 * pro navegador) e dura pouco — por isso só busca um token novo quando o
 * usuário de fato clica em conectar, não no carregamento da página.
 */
export function ConnectBankButton() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function startConnect() {
    setLoading(true);
    const result = await createConnectTokenAction().catch((): ConnectResult => ({
      error: "Não foi possível abrir a conexão. Tente de novo.",
    }));
    setLoading(false);
    if (result.error) {
      toast(result.error, "error");
      return;
    }
    setToken(result.token ?? null);
  }

  return (
    <>
      <button type="button" onClick={startConnect} disabled={loading || saving} className={btnPrimary}>
        <Plus size={15} weight="bold" aria-hidden="true" />
        {loading ? "Abrindo..." : saving ? "Salvando conta..." : "Conectar conta"}
      </button>

      {token && (
        <PluggyConnect
          connectToken={token}
          connectorIds={[MEU_PLUGGY_CONNECTOR_ID]}
          onSuccess={async ({ item }) => {
            setToken(null);
            setSaving(true);
            const result = await saveConnectionAction(item.id);
            setSaving(false);
            if (result.error) toast(result.error, "error");
            else window.location.reload();
          }}
          onError={({ message }) => {
            setToken(null);
            toast(message, "error");
          }}
          onClose={() => setToken(null)}
        />
      )}
    </>
  );
}
