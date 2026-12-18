// PROPOSTA (não está no ar). Webhook do Asaas com validação, idempotência e erros sem vazamento.
// Mudanças em relação ao que está no ar (supabase/functions/asaas-webhook/index.ts):
//  1. Token comparado em tempo constante; sem ASAAS_WEBHOOK_TOKEN configurado, recusa tudo.
//  2. Idempotência: o mesmo evento (id do Asaas) só é processado uma vez (tabela asaas_webhook_eventos).
//  3. Evento sem pagamento/cliente responde 200 e é ignorado (antes dava erro 400 e o Asaas insistia).
//  4. Falha ao gravar devolve 500 genérico (o Asaas tenta de novo) e libera o evento para reprocessar.
//  5. Nunca devolve error.message ao chamador.
// Regras de negócio (32/370 dias, atrasado, estorno) iguais às de hoje: ver logic.ts.
// Antes de publicar: rodar db/20261218_asaas_webhook_eventos.sql e testar no sandbox do Asaas.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0"
import { chaveIdempotencia, decidirAcao, tokenConfere, validarCorpo } from "./logic.ts"

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "metodo_nao_permitido" })

  const esperado = Deno.env.get("ASAAS_WEBHOOK_TOKEN")
  if (!esperado) {
    console.error("[asaas-webhook] ASAAS_WEBHOOK_TOKEN não configurado: recusando tudo.")
    return json(500, { error: "erro_interno" })
  }
  if (!tokenConfere(req.headers.get("asaas-access-token"), esperado)) {
    console.error("[asaas-webhook] Token inválido.")
    return new Response("Unauthorized", { status: 401 })
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return json(400, { error: "corpo_invalido" })
  }

  const v = validarCorpo(body)
  if (!v.ok) return json(200, { received: true, ignorado: v.motivo })

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
  const chave = chaveIdempotencia(body, v)

  try {
    if (chave) {
      const { error } = await supabase.from("asaas_webhook_eventos").insert({ chave, evento: v.event })
      if (error) {
        if ((error as any).code === "23505") return json(200, { received: true, duplicado: true })
        console.error("[asaas-webhook] Falha ao registrar evento.")
        return json(500, { error: "erro_interno" })
      }
    } else {
      console.warn("[asaas-webhook] Evento sem identificador: processando sem deduplicação.")
    }

    console.log(`[asaas-webhook] Evento processado: ${v.event}`)

    const { data: workspace, error: wErr } = await supabase
      .from("workspaces")
      .select("id, plano_atual")
      .eq("asaas_customer_id", v.customer)
      .maybeSingle()
    if (wErr) throw wErr

    let erroGravacao: unknown = null
    if (workspace) {
      const acao = decidirAcao(v.event, workspace.plano_atual, v.description)
      if (acao.tipo === "ativar") {
        const proximo = new Date()
        proximo.setDate(proximo.getDate() + acao.dias)
        const r = await supabase.from("workspaces")
          .update({ status_assinatura: "active", data_vencimento: proximo.toISOString() })
          .eq("id", workspace.id)
        erroGravacao = r.error
      } else if (acao.tipo === "atrasar") {
        const r = await supabase.from("workspaces").update({ status_assinatura: "past_due" }).eq("id", workspace.id)
        erroGravacao = r.error
      } else if (acao.tipo === "cancelar") {
        const r = await supabase.from("workspaces")
          .update({ status_assinatura: "canceled", data_vencimento: new Date().toISOString() })
          .eq("id", workspace.id)
        erroGravacao = r.error
      }
    }
    if (erroGravacao) throw erroGravacao

    return json(200, { received: true })
  } catch (e: any) {
    console.error("[asaas-webhook] Erro ao processar:", e?.message)
    // Libera o evento para o Asaas poder reenviar e ser processado de novo.
    if (chave) await supabase.from("asaas_webhook_eventos").delete().eq("chave", chave)
    return json(500, { error: "erro_interno" })
  }
})
